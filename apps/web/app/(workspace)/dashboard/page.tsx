import type { Metadata } from "next";
import { WorkspaceDashboard } from "../../../components/workspace-dashboard";
import { accountMode } from "../../../lib/supabase-server";

export const metadata: Metadata = { title: "Energy dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ installation?: string }>;
}) {
  return (
    <WorkspaceDashboard
      mode={await accountMode()}
      view="dashboard"
      installation={(await searchParams).installation}
    />
  );
}
