import type { RawOffer } from "../types";
import { decodeEntities, htmlToText, toIsoDate } from "../text";

// Portales sin llave: Workable, We Work Remotely, Working Nomads y Dynamite Jobs.
// Todos se leen con poco volumen; si uno cambia o falla, la búsqueda sigue con los demás.

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  "Accept-Language": "es-MX,es;q=0.9,en;q=0.8",
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string, what: string): Promise<Response> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (res.status === 429) throw new Error(`${what} limitó las peticiones (429)`);
  if (!res.ok) throw new Error(`${what} respondió ${res.status}`);
  return res;
}

// ---------------------------------------------------------------
// Workable (jobs.workable.com): búsqueda por texto + ubicación
// ---------------------------------------------------------------

interface WorkableJob {
  id: string;
  title: string;
  url: string;
  description?: string;
  requirementsSection?: string;
  created?: string;
  workplace?: string;
  locations?: string[];
  location?: { city?: string; subregion?: string; countryName?: string };
  company?: { title?: string };
}

export async function searchWorkable(query: string, location: string): Promise<RawOffer[]> {
  const params = new URLSearchParams({ query, location });
  const res = await get(`https://jobs.workable.com/api/v1/jobs?${params}`, "Workable");
  const data = (await res.json()) as { jobs?: WorkableJob[] };
  await sleep(800);
  return (data.jobs ?? []).map((j) => {
    const loc = j.location
      ? [j.location.city, j.location.countryName].filter(Boolean).join(", ")
      : (j.locations ?? []).filter((l) => l !== "TELECOMMUTE").join("; ");
    const mode = j.workplace === "remote" ? "remote" : j.workplace === "hybrid" ? "hybrid" : j.workplace ? "onsite" : null;
    return {
      source: "workable" as const,
      external_id: j.id,
      url: j.url,
      title: j.title,
      company: j.company?.title ?? null,
      location: loc || null,
      work_mode: mode,
      posted_at: toIsoDate(j.created),
      salary: null,
      description: htmlToText([j.description, j.requirementsSection].filter(Boolean).join("\n")) || null,
      description_partial: false,
    };
  });
}

// ---------------------------------------------------------------
// We Work Remotely: RSS (trae región: "Latin America Only", "USA Only"…)
// ---------------------------------------------------------------

function tag(item: string, name: string): string | null {
  const m = item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  if (!m) return null;
  return decodeEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "")).trim();
}

export async function searchWeWorkRemotely(feeds: string[]): Promise<RawOffer[]> {
  const out: RawOffer[] = [];
  for (const feed of feeds) {
    const xml = await (await get(feed, "We Work Remotely")).text();
    for (const item of xml.split("<item>").slice(1)) {
      const full = tag(item, "title") ?? "";
      const [company, ...rest] = full.split(": ");
      const title = rest.length ? rest.join(": ") : full;
      const link = tag(item, "link");
      const region = tag(item, "region");
      const country = tag(item, "country");
      out.push({
        source: "weworkremotely",
        external_id: link,
        url: link,
        title,
        company: rest.length ? company : null,
        location: [region, country].filter(Boolean).join(", ") || "Remote",
        work_mode: "remote",
        posted_at: toIsoDate(tag(item, "pubDate")),
        salary: null,
        description: htmlToText(tag(item, "description") ?? "") || null,
        description_partial: false,
      });
    }
    await sleep(800);
  }
  return out;
}

// ---------------------------------------------------------------
// Working Nomads: API pública con las publicaciones más recientes
// ---------------------------------------------------------------

interface WorkingNomadsJob {
  url: string;
  title: string;
  description?: string;
  company_name?: string;
  location?: string;
  pub_date?: string;
}

export async function searchWorkingNomads(): Promise<RawOffer[]> {
  const res = await get("https://www.workingnomads.com/api/exposed_jobs/", "Working Nomads");
  const data = (await res.json()) as WorkingNomadsJob[];
  return data.map((j) => ({
    source: "workingnomads" as const,
    external_id: j.url,
    url: j.url,
    title: j.title,
    company: j.company_name ?? null,
    location: j.location || "Remote",
    work_mode: "remote" as const,
    posted_at: toIsoDate(j.pub_date),
    salary: null,
    description: j.description ? htmlToText(j.description) : null,
    description_partial: false,
  }));
}

// ---------------------------------------------------------------
// Dynamite Jobs: listado por categoría + ficha con datos estructurados (JSON-LD)
// ---------------------------------------------------------------

interface JobPostingLd {
  "@type"?: string;
  title?: string;
  description?: string;
  datePosted?: string;
  validThrough?: string;
  url?: string;
  hiringOrganization?: { name?: string };
  applicantLocationRequirements?: { name?: string } | { name?: string }[];
  jobLocationType?: string;
}

/** Busca un JobPosting de schema.org en el HTML (lo usan muchos portales y sitios de empresas). */
export function parseJobPostingLd(html: string): JobPostingLd | null {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(m[1]);
      const list = Array.isArray(data) ? data : data["@graph"] ?? [data];
      const job = list.find((x: JobPostingLd) => x?.["@type"] === "JobPosting");
      if (job) return job;
    } catch {
      // JSON-LD mal formado: se ignora
    }
  }
  return null;
}

/**
 * Lista las ofertas de las categorías y descarga solo las fichas cuyo título
 * pasa `wanted` (así no se pide cada ficha).
 */
export async function searchDynamite(
  categories: string[],
  wanted: (title: string) => boolean,
): Promise<(RawOffer & { deadline: string | null })[]> {
  const links = new Set<string>();
  for (const cat of categories) {
    const html = await (await get(`https://dynamitejobs.com/category/${cat}`, "Dynamite Jobs")).text();
    for (const m of html.matchAll(/href="(\/company\/[^"]+\/remote-job\/[^"]+)"/g)) links.add(m[1]);
    await sleep(800);
  }
  const out: (RawOffer & { deadline: string | null })[] = [];
  for (const path of links) {
    const slugTitle = path.split("/remote-job/")[1].replace(/-/g, " ");
    if (!wanted(slugTitle)) continue;
    const url = `https://dynamitejobs.com${path}`;
    const html = await (await get(url, "Dynamite Jobs")).text();
    await sleep(800);
    const ld = parseJobPostingLd(html);
    if (!ld?.title) continue;
    const req = ld.applicantLocationRequirements;
    const countries = (Array.isArray(req) ? req : req ? [req] : []).map((r) => r.name).filter((x): x is string => Boolean(x));
    // Listas largas de países: basta saber si incluye México
    const where =
      countries.length > 6
        ? countries.includes("Mexico")
          ? "Remoto (incluye México)"
          : `${countries.slice(0, 3).join(", ")} y ${countries.length - 3} países más (sin México)`
        : countries.join(", ");
    out.push({
      source: "dynamitejobs",
      external_id: path,
      url,
      title: ld.title.replace(/,?\s*Remote Job$/i, ""),
      company: ld.hiringOrganization?.name ?? null,
      // Si pide país(es) concretos, esos son la ubicación (p. ej. "United States" → se filtra)
      location: where || "Anywhere",
      work_mode: "remote",
      posted_at: toIsoDate(ld.datePosted),
      salary: null,
      description: ld.description ? htmlToText(ld.description) : null,
      description_partial: false,
      deadline: toIsoDate(ld.validThrough),
    });
  }
  return out;
}
