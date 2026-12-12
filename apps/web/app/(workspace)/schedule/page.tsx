import { WorkspaceDashboard } from "../../../components/workspace-dashboard";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ analysis?: string; installation?: string }>;
}) {
  const { analysis, installation } = await searchParams;
  return (
    <WorkspaceDashboard
      mode={await accountMode()}
      view="schedule"
      analysisId={analysis}
      installation={installation}
    />
  );
}
