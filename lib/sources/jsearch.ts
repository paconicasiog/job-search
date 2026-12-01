import type { RawOffer } from "../types";
import { toIsoDate } from "../text";
import { originFor } from "../origin";

// JSearch (RapidAPI) agrega Google for Jobs: LinkedIn, Indeed, OCC, Glassdoor, sitios de empresas...
// Plan gratis ≈ 200 peticiones al mes → por defecto 5 consultas al día. Requiere RAPIDAPI_KEY.

interface JSearchJob {
  job_id: string;
  job_title: string;
  employer_name?: string;
  job_publisher?: string | null;
  job_apply_link?: string;
  job_description?: string;
  job_is_remote?: boolean;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  job_location?: string | null;
  job_posted_at_datetime_utc?: string | null;
  job_offer_expiration_datetime_utc?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_salary_period?: string | null;
}

export function jsearchEnabled(): boolean {
  return Boolean(process.env.RAPIDAPI_KEY);
}

export async function searchJSearch(query: string, maxAgeDays: number): Promise<(RawOffer & { deadline: string | null })[]> {
  const params = new URLSearchParams({
    query,
    page: "1",
    num_pages: "1",
    country: "mx",
    date_posted: maxAgeDays <= 1 ? "today" : maxAgeDays <= 3 ? "3days" : "week",
  });
  const headers = {
    "X-RapidAPI-Key": process.env.RAPIDAPI_KEY!,
    "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
  };
  // La API movió la búsqueda de /search a /search-v2: probamos la nueva y, si no existe, la vieja.
  let res = await fetch(`https://jsearch.p.rapidapi.com/search-v2?${params}`, { headers });
  if (res.status === 404) res = await fetch(`https://jsearch.p.rapidapi.com/search?${params}`, { headers });
  if (!res.ok) throw new Error(`JSearch respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as Record<string, unknown>;
  const jobs = findJobs(body);
  if (!jobs) throw new Error(`JSearch: formato inesperado (${describe(body)})`);
  return jobs.map((j) => {
    const location =
      j.job_location || [j.job_city, j.job_state, j.job_country].filter(Boolean).join(", ") || null;
    const salary =
      j.job_min_salary || j.job_max_salary
        ? `${j.job_salary_currency ?? ""} ${j.job_min_salary ?? "?"} – ${j.job_max_salary ?? "?"} ${j.job_salary_period ? `/${j.job_salary_period.toLowerCase()}` : ""}`.trim()
        : null;
    return {
      source: "jsearch" as const,
      external_id: j.job_id,
      url: j.job_apply_link ?? null,
      title: j.job_title,
      company: j.employer_name ?? null,
      location,
      work_mode: j.job_is_remote ? ("remote" as const) : null,
      posted_at: toIsoDate(j.job_posted_at_datetime_utc),
      salary,
      description: j.job_description ?? null,
      description_partial: false,
      origin: originFor({ source: "jsearch", url: j.job_apply_link ?? null, publisher: j.job_publisher }),
      deadline: toIsoDate(j.job_offer_expiration_datetime_utc),
    };
  });
}

/** v1 devolvía { data: [...] }; /search-v2 anida la lista (p. ej. { data: { jobs: [...] } }). Busca la primera lista de vacantes. */
function findJobs(v: unknown, depth = 0): JSearchJob[] | null {
  if (Array.isArray(v)) return v.length === 0 || (v[0] && typeof v[0] === "object" && "job_title" in v[0]) ? (v as JSearchJob[]) : null;
  if (!v || typeof v !== "object" || depth > 3) return null;
  for (const k of ["data", "jobs", "results", "items"]) {
    const r = findJobs((v as Record<string, unknown>)[k], depth + 1);
    if (r) return r;
  }
  for (const x of Object.values(v)) {
    const r = findJobs(x, depth + 1);
    if (r) return r;
  }
  return null;
}

function describe(v: unknown, depth = 0): string {
  if (Array.isArray(v)) return `[${v.length}${v[0] && typeof v[0] === "object" ? ` de {${Object.keys(v[0]).slice(0, 8).join(",")}}` : ""}]`;
  if (v && typeof v === "object" && depth < 2)
    return `{${Object.entries(v).slice(0, 8).map(([k, x]) => `${k}:${describe(x, depth + 1)}`).join(", ")}}`;
  return typeof v;
}
