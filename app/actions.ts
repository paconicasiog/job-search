"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { embedCv, scoreOffer } from "@/lib/scoring";
import { isAllowed, requireUser, serverClient } from "@/lib/supabase/server";
import { dedupeKey, htmlToText } from "@/lib/text";
import { STATUSES, type Status } from "@/lib/types";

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

export async function saveDetails(id: string, form: FormData) {
  const { db } = await requireUser();
  const cv = String(form.get("applied_cv_id") || "");
  const deadline = String(form.get("deadline") || "");
  const { error } = await db
    .from("offers")
    .update({
      notes: String(form.get("notes") || "") || null,
      applied_cv_id: cv || null,
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : null,
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/oferta/${id}`);
}

export async function rescore(id: string) {
  const { db, user } = await requireUser();
  const { data: o, error } = await db.from("offers").select("*").eq("id", id).single();
  if (error || !o) throw new Error("Oferta no encontrada");
  const scored = await scoreOffer(db, user.id, o);
  await db.from("offers").update(scored).eq("id", id);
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
    posted_at: null,
    salary: null,
    description,
    description_partial: false,
  };
  // ¿Ya está guardada? (mismo link, o misma empresa + puesto)
  const key = dedupeKey(company, title);
  const dupe = await db
    .from("offers")
    .select("id")
    .or(url ? `dedupe_key.eq.${key},url.eq."${url.replace(/["\\]/g, "")}"` : `dedupe_key.eq.${key}`)
    .limit(1)
    .maybeSingle();
  if (dupe.data) redirect(`/oferta/${dupe.data.id}?ya=1`);

  const scored = await scoreOffer(db, user.id, offer);
  const { data, error } = await db
    .from("offers")
    .insert({ ...offer, ...scored, user_id: user.id, dedupe_key: key, status: STATUSES.includes(status) ? status : "por_aplicar" })
    .select("id")
    .single();
  if (error) return { error: error.message };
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
    await db.from("offers").update(scored).eq("id", o.id);
  }
  revalidatePath("/", "layout");
}

