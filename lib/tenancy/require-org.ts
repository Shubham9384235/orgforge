/**
 * Shared "gate" for pages and actions that need a logged-in user working inside
 * an organisation. Returns everything they need, or redirects away.
 * (One helper instead of repeating these checks in every file.)
 */
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getActiveOrg } from "@/lib/tenancy/active-org";

export async function requireActiveOrg() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const active = await getActiveOrg(session.user.id);
  // Logged in but not in any organisation yet: the dashboard has the create form.
  if (!active) redirect("/dashboard");

  return {
    userId: session.user.id,
    userName: session.user.name ?? session.user.email ?? "Someone",
    org: active.org,
    role: active.role,
  };
}
