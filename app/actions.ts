"use server";

import { canonicalUrl } from "@/lib/canonical";
import { getFx } from "@/lib/fx";
import { backfillCanonical, runIngest, type IngestReport } from "@/lib/ingest";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cleanCity, cleanCompany, enrichFields } from "@/lib/enrich";
import { originFromUrl } from "@/lib/origin";
import { writeTolerant } from "@/lib/dbsafe";
import { suggestSalary } from "@/lib/salary";
import { listRoles } from "@/lib/roles";
import { chatJson } from "@/lib/openai";
import { embedCv, scoreOffer } from "@/lib/scoring";
import { isAllowed, requireUser, serverClient } from "@/lib/supabase/server";
import { dedupeKey, htmlToText } from "@/lib/text";
import { findPatterns, reviewAnswers, type PatternReport } from "@/lib/process";
import { APP_Q_KIND, APP_Q_LABEL, CHANNELS, REQUESTS, RESULTS, STAGES, STATUSES, parseMoney, type Status } from "@/lib/types";

export type FormState = { ok?: boolean; error?: string; message?: string; step?: "code" };

// ------------------------------------------------------------------
// Acceso: código de 6 dígitos por correo (funciona bien en el celular)
// ------------------------------------------------------------------

export async function sendCode(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") || "").trim().toLowerCase();
  // Respuesta idéntica para cualquier correo: no revela cuál es el permitido.
  if (!isAllowed(email)) return { step: "code", message: "Si el correo tiene acceso, te llegó un código." };
  const db = await serverClient();
  const h = await headers();
  const origin = h.get("origin") || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const { error } = await db.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) return { error: `No se pudo enviar el código: ${error.message}` };
  return { step: "code", message: "Si el correo tiene acceso, te llegó un código." };
}

export async function verifyCode(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") || "").trim().toLowerCase();
  const token = String(form.get("token") || "").replace(/\s/g, "");
  if (!isAllowed(email)) return { step: "code", error: "Código inválido o vencido." };
  const db = await serverClient();
  const { error } = await db.auth.verifyOtp({ email, token, type: "email" });
  if (error) return { step: "code", error: "Código inválido o vencido." };
  redirect("/bandeja");
}

export async function signOut() {
  const db = await serverClient();
  await db.auth.signOut();
  redirect("/login");
}

// ------------------------------------------------------------------
// Ofertas
// ------------------------------------------------------------------

