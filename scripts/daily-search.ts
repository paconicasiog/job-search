/**
 * Búsqueda diaria: junta ofertas nuevas, filtra, puntúa con IA y las deja en tu bandeja.
 *
 *   npm run search            → búsqueda real (necesita .env.local o variables de entorno)
 *   npm run search -- --dry   → solo muestra qué encontraría (sin IA y sin escribir en la base)
 */
import { originFor } from "../lib/origin";
import { applyRoles } from "../lib/roles";
import { writeTolerant } from "../lib/dbsafe";
import { config } from "../lib/config";
import { matchRole, prefilterLocation } from "../lib/filters";
import { scoreOffer } from "../lib/scoring";
import { canonicalUrl, isFuzzyDuplicate } from "../lib/canonical";
import { enrichFields } from "../lib/enrich";
import { backfillCanonical, loadExisting, mergeSources, type ExistingOffer } from "../lib/ingest";
import { suggestSalary } from "../lib/salary";
import { enrichMissing } from "../lib/enrich";
import { adzunaEnabled, searchAdzuna } from "../lib/sources/adzuna";
import { searchDynamite, searchWeWorkRemotely, searchWorkable, searchWorkingNomads } from "../lib/sources/boards";
import { jsearchEnabled, searchJSearch } from "../lib/sources/jsearch";
import { linkedInDetail, searchLinkedIn } from "../lib/sources/linkedin";
import { adminClient } from "../lib/supabase/admin";
import { dedupeKey } from "../lib/text";
import type { RawOffer, Source } from "../lib/types";

const DRY = process.argv.includes("--dry");
// En los horarios de respaldo: no repetir si ya hubo una búsqueda completa en las últimas 18 h.
const ONCE_A_DAY = process.argv.includes("--once-a-day");
const S = config.search;

type Found = RawOffer & { deadline?: string | null; role: string; key: string };
type Stats = Record<string, { found: number; error: string | null }>;

// Si la misma oferta llega de varias fuentes, nos quedamos con la de descripción más completa.
const PRIORITY: Record<Source, number> = {
  jsearch: 3, workable: 3, dynamitejobs: 3, weworkremotely: 2, workingnomads: 2, linkedin: 2, adzuna: 1, manual: 0,
};

/** Inicio de hoy en Ciudad de México (UTC-6, sin horario de verano), en ISO. */
function startOfTodayMx(): string {
  const mx = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);
  return new Date(`${mx}T06:00:00Z`).toISOString();
}

/** JSearch (plan gratis ~200/mes): solo en la primera búsqueda del día, para no gastar consultas en corridas manuales. */
async function jsearchUsedToday(): Promise<boolean> {
  if (DRY || !process.env.OWNER_USER_ID || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const { data } = await adminClient()
    .from("search_runs")
    .select("source_stats")
    .eq("user_id", process.env.OWNER_USER_ID)
    .gte("started_at", startOfTodayMx())
    .not("source_stats", "is", null);
  return (data ?? []).some((r) => ((r.source_stats as Stats | null)?.jsearch?.found ?? 0) > 0);
}

async function collect(stats: Stats): Promise<RawOffer[]> {
  const all: RawOffer[] = [];
  const run = async (source: string, fn: () => Promise<RawOffer[]>) => {
    stats[source] ??= { found: 0, error: null };
    try {
      const r = await fn();
      stats[source].found += r.length;
      all.push(...r);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      stats[source].error = msg;
      console.warn(`  ⚠ ${source}: ${msg}`);
    }
  };

  if (S.linkedin.enabled) {
    console.log("LinkedIn…");
    for (const role of config.roles)
      for (const q of role.queries)
        for (const loc of S.linkedin.locations)
          for (let page = 0; page < S.linkedin.pages_per_query; page++)
            await run("linkedin", () =>
              searchLinkedIn({
                keywords: q,
                location: loc.location,
                remoteOnly: loc.remote_only,
                maxAgeDays: S.max_age_days,
                page,
              }),
            );
  }

  if (S.adzuna.enabled && adzunaEnabled()) {
    console.log("Adzuna…");
    for (const role of config.roles)
      for (const q of role.queries) await run("adzuna", () => searchAdzuna(q, S.adzuna.where, S.max_age_days));
  } else if (S.adzuna.enabled) {
    console.log("Adzuna: sin ADZUNA_APP_ID/ADZUNA_APP_KEY, se omite.");
  }

  if (S.jsearch.enabled && jsearchEnabled() && (await jsearchUsedToday())) {
    console.log("JSearch: ya se consultó hoy, se omite para cuidar el plan gratis.");
  } else if (S.jsearch.enabled && jsearchEnabled()) {
    console.log("JSearch…");
    const queries = config.roles.map((r) => `${r.queries[0]} in Mexico`).slice(0, S.jsearch.queries_per_day);
    for (const q of queries) await run("jsearch", () => searchJSearch(q, S.max_age_days));
  } else if (S.jsearch.enabled) {
    console.log("JSearch: sin RAPIDAPI_KEY, se omite.");
  }

  if (S.workable.enabled) {
    console.log("Workable…");
    for (const role of config.roles)
      for (const q of role.queries)
        for (const loc of S.workable.locations) await run("workable", () => searchWorkable(q, loc));
  }

  if (S.weworkremotely.enabled) {
    console.log("We Work Remotely…");
    await run("weworkremotely", () => searchWeWorkRemotely(S.weworkremotely.feeds));
  }

  if (S.workingnomads.enabled) {
    console.log("Working Nomads…");
    await run("workingnomads", () => searchWorkingNomads());
  }

  if (S.dynamitejobs.enabled) {
    console.log("Dynamite Jobs…");
    await run("dynamitejobs", () => searchDynamite(S.dynamitejobs.categories, (t) => matchRole(t) !== null));
  }

  return all;
}

/** Días desde la publicación (null si el portal no da fecha). */
function ageDays(postedAt: string | null): number | null {
  if (!postedAt) return null;
  return Math.floor((Date.now() - new Date(postedAt + "T00:00:00Z").getTime()) / 86400000);
}

/** URL sin parámetros de rastreo ni "/" final, para comparar. */
function cleanUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref|trk|refId|trackingId)/i.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

