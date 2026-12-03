import { z } from "zod";
import { canonicalUrl, isFuzzyDuplicate, keyFor } from "./canonical";
import { writeTolerant } from "./dbsafe";
import { computeFilters } from "./doubleFilter";
import { cleanCity, cleanCompany } from "./enrich";
import { originFromUrl } from "./origin";
import type { Fx } from "./salaryNorm";
import { toIsoDate } from "./text";
import { STATUSES } from "./types";

/**
 * Ingesta idempotente de vacantes (JSON de Muse, importaciones manuales).
 * Importar el mismo archivo dos veces crea CERO vacantes la segunda vez.
 *
 * Mapeo del JSON de Muse → columnas de `offers` (mismo significado):
 *   title, company, url, location, work_mode, salary (texto tal cual), category, match_note → mismas columnas
 *   source ("manual")      → source (el buscador: aquí siempre "manual")
 *   (portal de la URL)     → origin (dónde estaba publicada: Near, Puente, LinkedIn…; o el campo "origin" si viene)
 *   dedupe_key             → dedupe_key (normalizada igual que las nuestras)
 *   status                 → status (solo al crear; nunca se sobrescribe después)
 *   posted                 → posted_at (YYYY-MM-DD)
 *   salary_threshold_type, eligibility_status → mismas columnas (entrada para el doble filtro)
 *   meets_threshold        → se RECALCULA con lib/salaryNorm (una estimación o un neto nunca cumplen);
 *                            si el JSON dice otra cosa, se anota en el reporte.
 *   el dueño               → user_id (en esta base no existe owner_user_id)
 */

const nullableStr = z.string().trim().max(4000).nullish().transform((v) => (v ? v : null));

export const ManualOfferSchema = z
  .object({
    title: z.string().trim().min(2, "title vacío").max(300),
    company: nullableStr,
    url: z
      .string()
      .trim()
      .nullish()
      .refine((v) => !v || canonicalUrl(v) !== null, "url inválida (debe empezar con http:// o https://)"),
    location: nullableStr,
    work_mode: z.enum(["remote", "hybrid", "onsite"]).nullish(),
    salary: nullableStr,
    source: z.literal("manual").default("manual"),
    origin: nullableStr,
    dedupe_key: nullableStr,
    status: z.enum(STATUSES).default("nueva"),
    category: nullableStr,
    salary_threshold_type: z.enum(["remote", "mexico_local", "unknown"]).nullish(),
    meets_threshold: z.union([z.boolean(), z.null(), z.literal("por verificar"), z.literal("verify")]).optional(),
    eligibility_status: z.enum(["eligible", "ineligible", "unknown"]).nullish(),
    eligibility_reason: nullableStr,
    posted: z.union([z.string(), z.number()]).nullish(),
    match_note: nullableStr,
    description: nullableStr,
  })
  .passthrough();

export type ManualOffer = z.infer<typeof ManualOfferSchema>;

export interface RowError {
  index: number;
  title: string | null;
  errors: string[];
}

export function validateRows(input: unknown): { valid: { index: number; row: ManualOffer }[]; invalid: RowError[] } {
  if (!Array.isArray(input)) return { valid: [], invalid: [{ index: -1, title: null, errors: ["El archivo debe ser un arreglo JSON de vacantes"] }] };
  const valid: { index: number; row: ManualOffer }[] = [];
  const invalid: RowError[] = [];
  input.forEach((item, index) => {
    const r = ManualOfferSchema.safeParse(item);
    if (r.success) valid.push({ index, row: r.data });
    else
      invalid.push({
        index,
        title: typeof item === "object" && item && "title" in item ? String((item as { title: unknown }).title) : null,
        errors: r.error.issues.map((i) => `${i.path.join(".") || "fila"}: ${i.message}`),
      });
  });
  return { valid, invalid };
}

