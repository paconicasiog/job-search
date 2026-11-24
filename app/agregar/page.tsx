import { AddForm } from "./AddForm";
import { Shell } from "@/components/Shell";
import { cityNames, companyNames, originNames } from "@/lib/companies";
import { ORIGINS } from "@/lib/origin";
import { requireUser } from "@/lib/supabase/server";

export const metadata = { title: "Agregar · Mi búsqueda" };
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export default async function Agregar() {
  const { db } = await requireUser();
  const [companies, cities, origins] = await Promise.all([companyNames(db), cityNames(db), originNames(db, ORIGINS)]);
  return (
    <Shell>
      <h1>Agregar oferta</h1>
      <p className="muted">
        ¿La encontraste en otro portal (OCC, Computrabajo, Indeed, un referido)? Agrégala para puntuarla, elegir el mejor CV y darle seguimiento.
      </p>
      <AddForm companies={companies} cities={cities} origins={origins} />
    </Shell>
  );
}
