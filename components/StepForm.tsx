"use client";

import { useState } from "react";
import { saveStep } from "@/app/actions";
import { SubmitButton } from "./SubmitButton";
import { CHANNELS, REQUESTS, RESULTS, RESULT_LABEL, STAGES, STAGE_LABEL, type ProcessStep, type QA, type Stage } from "@/lib/types";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

export function StepForm({
  offerId,
  step,
  defaultStage = "filtro_rh",
  onDone,
}: {
  offerId: string;
  step?: ProcessStep;
  defaultStage?: Stage;
  onDone?: () => void;
}) {
  const [stage, setStage] = useState<Stage>(step?.stage ?? defaultStage);
  const [rows, setRows] = useState<QA[]>(step?.qa.length ? step.qa : [{ q: "", a: "" }]);
  const action = saveStep.bind(null, offerId, step?.id ?? null);

  return (
    <form
      action={async (fd) => {
        await action(fd);
        onDone?.();
      }}
      className="stepform"
    >
      <div className="two">
        <div>
          <label>Etapa</label>
          <select name="stage" value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
            {STAGES.filter((s) => s !== "postulacion" || step?.stage === "postulacion").map((s) => (
              <option key={s} value={s}>{STAGE_LABEL[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label>Fecha</label>
          <input type="date" name="happened_on" defaultValue={step?.happened_on ?? today()} />
        </div>
      </div>

      {stage === "postulacion" ? (
        <>
          <label>¿Cómo aplicaste?</label>
          <select name="channel" defaultValue={step?.channel ?? ""}>
            <option value="">—</option>
            {CHANNELS.map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </>
      ) : (
        <>
          <label>¿Con quién? (opcional)</label>
          <input name="with_whom" defaultValue={step?.with_whom ?? ""} placeholder="Reclutadora, hiring manager, panel de 3…" />
        </>
      )}

      <label>¿Qué te pidieron?</label>
      <div className="checks">
        {REQUESTS.map(([k, l]) => (
          <label key={k} className="check">
            <input type="checkbox" name="requested" value={k} defaultChecked={step?.requested.includes(k)} /> {l}
          </label>
        ))}
      </div>

      <label>Preguntas que te hicieron y lo que respondiste</label>
      <p className="small muted" style={{ margin: 0 }}>
        Escríbelo lo más parecido a como lo dijiste; así la IA puede decirte si el problema son las respuestas.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="qa">
          <input
            name="q"
            placeholder={`Pregunta ${i + 1} (p. ej. “Cuéntame de un proyecto donde…”)`}
            value={r.q}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))}
          />
          <textarea
            name="a"
            placeholder="Tu respuesta"
            value={r.a}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))}
          />
          {rows.length > 1 && (
            <button type="button" className="link small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              Quitar pregunta
            </button>
          )}
        </div>
      ))}
      <button type="button" onClick={() => setRows([...rows, { q: "", a: "" }])} style={{ marginTop: 6 }}>
        + Otra pregunta
      </button>

      <div className="two">
        <div>
          <label>¿Cómo sentiste que te fue?</label>
          <select name="self_rating" defaultValue={step?.self_rating ?? ""}>
            <option value="">—</option>
            <option value="5">5 · Excelente</option>
            <option value="4">4 · Bien</option>
            <option value="3">3 · Regular</option>
            <option value="2">2 · Mal</option>
            <option value="1">1 · Muy mal</option>
          </select>
        </div>
        <div>
          <label>Resultado</label>
          <select name="result" defaultValue={step?.result ?? "pendiente"}>
            {RESULTS.map((r) => (
              <option key={r} value={r}>{RESULT_LABEL[r]}</option>
            ))}
          </select>
        </div>
      </div>

      <label>Retroalimentación que te dieron (si hubo)</label>
      <textarea name="feedback_received" defaultValue={step?.feedback_received ?? ""} style={{ minHeight: 60 }} />
      <label>Notas</label>
      <textarea name="notes" defaultValue={step?.notes ?? ""} style={{ minHeight: 60 }} />

      <div style={{ marginTop: 10 }}>
        <SubmitButton className="primary">{step ? "Guardar cambios" : "Guardar etapa"}</SubmitButton>
      </div>
    </form>
  );
}
