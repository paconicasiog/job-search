"use client";

import { useActionState, useState } from "react";
import { sendCode, verifyCode, type FormState } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [sent, send] = useActionState<FormState, FormData>(sendCode, {});
  const [verified, verify] = useActionState<FormState, FormData>(verifyCode, {});
  const step = sent.step === "code" ? "code" : "email";

  if (step === "email")
    return (
      <form action={send}>
        <label htmlFor="email">Tu correo</label>
        <input id="email" name="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {sent.error && <p className="error">{sent.error}</p>}
        <div style={{ marginTop: 16 }}>
          <SubmitButton className="primary" pending="Enviando…">Enviarme un código</SubmitButton>
        </div>
      </form>
    );

  return (
    <form action={verify}>
      <p className="notice">{sent.message}</p>
      <input type="hidden" name="email" value={email} />
      <label htmlFor="token">Código de 6 dígitos</label>
      <input id="token" name="token" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} />
      {verified.error && <p className="error">{verified.error}</p>}
      <div style={{ marginTop: 16 }}>
        <SubmitButton className="primary" pending="Verificando…">Entrar</SubmitButton>
      </div>
    </form>
  );
}
