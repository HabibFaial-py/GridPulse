"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "../../lib/supabase-server";

export type AuthAction = "login" | "register" | "recover" | "reset" | "google";

export async function authenticate(
  action: AuthAction,
  _previous: string,
  form: FormData,
): Promise<string> {
  const client = await supabaseServer();
  if (!client)
    return "Accounts are unavailable in this installation. Continue as a guest.";
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (email.length > 254 || password.length > 256)
    return "Check your email and password length.";
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL || (await headers()).get("origin");
  if (action === "login") {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error)
      return "Sign-in failed. Check your credentials and email confirmation.";
    redirect("/dashboard");
  }
  if (action === "reset") {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return "Open a valid recovery link to set a new password.";
    const { error } = await client.auth.updateUser({ password });
    if (error) return error.message;
    redirect("/dashboard");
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
    if (data.session) redirect("/onboarding");
    return "If the address can register, Supabase will send a confirmation link.";
  }
  if (action === "recover") {
    callback.searchParams.set("flow", "recovery");
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: callback.toString(),
    });
    if (error)
      return "The recovery request could not be processed. Try again later.";
    return "If an account exists for this address, Supabase will send a recovery link.";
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
  redirect("/");
}
