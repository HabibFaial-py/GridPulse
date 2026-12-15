import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "../../../../lib/supabase-server";

const paths =
  /^(?:bills(?:\/[0-9a-f-]{36})?|copilot\/(?:capabilities|turns|(?:plans|progress)\/[0-9a-f-]{36}|proposals\/[0-9a-f-]{36}(?:\/confirm)?)|guide\/answer|preferences|notifications(?:\/test)?|delete|installations(?:\/[0-9a-f-]{36}(?:\/analyses)?)?|analyses(?:\/[0-9a-f-]{36})?)$/;
const failure = (message: string, status: number) =>
  NextResponse.json({ error: { message } }, { status });

async function forward(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const path = (await context.params).path.join("/");
  if (!paths.test(path)) return failure("Unknown resource.", 404);
  const writable = request.method !== "GET";
  if (
    writable &&
    request.headers.get("origin") !==
      (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin)
  ) {
    return failure("Request origin is not allowed.", 403);
  }
  const client = await supabaseServer();
  if (!client) return failure("Supabase accounts are unavailable.", 503);
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user)
    return failure("Sign in to use cloud history and household storage.", 401);
  // Access token is transport only. getUser above and FastAPI independently authenticate it.
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session || session.user.id !== user.id)
    return failure("Please sign in again.", 401);
  let body: Uint8Array | undefined;
  if (writable && request.body) {
    const reader = request.body.getReader();
    const bounded = new Uint8Array(65536);
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > bounded.length) {
        await reader.cancel();
        return failure("Request exceeds 64 KiB.", 413);
      }
      bounded.set(value, length);
      length += value.length;
    }
    body = bounded.slice(0, length);
  }
  const origin =
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const url = new URL("/api/v1/account/" + path, origin);
  url.search = request.nextUrl.search;
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: {
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: body?.buffer as ArrayBuffer | undefined,
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(115_000)]),
    });
    if (path === "delete" && response.ok) {
      await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return failure("The account API is temporarily unavailable.", 503);
  }
}

export {
  forward as GET,
  forward as PATCH,
  forward as POST,
  forward as PUT,
  forward as DELETE,
};
