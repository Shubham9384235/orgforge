/**
 * The sign-up page, served at /signup.
 * Same form component as login, just in "signup" mode (adds the Name field and
 * calls /api/register first).
 * `?next=/some/path` says where to go afterwards (used by invitation links).
 */
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/safe-redirect";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return <AuthForm mode="signup" next={safeNext(next)} />;
}
