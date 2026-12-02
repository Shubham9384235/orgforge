"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    if (mode === "signup") {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), email, password }),
      });
      if (!res.ok) {
        setError((await res.json()).error ?? "Something went wrong");
        setBusy(false);
        return;
      }
    }

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });
    setBusy(false);
    if (result?.error) {
      setError("Invalid email or password");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  const input = "w-full rounded border border-gray-300 px-3 py-2 text-black";
  return (
    <form
      onSubmit={onSubmit}
      className="mx-auto mt-24 flex max-w-sm flex-col gap-3"
    >
      <h1 className="text-2xl font-semibold">
        {mode === "login" ? "Log in" : "Create your account"}
      </h1>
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
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        disabled={busy}
        className="rounded bg-black px-3 py-2 text-white disabled:opacity-50"
      >
        {busy ? "Please wait..." : mode === "login" ? "Log in" : "Sign up"}
      </button>
      <a
        className="text-sm underline"
        href={mode === "login" ? "/signup" : "/login"}
      >
        {mode === "login"
          ? "Need an account? Sign up"
          : "Already have an account? Log in"}
      </a>
    </form>
  );
}
