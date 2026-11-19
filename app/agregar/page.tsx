import { AddForm } from "./AddForm";
import { Shell } from "@/components/Shell";
import { companyNames } from "@/lib/companies";
import { requireUser } from "@/lib/supabase/server";

export const metadata = { title: "Agregar · Mi búsqueda" };
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export default async function Agregar() {
  const { db } = await requireUser();
  const companies = await companyNames(db);
  return (
    <Shell>
      <h1>Agregar oferta</h1>
      <p className="muted">
        ¿La encontraste en otro portal (OCC, Computrabajo, Indeed, un referido)? Agrégala para puntuarla, elegir el mejor CV y darle seguimiento.
      </p>
      <AddForm companies={companies} />
    </Shell>
  );
}
