import { config } from "./config";
import type { RawOffer } from "./types";
import { normalize } from "./text";

// ---------------------------------------------------------------
// Ubicación: filtro barato ANTES de gastar en IA.
// Solo descarta lo claramente fuera; lo dudoso lo decide la IA.
// ---------------------------------------------------------------

const CDMX_AREA = [
  "cdmx", "ciudad de mexico", "mexico city", "mexico d.f", "mexico df", "distrito federal",
  "estado de mexico", "edomex", "naucalpan", "tlalnepantla", "huixquilucan", "santa fe",
  "polanco", "reforma", "insurgentes", "coyoacan", "benito juarez", "miguel hidalgo",
  "cuauhtemoc", "alvaro obregon", "cuajimalpa", "tlalpan", "azcapotzalco", "iztapalapa",
  "interlomas", "ecatepec", "nezahualcoyotl", "atizapan", "cuautitlan", "tultitlan",
];

const MEXICO = [
  "mexico", "mx", "monterrey", "guadalajara", "queretaro", "puebla", "jalisco", "nuevo leon",
  "tijuana", "merida", "leon", "aguascalientes", "san luis potosi", "chihuahua", "hermosillo",
  "cancun", "quintana roo", "veracruz", "toluca", "morelia", "saltillo", "culiacan", "oaxaca",
  "zapopan", "san pedro garza garcia", "juarez", "baja california", "sonora", "yucatan",
];

const LATAM = [
  "latam", "latin america", "latinoamerica", "america latina", "south america", "sudamerica",
  "central america", "centroamerica", "americas",
];

const REMOTE = ["remote", "remoto", "anywhere", "worldwide", "home office", "teletrabajo"];
// En el campo de ubicación, "Global" también significa "desde cualquier lugar".
const REMOTE_LOC = [...REMOTE, "global"];

function hasAny(text: string, words: string[]): boolean {
  return words.some((w) => new RegExp(`(^|[^a-z])${w.replace(/[.]/g, "\\.")}([^a-z]|$)`).test(text));
}

export type LocationPrefilter = { keep: boolean; reason: string; cdmx: boolean };

export function prefilterLocation(offer: Pick<RawOffer, "location" | "work_mode" | "title">): LocationPrefilter {
  const loc = normalize(offer.location || "");
  const title = normalize(offer.title);
  const cdmx = hasAny(loc, CDMX_AREA);
  if (!loc.trim()) return { keep: true, reason: "sin ubicación", cdmx };
  if (cdmx) return { keep: true, reason: "CDMX / área metropolitana", cdmx };
  if (hasAny(loc, MEXICO)) return { keep: true, reason: "México", cdmx };
  if (hasAny(loc, LATAM)) return { keep: true, reason: "LATAM", cdmx };
  // Ubicada en otro país: solo si la oferta misma dice remoto / LATAM.
  // (Que el portal la marque "remota" no basta: suele ser remoto solo para ese país.)
  if (hasAny(loc, REMOTE_LOC) || hasAny(title, REMOTE) || hasAny(title, LATAM)) {
    return { keep: true, reason: "remoto (la IA revisa si acepta México)", cdmx };
  }
  return { keep: false, reason: `fuera de México/LATAM: ${offer.location}`, cdmx };
}

// ---------------------------------------------------------------
// Relevancia: el título debe parecerse a alguno de tus roles.
// Evita gastar IA en resultados sueltos de los portales.
// ---------------------------------------------------------------

export function matchRole(title: string): string | null {
  const t = normalize(title);
  for (const role of config.roles) {
    if (role.title_keywords.some((k) => t.includes(normalize(k)))) return role.name;
  }
  // "BI" suelto como palabra (no dentro de otra)
  if (/(^|[^a-z])bi([^a-z]|$)/.test(t)) return "BI";
  return null;
}
