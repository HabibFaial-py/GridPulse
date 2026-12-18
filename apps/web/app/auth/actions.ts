"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { afterSignIn, supabaseServer } from "../../lib/supabase-server";

import { validateAuthFields, type AuthAction } from "../../lib/auth-fields";

export type { AuthAction } from "../../lib/auth-fields";

export async function authenticate(
  action: AuthAction,
  _previous: string,
  form: FormData,
): Promise<string> {
  const inputs = validateAuthFields(action, form);
  if (!inputs.ok) return inputs.message;
  const { email, password } = inputs;
  const client = await supabaseServer();
  if (!client)
    return "Account access is temporarily unavailable. Please try again later.";
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL || (await headers()).get("origin");
  if (action === "login") {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error)
      return "Sign-in failed. Check your credentials and email confirmation.";
    redirect(await afterSignIn(client));
  }
  if (action === "reset") {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return "Open a valid recovery link to set a new password.";
    const { error } = await client.auth.updateUser({ password });
    if (error) return "The password could not be changed. Use a strong new password or request a fresh recovery link.";
    redirect(await afterSignIn(client));
  }
  if (!origin || !/^https?:\/\/[^/?#]+$/.test(origin))
    return "The site origin is unavailable.";
  const callback = new URL("/auth/callback", origin);
  if (action === "register") {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: callback.toString() },
    });
    if (error)
      return "Registration could not be completed. Check the address or try again.";
    if (data.session) redirect(await afterSignIn(client));
    redirect("/verify-email?flow=signup");
  }
  if (action === "recover") {
    callback.searchParams.set("flow", "recovery");
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: callback.toString(),
    });
    if (error)
      return "The recovery request could not be processed. Try again later.";
    redirect("/verify-email?flow=recovery");
  }
  if (
    action === "google" &&
    process.env.NEXT_PUBLIC_SUPABASE_GOOGLE === "true"
  ) {
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callback.toString() },
    });
    if (!error && data.url) redirect(data.url);
    return "Google sign-in is unavailable.";
  }
  return "This sign-in method is unavailable.";
}

export async function logout() {
  const client = await supabaseServer();
  if (client) {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) redirect("/account?logout=error");
  }
  redirect("/login");
}
