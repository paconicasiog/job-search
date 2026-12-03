/**
 * Normalización de salario y doble filtro salarial.
 * Funciones puras (sin red ni base de datos) para poder probarlas: ver tests/salaryNorm.test.ts.
 *
 * Reglas documentadas:
 * - Todo se lleva a BRUTO MENSUAL. Anual → ÷ 12. Por hora → × HOURS_PER_MONTH (40 h × 52 semanas ÷ 12 = 173.33).
 *   Por día → × 21.67 (días hábiles al mes). Por semana → × 4.33.
 * - Bono, comisiones y equity se guardan aparte (bonus_equity_note) y NUNCA cuentan para el piso.
 * - Pisos: remote ≥ 4,000 USD brutos/mes · mexico_local ≥ 90,000 MXN brutos/mes.
 * - Estados: meets (el MÍNIMO publicado cumple), below (el máximo publicado no supera el piso),
 *   upper_only (el rango cruza el piso: solo la parte alta cumple), verify (falta dato para decidir).
 *   meets_threshold = true solo con "meets"; false con "below"; null en "upper_only" y "verify".
 * - Una ESTIMACIÓN nunca cumple el piso: sin salario publicado → verify.
 * - NETO no se presenta como bruto. No hay una regla simple y documentable de neto→bruto en México (ISR por tramos),
 *   así que un neto que llegue o supere el piso queda en verify. Solo se marca below si, aun suponiendo que el bruto
 *   fuera 1.5 × el neto (más de lo que cobra el ISR en estos rangos), seguiría sin llegar al piso.
 * - Si la vacante NO dice si es bruto o neto: en USD (u otra moneda extranjera) se asume bruto por convención de
 *   mercado (los sueldos en EE. UU./remoto internacional se publican antes de impuestos) y se anota el supuesto.
 *   En MXN no se asume: se trata como neto para decidir (verify salvo que esté claramente debajo).
 */

export type ThresholdType = "remote" | "mexico_local" | "unknown";
export type SalaryType = "published" | "estimated_ai" | "market_estimate" | "unknown";
export type Confidence = "high" | "medium" | "low";
export type Period = "hora" | "dia" | "semana" | "mes" | "año";
export type SalaryFilter = "meets" | "below" | "upper_only" | "verify";
export type Eligibility = "eligible" | "ineligible" | "unknown";
export type Decision = "ready" | "review" | "out";

export const HOURS_PER_MONTH = 173.33;
export const DAYS_PER_MONTH = 21.67;
export const WEEKS_PER_MONTH = 4.33;
/** Si el neto × este factor sigue debajo del piso, es "below" aunque sea neto. */
export const NET_TO_GROSS_MAX = 1.5;

export const FLOORS: Record<Exclude<ThresholdType, "unknown">, { amount: number; currency: "USD" | "MXN"; label: string }> = {
  remote: { amount: 4000, currency: "USD", label: "Remoto ≥ $4,000 USD brutos/mes" },
  mexico_local: { amount: 90000, currency: "MXN", label: "México ≥ $90,000 MXN brutos/mes" },
};

/** Salario tal como se publicó, ya estructurado (por el parser o por la IA). */
export interface SalaryInput {
  min: number | null;
  max: number | null;
  currency: string | null; // MXN, USD, EUR…
  period: Period | null;
  is_gross: boolean | null; // null = no lo dice
  contractor?: boolean; // tarifa de contractor (sin prestaciones)
  bonus_equity?: string | null;
  type: SalaryType;
  confidence?: Confidence | null;
  raw?: string | null;
}

/** Tipo de cambio con fecha: MXN por 1 USD (y opcionalmente otras monedas → USD). */
export interface Fx {
  usdMxn: number;
  date: string; // YYYY-MM-DD
  toUsd?: Record<string, number>; // p. ej. { EUR: 1.08 } = 1 EUR son 1.08 USD
}

