import Link from "next/link";

/** Inicio de hoy en Ciudad de México (UTC-6, sin horario de verano), en ISO. */
function startOfTodayMx(): string {
  const mx = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);
  return new Date(`${mx}T06:00:00Z`).toISOString();
}

type Row = { decision: string | null; salary_filter: string | null; eligibility_status: string | null; filter_out_reason: string | null };

/**
 * Resumen del día (en la app, sin correos): nuevas listas para aplicar, nuevas por verificar
 * (salario o elegibilidad), duplicadas y fuera por filtro. Si aún no está la migración 0009, no muestra nada.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function DailySummary({ db }: { db: any }) {
  const since = startOfTodayMx();
  const [offers, runs] = await Promise.all([
    db.from("offers").select("decision,salary_filter,eligibility_status,filter_out_reason").gte("created_at", since).limit(1000),
    db.from("ingest_runs").select("duplicates,possible_duplicates,invalid").gte("created_at", since).eq("dry_run", false),
  ]);
  if (offers.error || runs.error) return null;
  const rows = (offers.data ?? []) as Row[];
  const ready = rows.filter((r) => r.decision === "ready").length;
  const review = rows.filter((r) => r.decision === "review" || !r.decision);
  const salaryPending = review.filter((r) => r.salary_filter !== "meets").length;
  const eligPending = review.filter((r) => r.eligibility_status !== "eligible").length;
  const out = rows.filter((r) => r.decision === "out");
  const outBy = (why: string) => out.filter((r) => r.filter_out_reason === why).length;
  const sum = (k: "duplicates" | "possible_duplicates" | "invalid") =>
    ((runs.data ?? []) as Record<string, number>[]).reduce((a, r) => a + (r[k] ?? 0), 0);
  if (!rows.length && !sum("duplicates")) return <p className="muted small">Hoy aún no llegan vacantes nuevas.</p>;
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <strong>Hoy</strong>
      <div className="row small" style={{ marginTop: 6, gap: 12 }}>
        <Link href="/bandeja?decision=ready" className="pill ok">
          {ready} listas para aplicar
        </Link>
        <Link href="/bandeja?decision=review" className="pill warn">
          {review.length} por verificar ({salaryPending} por salario · {eligPending} por elegibilidad)
        </Link>
        <Link href="/bandeja?decision=out" className="pill bad">
          {out.length} fuera ({outBy("salario")} salario · {outBy("elegibilidad")} elegibilidad · {outBy("salario y elegibilidad")} ambos)
        </Link>
        <span className="pill">
          {sum("duplicates")} duplicadas{sum("possible_duplicates") ? ` · ${sum("possible_duplicates")} posibles duplicados` : ""}
        </span>
      </div>
    </div>
  );
}
