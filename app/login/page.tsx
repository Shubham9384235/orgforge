/**
 * The login page, served at /login.
 * In Next.js, a file named page.tsx inside app/login/ becomes the /login URL.
 * All the work happens in <AuthForm>; this page only picks the "login" mode.
 */
import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