export async function setStatus(id: string, status: Status) {
  if (!STATUSES.includes(status)) throw new Error("Estado inválido");
  const { db } = await requireUser();
  const { error } = await db.from("offers").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

/** Ciudad elegida por ti; si ya existe en tu histórico, copia su estado y país. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function cityFields(db: any, city: string | null): Promise<Record<string, unknown>> {
  if (!city) return { city: null };
  const c = cleanCity(city.slice(0, 80))!;
  if (/^remoto$/i.test(c)) return { city: c };
  const { data } = await db.from("offers").select("state,country").ilike("city", c).not("country", "is", null).limit(1).maybeSingle();
  return data ? { city: c, state: data.state, country: data.country } : { city: c };
}

export async function saveDetails(id: string, form: FormData) {
  const { db } = await requireUser();
  const text = (k: string) => String(form.get(k) ?? "").trim() || null;
  const date = (k: string) => {
    const v = String(form.get(k) || "");
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  const mode = String(form.get("work_mode") || "");
  const update: Record<string, unknown> = {
    notes: text("notes"),
    applied_cv_id: text("applied_cv_id"),
    deadline: date("deadline"),
    applied_at: date("applied_at"),
  };
  // Preguntas del formulario de postulación + salario pedido
  if (form.has("application_qa")) {
    let raw: unknown = [];
    try {
      raw = JSON.parse(String(form.get("application_qa") || "[]"));
    } catch {}
    const labels = new Map(Object.entries(APP_Q_LABEL).map(([k, l]) => [l.toLowerCase(), k]));
    const qa = (Array.isArray(raw) ? raw : [])
      .map((x) => {
        const t = String(x?.type ?? "").trim().toLowerCase().slice(0, 60);
        const type = t in APP_Q_LABEL ? t : labels.get(t) ?? (t || "otra");
        return {
          type,
          question: String(x?.question ?? "").trim().slice(0, 1000),
          answer: String(x?.answer ?? "").trim().slice(0, 8000),
          kind: APP_Q_KIND[type] ?? "texto",
        };
      })
      .filter((x) => x.question || x.answer)
      .slice(0, 50);
    let asked = parseMoney(String(form.get("salary_asked") || ""));
    if (asked === null) {
      const sal = qa.find((x) => x.type === "salario");
      asked = sal ? parseMoney(sal.answer) : null;
    }
    const cur = String(form.get("salary_currency") || "MXN");
    const per = String(form.get("salary_period") || "mensual");
    const ch = String(form.get("apply_channel") || "");
    Object.assign(update, {
      application_qa: qa,
      salary_asked: asked,
      salary_currency: ["MXN", "USD"].includes(cur) ? cur : "MXN",
      salary_period: ["mensual", "anual"].includes(per) ? per : "mensual",
      apply_channel: CHANNELS.some(([k]) => k === ch) ? ch : null,
    });
  }
  // Datos de la oferta (solo si vienen en el formulario)
  if (form.has("title")) {
    const title = text("title");
    if (!title) throw new Error("El puesto no puede quedar vacío");
    const url = text("url");
    if (url && !/^https?:\/\//i.test(url)) throw new Error("El link debe empezar con http:// o https://");
    Object.assign(update, {
      title,
      company: text("company"),
      company_clean: cleanCompany(text("company")),
      location: text("location"),
      url,
      salary: text("salary"),
      posted_at: date("posted_at"),
      work_mode: ["remote", "hybrid", "onsite"].includes(mode) ? mode : null,
    });
    if (form.has("city")) Object.assign(update, await cityFields(db, text("city")));
    if (form.has("origin")) update.origin = text("origin")?.slice(0, 60) ?? null;
  }
  let res = await db
    .from("offers")
    .update(form.has("title") ? { ...update, dedupe_key: dedupeKey(update.company as string | null, update.title as string) } : update)
    .eq("id", id);
  // Si al renombrar choca con otra oferta guardada, conserva la llave anterior.
  if (res.error?.code === "23505") res = await db.from("offers").update(update).eq("id", id);
  // Sin la migración 0007 aún: guarda todo lo demás.
  if (res.error && /origin/.test(res.error.message)) {
    delete update.origin;
    res = await db.from("offers").update(update).eq("id", id);
  }
  if (res.error) throw new Error(res.error.message);
  revalidatePath("/", "layout");
}

export async function rescore(id: string) {
  const { db, user } = await requireUser();
  const { data: o, error } = await db.from("offers").select("*").eq("id", id).single();
  if (error || !o) throw new Error("Oferta no encontrada");
  const scored = await scoreOffer(db, user.id, o);
  await writeTolerant(scored, (r) => db.from("offers").update(r).eq("id", id));
  revalidatePath(`/oferta/${id}`);
}

/** Vuelve a clasificar con IA: datos, tipo de contratación, salario normalizado, elegibilidad y decisión. */
export async function recomputeFilters(id: string) {
  const { db } = await requireUser();
  const { data: o } = await db.from("offers").select("id,title,company,location,work_mode,salary,description,url").eq("id", id).single();
  if (!o) throw new Error("Oferta no encontrada");
  const fields = await enrichFields(o);
  // La modalidad que ya tenía manda (enrichFields solo la rellena si faltaba). Nunca toca estado ni notas.
  const { error } = await writeTolerant(fields, (r) => db.from("offers").update(r).eq("id", id));
  if (error) throw new Error(error.message);
  revalidatePath(`/oferta/${id}`);
}

export type ImportState = { error?: string; report?: IngestReport };

/** Importa un JSON de vacantes (Muse) con tu sesión: valida, deduplica y aplica el doble filtro. */
export async function importOffers(_: ImportState, form: FormData): Promise<ImportState> {
  const { db, user } = await requireUser();
  const file = form.get("file");
  const pasted = String(form.get("json") || "").trim();
  let text = pasted;
  let fileName: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > 5_000_000) return { error: "El archivo pesa más de 5 MB." };
    text = await file.text();
    fileName = file.name;
  }
  if (!text) return { error: "Sube el archivo JSON o pégalo en el cuadro." };
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (e) {
    return { error: `No es un JSON válido: ${e instanceof Error ? e.message : e}` };
  }
  const dryRun = form.get("dry_run") === "on";
  if (!dryRun) await backfillCanonical(db, user.id, 200);
  const report = await runIngest(db, user.id, input, {
    origin: String(form.get("origin") || "muse"),
    foundBy: "Muse",
    fx: await getFx(),
    dryRun,
    fileName,
  });
  if (!dryRun) revalidatePath("/", "layout");
  return { report };
}

