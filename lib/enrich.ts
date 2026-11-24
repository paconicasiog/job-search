import { chatJson } from "./openai";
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
}

const n = (t: unknown) => ({ anyOf: [t, { type: "null" }] });
const e = (vals: string[]) => n({ type: "string", enum: vals });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "country", "state", "city", "work_mode", "seniority", "industry", "employment_type", "english_level",
    "years_required", "posted_salary_min", "posted_salary_max", "posted_salary_currency", "posted_salary_period",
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
  },
} as const;

const SYSTEM = `Extraes datos estructurados de una oferta de empleo. Usa SOLO lo que dice la oferta (o conocimiento general obvio, como la industria de una empresa muy conocida o el estado de una ciudad).
Si algo no se puede saber, devuelve null. No inventes salarios ni años.
work_mode: remote si es 100% remoto; hybrid si combina; onsite si es presencial. Si no lo dice, null.
seniority: por el título y responsabilidades (Analyst sin prefijo = mid; Sr/Senior = senior; Lead/Principal = lead; Manager/Gerente = manager; Head/Director = director; VP/C-level/Chief = executive; Chief of Staff = manager salvo que diga otra cosa).
english_level: lo que pide la oferta; si está escrita en inglés para una empresa global y no dice nivel, "avanzado".`;

export async function extractFacts(o: {
  title: string;
  company: string | null;
  location: string | null;
  work_mode?: string | null;
  salary?: string | null;
  description: string | null;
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
  return out;
}

/**
 * Completa los datos normalizados de las ofertas que aún no los tienen (nuevas, manuales o históricas).
 * Nunca borra nada ni toca puntajes ni estados. Si falla una oferta, sigue con las demás.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function enrichMissing(db: any, userId: string, limit = 100, log = console.log): Promise<{ done: number; failed: number }> {
  const { data, error } = await db
    .from("offers")
    .select("id,title,company,location,work_mode,salary,description")
    .eq("user_id", userId)
    .is("enriched_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    log(`  (enriquecimiento omitido: ${error.message})`);
    return { done: 0, failed: 0 };
  }
  let done = 0;
  let failed = 0;
  for (const o of data ?? []) {
    try {
      const fields = await enrichFields(o);
      const r = await db.from("offers").update(fields).eq("id", o.id);
      if (r.error) throw new Error(r.error.message);
      done++;
      log(`  datos ✓ ${o.title} — ${fields.city ?? fields.country ?? "?"} · ${fields.seniority ?? "?"} · ${fields.industry ?? "?"}`);
    } catch (e) {
      failed++;
      log(`  datos ✗ ${o.title}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { done, failed };
}
