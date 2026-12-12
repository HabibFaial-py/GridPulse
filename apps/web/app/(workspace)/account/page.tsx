import Link from "next/link";
import { redirect } from "next/navigation";
import { accountMode } from "../../../lib/supabase-server";
import { logout } from "../../auth/actions";
import { DeleteAccount } from "../../../components/delete-account";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ logout?: string }>;
}) {
  const mode = await accountMode();
  if (mode !== "account") redirect("/login");
  return (
    <section className="dashboard product">
      <h1>Account</h1>
      {(await searchParams).logout === "error" && (
        <p role="alert">Sign-out could not be completed. Try again.</p>
      )}
      <div className="card notice">
        <p>Manage your cloud households, analysis history and preferences.</p>
        <p className="link-row">
          <Link className="secondary-action" href="/settings">
            Account settings
          </Link>
          <Link className="secondary-action" href="/onboarding">
            Add a household
          </Link>
        </p>
        <form action={logout}>
          <button className="primary-action">Sign out</button>
        </form>
      </div>
      <DeleteAccount />
    </section>
  );
}