/** Vacante ya guardada, con lo necesario para deduplicar y actualizar sin pisar lo trabajado. */
export interface ExistingOffer {
  id: string;
  dedupe_key: string;
  url: string | null;
  canonical_url: string | null;
  company: string | null;
  title: string;
  location: string | null;
  description: string | null;
  salary: string | null;
  sources: SourceEntry[] | null;
}

export interface SourceEntry {
  source: string;
  origin?: string | null;
  url?: string | null;
  seen_at: string;
  found_by?: string;
}

/** Campos que JAMÁS se tocan al volver a ver una vacante: lo que ya trabajaste. */
export const PROTECTED = [
  "status", "status_changed_at", "notes", "applied_at", "applied_cv_id", "apply_channel", "application_qa",
  "salary_asked", "salary_currency", "salary_period", "deadline", "user_id", "dedupe_key", "first_seen_at",
] as const;

export type PlanItem =
  | { kind: "insert"; index: number; row: Record<string, unknown>; possibleDuplicateOf: string | null; note?: string }
  | { kind: "update"; index: number; id: string; via: "dedupe_key" | "url"; patch: Record<string, unknown>; note?: string }
  | { kind: "same_file"; index: number; firstIndex: number };

export interface IngestOptions {
  origin: string; // busqueda_diaria | muse | importacion
  foundBy?: string; // "Muse"
  fx: Fx | null;
  now?: string;
}

/** Fila nueva para `offers` (sin user_id) a partir de una vacante del JSON. */
export function offerRowFrom(r: ManualOffer, opts: IngestOptions): Record<string, unknown> {
  const now = opts.now ?? new Date().toISOString();
  const url = r.url?.trim() || null;
  const origin = r.origin || originFromUrl(url) || (url ? hostLabel(url) : null);
  const filters = computeFilters(
    {
      title: r.title,
      location: r.location,
      work_mode: r.work_mode ?? null,
      description: r.description,
      url,
      salary: r.salary,
      salary_threshold_type: r.salary_threshold_type ?? null,
      eligibility_status: r.eligibility_status ?? null,
      eligibility_reason: r.eligibility_reason ?? (r.eligibility_status && r.eligibility_status !== "unknown" ? "Clasificada por Muse (sin cita de la vacante)" : null),
      category: r.category,
    },
    opts.fx,
  );
  return {
    source: "manual",
    external_id: null,
    url,
    canonical_url: canonicalUrl(url),
    title: r.title,
    company: r.company,
    company_clean: cleanCompany(r.company),
    location: r.location,
    // Ciudad si la ubicación la dice (la IA la completa después si falta); "Remote - LATAM" no es ciudad.
    city: r.location && !/remot|anywhere|worldwide|latam/i.test(r.location) ? cleanCity(r.location.split(",")[0].trim()) : null,
    work_mode: r.work_mode ?? null,
    posted_at: toIsoDate(r.posted ?? null),
    salary: r.salary,
    description: r.description,
    description_partial: !r.description,
    origin: origin?.slice(0, 60) ?? null,
    status: r.status,
    match_note: r.match_note,
    sources: [entry("manual", origin, url, now, opts.foundBy)],
    first_seen_at: now,
    last_seen_at: now,
    salary_type: "unknown",
    ...filters,
  };
}

function hostLabel(url: string): string | null {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "").split(".")[0];
    return h ? h.charAt(0).toUpperCase() + h.slice(1) : null;
  } catch {
    return null;
  }
}

function entry(source: string, origin: string | null, url: string | null, seen_at: string, found_by?: string): SourceEntry {
  return { source, ...(origin ? { origin } : {}), ...(url ? { url } : {}), seen_at, ...(found_by ? { found_by } : {}) };
}

/** Agrega la fuente nueva a `sources` solo si esa URL/origen no estaba ya (para que reimportar no crezca la lista). */
export function mergeSources(prev: SourceEntry[] | null, add: SourceEntry): SourceEntry[] | null {
  const list = prev ?? [];
  const same = list.some((s) => (add.url ? canonicalUrl(s.url) === canonicalUrl(add.url) : s.origin === add.origin && s.source === add.source));
  return same ? null : [...list, add];
}

