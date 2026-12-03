/**
 * Server actions for people already in the organisation:
 * remove a member, leave the organisation, change a role.
 * The real rules live in lib/members/service.ts; these just pass the request
 * on and turn the result into a message on the dashboard.
 */
"use server";

import { redirect } from "next/navigation";
import { auth } from "@/auth";
import {
  changeMemberRole,
  MemberError,
  removeMember,
} from "@/lib/members/service";
import { getActiveOrg } from "@/lib/tenancy/active-org";

function back(params: Record<string, string>): never {
  redirect(`/dashboard?${new URLSearchParams(params).toString()}`);
}

// Shared by all three: who is asking, in which org.
async function context() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const active = await getActiveOrg(session.user.id);
  if (!active) back({ error: "Create an organisation first" });
  return { userId: session.user.id, orgId: active.org.id };
}

export async function removeMemberAction(formData: FormData) {
  const { userId, orgId } = await context();
  try {
    await removeMember({
      orgId,
      actorId: userId,
      membershipId: String(formData.get("membershipId") ?? ""),
    });
  } catch (e) {
    if (e instanceof MemberError) back({ error: e.message });
    throw e;
  }
  back({ notice: "Member removed" });
}

export async function leaveOrganisationAction(formData: FormData) {
  const { userId, orgId } = await context();
  try {
    await removeMember({
      orgId,
      actorId: userId,
      membershipId: String(formData.get("membershipId") ?? ""),
    });
  } catch (e) {
    if (e instanceof MemberError) back({ error: e.message });
    throw e;
  }
  // No longer a member: the dashboard re-checks membership and picks another org.
  back({ notice: "You left the organisation" });
}

export async function changeRoleAction(formData: FormData) {
  const { userId, orgId } = await context();
  const newRole = String(formData.get("role") ?? "");
  // Only these two values are ever allowed from a form.
  if (newRole !== "ADMIN" && newRole !== "MEMBER") {
    back({ error: "Pick a valid role" });
  }
  try {
    await changeMemberRole({
      orgId,
      actorId: userId,
      membershipId: String(formData.get("membershipId") ?? ""),
      newRole,
    });
  } catch (e) {
    if (e instanceof MemberError) back({ error: e.message });
    throw e;
  }
  back({ notice: "Role updated" });
}
