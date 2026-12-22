import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig, authCookieOptions } from "./lib/auth-config";

const workspacePaths = [
  "/dashboard", "/reference", "/twin", "/copilot", "/energy-copilot", "/energy-guide", "/bills",
  "/welcome", "/onboarding", "/household", "/schedule", "/outage", "/investment",
  "/what-if", "/risk", "/history", "/historical-performance", "/settings", "/account",
];
function within(path: string, root: string) {
  return path === root || path.startsWith(root + "/");
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const workspace = workspacePaths.some((root) => within(path, root));
  const unavailable = () => workspace
    ? NextResponse.redirect(new URL("/login", request.url))
    : NextResponse.next();
  let config;
  try {
    config = authConfig();
  } catch {
    return unavailable();
  }
  if (!config) return unavailable();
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
  const { data } = await supabase.auth.getClaims();
  function go(destination: string) {
    const next = NextResponse.redirect(new URL(destination, request.url));
    for (const cookie of response.cookies.getAll()) next.cookies.set(cookie);
    next.headers.set("Cache-Control", "private, no-store");
    return next;
  }
  if (workspace && !data?.claims?.sub) return go("/login");
  // Authentication is mandatory; household setup is not a global route gate.
  // Household-specific screens show their own empty states, so the guide,
  // bills and other independent tools remain accessible before setup.
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/twin",
    "/reference",
    "/copilot",
    "/energy-copilot",
    "/energy-guide",
    "/outage",
    "/investment",
    "/historical-performance",
    "/bills",
    "/welcome",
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
