"use client";

import { useState } from "react";
import { APP_Q_KIND, APP_Q_LABEL, APP_Q_TYPES, parseMoney, type AppQA } from "@/lib/types";

const PLACEHOLDER = {
  numero: "Número (p. ej. 65000)",
  link: "Link (p. ej. Loom, YouTube, Drive)",
  texto: "Lo que respondiste",
} as const;

/**
 * Preguntas del formulario de postulación. Se guardan como JSON en la oferta.
 * El salario que pediste se autollena con la respuesta de la pregunta “Expectativa salarial”.
 */
export function ApplyQuestions({
  initial,
  customTypes,
  salary,
}: {
  initial: AppQA[];
  customTypes: string[];
  salary: { asked: number | null; currency: string | null; period: string | null };
}) {
  const [rows, setRows] = useState<AppQA[]>(initial);
  const [asked, setAsked] = useState(salary.asked?.toString() ?? "");
  const [touched, setTouched] = useState(Boolean(salary.asked));

  const update = (i: number, patch: Partial<AppQA>) => {
    const next = rows.map((r, j) => (j === i ? { ...r, ...patch } : r));
    setRows(next);
    const r = next[i];
    // Autollenado del salario pedido
    if (r.type === "salario" && !touched) {
      const n = parseMoney(r.answer);
      setAsked(n ? String(n) : "");
    }
  };

  return (
    <div>
      {rows.map((r, i) => {
        const kind = APP_Q_KIND[r.type] ?? "texto";
        const known = r.type in APP_Q_LABEL;
        return (
          <div key={i} className="qa">
            <div className="two">
              <select
                aria-label="Tipo de pregunta"
                value={known ? r.type : "__custom"}
                onChange={(e) => {
                  const t = e.target.value === "__custom" ? "" : e.target.value;
                  update(i, { type: t, kind: APP_Q_KIND[t] ?? "texto" });
                }}
              >
                {APP_Q_TYPES.map(([k, l]) => (
                  <option key={k} value={k}>{l}</option>
                ))}
                <option value="__custom">Nuevo tipo…</option>
              </select>
              {!known ? (
                <input
                  placeholder="Nombre del tipo (p. ej. prueba de lógica)"
                  list="custom-qtypes"
                  value={r.type}
                  onChange={(e) => update(i, { type: e.target.value })}
                />
              ) : (
                <span />
              )}
            </div>
            <input
              style={{ marginTop: 6 }}
              placeholder="Pregunta tal como venía (opcional)"
              value={r.question}
              onChange={(e) => update(i, { question: e.target.value })}
            />
            {kind === "texto" ? (
              <textarea
                style={{ marginTop: 6, minHeight: 70 }}
                placeholder={PLACEHOLDER.texto}
                value={r.answer}
                onChange={(e) => update(i, { answer: e.target.value })}
              />
            ) : (
              <input
                style={{ marginTop: 6 }}
                type={kind === "link" ? "url" : "text"}
                inputMode={kind === "numero" ? "decimal" : undefined}
                placeholder={PLACEHOLDER[kind]}
                value={r.answer}
                onChange={(e) => update(i, { answer: e.target.value })}
              />
            )}
            <button type="button" className="link small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              Quitar
            </button>
          </div>
        );
      })}
      <datalist id="custom-qtypes">
        {customTypes.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <button
        type="button"
        style={{ marginTop: 6 }}
        onClick={() => setRows([...rows, { type: rows.length ? "motivacion" : "salario", question: "", answer: "", kind: rows.length ? "texto" : "numero" }])}
      >
        + Agregar pregunta
      </button>
      <input type="hidden" name="application_qa" value={JSON.stringify(rows)} />

      <label>Salario que pediste {touched ? "" : "(se llena solo con la pregunta de salario)"}</label>
      <div className="three">
        <input
          name="salary_asked"
          inputMode="decimal"
          placeholder="65000"
          value={asked}
          onChange={(e) => {
            setAsked(e.target.value);
            setTouched(e.target.value !== "");
          }}
        />
        <select name="salary_currency" defaultValue={salary.currency ?? "MXN"}>
          <option>MXN</option>
          <option>USD</option>
        </select>
        <select name="salary_period" defaultValue={salary.period ?? "mensual"}>
          <option value="mensual">mensual</option>
          <option value="anual">anual</option>
        </select>
      </div>
    </div>
  );
}
