import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HOURS_PER_MONTH,
  categoryFor,
  decide,
  evaluateThreshold,
  normalizeSalary,
  parseSalaryText,
  toMonthly,
  type Fx,
  type ThresholdType,
} from "../lib/salaryNorm";

const FX: Fx = { usdMxn: 18.5, date: "2026-12-01", toUsd: { EUR: 1.08 } };

/** Texto → normalizado → piso. */
function run(text: string, type: ThresholdType, defaultCurrency: string | null = null) {
  const parsed = parseSalaryText(text, defaultCurrency);
  const n = normalizeSalary(parsed, FX);
  return { parsed, n, t: evaluateThreshold(n, type) };
}

describe("Ejemplos obligatorios del doble filtro (A3)", () => {
  it("DENTRO remote: $190,000-$230,000 USD/año = $15,833-$19,167 USD/mes", () => {
    const { n, t } = run("$190,000-$230,000 USD/año", "remote");
    assert.equal(n.salary_min_usd_monthly, 15833);
    assert.equal(n.salary_max_usd_monthly, 19167);
    assert.equal(n.salary_period_original, "año");
    assert.equal(t.salary_filter, "meets");
    assert.equal(t.meets_threshold, true);
  });

  it("FUERA remote: Operations Manager en Puente, $2,800-$4,000 USD/mes", () => {
    const { n, t } = run("$2,800-$4,000 USD/mes", "remote");
    assert.equal(n.salary_min_usd_monthly, 2800);
    assert.equal(n.salary_max_usd_monthly, 4000);
    assert.equal(t.salary_filter, "below");
    assert.equal(t.meets_threshold, false);
  });

  it("DENTRO mexico_local: Data & Analytics Manager híbrido CDMX, $90,000-$106,000 MXN brutos/mes", () => {
    const { n, t } = run("$90,000-$106,000 MXN brutos/mes", "mexico_local");
    assert.equal(n.salary_min_mxn_monthly, 90000);
    assert.equal(n.salary_is_gross, true);
    assert.equal(t.salary_filter, "meets");
    assert.equal(t.meets_threshold, true);
  });

  it("FUERA mexico_local: $30,000 MXN/mes híbrido CDMX", () => {
    const { t } = run("$30,000 MXN/mes", "mexico_local");
    assert.equal(t.salary_filter, "below");
    assert.equal(t.meets_threshold, false);
  });

  it("POR VERIFICAR mexico_local: $130,000-$180,000 MXN NETOS/mes", () => {
    const { n, t } = run("$130,000-$180,000 MXN NETOS/mes", "mexico_local");
    assert.equal(n.salary_is_gross, false);
    assert.match(n.salary_note ?? "", /NETO/);
    assert.equal(t.salary_filter, "verify");
    assert.equal(t.meets_threshold, null);
  });
});

