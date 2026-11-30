import { NextResponse } from "next/server";

/**
 * Vercel Cron (ver vercel.json) llama esta ruta a las 6:00 am CDMX y dispara la búsqueda diaria
 * en GitHub Actions. Así no dependemos de los horarios de GitHub, que suelen retrasarse horas.
 *
 * Variables en Vercel:
 *  - CRON_SECRET: cualquier texto largo; Vercel lo manda solo en el encabezado Authorization.
 *  - GH_DISPATCH_TOKEN: token "fine-grained" de GitHub con permiso Actions: Read and write SOLO en este repo.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const token = process.env.GH_DISPATCH_TOKEN;
  const repo =
    process.env.GITHUB_REPO ||
    (process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
      ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
      : "");
  if (!token || !repo) {
    return NextResponse.json({ error: "Falta GH_DISPATCH_TOKEN o el nombre del repo" }, { status: 500 });
  }
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/daily-search.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "job-search-cron",
    },
    body: JSON.stringify({ ref: "main", inputs: { once: true } }),
  });
  if (!res.ok) {
    return NextResponse.json({ error: `GitHub respondió ${res.status}`, detail: (await res.text()).slice(0, 300) }, { status: 502 });
  }
  return NextResponse.json({ ok: true, dispatched: new Date().toISOString() });
}
