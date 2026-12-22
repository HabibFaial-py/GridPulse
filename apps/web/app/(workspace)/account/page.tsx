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
      <h1>My account</h1>
      <p className="profile-meta">Manage access to your account and the household data saved there.</p>
      {(await searchParams).logout === "error" && (
        <p role="alert">Sign-out could not be completed. Try again.</p>
      )}
      <div className="card notice">
        <h2>Households and preferences</h2>
        <p className="link-row">
          <Link className="primary-action" href="/settings">
            Open settings
          </Link>
          <Link className="secondary-action" href="/welcome?edit=1">
            Edit name, city and goal
          </Link>
          <Link className="secondary-action" href="/onboarding">
            Add a household
          </Link>
        </p>
        <form action={logout}>
          <button className="text-action">Sign out</button>
        </form>
      </div>
      <DeleteAccount />
    </section>
  );
}
