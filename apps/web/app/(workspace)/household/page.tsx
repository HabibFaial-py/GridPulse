import Link from "next/link";
import { Setup } from "../../../components/onboarding";
import { accountMode } from "../../../lib/supabase-server";

export default async function Page() {
  return <>
    <Setup mode={await accountMode()} edit />
    <p><Link className="secondary-action" href="/investment">Compare solar and battery upgrades</Link></p>
  </>;
}
