import type { SupabaseClient } from "@supabase/supabase-js";
import { config, type RoleConfig } from "./config";

export interface SearchRole extends RoleConfig {
  id: string;
  enabled: boolean;
  position: number;
}

const FILE_ROLES = [...config.roles];

/** Todos tus roles guardados en la app (o null si aún no existe la tabla). */
export async function listRoles(db: SupabaseClient, userId?: string): Promise<SearchRole[] | null> {
  let q = db.from("search_roles").select("*").order("position").order("created_at");
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error) return null;
  return data as SearchRole[];
}

/**
 * Carga los roles activos de la app y los usa para buscar y clasificar.
 * Si aún no corres la migración 0008 o no tienes roles, usa los de config/search.json.
 */
export async function applyRoles(db: SupabaseClient, userId?: string): Promise<RoleConfig[]> {
  const rows = await listRoles(db, userId);
  const active = (rows ?? []).filter((r) => r.enabled && r.name.trim());
  config.roles = active.length
    ? active.map((r) => ({ name: r.name, queries: r.queries ?? [], title_keywords: r.title_keywords ?? [] }))
    : FILE_ROLES;
  return config.roles;
}
