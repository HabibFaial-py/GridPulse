import { Copilot } from "../../../components/copilot";
import { accountMode } from "../../../lib/supabase-server";
import { connection } from "next/server";

export default async function Page() {
  await connection();
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  // connection() makes these labels specific to the current server request.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const days = [formatter.format(now), formatter.format(now + 86400000)];
  return <Copilot mode={await accountMode()} days={days} />;
}
