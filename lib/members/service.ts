/**
 * Managing people already inside an organisation: remove someone, leave, and
 * change a role. (Inviting new people lives in lib/invites/service.ts.)
 *
 * The rules are written ONCE here as small pure functions (no database), so
 * the dashboard page can use them to decide which buttons to show AND the
 * server uses the very same functions to decide whether to obey. The tests
 * check every combination.
 *
 * The rules, in plain words:
 *   - Nobody can remove or demote the OWNER. (An org must always have one.)
 *   - Anyone may LEAVE an organisation themselves, except the owner.
 *   - The OWNER may remove anyone (except themself).
 *   - An ADMIN may remove plain MEMBERS only (not other admins).
 *   - A MEMBER may remove nobody (except by leaving).
 *   - Only the OWNER changes roles (promote to ADMIN, demote to MEMBER).
 */
import type { Role } from "@prisma/client";
import { can } from "@/lib/rbac/permissions";
import { withTenant } from "@/lib/tenancy/with-tenant";

/** Errors we expect and show nicely to the user. */
export class MemberError extends Error {
  constructor(
    public code: "not_allowed" | "not_found",
    message: string,
  ) {
    super(message);
  }
}

/**
 * May `actor` remove `target` from the organisation? Returns null when yes, or
 * a short reason when no. `isSelf` = the actor is removing themself (leaving).
 */
export function whyCannotRemove(
  actor: Role,
  target: Role,
  isSelf: boolean,
): string | null {
  if (target === "OWNER") {
    return isSelf
      ? "The owner cannot leave. Delete the organisation or hand over ownership first."
      : "The owner cannot be removed.";
  }
  // Leaving is always fine for non-owners; it needs no special permission.
  if (isSelf) return null;
  if (!can(actor, "member:remove")) {
    return "You do not have permission to remove people.";
  }
  // Admins may only remove plain members.
  if (actor === "ADMIN" && target !== "MEMBER") {
    return "Admins can only remove members, not other admins.";
  }
  return null;
}

/** May `actor` set `target`'s role to `newRole`? null = yes, else the reason. */
export function whyCannotChangeRole(
  actor: Role,
  target: Role,
  newRole: Role,
  isSelf: boolean,
): string | null {
  if (!can(actor, "member:change_role")) {
    return "You do not have permission to change roles.";
  }
  if (actor !== "OWNER") return "Only the owner can change roles.";
  if (isSelf) return "You cannot change your own role.";
  if (target === "OWNER") return "The owner's role cannot be changed.";
  if (newRole === "OWNER") return "Ownership cannot be assigned this way.";
  return null;
}

/**
 * Remove a membership. `actorId` is the logged-in user. The actor's role and
 * the target are read from the DATABASE here (never trusted from the caller),
 * inside one transaction together with the audit entry.
 */
export async function removeMember(opts: {
  orgId: string;
  actorId: string;
  membershipId: string;
}) {
  return withTenant({ orgId: opts.orgId, userId: opts.actorId }, async (tx) => {
    const actor = await tx.membership.findFirst({
      where: { organizationId: opts.orgId, userId: opts.actorId },
    });
    // `findFirst` with the org id: a membership id from ANOTHER org is
    // invisible (and row-level security would hide it anyway).
    const target = await tx.membership.findFirst({
      where: { id: opts.membershipId, organizationId: opts.orgId },
    });
    if (!actor) throw new MemberError("not_allowed", "You are not a member.");
    if (!target) throw new MemberError("not_found", "Member not found.");

    const isSelf = target.userId === actor.userId;
    const reason = whyCannotRemove(actor.role, target.role, isSelf);
    if (reason) throw new MemberError("not_allowed", reason);

    // Deleting the row frees the seat automatically: seats are COUNTED
    // (see lib/metering/seats.ts), not stored.
    await tx.membership.delete({ where: { id: target.id } });
    await tx.auditLog.create({
      data: {
        organizationId: opts.orgId,
        actorId: opts.actorId,
        action: isSelf ? "member.left" : "member.removed",
        targetType: "User",
        targetId: target.userId,
        metadata: { role: target.role },
      },
    });
    return { removedUserId: target.userId, left: isSelf };
  });
}

/** Change a member's role (owner only, see the rules at the top). */
export async function changeMemberRole(opts: {
  orgId: string;
  actorId: string;
  membershipId: string;
  newRole: Role;
}) {
  return withTenant({ orgId: opts.orgId, userId: opts.actorId }, async (tx) => {
    const actor = await tx.membership.findFirst({
      where: { organizationId: opts.orgId, userId: opts.actorId },
    });
    const target = await tx.membership.findFirst({
      where: { id: opts.membershipId, organizationId: opts.orgId },
    });
    if (!actor) throw new MemberError("not_allowed", "You are not a member.");
    if (!target) throw new MemberError("not_found", "Member not found.");

    const reason = whyCannotChangeRole(
      actor.role,
      target.role,
      opts.newRole,
      target.userId === actor.userId,
    );
    if (reason) throw new MemberError("not_allowed", reason);

    await tx.membership.update({
      where: { id: target.id },
      data: { role: opts.newRole },
    });
    await tx.auditLog.create({
      data: {
        organizationId: opts.orgId,
        actorId: opts.actorId,
        action: "member.role_changed",
        targetType: "User",
        targetId: target.userId,
        metadata: { from: target.role, to: opts.newRole },
      },
    });
    return { userId: target.userId };
  });
}