export function toMonthly(amount: number, period: Period | null): number {
  switch (period) {
    case "año":
      return amount / 12;
    case "hora":
      return amount * HOURS_PER_MONTH;
    case "dia":
      return amount * DAYS_PER_MONTH;
    case "semana":
      return amount * WEEKS_PER_MONTH;
    default:
      return amount; // mes (o sin periodo: se asume mensual, ver parseSalaryText)
  }
}

const round = (n: number) => Math.round(n);

/** Convierte un monto mensual a USD y MXN con el tipo de cambio fechado. null si no hay cómo convertir. */
function convert(amount: number | null, currency: string | null, fx: Fx | null): { usd: number | null; mxn: number | null } {
  if (amount == null || !currency) return { usd: null, mxn: null };
  const c = currency.toUpperCase();
  if (c === "USD") return { usd: round(amount), mxn: fx ? round(amount * fx.usdMxn) : null };
  if (c === "MXN") return { usd: fx ? round(amount / fx.usdMxn) : null, mxn: round(amount) };
  const rate = fx?.toUsd?.[c];
  if (!fx || !rate) return { usd: null, mxn: null };
  const usd = amount * rate;
  return { usd: round(usd), mxn: round(usd * fx.usdMxn) };
}

export interface NormalizedSalary {
  salary_amount_original: string | null;
  salary_currency_original: string | null;
  salary_period_original: Period | null;
  salary_min_usd_monthly: number | null;
  salary_max_usd_monthly: number | null;
  salary_min_mxn_monthly: number | null;
  salary_max_mxn_monthly: number | null;
  salary_type: SalaryType;
  salary_confidence: Confidence | null;
  salary_is_gross: boolean | null;
  salary_note: string | null;
  bonus_equity_note: string | null;
  fx_rate_used: number | null;
  fx_date: string | null;
}

export function normalizeSalary(s: SalaryInput | null, fx: Fx | null): NormalizedSalary {
  const empty: NormalizedSalary = {
    salary_amount_original: null,
    salary_currency_original: null,
    salary_period_original: null,
    salary_min_usd_monthly: null,
    salary_max_usd_monthly: null,
    salary_min_mxn_monthly: null,
    salary_max_mxn_monthly: null,
    salary_type: "unknown",
    salary_confidence: null,
    salary_is_gross: null,
    salary_note: null,
    bonus_equity_note: s?.bonus_equity ?? null,
    fx_rate_used: null,
    fx_date: null,
  };
  if (!s || (s.min == null && s.max == null)) return { ...empty, salary_type: s?.type === "unknown" || !s ? "unknown" : s.type };
  const lo = s.min ?? s.max!;
  const hi = s.max ?? s.min!;
  const [a, b] = [Math.min(lo, hi), Math.max(lo, hi)];
  const cur = s.currency?.toUpperCase() ?? null;
  const minC = convert(toMonthly(a, s.period), cur, fx);
  const maxC = convert(toMonthly(b, s.period), cur, fx);
  const converted = minC.usd !== null && minC.mxn !== null;
  const usedFx = fx && converted ? fx : null;
  const notes: string[] = [];
  if (s.is_gross === false) notes.push("La vacante publica NETO, no bruto");
  if (s.is_gross === null) notes.push("La vacante no dice si es bruto o neto");
  if (s.contractor) notes.push("Tarifa de contractor (sin prestaciones)");
  if (!s.period) notes.push("Sin periodo: se asumió mensual");
  if (!cur) notes.push("No dice la moneda");
  else if (!converted) notes.push(`Sin tipo de cambio para convertir ${cur}`);
  return {
    salary_amount_original: s.min != null && s.max != null && s.min !== s.max ? `${a}-${b}` : String(a),
    salary_currency_original: cur,
    salary_period_original: s.period,
    salary_min_usd_monthly: minC.usd,
    salary_max_usd_monthly: maxC.usd,
    salary_min_mxn_monthly: minC.mxn,
    salary_max_mxn_monthly: maxC.mxn,
    salary_type: s.type,
    salary_confidence: s.confidence ?? (s.type === "published" ? "high" : null),
    salary_is_gross: s.is_gross,
    salary_note: notes.length ? notes.join(". ") : null,
    bonus_equity_note: s.bonus_equity ?? null,
    fx_rate_used: usedFx ? usedFx.usdMxn : null,
    fx_date: usedFx ? usedFx.date : null,
  };
}

