/**
 * INTEGRATION tests for the invitation lifecycle against the real database
 * (Docker must be running). Setup/cleanup use an admin connection that
 * ignores row-level security; the code under test uses the restricted app role.
 *
 * What we prove:
 *  - only the plain token works, and only its hash is stored
 *  - a wrong person (different email) cannot use a link
 *  - a link works once: sequentially AND when two requests race
 *  - expired and revoked links are refused
 *  - the people who may not invite cannot read other orgs' invitations
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/invites/tokens";
import {
  acceptInvitation,
  createInvitation,
  getInvitationByToken,
  InviteError,
  revokeInvitation,
} from "@/lib/invites/service";
import { withTenant } from "@/lib/tenancy/with-tenant";

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});

const run = randomUUID().slice(0, 8);
const org = `inv-org-${run}`;
const otherOrg = `inv-other-${run}`;
const owner = `inv-owner-${run}`;
const guest = `inv-guest-${run}`; // the person we will invite
const stranger = `inv-stranger-${run}`; // a different person
const guestEmail = `guest-${run}@test.local`;
const strangerEmail = `stranger-${run}@test.local`;

beforeAll(async () => {
  for (const [id, email] of [
    [owner, `owner-${run}@test.local`],
    [guest, guestEmail],
    [stranger, strangerEmail],
  ]) {
    await admin.user.create({ data: { id, email, name: id } });
  }
  for (const id of [org, otherOrg]) {
    await admin.organization.create({
      data: { id, name: id, slug: `s-${id}`, ownerId: owner },
    });
  }
  await admin.membership.create({
    data: { organizationId: org, userId: owner, role: "OWNER" },
  });
});

afterAll(async () => {
  await admin.organization.deleteMany({
    where: { id: { in: [org, otherOrg] } },
  });
  await admin.user.deleteMany({
    where: { id: { in: [owner, guest, stranger] } },
  });
  await admin.$disconnect();
  await prisma.$disconnect();
});

// Helper: make a fresh invitation for the guest.
const invite = () =>
  createInvitation({
    orgId: org,
    actorId: owner,
    email: guestEmail,
    role: "MEMBER",
  });

describe("creating invitations", () => {
  it("stores only the hash, never the token", async () => {
    const { invitation, token } = await invite();
    expect(invitation.tokenHash).toBe(hashToken(token));
    expect(invitation.tokenHash).not.toBe(token);
    const stored = await admin.invitation.findUnique({
      where: { id: invitation.id },
    });
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it("writes an audit log entry", async () => {
    const { invitation } = await invite();
    const log = await admin.auditLog.findFirst({
      where: { targetId: invitation.id, action: "invite.sent" },
    });
    expect(log?.organizationId).toBe(org);
    expect(log?.actorId).toBe(owner);
  });

  it("a newer invitation to the same email cancels the older one", async () => {
    const first = await invite();
    const second = await invite();
    expect((await getInvitationByToken(first.token))?.status).toBe("revoked");
    expect((await getInvitationByToken(second.token))?.status).toBe("pending");
  });

  it("refuses to invite someone who is already a member", async () => {
    await expect(
      createInvitation({
        orgId: org,
        actorId: owner,
        email: `owner-${run}@test.local`,
        role: "ADMIN",
      }),
    ).rejects.toBeInstanceOf(InviteError);
  });
});

describe("looking up by token", () => {
  it("finds the invitation with the real token and nothing with a fake one", async () => {
    const { token } = await invite();
    expect((await getInvitationByToken(token))?.organization.id).toBe(org);
    expect(await getInvitationByToken("not-a-real-token")).toBeNull();
  });

  it("holding a token does NOT reveal other organisations' invitations", async () => {
    const { token } = await invite();
    // As the other org's tenant, we cannot see this org's invitations at all.
    const visible = await withTenant({ orgId: otherOrg, userId: owner }, (tx) =>
      tx.invitation.findMany(),
    );
    expect(visible.map((i) => i.organizationId)).not.toContain(org);
    expect(await getInvitationByToken(token)).not.toBeNull();
  });
});

describe("accepting", () => {
  it("rejects a different email, even with a valid token", async () => {
    const { token } = await invite();
    const r = await acceptInvitation({
      token,
      userId: stranger,
      userEmail: strangerEmail,
    });
    expect(r).toEqual({ ok: false, reason: "wrong_email" });
    expect(
      await admin.membership.count({
        where: { organizationId: org, userId: stranger },
      }),
    ).toBe(0);
  });

  it("works for the invited email: creates the membership with the invited role", async () => {
    const { token } = await invite();
    const r = await acceptInvitation({
      token,
      userId: guest,
      userEmail: guestEmail.toUpperCase(),
    });
    expect(r).toEqual({ ok: true, orgId: org });
    const m = await admin.membership.findFirst({
      where: { organizationId: org, userId: guest },
    });
    expect(m?.role).toBe("MEMBER");
    expect((await getInvitationByToken(token))?.status).toBe("accepted");
  });

  it("cannot be used a second time", async () => {
    // guest is a member now (previous test), so cleanup that first.
    await admin.membership.deleteMany({
      where: { organizationId: org, userId: guest },
    });
    const { token } = await invite();
    expect(
      (await acceptInvitation({ token, userId: guest, userEmail: guestEmail }))
        .ok,
    ).toBe(true);
    const again = await acceptInvitation({
      token,
      userId: guest,
      userEmail: guestEmail,
    });
    expect(again).toEqual({ ok: false, reason: "accepted" });
  });

  it("two simultaneous accepts: exactly one wins, one membership", async () => {
    await admin.membership.deleteMany({
      where: { organizationId: org, userId: guest },
    });
    const { token } = await invite();
    const results = await Promise.all([
      acceptInvitation({ token, userId: guest, userEmail: guestEmail }),
      acceptInvitation({ token, userId: guest, userEmail: guestEmail }),
      acceptInvitation({ token, userId: guest, userEmail: guestEmail }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      await admin.membership.count({
        where: { organizationId: org, userId: guest },
      }),
    ).toBe(1);
  });

  it("refuses an expired invitation", async () => {
    await admin.membership.deleteMany({
      where: { organizationId: org, userId: guest },
    });
    const { invitation, token } = await invite();
    await admin.invitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      await acceptInvitation({ token, userId: guest, userEmail: guestEmail }),
    ).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("refuses a revoked invitation", async () => {
    const { invitation, token } = await invite();
    expect(
      await revokeInvitation({
        orgId: org,
        actorId: owner,
        invitationId: invitation.id,
      }),
    ).toBe(true);
    expect(
      await acceptInvitation({ token, userId: guest, userEmail: guestEmail }),
    ).toEqual({
      ok: false,
      reason: "revoked",
    });
  });

  it("another organisation cannot revoke this organisation's invitation", async () => {
    const { invitation } = await invite();
    const done = await revokeInvitation({
      orgId: otherOrg,
      actorId: owner,
      invitationId: invitation.id,
    });
    expect(done).toBe(false);
    expect(
      (await admin.invitation.findUnique({ where: { id: invitation.id } }))
        ?.revokedAt,
    ).toBeNull();
  });
});
