"use client";

import { useActionState } from "react";
import { analyzePatterns, type PatternState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <p className="small muted" style={{ marginTop: 10, marginBottom: 2 }}>{title}</p>
      <ul className="bullets">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </>
  );
}

export function PatternsPanel() {
  const [state, action] = useActionState<PatternState>(analyzePatterns, {});
  const r = state.result;
  return (
    <div>
      <form action={action}>
        <SubmitButton className="primary" pending="Analizando tu historial…">
          {r ? "Analizar de nuevo" : "Analizar qué hago bien y mal"}
        </SubmitButton>
      </form>
      {state.error && <p className="error">{state.error}</p>}
      {r && (
        <div className="aifb">
          <p><b>{r.headline}</b></p>
          <p className="small"><span className="muted">Dónde te atoras:</span> {r.stage_bottleneck}</p>
          <List title="Lo que haces bien" items={r.strengths} />
          <List title="Lo que te está costando" items={r.weaknesses} />
          <List title="Tipos de pregunta a practicar" items={r.question_types_to_practice} />
          <List title="Qué hacer ahora" items={r.actions} />
          <List title="Para concluir mejor, registra también" items={r.data_gaps} />
        </div>
      )}
    </div>
  );
}
