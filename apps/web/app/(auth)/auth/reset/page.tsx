import { redirect } from "next/navigation";
import { AuthScreen } from "../../../../components/auth-screen";
import { supabaseServer } from "../../../../lib/supabase-server";

export default async function Page() {
  const client = await supabaseServer();
  if (client && !(await client.auth.getUser()).data.user) redirect("/recover");
  return <AuthScreen title="Set a new password" action="reset" />;
}
