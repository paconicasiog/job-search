import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalUrl, isFuzzyDuplicate, keyFor, normalizeDedupeKey, titleSimilarity } from "../lib/canonical";
import { computeFilters } from "../lib/doubleFilter";
import { guessEligibility, guessThresholdType } from "../lib/eligibility";
import { PROTECTED, mergeSources, planIngest, validateRows, type ExistingOffer } from "../lib/ingest";
import type { Fx } from "../lib/salaryNorm";

const FX: Fx = { usdMxn: 18.5, date: "2026-12-01" };
const opts = { origin: "muse", foundBy: "Muse", fx: FX, now: "2026-12-03T15:00:00.000Z" };

describe("URL canónica", () => {
  it("quita utm/rastreo, la diagonal final y pone el host en minúsculas", () => {
    assert.equal(
      canonicalUrl("https://WWW.Example.com/Jobs/123/?utm_source=x&utm_medium=y&gclid=abc&ref=foo"),
      "https://example.com/Jobs/123",
    );
  });
  it("conserva parámetros que identifican la vacante, ordenados", () => {
    assert.equal(canonicalUrl("https://boards.greenhouse.io/acme/jobs?gh_jid=42&utm_campaign=z"), "https://boards.greenhouse.io/acme/jobs?gh_jid=42");
  });
  it("LinkedIn: mismo id con distinto subdominio o slug → misma URL", () => {
    const a = canonicalUrl("https://mx.linkedin.com/jobs/view/chief-of-staff-at-acme-4012345678?trk=public_jobs");
    const b = canonicalUrl("https://www.linkedin.com/jobs/view/4012345678/");
    assert.equal(a, "https://linkedin.com/jobs/view/4012345678");
    assert.equal(a, b);
  });
  it("inválidas → null", () => {
    assert.equal(canonicalUrl("no es url"), null);
    assert.equal(canonicalUrl("ftp://x.com/a"), null);
    assert.equal(canonicalUrl(""), null);
  });
});

describe("dedupe_key", () => {
  it("minúsculas, sin acentos, empresa + título", () => {
    assert.equal(keyFor({ company: "Kavák S.A.", title: "Gerente de Operación" }), "kavak-s-a__gerente-de-operacion");
  });
  it("respeta la del JSON y la normaliza igual", () => {
    assert.equal(normalizeDedupeKey("Puente__Operations Manager (Remoto)"), "puente__operations-manager-remoto");
    assert.equal(keyFor({ company: "X", title: "Y", dedupe_key: "Near__Chief of Staff" }), "near__chief-of-staff");
  });
});

describe("Duplicado difuso", () => {
  it("misma empresa + título muy parecido + misma ciudad", () => {
    assert.ok(titleSimilarity("Head of Operations - LATAM", "Head of Operations") >= 0.75);
    assert.ok(isFuzzyDuplicate(
      { company: "Acme Inc.", title: "Head of Operations (Remote)", location: "Mexico City, Mexico" },
      { company: "ACME", title: "Head of Operations", location: "Ciudad de México" },
    ));
  });
  it("otra ciudad u otro puesto → no es duplicado", () => {
    assert.ok(!isFuzzyDuplicate({ company: "Acme", title: "Head of Operations", location: "Monterrey" }, { company: "Acme", title: "Head of Operations", location: "CDMX" }));
    assert.ok(!isFuzzyDuplicate({ company: "Acme", title: "Data Analyst", location: "CDMX" }, { company: "Acme", title: "Head of Data", location: "CDMX" }));
    assert.ok(!isFuzzyDuplicate({ company: "Confidencial", title: "Chief of Staff", location: "" }, { company: "Confidencial", title: "Chief of Staff", location: "" }));
  });
});

