import { ImportForm } from "./ImportForm";
import { Shell } from "@/components/Shell";
import { requireUser } from "@/lib/supabase/server";

export const metadata = { title: "Importar · Mi búsqueda" };
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export default async function Importar() {
  const { db } = await requireUser();
  const { data: runs } = await db
    .from("ingest_runs")
    .select("created_at,origin,file_name,received,inserted,duplicates,possible_duplicates,invalid")
    .eq("dry_run", false)
    .order("created_at", { ascending: false })
    .limit(10);
  return (
    <Shell>
      <h1>Importar vacantes</h1>
      <p className="muted">
        Sube el JSON de vacantes que encontró Muse (Near, Puente, Pavago, Lupa Hire…). No se duplican: si ya existe (mismo
        puesto y empresa, o mismo link) solo se actualiza la fecha de “vista por última vez”; nunca se toca su estado ni tus
        notas. Se aplica el doble filtro de salario y elegibilidad.
      </p>
      <ImportForm />
      {(runs?.length ?? 0) > 0 && (
        <>
          <h2>Últimas importaciones</h2>
          <table className="small" style={{ width: "100%" }}>
            <tbody>
              {runs!.map((r) => (
                <tr key={r.created_at}>
                  <td>{new Date(r.created_at).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}</td>
                  <td>{r.origin}</td>
                  <td>{r.file_name ?? ""}</td>
                  <td>
                    {r.received} llegaron · {r.inserted} nuevas · {r.duplicates} duplicadas · {r.possible_duplicates} posibles · {r.invalid} inválidas
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Shell>
  );
}
