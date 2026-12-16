import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authConfig, authCookieOptions } from "./auth-config";

export async function supabaseServer() {
  let config;
  try {
    config = authConfig();
  } catch {
    return null;
  }
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => {
        try {
          for (const { name, value, options } of values)
            jar.set(name, value, options);
        } catch {
          /* Server Components read refreshed cookies from the proxy. */
        }
      },
    },
  });
}

export async function accountMode() {
  const client = await supabaseServer();
  if (!client) return "unconfigured";
  const {
    data: { user },
  } = await client.auth.getUser();
  return user ? "account" : "guest";
}

export async function afterSignIn(
  client: NonNullable<Awaited<ReturnType<typeof supabaseServer>>>,
) {
  // Welcome is a preference, never an authorization or household gate.
  const { data: { user } } = await client.auth.getUser();
  if (!user) return "/login";
  const welcome = user.user_metadata?.gridpulse_welcome;
  return welcome?.status === "completed" || welcome?.status === "skipped"
    ? "/dashboard"
    : "/welcome";
}
