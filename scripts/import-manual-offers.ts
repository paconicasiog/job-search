/**
 * Importa vacantes encontradas a mano (p. ej. por Muse) desde un JSON, sin duplicar.
 *
 *   npm run import:manual -- job-search-seed.json --dry-run     # solo muestra qué pasaría
 *   npm run import:manual -- job-search-seed.json               # importa
 *
 * Opciones: --origin muse|importacion (default muse) · --user <uuid> (default OWNER_USER_ID) · --json (reporte en JSON)
 * Necesita SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + OWNER_USER_ID (en .env.local o GitHub Secrets).
 * Sin llaves en tu computadora: usa la página /importar de la app (corre con tu sesión).
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { getFx } from "../lib/fx";
import { backfillCanonical, runIngest } from "../lib/ingest";
import { adminClient } from "../lib/supabase/admin";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const file = args.find((a, i) => !a.startsWith("--") && !["--origin", "--user"].includes(args[i - 1] ?? ""));
  if (!file) throw new Error("Uso: npm run import:manual -- <archivo.json> [--dry-run]");
  const dryRun = flag("--dry-run");
  const userId = opt("--user") ?? process.env.OWNER_USER_ID;
  if (!userId) throw new Error("Falta OWNER_USER_ID (o --user <uuid>)");
  const input = JSON.parse(readFileSync(file, "utf8"));
  const db = adminClient();
  const fx = await getFx();
  if (!fx) console.warn("⚠ Sin tipo de cambio (Frankfurter no respondió): las conversiones MXN↔USD quedan por verificar.");
  if (!dryRun) await backfillCanonical(db, userId);
  const report = await runIngest(db, userId, input, { origin: opt("--origin") ?? "muse", foundBy: "Muse", fx, dryRun, fileName: basename(file) });

  if (flag("--json")) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`\n${dryRun ? "[DRY-RUN: no se escribió nada] " : ""}${basename(file)}`);
  console.log(`Llegaron ${report.received} · nuevas ${report.inserted} · duplicadas ${report.duplicates} · posibles duplicados ${report.possibleDuplicates} · inválidas ${report.invalid}`);
  if (fx) console.log(`Tipo de cambio: ${fx.usdMxn} MXN/USD (${fx.date}, BCE vía Frankfurter)`);
  for (const r of report.rows) console.log(`  #${String(r.index).padStart(2)} ${r.result.padEnd(24)} ${r.title ?? ""}${r.detail ? `  — ${r.detail}` : ""}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
