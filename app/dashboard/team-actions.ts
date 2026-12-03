/**
 * Server actions for managing the team: invite someone / cancel an invitation.
 * Both check, in this order: logged in -> has an active org -> role allows it
 * (can()) -> input valid. Only then do they touch the database.
 */
"use server";

import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { sendEmail } from "@/lib/email/send";
import { inviteEmail } from "@/lib/email/templates";
import {
  createInvitation,
  INVITE_TTL_HOURS,
  InviteError,
  revokeInvitation,
} from "@/lib/invites/service";
import { can } from "@/lib/rbac/permissions";
import { LIMITS, limiterKey, rateLimit } from "@/lib/ratelimit";
import { getActiveOrg } from "@/lib/tenancy/active-org";
import { inviteSchema } from "@/lib/validation";

// Small helper: go back to the dashboard with a message in the URL.
function back(params: Record<string, string>): never {
  redirect(`/dashboard?${new URLSearchParams(params).toString()}`);
}

export async function inviteMember(formData: FormData) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const active = await getActiveOrg(session.user.id);
  if (!active) back({ error: "Create an organisation first" });
  // The ONE permission check (see lib/rbac/permissions.ts).
  if (!can(active.role, "member:invite")) {
    back({ error: "You do not have permission to invite people" });
  }

  // Part 7: every invitation sends an email, so cap how many one person can
  // send per hour (stops spamming strangers through our sender address).
  const limited = await rateLimit({
    key: limiterKey("invite:user", session.user.id),
    ...LIMITS.invitePerUser,
  });
  if (!limited.allowed) {
    back({ error: "You are sending invitations too fast. Try again later." });
  }

  const parsed = inviteSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) {
    back({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }

  // Create the invitation. A known problem (already a member) becomes a
  // friendly message; anything unexpected is rethrown so we notice it.
  let created;
  try {
    created = await createInvitation({
      orgId: active.org.id,
      actorId: session.user.id,
      email: parsed.data.email,
      role: parsed.data.role,
    });
  } catch (e) {
    if (e instanceof InviteError) back({ error: e.message });
    throw e;
  }

  // Build the link and try to email it. If emailing fails, the invitation
  // still exists: we show the link on the dashboard so it can be shared by hand.
  const base = process.env.AUTH_URL ?? "http://localhost:3000";
  const link = `${base}/invite/${created.token}`;
  const mail = inviteEmail({
    orgName: active.org.name,
    inviterName: session.user.name ?? session.user.email ?? "A teammate",
    role: parsed.data.role,
    link,
    hours: INVITE_TTL_HOURS,
  });
  const result = await sendEmail({ to: parsed.data.email, ...mail });

  if (result.sent) {
    back({ notice: `Invitation emailed to ${parsed.data.email}` });
  }
  back({
    notice: `Invitation created for ${parsed.data.email}, but the email could not be sent (${result.error}). Share this link yourself:`,
    inviteLink: link,
  });
}

export async function revokeInvite(formData: FormData) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const active = await getActiveOrg(session.user.id);
  if (!active || !can(active.role, "member:invite")) {
    back({ error: "You do not have permission to do that" });
  }

  await revokeInvitation({
    orgId: active.org.id,
    actorId: session.user.id,
    invitationId: String(formData.get("invitationId") ?? ""),
  });
  back({ notice: "Invitation cancelled" });
}
