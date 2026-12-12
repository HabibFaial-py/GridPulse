import { History } from "../../../components/history";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <History mode={await accountMode()} />;
}
