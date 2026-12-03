/**
 * Prepara el Supabase LOCAL (Docker) para la prueba de doble importación. Nunca apunta a producción.
 *   npx supabase start   (aplica migraciones 0001–0009)
 *   node --import tsx tests/acceptance/setup-local.ts   → imprime OWNER_USER_ID del usuario de prueba
 *
 * Siembra 3 vacantes "ya existentes" para probar las tres capas de deduplicación y que el upsert no pise
 * lo trabajado: una ya aplicada (misma empresa+puesto), una con la misma URL (con tracking) y una casi igual
 * de otro portal (difusa).
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error("Solo corre contra el Supabase local (http://127.0.0.1:54321)");
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function main() {
  const email = `prueba-${Date.now()}@example.test`;
  const { data: u, error } = await db.auth.admin.createUser({ email, password: crypto.randomUUID(), email_confirm: true });
  if (error || !u.user) throw new Error(error?.message);
  const user_id = u.user.id;
  const base = { user_id, source: "linkedin", description_partial: false };
  const { error: e2 } = await db.from("offers").insert([
    {
      ...base,
      dedupe_key: "alfa-logistics__chief-of-staff-to-the-ceo",
      title: "Chief of Staff to the CEO",
      company: "Alfa Logistics",
      url: "https://linkedin.com/jobs/view/4000000001",
      location: "Remote",
      status: "aplicada",
      applied_at: "2026-11-28",
      notes: "Ya apliqué; no tocar",
    },
    {
      ...base,
      source: "manual",
      dedupe_key: "gamma__d-a-manager",
      title: "D&A Manager",
      company: "Gamma",
      url: "https://lupahire.example/jobs/3003/?utm_campaign=old",
      canonical_url: "https://lupahire.example/jobs/3003",
      location: "CDMX",
      status: "descartada",
    },
    {
      ...base,
      dedupe_key: "zeta-mobility__head-of-operations-latam",
      title: "Head of Operations - LATAM",
      company: "Zeta Mobility Inc.",
      url: "https://linkedin.com/jobs/view/4000000006",
      location: "Remote",
      status: "nueva",
    },
  ]);
  if (e2) throw new Error(e2.message);
  console.log(user_id);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