describe("Elegibilidad (A4)", () => {
  it("remota NO elegible por exigir residencia en EE. UU.", () => {
    const g = guessEligibility({ work_mode: "remote", location: "Remote", description: "This is a remote role. Candidates must be based in the US." });
    assert.equal(g.status, "ineligible");
    assert.match(g.reason, /based in the US/);
  });
  it("remota cerrada a otro país por la ubicación", () => {
    assert.equal(guessEligibility({ work_mode: "remote", location: "Remote - US only" }).status, "ineligible");
  });
  it("híbrida en CDMX → elegible y mexico_local aunque la empresa sea extranjera", () => {
    assert.equal(guessEligibility({ work_mode: "hybrid", location: "Mexico City, Mexico" }).status, "eligible");
    assert.equal(guessThresholdType({ work_mode: "hybrid", location: "Ciudad de México" }), "mexico_local");
  });
  it("presencial fuera de México → no elegible", () => {
    assert.equal(guessEligibility({ work_mode: "onsite", location: "Austin, TX" }).status, "ineligible");
  });
  it("remoto que no dice si acepta México → unknown (no se inventa)", () => {
    assert.equal(guessEligibility({ work_mode: "remote", location: "Remote" }).status, "unknown");
    assert.equal(guessThresholdType({ work_mode: "remote", location: "Remote" }), "unknown");
  });
  it("remoto LATAM → elegible; remoto pagado en USD → remote", () => {
    assert.equal(guessEligibility({ work_mode: "remote", location: "LATAM" }).status, "eligible");
    assert.equal(guessThresholdType({ work_mode: "remote", location: "LATAM", currency: "USD" }), "remote");
  });
});

describe("Doble filtro completo (computeFilters)", () => {
  it("híbrida en CDMX que sí cumple los $90,000 MXN → lista para aplicar", () => {
    const f = computeFilters({ title: "Data & Analytics Manager", work_mode: "hybrid", location: "Ciudad de México", salary: "$90,000-$106,000 MXN brutos/mes" }, FX);
    assert.equal(f.salary_threshold_type, "mexico_local");
    assert.equal(f.eligibility_status, "eligible");
    assert.equal(f.salary_filter, "meets");
    assert.equal(f.decision, "ready");
    assert.equal(f.category, "Data");
  });
  it("remota bien pagada pero exige vivir en EE. UU. → fuera por elegibilidad", () => {
    const f = computeFilters({ title: "Chief of Staff", work_mode: "remote", location: "Remote", salary: "$200,000 USD/year", salary_threshold_type: "remote", description: "Must be located in the United States." }, FX);
    assert.equal(f.salary_filter, "meets");
    assert.equal(f.eligibility_status, "ineligible");
    assert.equal(f.decision, "out");
    assert.equal(f.filter_out_reason, "elegibilidad");
  });
  it("sin salario → revisar (no se descarta en silencio)", () => {
    const f = computeFilters({ title: "Head of Ops", work_mode: "hybrid", location: "CDMX" }, FX);
    assert.equal(f.salary_filter, "verify");
    assert.equal(f.decision, "review");
  });
});

// --------------------------------------------------------------------------
// Upsert / idempotencia (plan puro, sin base)
// --------------------------------------------------------------------------

function museFile(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    title: `Operations Lead ${i}`,
    company: `Empresa ${i}`,
    url: `https://hirewithnear.com/jobs/${i}?utm_source=muse`,
    location: i % 2 ? "Remote - LATAM" : "Ciudad de México",
    work_mode: i % 2 ? "remote" : "hybrid",
    salary: i % 2 ? "$4,500-$5,500 USD/mes" : "$95,000 MXN brutos/mes",
    source: "manual",
    dedupe_key: `Empresa ${i}__Operations Lead ${i}`,
    status: "nueva",
    category: "Ops/Strategy",
    salary_threshold_type: i % 2 ? "remote" : "mexico_local",
    meets_threshold: true,
    eligibility_status: "eligible",
    posted: "2026-12-01",
    match_note: "Encaja con Ops",
  }));
}

/** Simula la base después de insertar lo que dijo el plan. */
function applyPlan(plan: ReturnType<typeof planIngest>, db: ExistingOffer[]) {
  for (const p of plan)
    if (p.kind === "insert")
      db.push({
        id: `id-${db.length}`,
        dedupe_key: String(p.row.dedupe_key),
        url: p.row.url as string,
        canonical_url: p.row.canonical_url as string,
        company: p.row.company as string,
        title: String(p.row.title),
        location: p.row.location as string,
        description: null,
        salary: p.row.salary as string,
        sources: p.row.sources as ExistingOffer["sources"],
      });
}

