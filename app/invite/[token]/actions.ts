/**
 * Server action behind the "Accept invitation" button.
 * All real rules (right email, single use, expiry) live in
 * lib/invites/service.ts -> acceptInvitation().
 */
"use server";

import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { acceptInvitation } from "@/lib/invites/service";
import { rememberActiveOrg } from "@/lib/tenancy/active-org";

export async function acceptInviteAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");

  const session = await auth();
  if (!session?.user?.email) {
    // Not logged in: send them to log in, then back here.
    redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  }

  const result = await acceptInvitation({
    token,
    userId: session.user.id,
    userEmail: session.user.email,
  });

  if (!result.ok) {
    redirect(`/invite/${token}?error=${result.reason}`);
  }

  // Joined! Make that organisation the active one and open the dashboard.
  await rememberActiveOrg(result.orgId);
  redirect("/dashboard");
}
