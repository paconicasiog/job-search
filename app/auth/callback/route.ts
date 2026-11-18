import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { serverClient } from "@/lib/supabase/server";

// Por si entras con el enlace del correo en lugar del código.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const db = await serverClient();
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  let error: { message: string } | null = null;
  if (code) ({ error } = await db.auth.exchangeCodeForSession(code));
  else if (tokenHash && type) ({ error } = await db.auth.verifyOtp({ token_hash: tokenHash, type }));

  // Si falla (p. ej. abriste el enlace en otro navegador), vuelve al login con aviso
  return NextResponse.redirect(error ? `${origin}/login?enlace=1` : `${origin}/bandeja`);
}
