import { deleteRole, toggleRole } from "../actions";
import { RoleForm } from "./RoleForm";
import { Shell } from "@/components/Shell";
import { ConfirmButton } from "@/components/ConfirmButton";
import { SubmitButton } from "@/components/SubmitButton";
import { config } from "@/lib/config";
import { matchRole } from "@/lib/filters";
import { applyRoles, listRoles } from "@/lib/roles";
import { requireUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Búsqueda · Mi búsqueda" };
export const maxDuration = 60;

export default async function Busqueda() {
  const { db } = await requireUser();
  const [roles, { data: offers }] = await Promise.all([listRoles(db), db.from("offers").select("title").limit(3000)]);
  await applyRoles(db);
  const perRole = new Map<string, number>();
  for (const o of offers ?? []) {
    const r = matchRole(o.title);
    if (r) perRole.set(r, (perRole.get(r) ?? 0) + 1);
  }

  return (
    <Shell>
      <h1>Qué buscar</h1>
      <p className="muted">
        La búsqueda diaria busca cada rol activo en LinkedIn, Workable y los demás portales, y solo guarda vacantes cuyo título coincide con alguno.
        Los cambios aplican desde la siguiente búsqueda.
      </p>

      {roles === null ? (
        <>
          <p className="banner">Para editar roles desde aquí, corre la migración 0008_roles_salary.sql en Supabase. Mientras, se usan estos:</p>
          {config.roles.map((r) => (
            <div key={r.name} className="card">
              <b>{r.name}</b>
              <div className="small muted">{r.queries.join(" · ")}</div>
            </div>
          ))}
        </>
      ) : (
        <>
          {roles.map((r) => (
            <div key={r.id} className="card" style={{ opacity: r.enabled ? 1 : 0.6 }}>
              <div className="row spread" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <div style={{ minWidth: 0 }}>
                  <b>{r.name}</b> {!r.enabled && <span className="pill">pausado</span>}
                  <div className="small muted">
                    Busca: {r.queries.join(" · ") || "—"} · {perRole.get(r.name) ?? 0} vacantes guardadas
                  </div>
                </div>
                <form action={toggleRole.bind(null, r.id, !r.enabled)}>
                  <SubmitButton pending="…">{r.enabled ? "Pausar" : "Activar"}</SubmitButton>
                </form>
              </div>
              <details style={{ marginTop: 6 }}>
                <summary className="small">Editar</summary>
                <RoleForm role={r} />
                <form action={deleteRole.bind(null, r.id)} style={{ marginTop: 8 }}>
                  <ConfirmButton className="danger" message={`¿Borrar el rol “${r.name}”? Las vacantes ya guardadas no se borran.`}>
                    Borrar rol
                  </ConfirmButton>
                </form>
              </details>
            </div>
          ))}

          <h2>Agregar un rol</h2>
          <p className="small muted">Escribe solo el nombre (p. ej. “Ops”) y la IA propone qué buscar; luego puedes ajustarlo.</p>
          <div className="card">
            <RoleForm role={null} />
          </div>
        </>
      )}
    </Shell>
  );
}
