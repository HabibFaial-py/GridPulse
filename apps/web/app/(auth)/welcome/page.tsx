import { redirect } from "next/navigation";
import { supabaseServer } from "../../../lib/supabase-server";
import { WelcomeForm } from "../../../components/welcome-form";

export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const client = await supabaseServer();
  if (!client) redirect("/login");
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const edit = (await searchParams).edit === "1";
  const welcome = user.user_metadata?.gridpulse_welcome;
  if (!edit && (welcome?.status === "completed" || welcome?.status === "skipped")) redirect("/dashboard");
  const { data } = await client.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const field = (value: unknown) => typeof value === "string" ? value : "";
  return (
    <section className="auth-card">
      <p className="gp-eyebrow">YOUR ENERGY WORKSPACE</p>
      <h1>{edit ? "Edit your profile" : "Welcome to GridPulse"}</h1>
      <p className="auth-description">Tell us a little about yourself. All fields are optional, and you can explore the workspace without a household.</p>
      <WelcomeForm edit={edit} initial={{
        name: field(data?.display_name),
        age: field(welcome?.age_range),
        country: field(welcome?.country),
        referral: field(welcome?.referral),
      }} />
    </section>
  );
}
