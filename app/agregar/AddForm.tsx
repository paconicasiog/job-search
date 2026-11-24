"use client";

import { useActionState } from "react";
import { addOffer, type FormState } from "../actions";
import { PickOrAdd } from "@/components/PickOrAdd";
import { SubmitButton } from "@/components/SubmitButton";

export function AddForm({ companies = [], cities = [], origins = [] }: { companies?: string[]; cities?: string[]; origins?: string[] }) {
  const [state, action] = useActionState<FormState, FormData>(addOffer, {});
  return (
    <form action={action}>
      <label htmlFor="url">Link de la oferta</label>
      <input id="url" name="url" type="url" placeholder="https://www.occ.com.mx/empleo/oferta/..." />

      <label htmlFor="description">…o pega el texto completo de la oferta</label>
      <textarea id="description" name="description" placeholder="Útil si el portal no deja leer la página (LinkedIn con sesión, Indeed…)" />

      <label htmlFor="origin">¿Dónde la encontraste?</label>
      <PickOrAdd id="origin" name="origin" options={origins} emptyLabel="Detectarlo por el link" addLabel="+ Otro portal o medio…" placeholder="p. ej. Bolsa de la universidad" />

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
        <div className="two">
          <div>
            <label htmlFor="city">Ciudad</label>
            <PickOrAdd id="city" name="city" options={cities} emptyLabel="Que la detecte la IA" addLabel="+ Agregar ciudad…" placeholder="p. ej. Mérida" />
          </div>
          <div>
            <label htmlFor="posted_at">Fecha de publicación</label>
            <input id="posted_at" name="posted_at" type="date" />
          </div>
        </div>
        <label htmlFor="location">Ubicación (como la dice la oferta)</label>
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
