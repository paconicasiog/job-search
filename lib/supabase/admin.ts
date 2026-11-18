import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente con la service role key: SOLO para la búsqueda diaria (GitHub Actions)
 * y nunca en el navegador. Salta RLS, por eso cada escritura fija user_id = OWNER_USER_ID.
 */
export function adminClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
