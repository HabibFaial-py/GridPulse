import {
  CostCalculator,
  OutagePlanner,
} from "../../../components/outage-planner";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return (
    <>
      <OutagePlanner mode={await accountMode()} calculator />
      <CostCalculator />
    </>
  );
}
