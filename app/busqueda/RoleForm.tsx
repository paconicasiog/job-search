"use client";

import { useActionState } from "react";
import { saveRole, type RoleState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

type Role = { id: string; name: string; queries: string[]; title_keywords: string[] } | null;

export function RoleForm({ role }: { role: Role }) {
  const [state, action] = useActionState<RoleState, FormData>(saveRole.bind(null, role?.id ?? null), {});
  return (
    <form action={action}>
      <label htmlFor={`name-${role?.id ?? "new"}`}>Nombre del rol</label>
      <input id={`name-${role?.id ?? "new"}`} name="name" required defaultValue={role?.name ?? ""} placeholder="p. ej. Ops, Revenue Operations, Product Analyst" />

      <label htmlFor={`q-${role?.id ?? "new"}`}>Qué buscar en los portales</label>
      <textarea
        id={`q-${role?.id ?? "new"}`}
        name="queries"
        rows={2}
        defaultValue={role?.queries.join(", ") ?? ""}
        placeholder={role ? "" : "Déjalo vacío y la IA lo propone · separa con comas"}
      />

      <label htmlFor={`k-${role?.id ?? "new"}`}>Títulos que cuentan como este rol</label>
      <textarea
        id={`k-${role?.id ?? "new"}`}
        name="title_keywords"
        rows={3}
        defaultValue={role?.title_keywords.join(", ") ?? ""}
        placeholder={role ? "" : "Déjalo vacío y la IA lo propone · p. ej. operations analyst, analista de operaciones"}
      />
      <p className="small muted" style={{ margin: "4px 0 0" }}>
        Una vacante entra si su título contiene alguna de estas frases. Evita palabras sueltas muy cortas (“ops” también atrapa “devops”).
      </p>

      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="small" style={{ color: "var(--ok)" }}>{state.ok}</p>}
      <div style={{ marginTop: 10 }}>
        <SubmitButton className="primary" pending={role ? "Guardando…" : "Creando… (la IA tarda unos segundos)"}>
          {role ? "Guardar cambios" : "Agregar rol"}
        </SubmitButton>
      </div>
    </form>
  );
}
