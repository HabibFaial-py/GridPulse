import { ElectricityBills } from "../../../components/smartscan/electricity-bills";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <ElectricityBills mode={await accountMode()} />;
}