function filterAndDedupe(raw: RawOffer[]) {
  const byKey = new Map<string, Found>();
  let offRole = 0;
  let tooOld = 0;
  let noDate = 0;
  const offLocation: string[] = [];
  for (const o of raw) {
    // 1) Antigüedad: solo publicaciones de menos de max_age_days días
    const age = ageDays(o.posted_at);
    if (age === null) {
      noDate++;
      if (!S.keep_unknown_date) continue;
    } else if (age >= S.max_age_days) {
      tooOld++;
      continue;
    }
    o.url = cleanUrl(o.url);
    const role = matchRole(o.title);
    if (!role) {
      offRole++;
      continue;
    }
    const loc = prefilterLocation(o);
    if (!loc.keep) {
      offLocation.push(`${o.title} — ${loc.reason}`);
      continue;
    }
    const key = dedupeKey(o.company, o.title);
    const prev = byKey.get(key);
    if (!prev || PRIORITY[o.source] > PRIORITY[prev.source]) byKey.set(key, { ...o, role, key });
  }
  // Misma URL con distinto título/empresa (pasa entre portales) → una sola
  const seenUrls = new Set<string>();
  const offers = [...byKey.values()].filter((o) => !o.url || (seenUrls.has(o.url) ? false : (seenUrls.add(o.url), true)));
  return { offers, offRole, offLocation, tooOld, noDate };
}