describe("Ingesta idempotente (Tarea B)", () => {
  it("validación con reporte por fila", () => {
    const { valid, invalid } = validateRows([
      { title: "OK", url: "https://a.com/1" },
      { title: "", url: "https://a.com/2" },
      { title: "Mala URL", url: "a.com" },
      { title: "Modalidad", work_mode: "presencial" },
    ]);
    assert.equal(valid.length, 1);
    assert.deepEqual(invalid.map((e) => e.index), [1, 2, 3]);
    assert.match(invalid[1].errors.join(), /url/);
  });

  it("30 vacantes dos veces: la segunda crea 0", () => {
    const db: ExistingOffer[] = [];
    const { valid } = validateRows(museFile(30));
    const first = planIngest(valid, db, opts);
    assert.equal(first.filter((p) => p.kind === "insert").length, 30);
    applyPlan(first, db);
    const second = planIngest(valid, db, opts);
    assert.equal(second.filter((p) => p.kind === "insert").length, 0);
    assert.equal(second.filter((p) => p.kind === "update").length, 30);
  });

  it("la actualización NUNCA toca lo que ya trabajaste", () => {
    const db: ExistingOffer[] = [];
    const { valid } = validateRows(museFile(3));
    applyPlan(planIngest(valid, db, opts), db);
    const again = planIngest(valid, db, { ...opts, now: "2026-12-04T15:00:00.000Z" });
    for (const p of again) {
      assert.equal(p.kind, "update");
      if (p.kind !== "update") continue;
      for (const k of PROTECTED) assert.ok(!(k in p.patch), `no debe tocar ${k}`);
      assert.equal(p.patch.last_seen_at, "2026-12-04T15:00:00.000Z");
      assert.ok(!("sources" in p.patch), "misma URL: no crece la lista de fuentes");
    }
  });

  it("misma vacante con otra URL de tracking → duplicada por URL canónica", () => {
    const db: ExistingOffer[] = [
      { id: "x", dedupe_key: "otra__cosa", url: "https://hirewithnear.com/jobs/7", canonical_url: null, company: "Otra", title: "Cosa", location: null, description: null, salary: null, sources: [] },
    ];
    const { valid } = validateRows([{ title: "Ops Lead", company: "Near", url: "https://www.hirewithnear.com/jobs/7/?utm_source=muse" }]);
    const [p] = planIngest(valid, db, opts);
    assert.equal(p.kind, "update");
    if (p.kind === "update") assert.equal(p.via, "url");
  });

  it("misma empresa + título parecido desde otro portal → se crea marcada como posible duplicado", () => {
    const db: ExistingOffer[] = [
      { id: "li", dedupe_key: "acme__head-of-operations", url: "https://linkedin.com/jobs/view/1234567", canonical_url: null, company: "Acme", title: "Head of Operations", location: "Ciudad de México", description: null, salary: null, sources: [{ source: "linkedin", seen_at: "2026-11-30" }] },
    ];
    const { valid } = validateRows([{ title: "Head of Operations - Mexico", company: "ACME Inc.", url: "https://jobs.lever.co/acme/1", location: "CDMX" }]);
    const [p] = planIngest(valid, db, opts);
    assert.equal(p.kind, "insert");
    if (p.kind === "insert") assert.equal(p.possibleDuplicateOf, "li");
  });

  it("repetida dentro del mismo archivo → una sola", () => {
    const one = museFile(1)[0];
    const { valid } = validateRows([one, { ...one, url: `${one.url}&utm_medium=x` }]);
    const plan = planIngest(valid, [], opts);
    assert.deepEqual(plan.map((p) => p.kind), ["insert", "same_file"]);
  });

  it("si el JSON dice meets_threshold=true pero el salario es neto, manda el cálculo", () => {
    const { valid } = validateRows([{ title: "Gerente", company: "Z", salary: "$130,000-$180,000 MXN NETOS/mes", work_mode: "hybrid", location: "CDMX", salary_threshold_type: "mexico_local", meets_threshold: true }]);
    const [p] = planIngest(valid, [], opts);
    assert.equal(p.kind, "insert");
    if (p.kind === "insert") {
      assert.equal(p.row.meets_threshold, null);
      assert.equal(p.row.salary_filter, "verify");
      assert.match(p.note ?? "", /se usa el cálculo/);
    }
  });

  it("mergeSources no repite la misma URL", () => {
    const prev = [{ source: "manual", url: "https://a.com/1", seen_at: "x" }];
    assert.equal(mergeSources(prev, { source: "manual", url: "https://a.com/1/?utm_source=z", seen_at: "y" }), null);
    assert.equal(mergeSources(prev, { source: "linkedin", url: "https://linkedin.com/jobs/view/9999999", seen_at: "y" })?.length, 2);
  });
});
