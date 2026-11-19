"use client";

import { useState } from "react";
import { deleteStep, reviewStep } from "@/app/actions";
import { ConfirmButton } from "./ConfirmButton";
import { StepForm } from "./StepForm";
import { SubmitButton } from "./SubmitButton";
import { CATEGORY_LABEL, CHANNELS, REQUEST_LABEL, RESULT_LABEL, STAGE_LABEL, type ProcessStep, type Stage } from "@/lib/types";

const RESULT_PILL = { pendiente: "", avance: "ok", rechazo: "bad", sin_respuesta: "warn" } as const;
const VERDICT_PILL = { fuerte: "ok", aceptable: "warn", "débil": "bad" } as const;
const CHANNEL_LABEL = Object.fromEntries(CHANNELS) as Record<string, string>;

function StepCard({ offerId, s }: { offerId: string; s: ProcessStep }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="card">
        <StepForm offerId={offerId} step={s} onDone={() => setEditing(false)} />
        <button type="button" className="link small" onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    );
  }
  const f = s.ai_feedback;
  return (
    <div className="card step">
      <div className="row spread">
        <b>{STAGE_LABEL[s.stage]}</b>
        <span className="small muted">{s.happened_on ?? ""}</span>
      </div>
      <div className="row small" style={{ marginTop: 4 }}>
        <span className={`pill ${RESULT_PILL[s.result]}`}>{RESULT_LABEL[s.result]}</span>
        {s.self_rating && <span className="pill">te sentiste {s.self_rating}/5</span>}
        {s.channel && <span className="pill">{CHANNEL_LABEL[s.channel] ?? s.channel}</span>}
        {s.with_whom && <span className="muted">con {s.with_whom}</span>}
      </div>
      {s.requested.length > 0 && (
        <p className="small" style={{ marginTop: 6 }}>
          <span className="muted">Pidieron:</span> {s.requested.map((r) => REQUEST_LABEL[r] ?? r).join(" · ")}
        </p>
      )}
      {s.qa.length > 0 && (
        <details>
          <summary>{s.qa.length} pregunta{s.qa.length > 1 ? "s" : ""} registrada{s.qa.length > 1 ? "s" : ""}</summary>
          {s.qa.map((x, i) => (
            <div key={i} className="qablock">
              <p><b>{x.q || "(sin pregunta)"}</b></p>
              <p className="muted">{x.a || "(sin respuesta registrada)"}</p>
            </div>
          ))}
        </details>
      )}
      {s.feedback_received && <p className="small"><span className="muted">Retro:</span> {s.feedback_received}</p>}
      {s.notes && <p className="small muted">{s.notes}</p>}

      {f && (
        <div className="aifb">
          <p className="small muted" style={{ marginBottom: 4 }}>Revisión de la IA</p>
          <p>{f.overall}</p>
          {f.answers.map((a, i) => (
            <div key={i} className="qablock">
              <p className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <span className={`pill ${VERDICT_PILL[a.verdict]}`}>{a.verdict}</span>
                <b style={{ flex: 1 }}>{a.question}</b>
              </p>
              {a.category && <p className="small muted">{CATEGORY_LABEL[a.category] ?? a.category}</p>}
              <p className="small">{a.feedback}</p>
              <p className="small"><span className="muted">Mejor así:</span> {a.tip}</p>
            </div>
          ))}
          {f.likely_issues.length > 0 && (
            <>
              <p className="small muted" style={{ marginTop: 8 }}>Posibles razones de rechazo</p>
              <ul className="bullets small">{f.likely_issues.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
          {f.next_time.length > 0 && (
            <>
              <p className="small muted" style={{ marginTop: 8 }}>Para la próxima</p>
              <ul className="bullets small">{f.next_time.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
        </div>
      )}

      <div className="row" style={{ marginTop: 10 }}>
        <form action={reviewStep.bind(null, offerId, s.id)}>
          <SubmitButton pending="Revisando…">{f ? "Revisar otra vez con IA" : "Revisar mis respuestas con IA"}</SubmitButton>
        </form>
        <button type="button" onClick={() => setEditing(true)}>Editar</button>
        <form action={deleteStep.bind(null, offerId, s.id)}>
          <ConfirmButton className="danger" message="¿Borrar esta etapa?">Borrar</ConfirmButton>
        </form>
      </div>
    </div>
  );
}

export function Process({ offerId, steps }: { offerId: string; steps: ProcessStep[] }) {
  const [adding, setAdding] = useState(false);
  const next: Stage = steps.length === 0 ? "postulacion" : "entrevista_rh";
  return (
    <section>
      <h2>Proceso</h2>
      <p className="small muted">
        Registra cada etapa: qué te pidieron (video, ejemplos, pruebas…), qué te preguntaron y qué respondiste. Con eso la sección
        Análisis te dice qué estás haciendo bien o mal.
      </p>
      {steps.map((s) => (
        <StepCard key={s.id} offerId={offerId} s={s} />
      ))}
      {adding ? (
        <div className="card">
          <StepForm offerId={offerId} defaultStage={next} onDone={() => setAdding(false)} />
          <button type="button" className="link small" onClick={() => setAdding(false)}>Cancelar</button>
        </div>
      ) : (
        <button type="button" className="primary" onClick={() => setAdding(true)}>
          + Agregar etapa
        </button>
      )}
    </section>
  );
}
