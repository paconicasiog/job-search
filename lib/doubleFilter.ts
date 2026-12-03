import { guessEligibility, guessThresholdType } from "./eligibility";
import { matchRole } from "./filters";
import {
  categoryFor,
  decide,
  evaluateThreshold,
  normalizeSalary,
  parseSalaryText,
  type Eligibility,
  type Fx,
  type Period,
  type SalaryInput,
  type ThresholdType,
} from "./salaryNorm";

/** Campos de una oferta que usa el doble filtro (los demás se ignoran). */
export interface FilterSource {
  title: string;
  location?: string | null;
  country?: string | null;
  work_mode?: string | null;
  description?: string | null;
  url?: string | null;
  salary?: string | null; // texto tal cual del portal / JSON
  posted_salary_min?: number | null; // extraído por la IA
  posted_salary_max?: number | null;
  posted_salary_currency?: string | null;
  posted_salary_period?: string | null; // mensual | anual | por_hora
  salary_is_gross?: boolean | null;
  bonus_equity_note?: string | null;
  salary_threshold_type?: string | null;
  eligibility_status?: string | null;
  eligibility_reason?: string | null;
  eligibility_source_url?: string | null;
  category?: string | null;
}

const PERIOD: Record<string, Period> = { mensual: "mes", anual: "año", por_hora: "hora", mes: "mes", "año": "año", hora: "hora" };

/** Salario publicado: el que extrajo la IA (lee también la descripción) o, si no hay, el texto del portal. */
export function salaryInputFrom(o: FilterSource, type: ThresholdType): SalaryInput | null {
  const defaultCurrency = type === "remote" ? "USD" : type === "mexico_local" ? "MXN" : null;
  const parsed = parseSalaryText(o.salary, defaultCurrency);
  if (o.posted_salary_min != null || o.posted_salary_max != null) {
    return {
      min: o.posted_salary_min ?? null,
      max: o.posted_salary_max ?? null,
      currency: o.posted_salary_currency ?? parsed?.currency ?? defaultCurrency,
      period: (o.posted_salary_period && PERIOD[o.posted_salary_period]) || parsed?.period || null,
      is_gross: o.salary_is_gross ?? parsed?.is_gross ?? null,
      contractor: parsed?.contractor,
      bonus_equity: o.bonus_equity_note ?? parsed?.bonus_equity ?? null,
      type: "published",
      confidence: parsed ? "high" : "medium",
      raw: o.salary ?? null,
    };
  }
  if (parsed && o.salary_is_gross != null && parsed.is_gross == null) parsed.is_gross = o.salary_is_gross;
  return parsed;
}

const THRESHOLD = new Set(["remote", "mexico_local"]);
const ELIG = new Set(["eligible", "ineligible"]);

/**
 * Columnas del doble filtro para una oferta. Puro: recibe el tipo de cambio ya obtenido.
 * Lo que ya venga clasificado (por la IA o por el JSON de Muse) manda; si es "unknown" o falta,
 * se intenta con las reglas deterministas de lib/eligibility.ts.
 */
export function computeFilters(o: FilterSource, fx: Fx | null): Record<string, unknown> {
  const parsedCurrency = parseSalaryText(o.salary)?.currency ?? o.posted_salary_currency ?? null;
  const type: ThresholdType = THRESHOLD.has(o.salary_threshold_type ?? "")
    ? (o.salary_threshold_type as ThresholdType)
    : guessThresholdType({ ...o, currency: parsedCurrency });

  let eligibility: Eligibility;
  let eligibilityReason: string | null;
  if (ELIG.has(o.eligibility_status ?? "")) {
    eligibility = o.eligibility_status as Eligibility;
    eligibilityReason = o.eligibility_reason ?? null;
  } else {
    const g = guessEligibility(o);
    eligibility = g.status;
    eligibilityReason = g.status === "unknown" && o.eligibility_reason ? o.eligibility_reason : g.reason;
  }

  const norm = normalizeSalary(salaryInputFrom(o, type), fx);
  const threshold = evaluateThreshold(norm, type);
  const { decision, filter_out_reason } = decide(threshold.salary_filter, eligibility);
  // Sin salario publicado no se pisa salary_type/confidence: puede haber una estimación de la IA guardada.
  const { salary_type, salary_confidence, ...normRest } = norm;
  return {
    ...normRest,
    ...(salary_type !== "unknown" ? { salary_type, salary_confidence } : {}),
    salary_note: [norm.salary_note, threshold.reason].filter(Boolean).join(". ") || null,
    salary_threshold_type: type,
    salary_filter: threshold.salary_filter,
    meets_threshold: threshold.meets_threshold,
    eligibility_status: eligibility,
    eligibility_reason: eligibilityReason?.slice(0, 300) ?? null,
    eligibility_source_url: o.eligibility_source_url ?? o.url ?? null,
    decision,
    filter_out_reason,
    category: o.category || categoryFor(matchRole(o.title), o.title),
    filters_at: new Date().toISOString(),
  };
}
