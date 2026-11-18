import { Nav } from "./Nav";
import { requireUser } from "@/lib/supabase/server";

/** Marco común de las páginas privadas: exige sesión y muestra la navegación. */
export async function Shell({ children }: { children: React.ReactNode }) {
  const { db } = await requireUser();
  const { count } = await db
    .from("offers")
    .select("id", { count: "exact", head: true })
    .eq("status", "nueva")
    .or("location_verdict.is.null,location_verdict.neq.FAIL")
    .or("language_gate.is.null,language_gate.neq.FAIL");
  return (
    <>
      <Nav inboxCount={count ?? 0} />
      <main className="wrap">{children}</main>
    </>
  );
}
