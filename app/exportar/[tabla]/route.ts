import { NextResponse } from "next/server";
import { serverClient, isAllowed } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const VIEWS: Record<string, string> = {
  postulaciones: "v_applications",
  etapas: "v_steps",
  solicitudes: "v_step_requests",
  preguntas: "v_questions",
  "preguntas-postulacion": "v_application_questions",
  ml: "v_ml_applications",
};

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Descarga una vista de análisis como CSV (abre en Excel, Google Sheets, Looker Studio, Power BI). */
export async function GET(_: Request, { params }: { params: Promise<{ tabla: string }> }) {
  const { tabla } = await params;
  const view = VIEWS[tabla];
  if (!view) return new NextResponse("No existe", { status: 404 });
  const db = await serverClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user || !isAllowed(user.email)) return new NextResponse("No autorizado", { status: 401 });

  const { data, error } = await db.from(view).select("*").limit(10000);
  if (error) return new NextResponse(`Error: ${error.message}`, { status: 500 });
  const rows = (data ?? []) as Record<string, unknown>[];
  const cols = rows.length ? Object.keys(rows[0]).filter((c) => c !== "user_id") : [];
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n");
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${tabla}_${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
