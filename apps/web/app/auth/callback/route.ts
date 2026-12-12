import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "../../../lib/supabase-server";

export async function GET(request: NextRequest) {
  const client = await supabaseServer();
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const hash = params.get("token_hash");
  const type = params.get("type");
  const recovery = type === "recovery" || params.get("flow") === "recovery";
  const verification =
    type === "email" || type === "signup" || type === "recovery";
  if (client && (code || (hash && verification))) {
    const { error } = code
      ? await client.auth.exchangeCodeForSession(code)
      : await client.auth.verifyOtp({
          token_hash: hash!,
          type: type as "email" | "signup" | "recovery",
        });
    if (!error)
      return NextResponse.redirect(
        new URL(recovery ? "/auth/reset" : "/dashboard", request.url),
      );
  }
  return NextResponse.redirect(
    new URL("/login?message=verification", request.url),
  );
}
