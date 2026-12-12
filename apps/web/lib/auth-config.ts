const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

export const authCookieOptions = {
  httpOnly: true,
  secure: process.env.NEXT_PUBLIC_SITE_URL?.startsWith("https://") ?? false,
  sameSite: "lax" as const,
};

export function authConfig() {
  if (!url && !key) return null;
  if (url && key.startsWith("sb_publishable_")) {
    try {
      const project = new URL(url);
      if (
        project.protocol === "https:" &&
        url.replace(/\/$/, "") === project.origin
      ) {
        return { url: project.origin, key };
      }
    } catch {}
  }
  throw new Error(
    "Configure an HTTPS Supabase project URL and its publishable key together.",
  );
}
