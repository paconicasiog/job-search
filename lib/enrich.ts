import { computeFilters } from "./doubleFilter";
import { getFx } from "./fx";
import { chatJson } from "./openai";
import { writeTolerant } from "./dbsafe";
import { truncate } from "./text";

/** Nombre de empresa limpio: sin dominios, sufijos legales ni variantes de "confidencial". */
export function cleanCompany(name: string | null): string | null {
  if (!name) return null;
  let s = name.trim();
  if (/^(empresa\s+)?confiden|^confidential|^confidentiel|^undisclosed/i.test(s)) return "Confidencial";
  s = s
    .replace(/\.(com|io|ai|co|mx|net|org)(\.[a-z]{2})?$/i, "")
    .replace(/,?\s+(s\.?\s?a\.?\s?p\.?\s?i\.?|s\.?\s?a\.?)(\s+de\s+c\.?\s?v\.?)?\.?$/i, "")
    .replace(/,?\s+(s\.?\s+de\s+r\.?\s?l\.?(\s+de\s+c\.?\s?v\.?)?)\.?$/i, "")
    .replace(/,?\s+(inc|llc|ltd|ltda|corp|gmbh|plc)\.?$/i, "")
    .trim();
  // Respeta mayúsculas si ya traía; si viene todo en minúsculas, capitaliza.
  if (s === s.toLowerCase()) s = s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  return s || name.trim();
}

const CDMX = [
  "álvaro obregón", "alvaro obregon", "azcapotzalco", "benito juárez", "benito juarez", "coyoacán", "coyoacan",
  "cuajimalpa", "cuajimalpa de morelos", "cuauhtémoc", "cuauhtemoc", "gustavo a. madero", "iztacalco", "iztapalapa",
  "la magdalena contreras", "magdalena contreras", "miguel hidalgo", "milpa alta", "tláhuac", "tlahuac", "tlalpan",
  "venustiano carranza", "xochimilco", "cdmx", "ciudad de mexico", "mexico city", "área metropolitana de ciudad de méxico",
  "area metropolitana de ciudad de mexico", "zona metropolitana del valle de méxico",
];

/** Unifica alcaldías y variantes de la Ciudad de México en "Ciudad de México". */
export function cleanCity(city: string | null): string | null {
  const c = city?.trim();
  if (!c) return null;
  return CDMX.includes(c.toLowerCase()) ? "Ciudad de México" : c;
}

export interface OfferFacts {
  country: string | null;
  state: string | null;
  city: string | null;
  work_mode: "remote" | "hybrid" | "onsite" | null;
  seniority: "junior" | "mid" | "senior" | "lead" | "manager" | "director" | "executive" | null;
  industry: string | null;
  employment_type: "tiempo_completo" | "contrato" | "medio_tiempo" | "practicas" | null;
  english_level: "no_requerido" | "basico" | "intermedio" | "avanzado" | "nativo" | null;
  years_required: number | null;
  posted_salary_min: number | null;
  posted_salary_max: number | null;
  posted_salary_currency: string | null;
  posted_salary_period: "mensual" | "anual" | "por_hora" | null;
  salary_is_gross: boolean | null;
  bonus_equity_note: string | null;
  salary_threshold_type: "remote" | "mexico_local" | "unknown";
  eligibility_status: "eligible" | "ineligible" | "unknown";
  eligibility_reason: string;
}