/** Calcula (o recalcula) la banda que paga la empresa por esta posición. */
export async function suggestSalaryFor(id: string) {
  const { db } = await requireUser();
  const { data: o } = await db.from("offers").select("*").eq("id", id).single();
  if (!o) throw new Error("Oferta no encontrada");
  const fields = await suggestSalary(o);
  const { error } = await writeTolerant(fields, (r) => db.from("offers").update(r).eq("id", id));
  if (error) throw new Error(error.message);
  revalidatePath(`/oferta/${id}`);
}

export async function deleteOffer(id: string) {
  const { db } = await requireUser();
  await db.from("offers").delete().eq("id", id);
  revalidatePath("/", "layout");
  redirect("/seguimiento");
}

/** Descarga una página y la convierte en texto (para ofertas agregadas por link). */
async function fetchPosting(url: string): Promise<string | null> {
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const res = await fetch(u, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
        "Accept-Language": "es-MX,es;q=0.9,en;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const text = htmlToText(await res.text());
    return text.length > 300 ? text.slice(0, 30000) : null;
  } catch {
    return null;
  }
}

export async function addOffer(_: FormState, form: FormData): Promise<FormState> {
  const { db, user } = await requireUser();
  const url = String(form.get("url") || "").trim() || null;
  let description = String(form.get("description") || "").trim() || null;
  let title = String(form.get("title") || "").trim();
  const company = String(form.get("company") || "").trim() || null;
  const location = String(form.get("location") || "").trim() || null;
  const status = String(form.get("status") || "por_aplicar") as Status;
  const city = String(form.get("city") || "").trim() || null;
  const postedRaw = String(form.get("posted_at") || "");
  const posted_at = /^\d{4}-\d{2}-\d{2}$/.test(postedRaw) ? postedRaw : null;
  const origin = (String(form.get("origin") || "").trim() || originFromUrl(url))?.slice(0, 60) ?? null;

  if (!url && !description) return { error: "Pega el link o el texto de la oferta." };
  if (!description && url) {
    description = await fetchPosting(url);
    if (!description)
      return {
        error:
          "No pude leer esa página (algunos portales bloquean la lectura, p. ej. LinkedIn con sesión). Copia y pega el texto de la oferta.",
      };
  }
  if (!title) {
    // Primera línea con pinta de título
    title =
      (description || "")
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.length > 3 && l.length < 120) || "Oferta sin título";
  }

  const offer = {
    source: "manual" as const,
    external_id: null,
    url,
    title,
    company,
    location,
    work_mode: null,
    posted_at,
    salary: null,
    description,
    description_partial: false,
  };
  // ¿Ya está guardada? (mismo link, o misma empresa + puesto)
  const key = dedupeKey(company, title);
  const canon = canonicalUrl(url);
  const dupe = await db
    .from("offers")
    .select("id")
    .or(url ? `dedupe_key.eq.${key},url.eq."${url.replace(/["\\]/g, "")}"` : `dedupe_key.eq.${key}`)
    .limit(1)
    .maybeSingle();
  if (dupe.data) redirect(`/oferta/${dupe.data.id}?ya=1`);
  if (canon) {
    const byCanon = await db.from("offers").select("id").eq("canonical_url", canon).limit(1).maybeSingle();
    if (byCanon.data) redirect(`/oferta/${byCanon.data.id}?ya=1`);
  }

  const scored = await scoreOffer(db, user.id, offer);
  const insert = (row: Record<string, unknown>) => db.from("offers").insert(row).select("id").single();
  const row: Record<string, unknown> = {
    ...offer,
    ...scored,
    origin,
    canonical_url: canon,
    sources: [{ source: "manual", origin, url, seen_at: new Date().toISOString() }],
    first_seen_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    user_id: user.id,
    dedupe_key: key,
    status: STATUSES.includes(status) ? status : "por_aplicar",
  };
  const { data, error } = await writeTolerant(row, insert);
  if (error || !data) return { error: error?.message ?? "No se pudo guardar" };
  // Datos normalizados (si falla, la búsqueda diaria los completa después). Lo que tú escribiste manda.
  const mine = city ? await cityFields(db, city) : {};
  let enriched: Record<string, unknown> = {};
  try {
    enriched = await enrichFields(offer);
  } catch {}
  if (Object.keys(enriched).length || Object.keys(mine).length)
    await writeTolerant({ ...enriched, ...mine }, (r) => db.from("offers").update(r).eq("id", data.id));
  revalidatePath("/", "layout");
  redirect(`/oferta/${data.id}`);
}

// ------------------------------------------------------------------
// CVs
// ------------------------------------------------------------------

async function extractText(file: File): Promise<string> {
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    const { text } = await pdfText(pdf, { mergePages: true });
    return text;
  }
  return await file.text();
}

