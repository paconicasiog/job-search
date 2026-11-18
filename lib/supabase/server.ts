import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/** Cliente de Supabase con la sesión del usuario (respeta RLS). */
export async function serverClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // En Server Components no se pueden escribir cookies; el middleware las refresca.
        }
      },
    },
  });
}

export function isAllowed(email: string | undefined | null): boolean {
  const allowed = (process.env.ALLOWED_EMAIL || "").toLowerCase().trim();
  return Boolean(allowed && email && email.toLowerCase() === allowed);
}

/** Exige sesión del correo permitido; si no, manda a /login. */
export async function requireUser() {
  const db = await serverClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user || !isAllowed(user.email)) redirect("/login");
  return { db, user };
}
