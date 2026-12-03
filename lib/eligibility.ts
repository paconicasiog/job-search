import type { Eligibility, ThresholdType } from "./salaryNorm";
import { normalize } from "./text";

/**
 * Reglas deterministas (sin IA) para clasificar tipo de contratación y elegibilidad.
 * Son conservadoras: si la vacante no lo dice, devuelven "unknown" (va a revisión).
 * La IA (lib/enrich.ts) afina con el texto completo de la vacante y deja la frase de evidencia.
 */

const MX = ["mexico", "méxico", "cdmx", "ciudad de mexico", "mexico city", "monterrey", "guadalajara", "queretaro", "puebla",
  "nuevo leon", "jalisco", "estado de mexico", "edomex", "tijuana", "merida", "leon, gto", "toluca"];
const CDMX = ["cdmx", "ciudad de mexico", "mexico city", "mexico, d.f", "distrito federal", "area metropolitana", "naucalpan",
  "santa fe", "polanco", "miguel hidalgo", "benito juarez", "cuauhtemoc", "alvaro obregon", "coyoacan", "tlalpan", "cuajimalpa",
  "huixquilucan", "tlalnepantla", "interlomas"];
const LATAM_OK = ["latam", "latin america", "latinoamerica", "america latina", "south america", "americas", "worldwide", "anywhere",
  "global", "remote - mexico", "remote mexico", "mexico (remote)", "remoto mexico", "remoto desde mexico"];

/** Frases que cierran la puerta a alguien que vive en México. */
const BLOCKERS: [RegExp, string][] = [
  [/(must|need to|required to) (be )?(based|reside|live|located) in (the )?(us|u\.s\.|united states|usa|canada|uk|europe|eu)/i, "Exige residir en otro país"],
  [/(us|u\.s\.) (citizen|citizenship)|security clearance|clearance required/i, "Exige ciudadanía o clearance de otro país"],
  [/(authorized|authorization|eligible) to work in (the )?(us|u\.s\.|united states|canada|uk|eu|europe)/i, "Exige permiso de trabajo en otro país"],
  [/(remote|remoto)\s*[-–(]?\s*(us|usa|u\.s\.|united states|canada|uk|europe|eu|emea)( only)?\)?$/i, "Remoto restringido a otro país"],
  [/\b(us|usa|united states|canada|uk|europe|eu) only\b|solo (ee\.? ?uu|estados unidos|europa)/i, "Contratación cerrada a otro país"],
  [/no (visa )?sponsorship|unable to sponsor/i, "Sin patrocinio de visa"],
];

const has = (s: string, list: string[]) => list.some((w) => s.includes(normalize(w)));

export interface EligibilityGuess {
  status: Eligibility;
  reason: string;
}

/** Elegibilidad con lo que se ve sin IA: ubicación, modalidad y frases bloqueantes. */
export function guessEligibility(o: { location?: string | null; work_mode?: string | null; country?: string | null; description?: string | null }): EligibilityGuess {
  const loc = normalize(`${o.location ?? ""} ${o.country ?? ""}`);
  const text = o.description ?? "";
  for (const [re, why] of BLOCKERS) {
    const m = text.match(re) ?? (o.location ?? "").match(re);
    if (m) return { status: "ineligible", reason: `${why}: "${m[0].slice(0, 120)}"` };
  }
  const inMx = has(loc, MX);
  const inCdmx = has(loc, CDMX);
  if (o.work_mode === "remote") {
    if (inMx) return { status: "eligible", reason: `Remoto con ubicación en México (${o.location ?? o.country})` };
    if (has(loc, LATAM_OK)) return { status: "eligible", reason: `Remoto abierto a ${o.location ?? o.country}` };
    return { status: "unknown", reason: "Remoto, pero la vacante no dice si acepta México" };
  }
  if (o.work_mode === "hybrid" || o.work_mode === "onsite") {
    if (inCdmx) return { status: "eligible", reason: `${o.work_mode === "hybrid" ? "Híbrido" : "Presencial"} en CDMX` };
    if (inMx) return { status: "unknown", reason: `${o.work_mode === "hybrid" ? "Híbrido" : "Presencial"} en otra ciudad de México (${o.location}): revisar distancia` };
    if (loc.trim()) return { status: "ineligible", reason: `${o.work_mode === "hybrid" ? "Híbrido" : "Presencial"} fuera de México (${o.location})` };
  }
  if (inCdmx) return { status: "unknown", reason: "En CDMX pero sin modalidad clara" };
  return { status: "unknown", reason: "La vacante no aclara desde dónde se puede trabajar" };
}

/** Tipo de contratación con lo que se ve sin IA. Si no es claro → unknown. */
export function guessThresholdType(o: { location?: string | null; work_mode?: string | null; country?: string | null; currency?: string | null }): ThresholdType {
  const loc = normalize(`${o.location ?? ""} ${o.country ?? ""}`);
  const inMx = has(loc, MX);
  // Híbrido o presencial en México = contratación local, aunque la empresa sea extranjera.
  if ((o.work_mode === "hybrid" || o.work_mode === "onsite") && inMx) return "mexico_local";
  if (o.work_mode === "remote") {
    if (o.currency === "USD") return "remote";
    if (o.currency === "MXN") return "mexico_local"; // pago en pesos ≈ nómina mexicana
  }
  return "unknown";
}
