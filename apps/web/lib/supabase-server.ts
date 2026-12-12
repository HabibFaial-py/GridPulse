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
  // The signed-in user's database policies limit this query to their households.
  const { data, error } = await client
    .from("household_installations")
    .select("id")
    .limit(1);
  return !error && data?.length === 0 ? "/onboarding" : "/dashboard";
}
