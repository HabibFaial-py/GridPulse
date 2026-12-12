import { Setup } from "../../../components/onboarding";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <Setup mode={await accountMode()} edit />;
}