describe("Normalización (A2 / A7)", () => {
  it("anual en USD → ÷ 12", () => {
    const { n } = run("USD 120k per year", "remote");
    assert.equal(n.salary_min_usd_monthly, 10000);
    assert.equal(n.salary_min_mxn_monthly, 185000);
    assert.equal(n.fx_rate_used, 18.5);
    assert.equal(n.fx_date, "2026-12-01");
  });

  it("mensual en USD", () => {
    const { n, t } = run("$5,000 - $6,000 USD monthly", "remote");
    assert.deepEqual([n.salary_min_usd_monthly, n.salary_max_usd_monthly], [5000, 6000]);
    assert.equal(t.salary_filter, "meets");
  });

  it("mensual en MXN bruto", () => {
    const { n } = run("95,000 MXN brutos mensuales", "mexico_local");
    assert.equal(n.salary_min_mxn_monthly, 95000);
    assert.equal(n.salary_min_usd_monthly, Math.round(95000 / 18.5));
    assert.equal(n.salary_is_gross, true);
  });

  it("mensual en MXN neto → no se presenta como bruto", () => {
    const { n, t } = run("$100,000 MXN netos al mes", "mexico_local");
    assert.equal(n.salary_is_gross, false);
    assert.equal(t.salary_filter, "verify");
  });

  it("por hora → × 173.33 horas/mes", () => {
    assert.equal(HOURS_PER_MONTH, 173.33);
    const { n, t } = run("$30/hour USD (contractor)", "remote");
    assert.equal(n.salary_min_usd_monthly, Math.round(30 * 173.33));
    assert.match(n.salary_note ?? "", /contractor/);
    assert.equal(t.salary_filter, "meets"); // 5,200 USD ≥ 4,000 (USD sin aclarar = bruto por convención)
  });

  it("toMonthly", () => {
    assert.equal(toMonthly(120000, "año"), 10000);
    assert.equal(toMonthly(1000, "mes"), 1000);
  });

  it("rango que cruza el piso remoto → solo parte alta", () => {
    const { t } = run("$3,000-$5,000 USD/mes", "remote");
    assert.equal(t.salary_filter, "upper_only");
    assert.equal(t.meets_threshold, null);
  });

  it("rango que cruza el piso México → solo parte alta", () => {
    const { t } = run("$80,000-$110,000 MXN brutos/mes", "mexico_local");
    assert.equal(t.salary_filter, "upper_only");
    assert.equal(t.meets_threshold, null);
  });

  it("sin salario → por verificar", () => {
    assert.equal(parseSalaryText(""), null);
    assert.equal(parseSalaryText("A convenir"), null);
    const n = normalizeSalary(null, FX);
    assert.equal(n.salary_type, "unknown");
    assert.equal(evaluateThreshold(n, "remote").salary_filter, "verify");
  });

  it("bono y equity se guardan aparte y no cuentan para el piso", () => {
    const { parsed, n, t } = run("$3,500 USD/mes + bono anual de $20,000 + equity", "remote");
    assert.equal(parsed?.max, 3500);
    assert.match(n.bonus_equity_note ?? "", /bono/i);
    assert.equal(t.salary_filter, "below");
  });

  it("una estimación de la IA nunca cumple el piso", () => {
    const n = normalizeSalary({ min: 8000, max: 9000, currency: "USD", period: "mes", is_gross: true, type: "estimated_ai" }, FX);
    assert.equal(evaluateThreshold(n, "remote").salary_filter, "verify");
  });

  it("tipo de contratación desconocido → por verificar aunque el sueldo sea alto", () => {
    const { t } = run("$10,000 USD/mes", "unknown");
    assert.equal(t.salary_filter, "verify");
  });

  it("MXN sin aclarar bruto/neto que supera el piso → por verificar", () => {
    const { t } = run("$120,000 MXN mensuales", "mexico_local");
    assert.equal(t.salary_filter, "verify");
  });

  it("sin tipo de cambio no se inventa la conversión", () => {
    const n = normalizeSalary(parseSalaryText("$5,000 USD/mes"), null);
    assert.equal(n.salary_min_usd_monthly, 5000);
    assert.equal(n.salary_min_mxn_monthly, null);
    assert.equal(n.fx_rate_used, null);
    assert.equal(evaluateThreshold(n, "mexico_local").salary_filter, "verify");
  });

  it("solo '$' en una vacante de México se lee como MXN", () => {
    const p = parseSalaryText("$95,000 brutos mensuales", "MXN");
    assert.equal(p?.currency, "MXN");
  });
});

describe("Decisión combinada (A5)", () => {
  it("lista para aplicar solo con salario cumplido Y elegible", () => {
    assert.deepEqual(decide("meets", "eligible"), { decision: "ready", filter_out_reason: null });
    assert.equal(decide("meets", "unknown").decision, "review");
    assert.equal(decide("upper_only", "eligible").decision, "review");
    assert.equal(decide("verify", "eligible").decision, "review");
  });
  it("fuera con motivo", () => {
    assert.deepEqual(decide("below", "eligible"), { decision: "out", filter_out_reason: "salario" });
    assert.deepEqual(decide("meets", "ineligible"), { decision: "out", filter_out_reason: "elegibilidad" });
    assert.deepEqual(decide("below", "ineligible"), { decision: "out", filter_out_reason: "salario y elegibilidad" });
  });
});

describe("Categoría", () => {
  it("familias de rol", () => {
    assert.equal(categoryFor("Chief of Staff", "Chief of Staff to CEO"), "Chief of Staff");
    assert.equal(categoryFor("Head of Ops", "Head of Operations"), "Ops/Strategy");
    assert.equal(categoryFor("BI", "BI Manager"), "Data");
    assert.equal(categoryFor(null, "FP&A Manager"), "Finanzas/FP&A");
  });
});
