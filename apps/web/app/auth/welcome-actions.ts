"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "../../lib/supabase-server";

import { goals, locations } from "../../lib/personalization";

const ages = ["", "Under 18", "18–24", "25–34", "35–44", "45–54", "55–64", "65+", "Prefer not to say"];
const referrals = ["", "Social media", "Friend or family", "Search engine", "University", "GitHub", "Other", "Prefer not to say"];

export async function saveWelcome(_previous: string, form: FormData): Promise<string> {
  const client = await supabaseServer();
  if (!client) return "Account access is temporarily unavailable.";
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const skip = form.get("intent") === "skip";
  const name = String(form.get("name") ?? "").trim();
  const city = String(form.get("city") ?? "");
  const goal = String(form.get("goal") ?? "");
  if (!skip && ((city && !locations.some(item => item.city === city)) || (goal && !goals.includes(goal))))
    return "Choose a listed city and goal, or leave them blank.";
  const age = String(form.get("age") ?? "");
  const country = String(form.get("country") ?? "").trim();
  const referral = String(form.get("referral") ?? "");
  if (!skip && (name.length > 80 || country.length > 80 || !ages.includes(age) || !referrals.includes(referral)))
    return "Check your profile fields and try again.";
  if (!skip) {
    // Use the existing owner-scoped profiles table for the canonical display name.
    const { data: profile, error: readError } = await client.from("profiles").select("id").eq("id", user.id).maybeSingle();
    if (readError) return "Your profile could not be loaded. Please try again.";
    const result = profile
      ? await client.from("profiles").update({ display_name: name }).eq("id", user.id)
      : await client.from("profiles").insert({ id: user.id, display_name: name });
    if (result.error) return "Your display name could not be saved. Please try again.";
  }
  // Self-reported metadata is for presentation only. Never use it for authorization or AI eligibility.
  const welcome = skip
    ? { status: "skipped" }
    : { status: "completed", age_range: age, country, referral, ...(city && { city }), ...(goal && { goal }) };
  const { error } = await client.auth.updateUser({ data: { gridpulse_welcome: welcome } });
  if (error) return "Your welcome preferences could not be saved. Please try again.";
  if (form.get("intent") === "setup") redirect("/onboarding");
  redirect("/dashboard");
}
