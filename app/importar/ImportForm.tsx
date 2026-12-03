"use client";

import { useActionState } from "react";
import { importOffers, type ImportState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export function ImportForm() {
  const [state, action] = useActionState<ImportState, FormData>(importOffers, {});
  const r = state.report;
  return (
    <>
      <form action={action}>
        <label htmlFor="file">Archivo JSON (p. ej. job-search-seed.json)</label>
        <input id="file" name="file" type="file" accept="application/json,.json" />
        <label htmlFor="json">…o pega el JSON</label>
        <textarea id="json" name="json" placeholder='[{"title": "...", "company": "...", "url": "https://...", "source": "manual", ...}]' />
        <label htmlFor="origin">Quién lo encontró</label>
        <select id="origin" name="origin" defaultValue="muse">
          <option value="muse">Muse</option>
          <option value="importacion">Otra importación</option>
        </select>
        <label className="row" style={{ gap: 6, alignItems: "center" }}>
          <input type="checkbox" name="dry_run" defaultChecked style={{ width: "auto" }} /> Solo simular (no guarda nada)
        </label>
        <SubmitButton className="primary" pending="Importando…">Importar</SubmitButton>
      </form>
      {state.error && <p className="banner">{state.error}</p>}
      {r && (
        <div className="card" style={{ marginTop: 12 }}>
          <strong>{r.dryRun ? "Simulación (no se guardó nada)" : "Importación terminada"}</strong>
          <p className="small">
            Llegaron {r.received} · nuevas {r.inserted} · duplicadas {r.duplicates} · posibles duplicados {r.possibleDuplicates} · inválidas {r.invalid}
          </p>
          <table className="small" style={{ width: "100%" }}>
            <tbody>
              {r.rows.map((row) => (
                <tr key={`${row.index}-${row.result}`}>
                  <td>#{row.index}</td>
                  <td>{row.result}</td>
                  <td>{row.title}</td>
                  <td className="muted">{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