export interface ThresholdResult {
  salary_filter: SalaryFilter;
  meets_threshold: boolean | null;
  reason: string;
}

const fmt = (n: number, c: string) => `$${Math.round(n).toLocaleString("en-US")} ${c}`;

/** Aplica el piso que corresponde según el tipo de contratación. */
export function evaluateThreshold(n: NormalizedSalary, type: ThresholdType | null): ThresholdResult {
  const verify = (reason: string): ThresholdResult => ({ salary_filter: "verify", meets_threshold: null, reason });
  if (!type || type === "unknown") return verify("No se sabe si es remoto internacional o contratación en México");
  if (n.salary_type !== "published") return verify("Sin salario publicado (una estimación no cuenta para el piso)");
  const floor = FLOORS[type];
  const min = floor.currency === "USD" ? n.salary_min_usd_monthly : n.salary_min_mxn_monthly;
  const max = floor.currency === "USD" ? n.salary_max_usd_monthly : n.salary_max_mxn_monthly;
  if (min == null || max == null) return verify(`No se pudo convertir el salario a ${floor.currency}`);

  const foreign = n.salary_currency_original !== null && n.salary_currency_original !== "MXN";
  // Bruto confirmado, o bruto por convención (moneda extranjera sin aclarar). En MXN sin aclarar no se asume.
  const gross = n.salary_is_gross === true || (n.salary_is_gross === null && foreign);
  const range = `${min === max ? fmt(min, floor.currency) : `${fmt(min, floor.currency)}–${fmt(max, floor.currency)}`}/mes`;

  if (!gross) {
    const kind = n.salary_is_gross === false ? "neto" : "sin aclarar bruto/neto";
    if (max * NET_TO_GROSS_MAX < floor.amount)
      return { salary_filter: "below", meets_threshold: false, reason: `${range} (${kind}): aun en bruto quedaría debajo de ${fmt(floor.amount, floor.currency)}` };
    return verify(`${range} es ${kind}: hay que confirmar el bruto antes de darlo por cumplido`);
  }
  if (min >= floor.amount) return { salary_filter: "meets", meets_threshold: true, reason: `${range} cumple desde el mínimo` };
  // El máximo no SUPERA el piso → fuera (p. ej. 2,800–4,000 USD: el mínimo no llega a 4,000).
  if (max <= floor.amount) return { salary_filter: "below", meets_threshold: false, reason: `${range}: el mínimo no llega a ${fmt(floor.amount, floor.currency)}` };
  return { salary_filter: "upper_only", meets_threshold: null, reason: `${range}: solo la parte alta supera ${fmt(floor.amount, floor.currency)}` };
}

/** Decisión combinada salario + elegibilidad. */
export function decide(salary: SalaryFilter, eligibility: Eligibility | null): { decision: Decision; filter_out_reason: string | null } {
  const badSalary = salary === "below";
  const badElig = eligibility === "ineligible";
  if (badSalary || badElig)
    return { decision: "out", filter_out_reason: badSalary && badElig ? "salario y elegibilidad" : badSalary ? "salario" : "elegibilidad" };
  if (salary === "meets" && eligibility === "eligible") return { decision: "ready", filter_out_reason: null };
  return { decision: "review", filter_out_reason: null };
}

// ------------------------------------------------------------------
// Parser determinista del texto de salario ("$90,000-$106,000 MXN brutos/mes")
// Lo usa el importador (sin IA) y sirve de respaldo a la extracción con IA.
// ------------------------------------------------------------------

const BONUS_RE = /\b(bono|bonos|bonus|bonuses|equity|stock|acciones|rsus?|comisi[oó]n(es)?|commission|ptu|esop|options)\b/i;

