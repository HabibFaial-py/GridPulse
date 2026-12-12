import Link from "next/link";

export default async function VerifyEmail({
  searchParams,
}: {
  searchParams: Promise<{ flow?: string }>;
}) {
  const { flow } = await searchParams;
  const recovery = flow === "recovery";

  return (
    <section className="auth-card">
      <h1>Check your email</h1>
      <p className="auth-description">
        {recovery
          ? "If an account matches that email, you’ll receive a link to reset your password."
          : "Open the confirmation link in your email to finish setting up your account."}
      </p>
      <p className="profile-note">
        If the email takes a while, check your spam folder and make sure the
        address you entered is correct.
      </p>
      <Link className="primary-action" href="/login">
        Back to sign in
      </Link>
      <p className="auth-alternate">
        <Link
          className="text-action"
          href={recovery ? "/recover" : "/register"}
        >
          {recovery ? "Try another email" : "Return to registration"}
        </Link>
      </p>
    </section>
  );
}