/** Lo que se actualiza al volver a ver una vacante: visto por última vez, salario normalizado y descripción. */
function updatePatch(ex: ExistingOffer, row: Record<string, unknown>, now: string): Record<string, unknown> {
  const patch: Record<string, unknown> = { last_seen_at: now };
  const desc = row.description as string | null;
  if (desc && desc.length > (ex.description?.length ?? 0)) Object.assign(patch, { description: desc, description_partial: false });
  if (row.salary && row.salary_type === "published") {
    for (const k of Object.keys(row))
      if (k.startsWith("salary_") || k === "bonus_equity_note" || k === "fx_rate_used" || k === "fx_date" || k === "meets_threshold" || k === "decision" || k === "filter_out_reason" || k === "filters_at")
        patch[k] = row[k];
    if (!ex.salary) patch.salary = row.salary;
  }
  if (!ex.canonical_url && row.canonical_url) patch.canonical_url = row.canonical_url;
  const merged = mergeSources(ex.sources, (row.sources as SourceEntry[])[0]);
  if (merged) patch.sources = merged;
  for (const k of PROTECTED) delete patch[k];
  return patch;
}

/**
 * Decide qué hacer con cada vacante, SIN tocar la base (puro, para tests y --dry-run).
 * Capas: (a) dedupe_key, (b) URL canónica, (c) difuso (empresa + título parecido + ubicación) → se crea marcada.
 * También deduplica dentro del mismo archivo.
 */
export function planIngest(rows: { index: number; row: ManualOffer }[], existing: ExistingOffer[], opts: IngestOptions): PlanItem[] {
  const now = opts.now ?? new Date().toISOString();
  const byKey = new Map(existing.map((e) => [e.dedupe_key, e]));
  const byUrl = new Map<string, ExistingOffer>();
  for (const e of existing) {
    const c = e.canonical_url ?? canonicalUrl(e.url);
    if (c && !byUrl.has(c)) byUrl.set(c, e);
  }
  const seenKeys = new Map<string, number>();
  const seenUrls = new Map<string, number>();
  const plan: PlanItem[] = [];
  const batch: { company: string | null; title: string; location: string | null; index: number }[] = [];

  for (const { index, row: r } of rows) {
    const key = keyFor(r);
    const canon = canonicalUrl(r.url);
    const row: Record<string, unknown> = { ...offerRowFrom(r, { ...opts, now }), dedupe_key: key };
    const jsonMeets = r.meets_threshold === "verify" || r.meets_threshold === "por verificar" ? null : r.meets_threshold;
    const note =
      typeof jsonMeets === "boolean" && jsonMeets !== row.meets_threshold
        ? `meets_threshold del JSON (${String(r.meets_threshold)}) ≠ cálculo (${String(row.salary_filter)}): se usa el cálculo`
        : undefined;

    // Repetida dentro del mismo archivo
    const firstInFile = seenKeys.get(key) ?? (canon ? seenUrls.get(canon) : undefined);
    if (firstInFile !== undefined) {
      plan.push({ kind: "same_file", index, firstIndex: firstInFile });
      continue;
    }
    seenKeys.set(key, index);
    if (canon) seenUrls.set(canon, index);

    const hitKey = byKey.get(key);
    const hitUrl = canon ? byUrl.get(canon) : undefined;
    const hit = hitKey ?? hitUrl;
    if (hit) {
      plan.push({ kind: "update", index, id: hit.id, via: hitKey ? "dedupe_key" : "url", patch: updatePatch(hit, row, now), note });
      continue;
    }
    const fuzzy = existing.find((e) => isFuzzyDuplicate(r, e));
    const fuzzyInFile = !fuzzy && batch.find((b) => isFuzzyDuplicate(r, b));
    batch.push({ company: r.company, title: r.title, location: r.location, index });
    plan.push({
      kind: "insert",
      index,
      row,
      possibleDuplicateOf: fuzzy?.id ?? null,
      note: [note, fuzzy ? `Posible duplicado de "${fuzzy.title}"` : fuzzyInFile ? `Posible duplicado de la fila ${fuzzyInFile.index}` : null]
        .filter(Boolean)
        .join(". ") || undefined,
    });
  }
  return plan;
}