function parseAmount(num: string, suffix: string | undefined): number | null {
  const n = parseFloat(num.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const s = (suffix ?? "").toLowerCase();
  if (s === "k" || s === "mil") return n * 1000;
  if (s === "m" || s === "mm" || s === "millones") return n * 1_000_000;
  return n;
}

/**
 * Lee un salario en texto libre. Devuelve null si no hay montos.
 * defaultCurrency: la moneda a suponer si el texto solo dice "$" (p. ej. MXN si la vacante es en México).
 */
export function parseSalaryText(text: string | null | undefined, defaultCurrency: string | null = null): SalaryInput | null {
  if (!text || !text.trim()) return null;
  const t = text.toLowerCase();
  // Bono / equity: se separa y no entra al rango base.
  const cut = t.search(/\+|\bplus\b|\bm[aá]s\b/);
  const bonusIdx = t.search(BONUS_RE);
  const baseEnd = [cut, bonusIdx].filter((i) => i > 0).reduce((a, b) => Math.min(a, b), t.length);
  const base = t.slice(0, baseEnd);
  const bonus = baseEnd < t.length && BONUS_RE.test(t) ? text.slice(baseEnd).replace(/^[\s+,;-]+/, "").trim() || "Incluye bono/equity" : null;

  const nums = [...base.matchAll(/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|mil|mm|m|millones)?\b/g)]
    .map((m) => parseAmount(m[1], m[2]))
    .filter((n): n is number => n !== null && n > 0);
  if (!nums.length) return null;
  const [min, max] = nums.length >= 2 ? [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])] : [nums[0], nums[0]];

  let currency: string | null = null;
  if (/\b(usd|us\$|dólares|dolares|dollars?)\b|us\$/.test(t)) currency = "USD";
  else if (/\b(mxn|pesos|mx\$)\b|mx\$/.test(t)) currency = "MXN";
  else if (/\b(eur|euros?)\b|€/.test(t)) currency = "EUR";
  else currency = defaultCurrency;

  let period: Period | null = null;
  if (/\/\s*h\b|\bhr\b|hora|hour|hourly|per hour/.test(t)) period = "hora";
  else if (/\/\s*d[ií]a\b|\bdiari|per day|daily/.test(t)) period = "dia";
  else if (/semana|week/.test(t)) period = "semana";
  else if (/\/\s*a[ñn]o|anual|annual|year|yearly|\/\s*yr|\bpa\b|per annum/.test(t)) period = "año";
  else if (/\/\s*mes|mensual|month|monthly|\/\s*mo\b/.test(t)) period = "mes";
  else {
    // Sin periodo: montos grandes son anuales (USD ≥ 20k, MXN ≥ 600k); si no, mensual.
    const big = currency === "MXN" ? 600_000 : 20_000;
    period = max >= big ? "año" : "mes";
  }

  let is_gross: boolean | null = null;
  if (/\bnet[oa]s?\b|\bnet\b|take[- ]home|libres?\b|despu[eé]s de impuestos/.test(t)) is_gross = false;
  else if (/brut[oa]s?|gross|antes de impuestos|before tax/.test(t)) is_gross = true;
  const contractor = /contractor|freelance|honorarios|1099|b2b rate/.test(t);

  return { min, max, currency, period, is_gross, contractor, bonus_equity: bonus, type: "published", confidence: "high", raw: text };
}

/** Familia del rol para filtrar (Chief of Staff, Ops/Strategy, Data, Finanzas/FP&A). */
export function categoryFor(role: string | null, title: string): string {
  const t = `${role ?? ""} ${title}`.toLowerCase();
  if (/chief of staff|jefe de gabinete/.test(t)) return "Chief of Staff";
  if (/fp&a|fp and a|finanz|financ/.test(t)) return "Finanzas/FP&A";
  if (/\bops\b|operaci|operations|strategy|estrateg|revops|bizops|business operations/.test(t)) return "Ops/Strategy";
  if (/data|datos|\bbi\b|analytics|anal[ií]tica|business intelligence|analyst|analista/.test(t)) return "Data";
  return "Otro";
}
