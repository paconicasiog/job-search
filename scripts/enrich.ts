/**
 * Rellena los datos normalizados (país, ciudad, modalidad, seniority, industria, sueldo…) de TODAS las ofertas que no los tengan.
 * Uso: npm run enrich            (todas las pendientes)
 *      npm run enrich -- --all   (vuelve a calcular todas)
 */
import { adminClient } from "../lib/supabase/admin";
import { enrichMissing } from "../lib/enrich";

async function main() {
  const db = adminClient();
  const userId = process.env.OWNER_USER_ID;
  if (!userId) throw new Error("Falta OWNER_USER_ID");
  if (process.argv.includes("--all")) {
    await db.from("offers").update({ enriched_at: null }).eq("user_id", userId);
  }
  let total = 0;
  for (;;) {
    const { done, failed } = await enrichMissing(db, userId, 50);
    total += done;
    if (done === 0) break;
  }
  console.log(`\nListo: ${total} ofertas con datos completos.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
