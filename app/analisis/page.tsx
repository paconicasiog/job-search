import Link from "next/link";
import { Shell } from "@/components/Shell";
import { SOURCE_LABEL } from "@/components/ui";
import { requireUser } from "@/lib/supabase/server";
import {
  APP_Q_LABEL,
  type AppQA,
  CATEGORY_LABEL,
  CHANNELS,
  REQUEST_LABEL,
  STAGE_LABEL,
  type Offer,
  type ProcessStep,
  type RequestKey,
  type Stage,
} from "@/lib/types";
import { PatternsPanel } from "./PatternsPanel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Análisis · Mi búsqueda" };

const APPLIED = ["aplicada", "entrevista", "oferta", "rechazada"];
const INTERVIEW_STAGES: Stage[] = ["entrevista_rh", "entrevista_tecnica", "caso", "entrevista_final"];
const MIN_CASES = 5;

type Row = { label: string; n: number; good: number; extra?: string };

function pct(a: number, b: number) {
  return b ? Math.round((a / b) * 100) : 0;
}

function RateTable({ rows, goodLabel, empty }: { rows: Row[]; goodLabel: string; empty: string }) {
  const list = rows.filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  if (!list.length) return <p className="small muted">{empty}</p>;
  return (
    <table className="t">
      <thead>
        <tr>
          <th></th>
          <th className="n">Casos</th>
          <th>{goodLabel}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.label}>
            <td>
              {r.label}
              {r.extra && <div className="small muted">{r.extra}</div>}
            </td>
            <td className="n">{r.n}</td>
            <td>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <div className="bar" style={{ flex: 1 }}>
                  <i style={{ width: `${pct(r.good, r.n)}%` }} />
                </div>
                <span className="small" style={{ minWidth: 70 }}>
                  {pct(r.good, r.n)}% ({r.good})
                </span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function group<T>(items: T[], key: (x: T) => string | string[] | null, good: (x: T) => boolean): Map<string, Row> {
  const m = new Map<string, Row>();
  for (const it of items) {
    const ks = key(it);
    for (const k of Array.isArray(ks) ? ks : ks ? [ks] : []) {
      const r = m.get(k) ?? { label: k, n: 0, good: 0 };
      r.n++;
      if (good(it)) r.good++;
      m.set(k, r);
    }
  }
  return m;
}

export default async function Analisis() {
  const { db } = await requireUser();
  const [{ data: od }, stepsRes, { data: cvs }] = await Promise.all([
    db.from("offers").select("*").neq("status", "nueva").limit(2000),
    db.from("process_steps").select("*").limit(5000),
    db.from("cvs").select("id,name"),
  ]);
  const offers = (od ?? []) as Offer[];
  const steps = (stepsRes.data ?? []) as ProcessStep[];
  const cvName = new Map((cvs ?? []).map((c) => [c.id as string, c.name as string]));

  const stepsBy = new Map<string, ProcessStep[]>();
  for (const s of steps) stepsBy.set(s.offer_id, [...(stepsBy.get(s.offer_id) ?? []), s]);
  const stepsOf = (o: Offer) => stepsBy.get(o.id) ?? [];

  // Una postulación cuenta si está en un estado de postulada o tiene una etapa registrada
  const applied = offers.filter((o) => APPLIED.includes(o.status) || stepsOf(o).length > 0);
  const gotInterview = (o: Offer) =>
    ["entrevista", "oferta"].includes(o.status) || stepsOf(o).some((s) => INTERVIEW_STAGES.includes(s.stage));
  const gotAnswer = (o: Offer) =>
    gotInterview(o) || o.status === "rechazada" || stepsOf(o).some((s) => s.result === "avance" || s.result === "rechazo");
  const interviews = applied.filter(gotInterview).length;
  const answered = applied.filter(gotAnswer).length;
  const offersWon = applied.filter((o) => o.status === "oferta").length;

  // Dónde se cae: la etapa del último rechazo / silencio
  const dropRows = new Map<string, Row>();
  for (const o of applied) {
    const st = [...stepsOf(o)].sort((a, b) => (a.happened_on ?? "").localeCompare(b.happened_on ?? ""));
    const lost = [...st].reverse().find((s) => s.result === "rechazo" || s.result === "sin_respuesta");
    let label: string | null = null;
    if (lost) label = `${STAGE_LABEL[lost.stage]} · ${lost.result === "rechazo" ? "rechazo" : "sin respuesta"}`;
    else if (o.status === "rechazada") label = gotInterview(o) ? "Después de entrevistas · rechazo" : "Postulación (filtro de CV) · rechazo";
    else if (o.status === "aplicada" && !gotAnswer(o) && o.applied_at) {
      const days = (Date.now() - new Date(o.applied_at).getTime()) / 86400000;
      if (days > 21) label = "Postulación · sin respuesta (+21 días)";
    }
    if (label) {
      const r = dropRows.get(label) ?? { label, n: 0, good: 0 };
      r.n++;
      dropRows.set(label, r);
    }
  }
  const drops = [...dropRows.values()].sort((a, b) => b.n - a.n);
  const totalDrops = drops.reduce((a, r) => a + r.n, 0);

  // Etapas con resultado conocido
  const decided = steps.filter((s) => s.result !== "pendiente");
  const advanced = (s: ProcessStep) => s.result === "avance";

  const byRequest = group(decided, (s) => s.requested.map((r) => REQUEST_LABEL[r as RequestKey] ?? r), advanced);
  const noRequest = decided.filter((s) => !s.requested.length);
  const byStage = group(decided, (s) => STAGE_LABEL[s.stage], advanced);
  for (const [label, r] of byStage) {
    const rs = decided.filter((s) => STAGE_LABEL[s.stage] === label && s.self_rating);
    if (rs.length) r.extra = `te sentiste ${(rs.reduce((a, s) => a + (s.self_rating ?? 0), 0) / rs.length).toFixed(1)}/5 en promedio`;
  }

  const avgRating = (f: (s: ProcessStep) => boolean) => {
    const xs = decided.filter((s) => f(s) && s.self_rating);
    return xs.length ? (xs.reduce((a, s) => a + (s.self_rating ?? 0), 0) / xs.length).toFixed(1) : "—";
  };

  const channelLabel = Object.fromEntries(CHANNELS) as Record<string, string>;
  const byCv = group(applied, (o) => (o.applied_cv_id ? cvName.get(o.applied_cv_id) ?? "CV borrado" : "Sin indicar"), gotInterview);
  const bySource = group(applied, (o) => SOURCE_LABEL[o.source] ?? o.source, gotInterview);
  const byChannel = group(
    applied,
    (o) => {
      const c = stepsOf(o).find((s) => s.stage === "postulacion")?.channel;
      return c ? channelLabel[c] ?? c : "Sin indicar";
    },
    gotInterview,
  );
  const byScore = group(
    applied,
    (o) => (o.score == null ? "Sin puntaje" : o.score >= 75 ? "Match 75+" : o.score >= 60 ? "Match 60–74" : "Match < 60"),
    gotInterview,
  );

  // Preguntas del formulario al aplicar
  const byAppQ = group(
    applied,
    (o) => [...new Set(((o.application_qa ?? []) as AppQA[]).map((q) => APP_Q_LABEL[q.type] ?? q.type))],
    gotInterview,
  );
  const noAppQ = applied.filter((o) => !(o.application_qa ?? []).length);

  // Salario pedido (MXN mensual para comparar; USD se excluye)
  const monthlyMxn = (o: Offer) => {
    if (o.salary_asked == null || o.salary_currency === "USD") return null;
    return o.salary_period === "anual" ? o.salary_asked / 12 : o.salary_asked;
  };
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const nums = (xs: Offer[]) => xs.map(monthlyMxn).filter((x): x is number => x != null);
  const salAll = nums(applied);
  const salYes = nums(applied.filter(gotInterview));
  const salNo = nums(applied.filter((o) => !gotInterview(o) && gotAnswer(o)));
  const money = (n: number | null) => (n == null ? "—" : `$${n.toLocaleString("es-MX")}`);

  // Revisiones de la IA sobre tus respuestas
  const verdicts = { fuerte: 0, aceptable: 0, "débil": 0 };
  let qaCount = 0;
  for (const s of steps) {
    qaCount += s.qa.length;
    for (const a of s.ai_feedback?.answers ?? []) verdicts[a.verdict]++;
  }
  // Por tipo de pregunta (la IA las clasifica al revisar)
  const qRows: { label: string; advanced: boolean; weak: boolean }[] = [];
  for (const s of steps) {
    if (s.result === "pendiente") continue;
    for (const a of s.ai_feedback?.answers ?? []) {
      qRows.push({ label: CATEGORY_LABEL[a.category] ?? a.category ?? "Otra", advanced: s.result === "avance", weak: a.verdict === "débil" });
    }
  }
  const byCategory = group(qRows, (x) => x.label, (x) => x.advanced);
  for (const [label, r] of byCategory) {
    const xs = qRows.filter((x) => x.label === label);
    r.extra = `${pct(xs.filter((x) => x.weak).length, xs.length)}% de tus respuestas fueron débiles`;
  }
  const reviewed = verdicts.fuerte + verdicts.aceptable + verdicts["débil"];

  return (
    <Shell>
      <h1>Análisis</h1>
      <p className="muted small">
        Qué funciona en tu búsqueda. Mientras más etapas registres en cada oferta (lo que te pidieron, preguntas y tus
        respuestas), más claro será.
      </p>
      {stepsRes.error && (
        <p className="banner">Falta correr la migración 0004_process_steps.sql en Supabase para guardar etapas.</p>
      )}

      <div className="stat" style={{ marginTop: 12 }}>
        <div><b>{applied.length}</b>postulaciones</div>
        <div><b>{pct(answered, applied.length)}%</b>te respondieron ({answered})</div>
        <div><b>{pct(interviews, applied.length)}%</b>llegaste a entrevista ({interviews})</div>
        <div><b>{offersWon}</b>ofertas</div>
      </div>
      {applied.length < MIN_CASES && (
        <p className="small muted" style={{ marginTop: 8 }}>
          Con menos de {MIN_CASES} casos los porcentajes son pistas, no conclusiones.
        </p>
      )}

      <h2>Dónde se caen tus procesos</h2>
      {drops.length ? (
        <table className="t">
          <tbody>
            {drops.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="n">{r.n}</td>
                <td style={{ width: "35%" }}>
                  <div className="bar"><i style={{ width: `${pct(r.n, totalDrops)}%` }} /></div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted">Aún no hay rechazos ni silencios registrados.</p>
      )}
      <p className="small muted" style={{ marginTop: 6 }}>
        Si la mayoría se cae en la postulación, revisa CV y tipo de oferta. Si se caen en entrevistas, el foco son tus respuestas.
      </p>

      <h2>Preguntas al aplicar</h2>
      <p className="small muted">Porcentaje que llegó a entrevista según lo que pedía el formulario.</p>
      <RateTable
        rows={[...byAppQ.values(), { label: "Formulario sin preguntas", n: noAppQ.length, good: noAppQ.filter(gotInterview).length }]}
        goodLabel="Entrevista"
        empty="Registra las preguntas del formulario en la sección Postulación de cada oferta."
      />
      {salAll.length > 0 && (
        <div className="stat" style={{ marginTop: 8 }}>
          <div><b>{money(avg(salAll))}</b>pides en promedio (MXN/mes)</div>
          <div><b>{money(avg(salYes))}</b>cuando te entrevistaron</div>
          <div><b>{money(avg(salNo))}</b>cuando te rechazaron</div>
        </div>
      )}

      <h2>En entrevistas, según lo que te pidieron</h2>
      <RateTable
        rows={[...byRequest.values(), { label: "No pidieron nada extra", n: noRequest.length, good: noRequest.filter(advanced).length }]}
        goodLabel="Avanzaste"
        empty="Registra etapas con resultado (Avancé / Me rechazaron) para ver esto."
      />

      <h2>Por etapa</h2>
      <RateTable rows={[...byStage.values()]} goodLabel="Avanzaste" empty="Sin etapas con resultado todavía." />
      {decided.some((s) => s.self_rating) && (
        <p className="small muted" style={{ marginTop: 6 }}>
          Tu autoevaluación: {avgRating(advanced)}/5 cuando avanzaste vs {avgRating((s) => s.result === "rechazo")}/5 cuando te
          rechazaron. Si son parecidas, sientes que te va bien en entrevistas donde no te va tan bien: vale la pena revisar tus
          respuestas con la IA.
        </p>
      )}

      <h2>Tus respuestas</h2>
      {reviewed ? (
        <div className="stat">
          <div><b>{pct(verdicts.fuerte, reviewed)}%</b>fuertes</div>
          <div><b>{pct(verdicts.aceptable, reviewed)}%</b>aceptables</div>
          <div><b>{pct(verdicts["débil"], reviewed)}%</b>débiles</div>
          <div><b>{qaCount}</b>preguntas registradas</div>
        </div>
      ) : (
        <p className="small muted">
          {qaCount
            ? `Tienes ${qaCount} preguntas registradas. Abre una oferta y usa “Revisar mis respuestas con IA”.`
            : "Aún no registras preguntas. Agrégalas en la sección Proceso de cada oferta."}
        </p>
      )}

      {byCategory.size > 0 && (
        <>
          <h3 className="small muted" style={{ margin: "12px 0 6px" }}>Por tipo de pregunta</h3>
          <RateTable rows={[...byCategory.values()]} goodLabel="Avanzaste" empty="" />
        </>
      )}

      <h2>Qué te consigue entrevistas</h2>
      <p className="small muted">Porcentaje de postulaciones que llegaron a entrevista.</p>
      <h3 className="small muted" style={{ margin: "12px 0 6px" }}>Por CV enviado</h3>
      <RateTable rows={[...byCv.values()]} goodLabel="Entrevista" empty="Sin postulaciones." />
      <h3 className="small muted" style={{ margin: "12px 0 6px" }}>Por match</h3>
      <RateTable rows={[...byScore.values()]} goodLabel="Entrevista" empty="Sin postulaciones." />
      <h3 className="small muted" style={{ margin: "12px 0 6px" }}>Por cómo aplicaste</h3>
      <RateTable rows={[...byChannel.values()]} goodLabel="Entrevista" empty="Sin postulaciones." />
      <h3 className="small muted" style={{ margin: "12px 0 6px" }}>Por portal</h3>
      <RateTable rows={[...bySource.values()]} goodLabel="Entrevista" empty="Sin postulaciones." />

      <h2>Tus datos para un dashboard</h2>
      <p className="small muted">
        Todo lo que registras se guarda en tu base de datos. Descárgalo en CSV para Excel, Google Sheets, Looker Studio o Power BI.
      </p>
      <div className="row">
        <a className="btn" href="/exportar/postulaciones">Postulaciones</a>
        <a className="btn" href="/exportar/etapas">Etapas</a>
        <a className="btn" href="/exportar/preguntas">Preguntas y respuestas</a>
        <a className="btn" href="/exportar/solicitudes">Lo que te pidieron</a>
        <a className="btn" href="/exportar/preguntas-postulacion">Preguntas al aplicar</a>
        <a className="btn" href="/exportar/ml">Dataset para ML</a>
      </div>

      <h2>Diagnóstico con IA</h2>
      {steps.length || applied.some((o) => (o.application_qa ?? []).length) ? (
        <PatternsPanel />
      ) : (
        <p className="small muted">
          Cuando tengas etapas registradas, la IA buscará patrones en todo tu historial. Empieza desde{" "}
          <Link href="/seguimiento">Seguimiento</Link>.
        </p>
      )}
    </Shell>
  );
}
