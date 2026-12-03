/**
 * One form component used for BOTH the login and signup pages.
 * `mode` decides which fields and text to show.
 *
 * "use client" (first line) = this code runs in the BROWSER, because it needs
 * interactivity (typing, clicking, showing errors). Server components, by
 * contrast, run only on the server.
 */
"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

// `next` = where to go after success (e.g. back to an invitation link).
// It is already sanitised by the page (see lib/safe-redirect.ts).
export function AuthForm({
  mode,
  next = "/dashboard",
}: {
  mode: "login" | "signup";
  next?: string;
}) {
  const router = useRouter();
  // State = values that, when changed, make React redraw the form.
  const [error, setError] = useState<string | null>(null); // message to show
  const [busy, setBusy] = useState(false); // true while waiting for the server

  // Runs when the user presses the submit button.
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); // stop the browser's default full-page form submit
    setError(null);
    setBusy(true);

    // Read what the user typed.
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    // Signup only: first create the account via our API.
    if (mode === "signup") {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), email, password }),
      });
      if (!res.ok) {
        // Show the server's message (e.g. "Email already registered").
        setError((await res.json()).error ?? "Something went wrong");
        setBusy(false);
        return;
      }
    }

    // Both modes: log in. For signup this logs the new user in right away.
    // redirect:false = we handle the result ourselves instead of Auth.js redirecting.
    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });
    setBusy(false);
    if (result?.error) {
      // Part 7: the server sends the code "rate_limited" when this person has
      // tried too many times in a short while.
      setError(
        result.code === "rate_limited"
          ? "Too many attempts. Please wait a few minutes and try again."
          : "Invalid email or password",
      );
      return;
    }
    // Success: go to the dashboard. refresh() makes server components
    // re-run so they see the new logged-in session.
    router.push(next);
    router.refresh();
  }

  // Tailwind CSS classes reused by every input (rounded border, padding...).
  const input = "w-full rounded border border-gray-300 px-3 py-2 text-black";
  return (
    <form
      onSubmit={onSubmit}
      className="mx-auto mt-24 flex max-w-sm flex-col gap-3"
    >
      <h1 className="text-2xl font-semibold">
        {mode === "login" ? "Log in" : "Create your account"}
      </h1>
      {/* The name field only exists on the signup form. */}
      {mode === "signup" && (
        <input name="name" placeholder="Name" required className={input} />
      )}
      <input
        name="email"
        type="email"
        placeholder="Email"
        required
        className={input}
      />
      <input
        name="password"
        type="password"
        placeholder="Password (min 8 characters)"
        required
        className={input}
      />
      {/* role="alert" makes screen readers announce the error. */}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {/* Disabled while busy so users cannot double-submit. */}
      <button
        disabled={busy}
        className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
      >
        {busy ? "Please wait..." : mode === "login" ? "Log in" : "Sign up"}
      </button>
      {/* Link to the other page. */}
      <a
        className="text-sm underline"
        // Keep `next` when switching between login and signup.
        href={`${mode === "login" ? "/signup" : "/login"}?next=${encodeURIComponent(next)}`}
      >
        {mode === "login"
          ? "Need an account? Sign up"
          : "Already have an account? Log in"}
      </a>
    </form>
  );
}
