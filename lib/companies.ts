import type { SupabaseClient } from "@supabase/supabase-js";

/** Valores que ya tienes guardados en una columna (los más frecuentes primero), para autocompletar. */
async function distinct(db: SupabaseClient, column: string): Promise<string[]> {
  const { data, error } = await db.from("offers").select(column).not(column, "is", null).limit(3000);
  if (error) return [];
  const count = new Map<string, number>();
  const canonical = new Map<string, string>();
  for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
    const name = String(row[column]).trim();
    if (!name) continue;
    const k = name.toLowerCase();
    count.set(k, (count.get(k) ?? 0) + 1);
    if (!canonical.has(k)) canonical.set(k, name);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => canonical.get(k)!);
}

export const companyNames = (db: SupabaseClient) => distinct(db, "company");

const COMMON_CITIES = ["Ciudad de México", "Monterrey", "Guadalajara", "Querétaro", "Puebla", "Remoto"];

/** Ciudades de tu histórico + las más comunes. */
export async function cityNames(db: SupabaseClient): Promise<string[]> {
  const seen = await distinct(db, "city");
  const lower = new Set(seen.map((c) => c.toLowerCase()));
  return [...seen, ...COMMON_CITIES.filter((c) => !lower.has(c.toLowerCase()))];
}

/** Portales conocidos + los que tú has agregado. */
export async function originNames(db: SupabaseClient, base: readonly string[]): Promise<string[]> {
  const seen = await distinct(db, "origin");
  const lower = new Set(base.map((c) => c.toLowerCase()));
  return [...base, ...seen.filter((c) => !lower.has(c.toLowerCase()))];
}
