import { AddForm } from "./AddForm";
import { Shell } from "@/components/Shell";

export const metadata = { title: "Agregar · Mi búsqueda" };
export const maxDuration = 60;

export default function Agregar() {
  return (
    <Shell>
      <h1>Agregar oferta</h1>
      <p className="muted">
        ¿La encontraste en otro portal (OCC, Computrabajo, Indeed, un referido)? Agrégala para puntuarla, elegir el mejor CV y darle seguimiento.
      </p>
      <AddForm />
    </Shell>
  );
}
