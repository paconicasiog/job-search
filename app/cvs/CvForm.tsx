"use client";

import { useActionState, useEffect, useRef } from "react";
import { uploadCv, type FormState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export function CvForm() {
  const [state, action] = useActionState<FormState, FormData>(uploadCv, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form action={action} ref={ref} className="card">
      <label htmlFor="name">Nombre del CV</label>
      <input id="name" name="name" placeholder="CV Analítica / CV Operaciones / CV Chief of Staff…" required />
      <label htmlFor="file">Archivo PDF o .txt</label>
      <input id="file" name="file" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" />
      <label htmlFor="content">…o pega el texto</label>
      <textarea id="content" name="content" />
      {state.error && <p className="error">{state.error}</p>}
      {state.message && <p className="notice">{state.message}</p>}
      <div style={{ marginTop: 12 }}>
        <SubmitButton className="primary" pending="Leyendo y vectorizando…">Subir CV</SubmitButton>
      </div>
    </form>
  );
}
