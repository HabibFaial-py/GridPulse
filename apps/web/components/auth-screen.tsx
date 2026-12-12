import Link from "next/link";
import { authConfig } from "../lib/auth-config";
import { AuthForm } from "./auth-form";

const descriptions = {
  login: "Open your saved home settings and energy plans.",
  register: "Save your household across devices and come back to past plans.",
  recover:
    "Enter the email you use for GridPulse. We’ll send a link to reset your password.",
  reset: "Choose a new password for your GridPulse account.",
};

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
  try {
    configured = Boolean(authConfig());
  } catch {}
  return (
    <section className="auth-card">
      <h1>{title}</h1>
      <p className="auth-description">{descriptions[action]}</p>
      {verification && (
        <p className="auth-feedback" role="alert">
          This email link could not be completed. Request a new link or sign in
          again.
        </p>
      )}
      {configured ? (
        <AuthForm
          action={action}
          google={process.env.NEXT_PUBLIC_SUPABASE_GOOGLE === "true"}
        />
      ) : (
        <p className="auth-feedback" role="status">
          Account access is unavailable here. You can still create and save a
          plan on this device as a guest.
        </p>
      )}
      {action === "login" && configured && (
        <p className="auth-alternate">
          New to GridPulse?{" "}
          <Link className="text-action" href="/register">
            Create an account
          </Link>
        </p>
      )}
      {action !== "login" && action !== "reset" && (
        <p className="auth-alternate">
          Already have an account?{" "}
          <Link className="text-action" href="/login">
            Sign in
          </Link>
        </p>
      )}
      {action !== "reset" && (
        <Link className="auth-guest" href="/onboarding">
          Continue as guest
        </Link>
      )}
    </section>
  );
}