async function main() {
  const started = Date.now();
  if (process.env.OWNER_USER_ID && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const roles = await applyRoles(adminClient(), process.env.OWNER_USER_ID);
    console.log(`Roles: ${roles.map((r) => r.name).join(" · ")}`);
  }
  // Las corridas automáticas no buscan antes de las 9:00 am CDMX (15:00 UTC): GitHub a veces dispara
  // con muchas horas de retraso un horario del día anterior. A mano (sin --once-a-day) siempre corre.
  const mxHour = new Date(Date.now() - 6 * 3600 * 1000).getUTCHours();
  if (ONCE_A_DAY && !DRY && mxHour < 9) {
    console.log(`Son las ${mxHour}:xx en CDMX; la búsqueda automática corre a partir de las 9:00 am.`);
    return;
  }
  if (ONCE_A_DAY && !DRY && process.env.OWNER_USER_ID) {
    const since = startOfTodayMx();
    const { data } = await adminClient()
      .from("search_runs")
      .select("finished_at")
      .eq("user_id", process.env.OWNER_USER_ID)
      .gte("finished_at", since)
      .limit(1);
    if (data?.length) {
      console.log(`Ya hubo una búsqueda completa (${data[0].finished_at}); no se repite.`);
      return;
    }
  }
  const stats: Stats = {};
  const raw = await collect(stats);
  const { offers, offRole, offLocation, tooOld, noDate } = filterAndDedupe(raw);
  console.log(
    `\nEncontradas ${raw.length} · con ${S.max_age_days}+ días ${tooOld} · sin fecha ${noDate}${S.keep_unknown_date ? " (se conservan)" : " (descartadas)"} · fuera de tus roles ${offRole} · fuera de zona ${offLocation.length} · candidatas únicas ${offers.length}`,
  );

  if (DRY) {
    const bySource: Record<string, number> = {};
    for (const o of offers) bySource[o.source] = (bySource[o.source] ?? 0) + 1;
    console.log("Candidatas por portal:", Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(" · "));
    console.log("Encontradas por portal:", Object.entries(stats).map(([k, v]) => `${k} ${v.found}${v.error ? " ⚠" : ""}`).join(" · "));
    for (const o of [...offers].sort((a, b) => a.source.localeCompare(b.source)).filter((o) => o.source !== "linkedin").slice(0, 40))
      console.log(`  [${o.source}] ${o.role.padEnd(14)} ${o.title} — ${o.company ?? "?"} (${o.location ?? "?"}) ${o.posted_at ?? ""}`);
    if (offLocation.length) console.log("\nDescartadas por ubicación (ejemplos):\n  " + offLocation.slice(0, 8).join("\n  "));
    console.log("\n--dry: no se puntuó ni se guardó nada.");
    return;
  }

  const userId = process.env.OWNER_USER_ID;
  if (!userId) throw new Error("Falta OWNER_USER_ID (tu id de usuario de Supabase)");
  const db = adminClient();

  const { data: runRow } = await db
    .from("search_runs")
    .insert({ user_id: userId, found: raw.length })
    .select("id")
    .single();

  // Quitar las ya guardadas (en cualquier estado, incluidas las descartadas), en tres capas:
  // (a) misma empresa + puesto, (b) misma URL canónica, (c) difuso: misma empresa + título parecido + ubicación
  // (esta última SÍ se guarda, marcada como posible duplicado). A las ya guardadas solo se les actualiza last_seen_at.
  await backfillCanonical(db, userId);
  const existing = await loadExisting(db, userId);
  const byKey = new Map(existing.map((e) => [e.dedupe_key, e]));
  const byUrl = new Map<string, ExistingOffer>();
  for (const e of existing) {
    const c = e.canonical_url ?? canonicalUrl(e.url);
    if (c && !byUrl.has(c)) byUrl.set(c, e);
  }
  const nowIso = new Date().toISOString();
  const seenAgain: { ex: ExistingOffer; o: Found }[] = [];
  const unsaved: (Found & { canon: string | null; fuzzyOf: string | null })[] = [];
  for (const o of offers) {
    const canon = canonicalUrl(o.url);
    const hit = byKey.get(o.key) ?? (canon ? byUrl.get(canon) : undefined);
    if (hit) seenAgain.push({ ex: hit, o });
    else unsaved.push({ ...o, canon, fuzzyOf: existing.find((e) => isFuzzyDuplicate(o, e))?.id ?? null });
  }
  const fresh = unsaved.slice(0, S.max_new_offers_per_run);
  console.log(`Nuevas para puntuar: ${fresh.length} (ya guardadas: ${seenAgain.length}${unsaved.some((u) => u.fuzzyOf) ? ` · posibles duplicados: ${unsaved.filter((u) => u.fuzzyOf).length}` : ""})`);

  // Vistas otra vez: last_seen_at (+ la fuente nueva si es otro portal). Nunca se toca estado, notas ni postulación.
  for (const { ex, o } of seenAgain) {
    const merged = mergeSources(ex.sources, { source: o.source, origin: o.origin ?? originFor(o), url: o.url, seen_at: nowIso });
    await writeTolerant({ last_seen_at: nowIso, ...(merged ? { sources: merged } : {}) }, (r) => db.from("offers").update(r).eq("id", ex.id));
  }

  const { data: ingestRun } = await writeTolerant<{ data: { id: string } | null; error: { message: string } | null }>(
    { user_id: userId, origin: "busqueda_diaria", received: offers.length },
    (r) => db.from("ingest_runs").insert(r).select("id").single(),
  );

  let inserted = 0;
  let ineligibleSkipped = 0;
  const missingCols = new Set<string>();
  const errors: string[] = [];
  for (const [i, o] of fresh.entries()) {
    if (o.source === "linkedin" && o.external_id && !o.description) {
      const d = await linkedInDetail(o.external_id);
      if (d.description) {
        o.description = d.description;
        o.description_partial = false;
      }
      o.work_mode ??= d.work_mode;
    }
    const { role: _role, key, canon, fuzzyOf, ...rest } = o;
    // 1) Datos + doble filtro (tipo de contratación, salario normalizado, elegibilidad)
    let enriched: Record<string, unknown> = {};
    try {
      enriched = await enrichFields(rest);
    } catch (e) {
      console.log(`  (datos pendientes: ${e instanceof Error ? e.message : e})`);
    }
    // 2) Puntaje (ordena, nunca descarta). Si ya quedó fuera por elegibilidad no se gasta IA en puntuarla.
    const scored =
      enriched.eligibility_status === "ineligible"
        ? (ineligibleSkipped++, {})
        : await scoreOffer(db, userId, {
            ...rest,
            work_mode: rest.work_mode ?? (enriched.work_mode as RawOffer["work_mode"]) ?? null,
            salary_threshold_type: enriched.salary_threshold_type as string | undefined,
            posted_salary_min: enriched.posted_salary_min as number | undefined,
          });
    const origin = rest.origin ?? originFor(rest);
    const row: Record<string, unknown> = {
      ...rest,
      origin,
      ...enriched,
      ...scored,
      user_id: userId,
      dedupe_key: key,
      status: "nueva",
      canonical_url: canon,
      sources: [{ source: rest.source, origin, url: rest.url, seen_at: nowIso }],
      first_seen_at: nowIso,
      last_seen_at: nowIso,
      possible_duplicate_of: fuzzyOf,
      ingest_run_id: ingestRun?.id ?? null,
    };
    for (const c of missingCols) delete row[c];
    // Si falta una columna nueva (migración pendiente), guarda sin ese dato.
    let { error } = await writeTolerant(
      row,
      (r) => db.from("offers").upsert(r, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }),
      (c) => missingCols.add(c),
    );
    if (error && /canonical_url/.test(error.message)) {
      delete row.canonical_url; // otra oferta ya tiene esa URL
      ({ error } = await writeTolerant(row, (r) => db.from("offers").upsert(r, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true })));
    }
    if (error) errors.push(`${o.title}: ${error.message}`);
    else inserted++;
    const s = scored as Record<string, unknown>;
    console.log(
      `  ${i + 1}/${fresh.length} ${typeof s.score === "number" ? String(s.score).padStart(3) : "  –"} [${enriched.decision ?? "?"}] ${o.title} — ${o.company ?? "?"}${s.scoring_error ? `  ⚠ ${s.scoring_error}` : ""}`,
    );
  }
  if (ineligibleSkipped) console.log(`Sin puntuar por no ser elegibles desde México: ${ineligibleSkipped}`);
  if (ingestRun?.id)
    await writeTolerant(
      { inserted, duplicates: seenAgain.length, possible_duplicates: fresh.filter((f) => f.fuzzyOf).length, invalid: errors.length },
      (r) => db.from("ingest_runs").update(r).eq("id", ingestRun.id),
    );

  // Reintentar las que se guardaron sin puntaje (p. ej. OpenAI falló otro día)
  // (las que quedaron fuera por elegibilidad no se puntúan a propósito)
  const unscoredQuery = () => db.from("offers").select("*").eq("user_id", userId).in("status", ["nueva", "por_aplicar"]).is("score", null);
  let { data: unscored, error: unscoredErr } = await unscoredQuery().or("eligibility_status.is.null,eligibility_status.neq.ineligible").limit(20);
  if (unscoredErr) ({ data: unscored } = await unscoredQuery().limit(20)); // antes de la migración 0009
  for (const o of unscored ?? []) {
    const scored = await scoreOffer(db, userId, o);
    await writeTolerant(scored, (r) => db.from("offers").update(r).eq("id", o.id));
    console.log(`  reintento ${typeof scored.score === "number" ? scored.score : "–"} ${o.title}`);
  }

  // Ofertas activas con el cálculo viejo ("cuánto pedir") → banda que paga la empresa
  const { data: oldSalary } = await db
    .from("offers")
    .select("id,title,company,location,work_mode,salary,description")
    .eq("user_id", userId)
    .in("status", ["nueva", "por_aplicar", "aplicada", "entrevista"])
    .not("suggested_salary_min", "is", null)
    .not("suggested_salary_note", "like", "Confianza%")
    .limit(40);
  for (const o of oldSalary ?? []) {
    try {
      const fields = await suggestSalary(o);
      await writeTolerant(fields, (r) => db.from("offers").update(r).eq("id", o.id));
    } catch {}
  }
  if (oldSalary?.length) console.log(`Sueldo re-estimado (lo que paga la empresa) en ${oldSalary.length} ofertas`);

  // Datos normalizados (país, ciudad, seniority, industria, sueldo…) para filtros y dashboard
  console.log("\nCompletando datos de las ofertas:");
  await enrichMissing(db, userId, 80);

  // Ofertas sin decidir o por aplicar cuya fecha límite ya pasó → cerrada
  const today = new Date().toISOString().slice(0, 10);
  await db
    .from("offers")
    .update({ status: "cerrada" })
    .eq("user_id", userId)
    .in("status", ["nueva", "por_aplicar"])
    .lt("deadline", today);

  if (runRow) {
    await db
      .from("search_runs")
      .update({
        finished_at: new Date().toISOString(),
        inserted,
        source_stats: stats,
        errors: errors.length ? errors : null,
      })
      .eq("id", runRow.id);
  }
  console.log(`\nListo en ${Math.round((Date.now() - started) / 1000)} s: ${inserted} ofertas nuevas en tu bandeja.`);
  if (errors.length) {
    console.error("Errores al guardar:\n  " + errors.join("\n  "));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