export interface IngestReport {
  dryRun: boolean;
  received: number;
  inserted: number;
  duplicates: number;
  possibleDuplicates: number;
  invalid: number;
  runId: string | null;
  rows: { index: number; title: string | null; result: string; detail?: string }[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/** Lee las vacantes guardadas del usuario (lo necesario para deduplicar). */
export async function loadExisting(db: Db, userId: string): Promise<ExistingOffer[]> {
  const out: ExistingOffer[] = [];
  const withCanon = "id,dedupe_key,url,canonical_url,company,title,location,description,salary,sources";
  let cols = withCanon;
  for (let from = 0; ; from += 1000) {
    let { data, error } = await db.from("offers").select(cols).eq("user_id", userId).order("created_at").range(from, from + 999);
    if (error && /canonical_url|sources/.test(error.message)) {
      cols = "id,dedupe_key,url,company,title,location,description,salary"; // antes de la migración 0009
      ({ data, error } = await db.from("offers").select(cols).eq("user_id", userId).order("created_at").range(from, from + 999));
    }
    if (error) throw new Error(`Leyendo ofertas guardadas: ${error.message}`);
    out.push(...(data ?? []).map((d: ExistingOffer) => ({ ...d, canonical_url: d.canonical_url ?? null, sources: d.sources ?? null })));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Ejecuta la ingesta: valida, planea y (si no es dry-run) escribe y registra en ingest_runs. */
export async function runIngest(
  db: Db,
  userId: string,
  input: unknown,
  opts: IngestOptions & { dryRun?: boolean; fileName?: string | null },
): Promise<IngestReport> {
  const { valid, invalid } = validateRows(input);
  const received = Array.isArray(input) ? input.length : 0;
  const existing = await loadExisting(db, userId);
  const plan = planIngest(valid, existing, opts);
  const titleOf = (i: number) => valid.find((v) => v.index === i)?.row.title ?? null;
  const report: IngestReport = {
    dryRun: Boolean(opts.dryRun),
    received,
    inserted: 0,
    duplicates: 0,
    possibleDuplicates: 0,
    invalid: invalid.length,
    runId: null,
    rows: invalid.map((e) => ({ index: e.index, title: e.title, result: "inválida", detail: e.errors.join("; ") })),
  };

  if (!opts.dryRun) {
    const { data: run } = await writeTolerant<{ data: { id: string } | null; error: { message: string } | null }>({ user_id: userId, origin: opts.origin, file_name: opts.fileName ?? null, received }, (r) =>
      db.from("ingest_runs").insert(r).select("id").single(),
    );
    report.runId = run?.id ?? null;
  }

  for (const p of plan) {
    if (p.kind === "same_file") {
      report.duplicates++;
      report.rows.push({ index: p.index, title: titleOf(p.index), result: "duplicada", detail: `repetida en el archivo (fila ${p.firstIndex})` });
      continue;
    }
    if (p.kind === "update") {
      report.duplicates++;
      if (!opts.dryRun) await updateWithCanonFallback(db, p.id, p.patch);
      report.rows.push({ index: p.index, title: titleOf(p.index), result: "duplicada", detail: `ya existía (por ${p.via === "url" ? "URL" : "empresa + puesto"}); ${opts.dryRun ? "se actualizaría" : "se actualizó"} last_seen_at${p.note ? ". " + p.note : ""}` });
      continue;
    }
    const isFuzzy = Boolean(p.possibleDuplicateOf) || /Posible duplicado/.test(p.note ?? "");
    if (isFuzzy) report.possibleDuplicates++;
    if (opts.dryRun) {
      report.inserted++;
      report.rows.push({ index: p.index, title: titleOf(p.index), result: isFuzzy ? "nueva (posible duplicado)" : "nueva", detail: describe(p.row, p.note) });
      continue;
    }
    const row: Record<string, unknown> = { ...p.row, user_id: userId, possible_duplicate_of: p.possibleDuplicateOf, ingest_run_id: report.runId };
    let res = await writeTolerant(row, (r) => db.from("offers").insert(r).select("id").single());
    if (res.error && /canonical_url/.test(res.error.message) && /duplicate|unique/i.test(res.error.message)) {
      delete row.canonical_url; // otra fila ya tiene esa URL: se crea sin ella (y se ve como posible duplicado)
      res = await writeTolerant(row, (r) => db.from("offers").insert(r).select("id").single());
    }
    if (res.error) {
      if (/duplicate|unique/i.test(res.error.message)) {
        report.duplicates++;
        report.rows.push({ index: p.index, title: titleOf(p.index), result: "duplicada", detail: "ya existía (choque con índice único)" });
      } else {
        report.invalid++;
        report.rows.push({ index: p.index, title: titleOf(p.index), result: "error", detail: res.error.message });
      }
      continue;
    }
    report.inserted++;
    if (p.possibleDuplicateOf) {
      const ex = existing.find((e) => e.id === p.possibleDuplicateOf);
      const merged = ex && mergeSources(ex.sources, (p.row.sources as SourceEntry[])[0]);
      if (merged) await writeTolerant({ sources: merged }, (r) => db.from("offers").update(r).eq("id", ex!.id));
    }
    report.rows.push({ index: p.index, title: titleOf(p.index), result: isFuzzy ? "nueva (posible duplicado)" : "nueva", detail: describe(p.row, p.note) });
  }

  if (!opts.dryRun && report.runId) {
    await writeTolerant(
      {
        inserted: report.inserted,
        duplicates: report.duplicates,
        possible_duplicates: report.possibleDuplicates,
        invalid: report.invalid,
        report: report.rows,
      },
      (r) => db.from("ingest_runs").update(r).eq("id", report.runId),
    );
  }
  report.rows.sort((a, b) => a.index - b.index);
  return report;
}

async function updateWithCanonFallback(db: Db, id: string, patch: Record<string, unknown>) {
  let res = await writeTolerant(patch, (r) => db.from("offers").update(r).eq("id", id));
  if (res.error && "canonical_url" in patch) {
    const { canonical_url: _c, ...rest } = patch;
    res = await writeTolerant(rest, (r) => db.from("offers").update(r).eq("id", id));
  }
  return res;
}

const DECISION: Record<string, string> = { ready: "lista para aplicar", review: "revisar", out: "fuera" };
function describe(row: Record<string, unknown>, note?: string): string {
  return [
    `${DECISION[String(row.decision)] ?? row.decision}`,
    `salario: ${row.salary_filter}`,
    `elegibilidad: ${row.eligibility_status}`,
    row.filter_out_reason ? `motivo: ${row.filter_out_reason}` : null,
    note,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Rellena canonical_url en ofertas viejas (antes de 0009). Si dos ofertas dan la misma URL,
 * la segunda queda sin canonical_url y marcada como possible_duplicate_of de la primera. No se borra nada.
 */
export async function backfillCanonical(db: Db, userId: string, limit = 300): Promise<number> {
  const { data, error } = await db
    .from("offers")
    .select("id,url")
    .eq("user_id", userId)
    .is("canonical_url", null)
    .is("possible_duplicate_of", null)
    .not("url", "is", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data?.length) return 0;
  let n = 0;
  for (const o of data as { id: string; url: string }[]) {
    const c = canonicalUrl(o.url);
    if (!c) continue;
    const r = await db.from("offers").update({ canonical_url: c }).eq("id", o.id);
    if (r.error && /duplicate|unique/i.test(r.error.message)) {
      const { data: holder } = await db.from("offers").select("id").eq("user_id", userId).eq("canonical_url", c).maybeSingle();
      if (holder && holder.id !== o.id) await db.from("offers").update({ possible_duplicate_of: holder.id }).eq("id", o.id);
    } else if (!r.error) n++;
  }
  return n;
}
