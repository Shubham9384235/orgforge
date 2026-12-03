/**
 * The login page, served at /login.
 * In Next.js, a file named page.tsx inside app/login/ becomes the /login URL.
 * All the work happens in <AuthForm>; this page only picks the "login" mode.
 * `?next=/some/path` says where to go after logging in (used by invitation links).
 */
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/safe-redirect";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return <AuthForm mode="login" next={safeNext(next)} />;
}
