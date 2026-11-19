import type { SupabaseClient } from "@supabase/supabase-js";

/** Empresas que ya tienes guardadas (las más frecuentes primero), para autocompletar. */
export async function companyNames(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from("offers").select("company").not("company", "is", null).limit(2000);
  const count = new Map<string, number>();
  const canonical = new Map<string, string>();
  for (const { company } of data ?? []) {
    const name = String(company).trim();
    if (!name) continue;
    const k = name.toLowerCase();
    count.set(k, (count.get(k) ?? 0) + 1);
    if (!canonical.has(k)) canonical.set(k, name);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => canonical.get(k)!);
}
