/**
 * The sign-up page, served at /signup.
 * Same form component as login, just in "signup" mode (adds the Name field and
 * calls /api/register first).
 */
import { AuthForm } from "@/components/auth-form";

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
