export type AuthAction = "login" | "register" | "recover" | "reset" | "google";

export const NEW_PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;
export const EMAIL_MAX = 254;

export function validateAuthFields(action: AuthAction, form: FormData):
  | { ok: true; email: string; password: string }
  | { ok: false; message: string } {
  const needsEmail = action === "login" || action === "register" || action === "recover";
  const needsPassword = action === "login" || action === "register" || action === "reset";
  const isNewPassword = action === "register" || action === "reset";
  const rawEmail = form.get("email");
  const rawPassword = form.get("password");
  const email = typeof rawEmail === "string" ? rawEmail.trim() : "";
  const password = typeof rawPassword === "string" ? rawPassword : "";
  if (needsEmail && (!email || email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+$/.test(email))) {
    return { ok: false, message: "Enter a valid email address." };
  }
  const minimum = isNewPassword ? NEW_PASSWORD_MIN : 1;
  if (needsPassword && (password.length < minimum || password.length > PASSWORD_MAX)) {
    return {
      ok: false,
      message: isNewPassword
        ? `Use a password with ${NEW_PASSWORD_MIN} to ${PASSWORD_MAX} characters.`
        : "Check your password and try again.",
    };
  }
  // Only fields that the selected action uses are passed to Auth.
  return { ok: true, email: needsEmail ? email : "", password: needsPassword ? password : "" };
}
