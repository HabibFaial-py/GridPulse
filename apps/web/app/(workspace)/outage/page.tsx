import { OutagePlanner } from "../../../components/outage-planner";
import { accountMode } from "../../../lib/supabase-server";

export const metadata = { title: "Outage Planner" };
export default async function Page() {
  return <OutagePlanner mode={await accountMode()} />;
}
