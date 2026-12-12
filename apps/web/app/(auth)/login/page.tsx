import { AuthScreen } from "../../../components/auth-screen";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ message?: string }>;
}) {
  return (
    <AuthScreen
      title="Sign in"
      action="login"
      verification={(await searchParams).message === "verification"}
    />
  );
}
