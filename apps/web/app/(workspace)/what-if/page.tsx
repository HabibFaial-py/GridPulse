import { Scenario } from "../../../components/scenario";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <Scenario mode={await accountMode()} />;
}
