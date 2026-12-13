import { InvestmentPlanner } from "../../../components/investment-planner";
import { accountMode } from "../../../lib/supabase-server";
import "./investment.css";

export const metadata = { title: "Solar Investment Planner · GridPulse AI" };

export default async function Page() {
  return <InvestmentPlanner mode={await accountMode()} />;
}
