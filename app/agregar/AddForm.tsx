"use client";

import { useActionState } from "react";
import { addOffer, type FormState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export function AddForm({ companies = [] }: { companies?: string[] }) {
  const [state, action] = useActionState<FormState, FormData>(addOffer, {});
  return (
    <form action={action}>
      <label htmlFor="url">Link de la oferta</label>
      <input id="url" name="url" type="url" placeholder="https://www.occ.com.mx/empleo/oferta/..." />

      <label htmlFor="description">…o pega el texto completo de la oferta</label>
      <textarea id="description" name="description" placeholder="Útil si el portal no deja leer la página (LinkedIn con sesión, Indeed…)" />

      <details>
        <summary>Datos opcionales</summary>
        <label htmlFor="title">Puesto</label>
        <input id="title" name="title" placeholder="Head of Data" />
        <label htmlFor="company">Empresa</label>
        <input id="company" name="company" list="companies" autoComplete="off" />
        <datalist id="companies">
          {companies.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <label htmlFor="location">Ubicación</label>
        <input id="location" name="location" placeholder="CDMX, híbrido" />
      </details>

      <label htmlFor="status">¿Dónde la pongo?</label>
      <select id="status" name="status" defaultValue="por_aplicar">
        <option value="por_aplicar">Por aplicar</option>
        <option value="aplicada">Ya apliqué</option>
        <option value="nueva">En la bandeja, para decidir después</option>
      </select>

      {state.error && <p className="error">{state.error}</p>}
      <div style={{ marginTop: 16 }}>
        <SubmitButton className="primary" pending="Leyendo y puntuando… (unos 10 s)">Agregar y puntuar</SubmitButton>
      </div>
    </form>
  );
}
