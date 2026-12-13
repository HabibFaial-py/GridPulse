import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig, authCookieOptions } from "./lib/auth-config";

export async function proxy(request: NextRequest) {
  let config;
  try {
    config = authConfig();
  } catch {
    return NextResponse.next();
  }
  if (!config) return NextResponse.next();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        for (const { name, value } of values) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of values)
          response.cookies.set(name, value, options);
        if (headers)
          for (const [name, value] of Object.entries(headers))
            response.headers.set(name, String(value));
      },
    },
  });
  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/copilot",
    "/energy-copilot",
    "/bills",
    "/onboarding",
    "/household",
    "/schedule",
    "/what-if",
    "/risk",
    "/history",
    "/settings",
    "/account/:path*",
    "/api/cloud/:path*",
    "/login",
    "/register",
    "/recover",
    "/auth/reset",
  ],
};
