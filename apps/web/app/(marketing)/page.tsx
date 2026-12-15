import { redirect } from "next/navigation";
import { afterSignIn, supabaseServer } from "../../lib/supabase-server";

export default async function Home() {
  const client = await supabaseServer();
  if (client) {
    const { data: { user } } = await client.auth.getUser();
    if (user) redirect(await afterSignIn(client));
  }
  redirect("/login");
}