export async function uploadCv(_: FormState, form: FormData): Promise<FormState> {
  const { db, user } = await requireUser();
  const name = String(form.get("name") || "").trim();
  const file = form.get("file");
  let content = String(form.get("content") || "").trim();
  if (!name) return { error: "Ponle un nombre al CV (p. ej. “CV Analítica”)." };
  if (!content && file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024) return { error: "El archivo pesa más de 5 MB." };
    try {
      content = (await extractText(file)).trim();
    } catch (e) {
      return { error: `No pude leer el archivo: ${e instanceof Error ? e.message : e}` };
    }
  }
  if (content.length < 200) return { error: "No encontré suficiente texto. Si es un PDF escaneado, pega el texto." };

  let embedding: string;
  try {
    embedding = await embedCv(content);
  } catch (e) {
    return { error: `No se pudo vectorizar: ${e instanceof Error ? e.message : e}` };
  }
  const { error } = await db.from("cvs").insert({ name, content, embedding, user_id: user.id });
  if (error) return { error: error.message };
  revalidatePath("/cvs");
  return { ok: true, message: `“${name}” listo y vectorizado.` };
}

export async function deleteCv(id: string) {
  const { db } = await requireUser();
  await db.from("cvs").delete().eq("id", id);
  revalidatePath("/cvs");
}

/** Vuelve a puntuar las ofertas en bandeja (útil después de subir o cambiar CVs). */
export async function rescoreInbox(): Promise<void> {
  const { db, user } = await requireUser();
  const { data } = await db.from("offers").select("*").eq("status", "nueva").order("created_at", { ascending: false }).limit(20);
  for (const o of data ?? []) {
    const scored = await scoreOffer(db, user.id, o);
    await writeTolerant(scored, (r) => db.from("offers").update(r).eq("id", o.id));
  }
  revalidatePath("/", "layout");
}


// ------------------------------------------------------------------
// Proceso: etapas de cada postulación
// ------------------------------------------------------------------

export async function saveStep(offerId: string, stepId: string | null, form: FormData) {
  const { db, user } = await requireUser();
  const stage = String(form.get("stage") || "otro");
  const result = String(form.get("result") || "pendiente");
  const date = String(form.get("happened_on") || "");
  const rating = Number(form.get("self_rating") || 0);
  const validRequests = new Set<string>(REQUESTS.map(([k]) => k));
  const qs = form.getAll("q").map(String);
  const as = form.getAll("a").map(String);
  const qa = qs
    .map((q, i) => ({ q: q.trim(), a: (as[i] ?? "").trim() }))
    .filter((x) => x.q || x.a);
  const text = (k: string) => String(form.get(k) || "").trim() || null;

  const row = {
    offer_id: offerId,
    stage: (STAGES as readonly string[]).includes(stage) ? stage : "otro",
    result: (RESULTS as readonly string[]).includes(result) ? result : "pendiente",
    happened_on: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    channel: stage === "postulacion" ? text("channel") : null,
    with_whom: text("with_whom"),
    requested: form.getAll("requested").map(String).filter((r) => validRequests.has(r)),
    qa,
    self_rating: rating >= 1 && rating <= 5 ? rating : null,
    feedback_received: text("feedback_received"),
    notes: text("notes"),
  };
  const { error } = stepId
    ? await db.from("process_steps").update(row).eq("id", stepId)
    : await db.from("process_steps").insert({ ...row, user_id: user.id });
  if (error) throw new Error(error.message);
  revalidatePath(`/oferta/${offerId}`);
  revalidatePath("/analisis");
}

export async function deleteStep(offerId: string, stepId: string) {
  const { db } = await requireUser();
  await db.from("process_steps").delete().eq("id", stepId);
  revalidatePath(`/oferta/${offerId}`);
  revalidatePath("/analisis");
}

/** La IA revisa tus respuestas de una etapa contra la oferta y tu CV. */
export async function reviewStep(offerId: string, stepId: string) {
  const { db } = await requireUser();
  const [{ data: step }, { data: offer }] = await Promise.all([
    db.from("process_steps").select("*").eq("id", stepId).single(),
    db.from("offers").select("*").eq("id", offerId).single(),
  ]);
  if (!step || !offer) throw new Error("No encontré la etapa");
  const cvId = offer.applied_cv_id ?? offer.best_cv_id;
  const { data: cv } = cvId ? await db.from("cvs").select("name,content").eq("id", cvId).maybeSingle() : { data: null };
  const feedback = await reviewAnswers(step, offer, cv);
  await db.from("process_steps").update({ ai_feedback: feedback, ai_feedback_at: new Date().toISOString() }).eq("id", stepId);
  revalidatePath(`/oferta/${offerId}`);
}

