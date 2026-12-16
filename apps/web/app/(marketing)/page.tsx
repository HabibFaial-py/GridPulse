import { redirect } from "next/navigation";
import { afterSignIn, supabaseServer } from "../../lib/supabase-server";

export default async function Home() {
  const client = await supabaseServer();
  if (client) redirect(await afterSignIn(client));
  redirect("/login");
}