const n = (t: unknown) => ({ anyOf: [t, { type: "null" }] });
const e = (vals: string[]) => n({ type: "string", enum: vals });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "country", "state", "city", "work_mode", "seniority", "industry", "employment_type", "english_level",
    "years_required", "posted_salary_min", "posted_salary_max", "posted_salary_currency", "posted_salary_period",
    "salary_is_gross", "bonus_equity_note", "salary_threshold_type", "eligibility_status", "eligibility_reason",
  ],
  properties: {
    country: n({ type: "string", description: "País en español (México, Colombia, Brasil…). 'LATAM' si es para toda Latinoamérica, 'Global' si es remoto mundial." }),
    state: n({ type: "string", description: "Estado/provincia en español: 'Ciudad de México', 'Nuevo León', 'Jalisco', 'Estado de México'…" }),
    city: n({ type: "string", description: "Ciudad: 'Ciudad de México' (incluye alcaldías y área metropolitana), 'Monterrey' (incluye San Pedro, Apodaca, Guadalupe), 'Guadalajara'…" }),
    work_mode: e(["remote", "hybrid", "onsite"]),
    seniority: e(["junior", "mid", "senior", "lead", "manager", "director", "executive"]),
    industry: n({ type: "string", description: "Industria de la EMPRESA en español, una o dos palabras: Tecnología, Consultoría, Retail, Banca, Fintech, Manufactura, Logística, Salud, Reclutamiento, Consumo masivo, Inmobiliaria, Energía, Educación, Medios…" }),
    employment_type: e(["tiempo_completo", "contrato", "medio_tiempo", "practicas"]),
    english_level: e(["no_requerido", "basico", "intermedio", "avanzado", "nativo"]),
    years_required: n({ type: "number" }),
    posted_salary_min: n({ type: "number" }),
    posted_salary_max: n({ type: "number" }),
    posted_salary_currency: e(["MXN", "USD", "COP", "BRL", "CLP", "PEN", "ARS", "EUR"]),
    posted_salary_period: e(["mensual", "anual", "por_hora"]),
    salary_is_gross: n({ type: "boolean", description: "true si dice bruto/gross, false si dice neto/net/take-home, null si no lo dice" }),
    bonus_equity_note: n({ type: "string", description: "Bono, comisiones, equity o acciones si los menciona (texto corto). NO los sumes al sueldo base." }),
    salary_threshold_type: { type: "string", enum: ["remote", "mexico_local", "unknown"] },
    eligibility_status: { type: "string", enum: ["eligible", "ineligible", "unknown"] },
    eligibility_reason: { type: "string", description: "Frase corta CITADA de la vacante que justifica la elegibilidad (máx. 200 caracteres), o 'La vacante no lo dice'." },
  },
} as const;

const SYSTEM = `Extraes datos estructurados de una oferta de empleo. Usa SOLO lo que dice la oferta (o conocimiento general obvio, como la industria de una empresa muy conocida o el estado de una ciudad).
Si algo no se puede saber, devuelve null. No inventes salarios ni años.
work_mode: remote si es 100% remoto; hybrid si combina; onsite si es presencial. Si no lo dice, null.
seniority: por el título y responsabilidades (Analyst sin prefijo = mid; Sr/Senior = senior; Lead/Principal = lead; Manager/Gerente = manager; Head/Director = director; VP/C-level/Chief = executive; Chief of Staff = manager salvo que diga otra cosa).
english_level: lo que pide la oferta; si está escrita en inglés para una empresa global y no dice nivel, "avanzado".
posted_salary_*: SOLO el sueldo BASE publicado (en la oferta o en el portal). Bono, comisiones y equity van a bonus_equity_note, nunca al rango.

El candidato vive en Ciudad de México.
salary_threshold_type (tipo de contratación; manda dónde está la nómina/contratación y la ubicación exigida, no solo el título "remote"):
- remote: remoto para empresa extranjera o contratación remota internacional (contractor/EOR), pago o referencia en USD, o remoto abierto a México/LATAM sin nómina mexicana.
- mexico_local: híbrido o presencial en México, contratación o nómina en México, o empleador mexicano con contratación local, aunque tenga días remotos. Un híbrido en CDMX es mexico_local aunque la empresa sea extranjera.
- unknown: no se puede determinar. No adivines.
eligibility_status (¿puede trabajar ahí alguien que vive en CDMX?):
- eligible: permite explícitamente México, LATAM, remoto global que incluye México, o es en México / híbrido o presencial en CDMX.
- ineligible: exige residencia, autorización de trabajo, ciudadanía o clearance de otro país sin patrocinio; exige presencialidad fuera de México; o cierra la contratación a países que no incluyen México. Un "remoto" que exige vivir/tener nómina en EE. UU. es ineligible.
- unknown: la vacante no lo aclara. No inventes elegibilidad.
eligibility_reason: cita textual corta de la vacante que lo justifica.`;

