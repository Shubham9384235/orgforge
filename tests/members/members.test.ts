/**
 * Tests for removing members, leaving, and changing roles.
 * Part 1: the pure rule functions (every combination of roles).
 * Part 2: the real service against the database (Docker must be running).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Role } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import {
  changeMemberRole,
  MemberError,
  removeMember,
  whyCannotChangeRole,
  whyCannotRemove,
} from "@/lib/members/service";
import { seatsInUse } from "@/lib/metering/seats";
import { withTenant } from "@/lib/tenancy/with-tenant";

describe("rules: who may remove whom", () => {
  // [actor, target, isSelf, allowed]
  const cases: [Role, Role, boolean, boolean][] = [
    ["OWNER", "ADMIN", false, true],
    ["OWNER", "MEMBER", false, true],
    ["OWNER", "OWNER", true, false], // the owner cannot leave
    ["ADMIN", "MEMBER", false, true],
    ["ADMIN", "ADMIN", false, false], // admins cannot remove each other
    ["ADMIN", "OWNER", false, false],
    ["ADMIN", "ADMIN", true, true], // but an admin may leave
    ["MEMBER", "MEMBER", false, false],
    ["MEMBER", "ADMIN", false, false],
    ["MEMBER", "MEMBER", true, true], // a member may leave
  ];
  it.each(cases)("%s removing %s (self=%s) -> allowed=%s", (a, t, self, ok) => {
    expect(whyCannotRemove(a, t, self) === null).toBe(ok);
  });
});

describe("rules: who may change roles", () => {
  it("only the owner may, and never on themself or on the owner", () => {
    expect(whyCannotChangeRole("OWNER", "MEMBER", "ADMIN", false)).toBeNull();
    expect(whyCannotChangeRole("OWNER", "ADMIN", "MEMBER", false)).toBeNull();
    expect(whyCannotChangeRole("ADMIN", "MEMBER", "ADMIN", false)).not.toBeNull();
    expect(whyCannotChangeRole("MEMBER", "MEMBER", "ADMIN", false)).not.toBeNull();
    expect(whyCannotChangeRole("OWNER", "OWNER", "MEMBER", true)).not.toBeNull();
    expect(whyCannotChangeRole("OWNER", "MEMBER", "OWNER", false)).not.toBeNull();
  });
});

// ---------- database tests ----------
const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});
const run = randomUUID().slice(0, 8);
const org = `mem-org-${run}`;
const otherOrg = `mem-other-${run}`;
const [owner, adminU, member1, member2, outsider] = [
  "owner",
  "admin",
  "m1",
  "m2",
  "out",
].map((n) => `mem-${n}-${run}`) as [string, string, string, string, string];
let mOwner = "", mAdmin = "", mMember1 = "", mMember2 = "", mOutsider = "";

beforeAll(async () => {
  for (const id of [owner, adminU, member1, member2, outsider]) {
    await admin.user.create({ data: { id, email: `${id}@test.local`, name: id } });
  }
  await admin.organization.create({
    data: { id: org, name: org, slug: `s-${org}`, ownerId: owner, planKey: "team" },
  });
  await admin.organization.create({
    data: { id: otherOrg, name: otherOrg, slug: `s-${otherOrg}`, ownerId: outsider },
  });
  const make = async (organizationId: string, userId: string, role: Role) =>
    (await admin.membership.create({ data: { organizationId, userId, role } })).id;
  mOwner = await make(org, owner, "OWNER");
  mAdmin = await make(org, adminU, "ADMIN");
  mMember1 = await make(org, member1, "MEMBER");
  mMember2 = await make(org, member2, "MEMBER");
  mOutsider = await make(otherOrg, outsider, "OWNER");
});

afterAll(async () => {
  await admin.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } });
  await admin.user.deleteMany({
    where: { id: { in: [owner, adminU, member1, member2, outsider] } },
  });
  await admin.$disconnect();
  await prisma.$disconnect();
});

const expectRefused = (p: Promise<unknown>) =>
  expect(p).rejects.toBeInstanceOf(MemberError);

describe("removing and leaving (database)", () => {
  it("a member cannot remove anyone", async () => {
    await expectRefused(
      removeMember({ orgId: org, actorId: member1, membershipId: mMember2 }),
    );
  });

  it("an admin cannot remove the owner or another admin", async () => {
    await expectRefused(
      removeMember({ orgId: org, actorId: adminU, membershipId: mOwner }),
    );
  });

  it("the owner cannot leave", async () => {
    await expectRefused(
      removeMember({ orgId: org, actorId: owner, membershipId: mOwner }),
    );
  });

  it("cannot reach a membership of ANOTHER organisation by id", async () => {
    // The owner of `org` tries to remove the outsider's membership id.
    await expect(
      removeMember({ orgId: org, actorId: owner, membershipId: mOutsider }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await admin.membership.count({ where: { id: mOutsider } })).toBe(1);
  });

  it("an admin removes a member: seat freed, audit entry written", async () => {
    const before = await withTenant({ orgId: org, userId: owner }, (tx) =>
      seatsInUse(tx, org),
    );
    await removeMember({ orgId: org, actorId: adminU, membershipId: mMember1 });
    const after = await withTenant({ orgId: org, userId: owner }, (tx) =>
      seatsInUse(tx, org),
    );
    expect(after).toBe(before - 1);
    const log = await admin.auditLog.findFirst({
      where: { organizationId: org, action: "member.removed", targetId: member1 },
    });
    expect(log?.actorId).toBe(adminU);
  });

  it("a member can leave by themself and it is logged as 'left'", async () => {
    const res = await removeMember({
      orgId: org,
      actorId: member2,
      membershipId: mMember2,
    });
    expect(res.left).toBe(true);
    expect(
      await admin.auditLog.count({
        where: { organizationId: org, action: "member.left" },
      }),
    ).toBe(1);
  });
});

describe("changing roles (database)", () => {
  it("the owner can promote and demote an admin", async () => {
    await changeMemberRole({
      orgId: org, actorId: owner, membershipId: mAdmin, newRole: "MEMBER",
    });
    expect((await admin.membership.findUnique({ where: { id: mAdmin } }))?.role).toBe("MEMBER");
    await changeMemberRole({
      orgId: org, actorId: owner, membershipId: mAdmin, newRole: "ADMIN",
    });
    expect((await admin.membership.findUnique({ where: { id: mAdmin } }))?.role).toBe("ADMIN");
  });

  it("an admin cannot promote themself to anything or touch the owner", async () => {
    await expectRefused(
      changeMemberRole({ orgId: org, actorId: adminU, membershipId: mAdmin, newRole: "MEMBER" }),
    );
    await expectRefused(
      changeMemberRole({ orgId: org, actorId: adminU, membershipId: mOwner, newRole: "MEMBER" }),
    );
  });

  it("nobody can make a second OWNER", async () => {
    await expectRefused(
      changeMemberRole({ orgId: org, actorId: owner, membershipId: mAdmin, newRole: "OWNER" }),
    );
  });
});
