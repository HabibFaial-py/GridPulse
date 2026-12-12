import { SettingsPanel } from "../../../components/settings-panel";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <SettingsPanel mode={await accountMode()} />;
}
