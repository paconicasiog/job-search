import { deleteCv, rescoreInbox, signOut } from "../actions";
import { CvForm } from "./CvForm";
import { Shell } from "@/components/Shell";
import { ConfirmButton } from "@/components/ConfirmButton";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "CVs · Mi búsqueda" };
export const maxDuration = 300;

export default async function Cvs() {
  const { db } = await requireUser();
  const [{ data: cvs }, { data: offers }] = await Promise.all([
    db.from("cvs").select("id,name,created_at,content").order("created_at"),
    db.from("offers").select("best_cv_id,applied_cv_id,status"),
  ]);
  const best = new Map<string, number>();
  const sent = new Map<string, number>();
  for (const o of offers ?? []) {
    if (o.best_cv_id) best.set(o.best_cv_id, (best.get(o.best_cv_id) ?? 0) + 1);
    if (o.applied_cv_id) sent.set(o.applied_cv_id, (sent.get(o.applied_cv_id) ?? 0) + 1);
  }

  return (
    <Shell>
      <h1>Tus CVs</h1>
      <p className="muted">
        Cada CV se vectoriza. Para cada oferta se compara contra todos y se usa el más parecido para puntuar. Funciona mejor si cada CV tiene un enfoque distinto.
      </p>

      {(cvs ?? []).map((c) => (
        <div key={c.id} className="card row spread">
          <div>
            <b>{c.name}</b>
            <div className="small muted">
              {Math.round(c.content.length / 1000)}k caracteres · mejor match en {best.get(c.id) ?? 0} ofertas · enviado {sent.get(c.id) ?? 0} veces
            </div>
          </div>
          <form action={deleteCv.bind(null, c.id)}>
            <ConfirmButton className="danger" message={`¿Borrar el CV “${c.name}”? No se puede deshacer.`}>Borrar</ConfirmButton>
          </form>
        </div>
      ))}
      {!cvs?.length && <p className="banner">Sube al menos un CV: sin CVs la IA no puede puntuar ofertas.</p>}

      <h2>Subir CV</h2>
      <CvForm />

      {Boolean(cvs?.length) && (
        <form action={rescoreInbox} style={{ marginTop: 16 }}>
          <p className="small muted">¿Cambiaste tus CVs? Vuelve a puntuar las 20 ofertas más recientes de la bandeja.</p>
          <SubmitButton pending="Puntuando… (puede tardar 1–2 min)">Volver a puntuar bandeja</SubmitButton>
        </form>
      )}

      <form action={signOut} style={{ marginTop: 32 }}>
        <SubmitButton pending="…">Cerrar sesión</SubmitButton>
      </form>
    </Shell>
  );
}
