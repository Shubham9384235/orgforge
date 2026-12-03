/**
 * Invitation business logic: create, look up, revoke and accept.
 *
 * Kept separate from the pages/actions so it can be tested directly against
 * the database (tests/invites/*.test.ts) and so the rules live in ONE place.
 *
 * Life of an invitation:
 *   created (pending) ──> accepted      (one-time, by the invited email)
 *                    ├──> revoked       (an admin cancelled it)
 *                    └──> expired       (72 hours passed)
 */
import type { Invitation, Role } from "@prisma/client";
import { generateInviteToken, hashToken } from "@/lib/invites/tokens";
import { lockSeats, seatLimit, seatsInUse } from "@/lib/metering/seats";
import { withInviteToken, withTenant } from "@/lib/tenancy/with-tenant";

export const INVITE_TTL_HOURS = 72;

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

/** Work out the state of an invitation. Pure function: easy to unit test. */
export function inviteStatus(
  inv: Pick<Invitation, "acceptedAt" | "revokedAt" | "expiresAt">,
  now: Date = new Date(),
): InviteStatus {
  if (inv.acceptedAt) return "accepted";
  if (inv.revokedAt) return "revoked";
  if (inv.expiresAt <= now) return "expired";
  return "pending";
}

/** Errors we expect and want to show nicely to the user. */
export class InviteError extends Error {
  constructor(
    public code: "already_member" | "seat_limit",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Create an invitation. Returns the invitation row AND the plain token
 * (the only moment the plain token exists; only its hash is stored).
 * The caller must already have checked that the user may invite
 * (can(role, "member:invite")).
 */
export async function createInvitation(opts: {
  orgId: string;
  actorId: string;
  email: string; // already lowercased by the validation schema
  role: Extract<Role, "ADMIN" | "MEMBER">; // you can never invite someone as OWNER
}) {
  const token = generateInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3600_000);

  const invitation = await withTenant(
    { orgId: opts.orgId, userId: opts.actorId },
    async (tx) => {
      // Seat changes of one organisation happen one at a time (see seats.ts).
      await lockSeats(tx, opts.orgId);

      // Do not invite someone who is already in the organisation.
      const alreadyMember = await tx.membership.findFirst({
        where: { organizationId: opts.orgId, user: { email: opts.email } },
      });
      if (alreadyMember) {
        throw new InviteError(
          "already_member",
          "That person is already a member",
        );
      }

      // Cancel older pending invitations to the same email, so only the
      // newest link works (avoids a pile of valid links floating around).
      await tx.invitation.updateMany({
        where: {
          organizationId: opts.orgId,
          email: opts.email,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      // Plan limit: members + pending invitations must fit in the seats.
      // (Checked AFTER cancelling the older invite to the same email, because
      // that one no longer holds a seat.)
      const limit = await seatLimit(tx, opts.orgId);
      if (limit !== null && (await seatsInUse(tx, opts.orgId)) >= limit) {
        // Throwing rolls the whole transaction back, including the cancel above.
        throw new InviteError(
          "seat_limit",
          `Your plan allows ${limit} people (members and pending invitations). Upgrade to add more.`,
        );
      }

      const inv = await tx.invitation.create({
        data: {
          organizationId: opts.orgId,
          email: opts.email,
          role: opts.role,
          tokenHash: hashToken(token), // store the HASH only
          expiresAt,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: opts.orgId,
          actorId: opts.actorId,
          action: "invite.sent",
          targetType: "Invitation",
          targetId: inv.id,
          metadata: { email: opts.email, role: opts.role },
        },
      });
      return inv;
    },
  );

  return { invitation, token };
}

/** Cancel a pending invitation. Returns true if something was revoked. */
export async function revokeInvitation(opts: {
  orgId: string;
  actorId: string;
  invitationId: string;
}): Promise<boolean> {
  return withTenant({ orgId: opts.orgId, userId: opts.actorId }, async (tx) => {
    const res = await tx.invitation.updateMany({
      // acceptedAt:null so an already-used invitation cannot be "revoked".
      where: {
        id: opts.invitationId,
        organizationId: opts.orgId,
        acceptedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    if (res.count > 0) {
      await tx.auditLog.create({
        data: {
          organizationId: opts.orgId,
          actorId: opts.actorId,
          action: "invite.revoked",
          targetType: "Invitation",
          targetId: opts.invitationId,
        },
      });
    }
    return res.count > 0;
  });
}

/**
 * Look up an invitation from the token in the link (no login needed).
 * Returns null if the token matches nothing.
 */
export async function getInvitationByToken(token: string) {
  const tokenHash = hashToken(token);
  const inv = await withInviteToken(tokenHash, (tx) =>
    tx.invitation.findFirst({
      where: { tokenHash },
      include: { organization: { select: { id: true, name: true } } },
    }),
  );
  return inv ? { ...inv, status: inviteStatus(inv) } : null;
}

export type AcceptResult =
  | { ok: true; orgId: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "wrong_email"
        | "accepted"
        | "revoked"
        | "expired"
        | "seat_limit";
    };

/**
 * Accept an invitation as a logged-in user.
 *
 * Safety rules:
 *  1. The token must exist.
 *  2. The logged-in user's email must equal the invited email (a forwarded or
 *     leaked link is useless to anyone else).
 *  3. Single use, even if two requests arrive at the same instant: the
 *     "claim" below is ONE atomic UPDATE with the conditions in its WHERE.
 *     Postgres makes the second request wait, then re-check, and it finds
 *     acceptedAt already set, so it claims nothing.
 */
export async function acceptInvitation(opts: {
  token: string;
  userId: string;
  userEmail: string;
}): Promise<AcceptResult> {
  const tokenHash = hashToken(opts.token);

  // Step 1: find it (read-only, allowed because we hold the token).
  const inv = await withInviteToken(tokenHash, (tx) =>
    tx.invitation.findFirst({ where: { tokenHash } }),
  );
  if (!inv) return { ok: false, reason: "not_found" };

  // Step 2: right person?
  if (inv.email !== opts.userEmail.trim().toLowerCase()) {
    return { ok: false, reason: "wrong_email" };
  }

  // Step 3: now that the invitation is verified, act INSIDE its organisation.
  return withTenant(
    { orgId: inv.organizationId, userId: opts.userId },
    async (tx): Promise<AcceptResult> => {
      // Seats first (BEFORE claiming, so a refusal changes nothing).
      // The invitation itself holds a seat, so only the MEMBER count matters
      // here; someone who is already a member needs no new seat.
      await lockSeats(tx, inv.organizationId);
      const alreadyIn = await tx.membership.findFirst({
        where: { organizationId: inv.organizationId, userId: opts.userId },
      });
      const limit = await seatLimit(tx, inv.organizationId);
      if (
        !alreadyIn &&
        limit !== null &&
        (await tx.membership.count({
          where: { organizationId: inv.organizationId },
        })) >= limit
      ) {
        return { ok: false, reason: "seat_limit" };
      }

      const claimed = await tx.invitation.updateMany({
        where: {
          id: inv.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date() },
      });

      if (claimed.count === 0) {
        // Lost: find out why so we can tell the user.
        const fresh = await tx.invitation.findFirst({ where: { id: inv.id } });
        const status = fresh ? inviteStatus(fresh) : "revoked";
        return {
          ok: false,
          reason: status === "pending" ? "expired" : status,
        };
      }

      // Won: add the membership (skip if they are somehow already in).
      const existing = await tx.membership.findFirst({
        where: { organizationId: inv.organizationId, userId: opts.userId },
      });
      if (!existing) {
        await tx.membership.create({
          data: {
            organizationId: inv.organizationId,
            userId: opts.userId,
            role: inv.role,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: inv.organizationId,
          actorId: opts.userId,
          action: "invite.accepted",
          targetType: "Invitation",
          targetId: inv.id,
        },
      });
      return { ok: true, orgId: inv.organizationId };
    },
  );
}
