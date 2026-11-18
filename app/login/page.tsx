import { LoginForm } from "./LoginForm";

export const metadata = { title: "Entrar · Mi búsqueda" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ enlace?: string }> }) {
  const { enlace } = await searchParams;
  return (
    <main className="wrap" style={{ maxWidth: 420, paddingTop: 64 }}>
      <h1>Mi búsqueda</h1>
      <p className="muted">Acceso privado. Te enviamos un código a tu correo.</p>
      {enlace && (
        <p className="error">
          El enlace no funcionó (venció o lo abriste en otro navegador). Pide uno nuevo y ábrelo en este mismo navegador, o usa el código.
        </p>
      )}
      <LoginForm />
    </main>
  );
}
