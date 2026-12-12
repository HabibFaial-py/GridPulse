import Link from "next/link";
import { authConfig } from "../lib/auth-config";
import { AuthForm } from "./auth-form";

export function AuthScreen({
  title,
  action,
  verification = false,
}: {
  title: string;
  action: "login" | "register" | "recover" | "reset";
  verification?: boolean;
}) {
  let configured = false;
  let notice =
    "Supabase accounts are unavailable on this installation. Guest planning and device-local history are available.";
  try {
    configured = !!authConfig();
  } catch {
    notice =
      "Set both Supabase public variables with a valid project origin to enable accounts.";
  }
  return (
    <section className="dashboard">
      <h1>{title}</h1>
      {verification && (
        <p role="status">
          The verification link could not be completed. Request a new link or
          sign in again.
        </p>
      )}
      {configured ? (
        <AuthForm
          action={action}
          google={process.env.NEXT_PUBLIC_SUPABASE_GOOGLE === "true"}
        />
      ) : (
        <div className="card notice">
          <p>{notice}</p>
          <Link className="primary-action" href="/onboarding">
            Continue as guest
          </Link>
        </div>
      )}
    </section>
  );
}
