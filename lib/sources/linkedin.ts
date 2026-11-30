import type { RawOffer } from "../types";
import { decodeEntities, htmlToText } from "../text";

// Usa las páginas públicas de empleos de LinkedIn (sin sesión).
// Volumen bajo a propósito: pocas consultas al día y pausas entre peticiones.
// LinkedIn puede bloquear o cambiar el formato sin aviso; en ese caso la
// búsqueda diaria lo registra como error de la fuente y sigue con las demás.

const BASE = "https://www.linkedin.com/jobs-guest/jobs/api";
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  "Accept-Language": "es-MX,es;q=0.9,en;q=0.8",
};

let strikes = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pick(html: string, re: RegExp): string | null {
  const m = html.match(re);
  return m ? decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : null;
}

export interface LinkedInSearch {
  keywords: string;
  location: string;
  remoteOnly: boolean;
  maxAgeDays: number;
  page: number;
}

export function parseSearchHtml(html: string, remoteOnly: boolean): RawOffer[] {
  const cards = html.split(/<li[\s>]/).slice(1);
  const out: RawOffer[] = [];
  for (const card of cards) {
    const id = card.match(/urn:li:jobPosting:(\d+)/)?.[1];
    const title = pick(card, /class="base-search-card__title"[^>]*>([\s\S]*?)<\/h3>/);
    if (!id || !title) continue;
    out.push({
      source: "linkedin",
      external_id: id,
      url: `https://www.linkedin.com/jobs/view/${id}/`,
      title,
      company: pick(card, /class="base-search-card__subtitle"[^>]*>([\s\S]*?)<\/h4>/),
      location: pick(card, /class="job-search-card__location"[^>]*>([\s\S]*?)<\/span>/),
      work_mode: remoteOnly ? "remote" : null,
      posted_at: card.match(/<time[^>]*datetime="(\d{4}-\d{2}-\d{2})"/)?.[1] ?? null,
      salary: pick(card, /class="job-search-card__salary-info"[^>]*>([\s\S]*?)<\/span>/),
      description: null,
      description_partial: true,
    });
  }
  return out;
}

export async function searchLinkedIn(q: LinkedInSearch): Promise<RawOffer[]> {
  const params = new URLSearchParams({
    keywords: q.keywords,
    location: q.location,
    f_TPR: `r${q.maxAgeDays * 86400}`,
    start: String(q.page * 25),
  });
  if (q.remoteOnly) params.set("f_WT", "2");
  // Si LinkedIn limita (429), espera y reintenta: 20 s, luego 60 s.
  // Si ya falló así dos veces en esta búsqueda, no insiste más (para no alargarla).
  let res: Response | null = null;
  for (const wait of strikes >= 2 ? [0] : [0, 20000, 60000]) {
    if (wait) await sleep(wait);
    res = await fetch(`${BASE}/seeMoreJobPostings/search?${params}`, { headers: HEADERS });
    if (res.status !== 429) break;
  }
  if (res!.status === 429) {
    strikes++;
    throw new Error("LinkedIn limitó las peticiones (429)");
  }
  if (!res!.ok) throw new Error(`LinkedIn respondió ${res!.status}`);
  const html = await res!.text();
  await sleep(2500 + Math.random() * 1500);
  return parseSearchHtml(html, q.remoteOnly);
}

/** Descarga la descripción completa de una oferta. */
export async function linkedInDetail(id: string): Promise<{ description: string | null; work_mode: RawOffer["work_mode"] }> {
  const res = await fetch(`${BASE}/jobPosting/${id}`, { headers: HEADERS });
  await sleep(1200);
  if (!res.ok) return { description: null, work_mode: null };
  const html = await res.text();
  const body = html.match(/class="show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  const description = body ? htmlToText(body) : null;
  const t = (description || "").toLowerCase();
  const work_mode = /h[ií]brido|hybrid/.test(t) ? "hybrid" : /\bremot[eo]\b|home office/.test(t) ? "remote" : null;
  return { description, work_mode };
}
