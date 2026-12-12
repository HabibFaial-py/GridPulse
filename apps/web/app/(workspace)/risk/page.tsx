import { WorkspaceDashboard } from "../../../components/workspace-dashboard";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <WorkspaceDashboard mode={await accountMode()} view="risk" />;
}
