import type { RawOffer } from "../types";
import { htmlToText, toIsoDate } from "../text";

// API oficial de Adzuna (plan gratis). Requiere ADZUNA_APP_ID y ADZUNA_APP_KEY.
// Ojo: Adzuna solo entrega un fragmento de la descripción → description_partial = true.

interface AdzunaJob {
  id: string;
  title: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  salary_min?: number;
  salary_max?: number;
}

export function adzunaEnabled(): boolean {
  return Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
}

export async function searchAdzuna(what: string, where: string, maxAgeDays: number): Promise<RawOffer[]> {
  const params = new URLSearchParams({
    app_id: process.env.ADZUNA_APP_ID!,
    app_key: process.env.ADZUNA_APP_KEY!,
    what_phrase: what,
    max_days_old: String(maxAgeDays),
    results_per_page: "50",
    sort_by: "date",
  });
  if (where) params.set("where", where);
  const res = await fetch(`https://api.adzuna.com/v1/api/jobs/mx/search/1?${params}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Adzuna respondió ${res.status}`);
  const data = (await res.json()) as { results?: AdzunaJob[] };
  return (data.results ?? []).map((j) => ({
    source: "adzuna" as const,
    external_id: String(j.id),
    url: j.redirect_url ?? null,
    title: htmlToText(j.title),
    company: j.company?.display_name ?? null,
    location: j.location?.display_name ?? null,
    work_mode: null,
    posted_at: toIsoDate(j.created),
    salary:
      j.salary_min || j.salary_max
        ? `MXN ${Math.round(j.salary_min ?? 0).toLocaleString("es-MX")} – ${Math.round(j.salary_max ?? 0).toLocaleString("es-MX")}`
        : null,
    description: j.description ? htmlToText(j.description) : null,
    description_partial: true,
  }));
}
