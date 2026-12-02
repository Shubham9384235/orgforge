import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  return (
    <main className="mx-auto mt-24 max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">
        Welcome, {session.user.name ?? session.user.email}
      </h1>
      <p className="text-sm text-gray-600">
        You are signed in. Organisations come next.
      </p>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <button className="rounded border px-3 py-2">Log out</button>
      </form>
    </main>
  );
}
