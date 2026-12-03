/**
 * Home page, served at "/".
 * (Replaced the default Next.js starter page, which was just boilerplate.)
 * Logged-in users are sent straight to the dashboard; visitors see two links.
 *
 * The page itself is STATIC (built once, served instantly). Only the small
 * <RedirectIfLoggedIn /> part reads the session cookie, so it sits inside a
 * <Suspense> boundary, which Next.js 16 "Cache Components" requires for
 * anything that depends on the individual request.
 */
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";

// Renders nothing; just sends logged-in users to their dashboard.
async function RedirectIfLoggedIn() {
  // auth() returns the current session, or null if nobody is logged in.
  const session = await auth();
  if (session?.user) redirect("/dashboard");
  return null;
}

export default function Home() {
  return (
    <main className="mx-auto mt-24 max-w-xl space-y-4 px-4">
      <Suspense fallback={null}>
        <RedirectIfLoggedIn />
      </Suspense>
      <h1 className="text-3xl font-semibold">OrgForge</h1>
      <p className="text-gray-600">
        A multi-tenant SaaS starter: organisations, roles, plans and billing.
      </p>
      <div className="flex gap-3">
        <Link className="rounded bg-black px-4 py-2 text-white" href="/signup">
          Sign up
        </Link>
        <Link className="rounded border px-4 py-2" href="/login">
          Log in
        </Link>
      </div>
    </main>
  );
}
