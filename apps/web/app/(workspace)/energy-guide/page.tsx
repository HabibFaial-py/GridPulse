import { EnergyGuide } from "../../../components/energy-guide";
import { accountMode } from "../../../lib/supabase-server";
import "./guide.css";

export const metadata = { title: "Energy Guide · GridPulse AI" };

export default async function Page() {
  return <EnergyGuide signedIn={(await accountMode()) === "account"} />;
}
