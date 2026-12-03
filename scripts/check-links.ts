/**
 * Vigencia: revisa si el link de cada vacante activa sigue vivo.
 *   npm run check-links            (corre después de la búsqueda diaria en GitHub Actions)
 *
 * Solo escribe link_status (vivo | posible_cerrada | no_verificado) y link_checked_at.
 * NUNCA cambia el estado de la vacante ni borra nada (tampoco las que ya aplicaste).
 * Portales que bloquean robots (LinkedIn 999/429, Cloudflare 403…) quedan "no_verificado", no "cerrada".
 */
import { adminClient } from "../lib/supabase/admin";

const CLOSED_TEXT =
  /no longer accepting applications|this job is no longer available|job (has been|is) (closed|filled|expired)|position has been filled|posting has (expired|been closed)|job not found|this position is closed|vacante (ya )?no (est[aá]|se encuentra) disponible|esta vacante (ha )?(expirado|cerrado)|la (oferta|vacante) (ya )?(no est[aá] disponible|ha finalizado|expir[oó])|ya no acepta (postulaciones|solicitudes)/i;
const BLOCKED = new Set([401, 403, 429, 999]);
const STALE_DAYS = 3;
const LIMIT = Number(process.env.CHECK_LINKS_LIMIT || 150);

export type LinkStatus = "vivo" | "posible_cerrada" | "no_verificado";

export async function checkLink(url: string): Promise<{ status: LinkStatus; detail: string }> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; job-search-link-check/1.0)", "Accept-Language": "es-MX,es;q=0.9,en;q=0.8" },
    });
    if (res.status === 404 || res.status === 410) return { status: "posible_cerrada", detail: `HTTP ${res.status}` };
    if (BLOCKED.has(res.status) || res.status >= 500) return { status: "no_verificado", detail: `HTTP ${res.status}` };
    const final = res.url || url;
    if (/[?&]error=true|\/jobs\/?$|\/careers\/?$|job-not-found|expired/i.test(final) && final !== url)
      return { status: "posible_cerrada", detail: `redirige a ${final.slice(0, 120)}` };
    const html = (await res.text()).slice(0, 400_000);
    const m = html.match(CLOSED_TEXT);
    if (m) return { status: "posible_cerrada", detail: `dice "${m[0]}"` };
    return res.ok ? { status: "vivo", detail: `HTTP ${res.status}` } : { status: "no_verificado", detail: `HTTP ${res.status}` };
  } catch (e) {
    return { status: "no_verificado", detail: e instanceof Error ? e.message.slice(0, 80) : "error" };
  }
}

async function main() {
  const userId = process.env.OWNER_USER_ID;
  if (!userId) throw new Error("Falta OWNER_USER_ID");
  const db = adminClient();
  const before = new Date(Date.now() - STALE_DAYS * 86400000).toISOString();
  const { data, error } = await db
    .from("offers")
    .select("id,title,company,url")
    .eq("user_id", userId)
    .in("status", ["nueva", "por_aplicar", "aplicada", "entrevista"])
    .not("url", "is", null)
    .or(`link_checked_at.is.null,link_checked_at.lt.${before}`)
    .order("link_checked_at", { ascending: true, nullsFirst: true })
    .limit(LIMIT);
  if (error) {
    console.log(`Vigencia omitida: ${error.message}`); // p. ej. antes de la migración 0009
    return;
  }
  const count: Record<LinkStatus, number> = { vivo: 0, posible_cerrada: 0, no_verificado: 0 };
  for (const o of data ?? []) {
    const r = await checkLink(o.url!);
    count[r.status]++;
    await db.from("offers").update({ link_status: r.status, link_checked_at: new Date().toISOString() }).eq("id", o.id);
    if (r.status === "posible_cerrada") console.log(`  posible cerrada: ${o.title} — ${o.company ?? "?"} (${r.detail})`);
    await new Promise((ok) => setTimeout(ok, 400));
  }
  console.log(`Links revisados: ${data?.length ?? 0} · vivos ${count.vivo} · posiblemente cerradas ${count.posible_cerrada} · no verificados ${count.no_verificado}`);
}

if (process.argv[1]?.endsWith("check-links.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
