import { EnergyCopilot } from "../../../components/energy-copilot";
import { accountMode } from "../../../lib/supabase-server";
import "./agent.css";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string }>;
}) {
  return (
    <EnergyCopilot
      signedIn={(await accountMode()) === "account"}
      topic={(await searchParams).topic}
    />
  );
}