export type PatternState = { result?: PatternReport; error?: string };

/** La IA busca patrones en todas tus etapas registradas. */
export async function analyzePatterns(_: PatternState): Promise<PatternState> {
  const { db } = await requireUser();
  const [{ data: steps }, { data: offers }] = await Promise.all([
    db.from("process_steps").select("*").order("happened_on", { ascending: true }),
    db
      .from("offers")
      .select("id,title,company,status,score,source,applied_cv_id,best_cv_id,application_qa,salary_asked,salary_currency,salary_period,salary,apply_channel")
      .neq("status", "nueva"),
  ]);
  const hasAppQa = (offers ?? []).some((o) => (o.application_qa ?? []).length);
  if (!steps?.length && !hasAppQa) return { error: "Primero registra preguntas o etapas en tus ofertas." };
  try {
    return { result: await findPatterns(steps ?? [], offers ?? []) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Descarta de un jalón las ofertas de la bandeja que se están mostrando con el filtro actual. */
export async function discardMany(form: FormData) {
  const { db } = await requireUser();
  const ids = String(form.get("ids") || "")
    .split(",")
    .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
    .slice(0, 300);
  if (!ids.length) return;
  const { error } = await db.from("offers").update({ status: "descartada" }).in("id", ids).eq("status", "nueva");
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}


// ------------------------------------------------------------------
// Roles de búsqueda (qué puestos busca la búsqueda diaria)
// ------------------------------------------------------------------

const list = (v: FormDataEntryValue | null) =>
  [...new Set(String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, 30);

/** La IA propone qué escribir en los portales y qué títulos cuentan como el rol. */
async function roleTerms(name: string): Promise<{ queries: string[]; title_keywords: string[] }> {
  return chatJson(
    `Ayudas a configurar una búsqueda de empleo en México/LATAM. Para el rol que te den, propone:
- queries: 2 a 4 búsquedas para portales (LinkedIn), en inglés y español, como las escribe un reclutador.
- title_keywords: 6 a 15 frases en minúsculas que, si aparecen en el título de una vacante, la hacen de este rol (inglés y español, variantes de seniority).
Evita frases demasiado genéricas que atraparían otros roles (p. ej. "ops" solo atraparía "devops"; "manager" solo es demasiado amplio).`,
    `Rol: ${name}`,
    "role_terms",
    {
      type: "object",
      additionalProperties: false,
      required: ["queries", "title_keywords"],
      properties: {
        queries: { type: "array", items: { type: "string" } },
        title_keywords: { type: "array", items: { type: "string" } },
      },
    },
  );
}

export type RoleState = { error?: string; ok?: string };

export async function saveRole(id: string | null, _: RoleState, form: FormData): Promise<RoleState> {
  const { db, user } = await requireUser();
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Ponle nombre al rol (p. ej. “Ops”)." };
  let queries = list(form.get("queries"));
  let title_keywords = list(form.get("title_keywords")).map((k) => k.toLowerCase());
  let filled = false;
  if (!queries.length || !title_keywords.length) {
    try {
      const t = await roleTerms(name);
      if (!queries.length) queries = t.queries.slice(0, 6);
      if (!title_keywords.length) title_keywords = t.title_keywords.map((k) => k.toLowerCase()).slice(0, 30);
      filled = true;
    } catch (e) {
      return { error: `No pude sugerir búsquedas con IA: ${e instanceof Error ? e.message : e}. Escríbelas tú.` };
    }
  }
  const row = { name, queries, title_keywords, enabled: form.get("enabled") !== "off" };
  let res;
  if (id) res = await db.from("search_roles").update(row).eq("id", id);
  else {
    const existing = (await listRoles(db)) ?? [];
    res = await db.from("search_roles").insert({ ...row, user_id: user.id, position: existing.length + 1 });
  }
  if (res.error)
    return {
      error: /search_roles/.test(res.error.message)
        ? "Corre la migración 0008_roles_salary.sql en Supabase para poder editar roles."
        : res.error.code === "23505"
          ? "Ya tienes un rol con ese nombre."
          : res.error.message,
    };
  revalidatePath("/", "layout");
  return { ok: filled ? `“${name}” guardado. La IA llenó las búsquedas; revísalas.` : `“${name}” guardado.` };
}

export async function toggleRole(id: string, enabled: boolean) {
  const { db } = await requireUser();
  await db.from("search_roles").update({ enabled }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function deleteRole(id: string) {
  const { db } = await requireUser();
  await db.from("search_roles").delete().eq("id", id);
  revalidatePath("/", "layout");
}
