import { cleanCity, cleanCompany } from "./enrich";
import { dedupeKey, normalize, slug } from "./text";

/**
 * Identidad de una vacante para no duplicar (tres capas):
 *  a) dedupe_key: empresa + título normalizados (mismo algoritmo que ya usa la base desde 0001).
 *  b) URL canónica: sin rastreo, host en minúsculas, sin "/" final.
 *  c) Duplicado difuso: misma empresa + título muy parecido + misma ubicación (aunque venga de otro portal).
 */

const TRACKING = /^(utm_|gclid$|fbclid$|msclkid$|mc_[a-z]+$|ref$|refid$|ref_|trk|trackingid$|source$|src$|lever-source|lever-origin|gh_src$|_hs|hsa_|li_fat_id$|position$|pagenum$|origin$|sid$|si$|share|campaign|ebp$|currentjobid$)/i;

/** URL canónica para comparar. null si no es una URL válida. */
export function canonicalUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  // LinkedIn: misma vacante en mx.linkedin.com, con o sin slug → /jobs/view/<id>
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = u.pathname.match(/\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/)?.[1] ?? u.searchParams.get("currentJobId");
    if (id) return `https://linkedin.com/jobs/view/${id}`;
  }
  const params = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  const qs = params.length ? "?" + params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&") : "";
  const path = u.pathname.replace(/\/+$/, "");
  return `https://${host}${u.port ? ":" + u.port : ""}${path}${qs}`;
}

/** Normaliza un dedupe_key que ya viene hecho (p. ej. del JSON de Muse) igual que los nuestros. */
export function normalizeDedupeKey(key: string): string {
  const parts = key.split("__");
  return parts.length === 2 ? `${slug(parts[0]) || "sin-empresa"}__${slug(parts[1])}` : slug(key);
}

/** dedupe_key de una oferta: el del JSON (normalizado) o el calculado de empresa + título. */
export function keyFor(o: { company: string | null; title: string; dedupe_key?: string | null }): string {
  return o.dedupe_key?.trim() ? normalizeDedupeKey(o.dedupe_key) : dedupeKey(o.company, o.title);
}

const STOP = new Set(["de", "del", "la", "el", "en", "y", "and", "of", "the", "for", "a", "to", "sr", "jr", "remote", "remoto", "hibrido", "hybrid", "mx", "mexico", "latam"]);
const words = (s: string) => new Set(normalize(s).split(/[^a-z0-9&+]+/).filter((w) => w && !STOP.has(w)));

/** Parecido entre títulos (0–1): palabras en común sobre el total (Jaccard). */
export function titleSimilarity(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const companyId = (c: string | null | undefined) => slug(cleanCompany(c ?? null) ?? "");
/** Ubicación comparable: ciudad normalizada (CDMX unificada) o "remoto"/"". */
export function placeId(location: string | null | undefined): string {
  const l = (location ?? "").trim();
  if (!l) return "";
  if (/remot|remote|anywhere|worldwide/i.test(l) && !/,/.test(l)) return "remoto";
  return slug(cleanCity(l.split(",")[0]) ?? "");
}

export const FUZZY_TITLE = 0.75;

/** ¿Es la misma vacante con otro título/URL? Misma empresa + título muy parecido + misma ubicación. */
export function isFuzzyDuplicate(
  a: { company: string | null; title: string; location?: string | null },
  b: { company: string | null; title: string; location?: string | null },
): boolean {
  const ca = companyId(a.company);
  if (!ca || ca === "confidencial" || ca !== companyId(b.company)) return false;
  const pa = placeId(a.location);
  const pb = placeId(b.location);
  if (pa && pb && pa !== pb) return false;
  return titleSimilarity(a.title, b.title) >= FUZZY_TITLE;
}