export async function extractFacts(o: {
  title: string;
  company: string | null;
  location: string | null;
  work_mode?: string | null;
  salary?: string | null;
  description: string | null;
  url?: string | null;
}): Promise<OfferFacts> {
  const user = [
    `PUESTO: ${o.title}`,
    `EMPRESA: ${o.company ?? "?"}`,
    `UBICACIÓN (portal): ${o.location ?? "?"}`,
    o.work_mode ? `MODALIDAD (portal): ${o.work_mode}` : "",
    o.salary ? `SUELDO (portal): ${o.salary}` : "",
    `DESCRIPCIÓN:\n${truncate(o.description ?? "(sin descripción)", 8000)}`,
  ]
    .filter(Boolean)
    .join("\n");
  return chatJson<OfferFacts>(SYSTEM, user, "offer_facts", SCHEMA);
}

/** Columnas a actualizar en la oferta. La modalidad del portal manda; la IA solo rellena si falta. */
export async function enrichFields(o: Parameters<typeof extractFacts>[0]): Promise<Record<string, unknown>> {
  const f = await extractFacts(o);
  const { work_mode, ...rest } = f;
  if (rest.country && /^(latam|latinoam[eé]rica|latin america|am[eé]rica latina)$/i.test(rest.country.trim())) rest.country = "LATAM";
  rest.city = cleanCity(rest.city);
  const out: Record<string, unknown> = { ...rest, company_clean: cleanCompany(o.company), enriched_at: new Date().toISOString() };
  if (o.work_mode) out.work_mode_source = "portal";
  else if (work_mode) Object.assign(out, { work_mode, work_mode_source: "ia" });
  // Doble filtro: salario según tipo de contratación + elegibilidad desde México.
  Object.assign(out, computeFilters({ ...o, ...rest, work_mode: o.work_mode ?? work_mode, url: o.url ?? null }, await getFx()));
  return out;
}

/**
 * Completa los datos normalizados de las ofertas que aún no los tienen (nuevas, manuales o históricas).
 * Nunca borra nada ni toca puntajes ni estados. Si falla una oferta, sigue con las demás.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function enrichMissing(db: any, userId: string, limit = 100, log = console.log): Promise<{ done: number; failed: number }> {
  const cols = "id,title,company,location,work_mode,salary,description,url";
  // Sin datos, o activas que aún no tienen el doble filtro (migración 0009). Si la columna no existe, solo las sin datos.
  let { data, error } = await db
    .from("offers")
    .select(cols)
    .eq("user_id", userId)
    .or("enriched_at.is.null,and(filters_at.is.null,status.in.(nueva,por_aplicar,aplicada,entrevista))")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error && /filters_at/.test(error.message)) {
    ({ data, error } = await db.from("offers").select(cols).eq("user_id", userId).is("enriched_at", null).order("created_at", { ascending: false }).limit(limit));
  }
  if (error) {
    log(`  (enriquecimiento omitido: ${error.message})`);
    return { done: 0, failed: 0 };
  }
  let done = 0;
  let failed = 0;
  for (const o of data ?? []) {
    try {
      const fields = await enrichFields(o);
      const r = await writeTolerant(fields, (row) => db.from("offers").update(row).eq("id", o.id));
      if (r.error) throw new Error(r.error.message);
      done++;
      log(`  datos ✓ ${o.title} — ${fields.city ?? fields.country ?? "?"} · ${fields.seniority ?? "?"} · ${fields.salary_threshold_type ?? "?"} · ${fields.eligibility_status ?? "?"} → ${fields.decision ?? "?"}`);
    } catch (e) {
      failed++;
      log(`  datos ✗ ${o.title}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { done, failed };
}
