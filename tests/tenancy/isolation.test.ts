/**
 * TENANT ISOLATION TESTS: the answer to PDF question 2
 * ("How do you guarantee a user in Org A can never read Org B's rows?").
 *
 * This is an INTEGRATION test: it talks to the real Postgres database (so
 * Docker must be running: `docker compose up -d`).
 *
 * Two database connections are used on purpose:
 *   - `admin`  : superuser; ignores row-level security. Used ONLY to set up and
 *                clean up test data and to double-check results.
 *   - the app's own `prisma` (lib/db.ts): the restricted role the real app uses.
 *                All attacks are made through this one, via withTenant/withUser.
 *
 * Story: two companies, Org A (user A) and Org B (user B), each with one row
 * in every tenant table. Then, as user A, we try to read / change / delete /
 * create Org B's data. Every attempt must fail.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import { withTenant, withUser, type Tx } from "@/lib/tenancy/with-tenant";

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});

// Unique ids per run so a failed earlier run can never collide with this one.
const run = randomUUID().slice(0, 8);
const A = { org: `orgA-${run}`, user: `userA-${run}` };
const B = { org: `orgB-${run}`, user: `userB-${run}` };

// ids of the rows we create, so tests can aim at "B's row" precisely
const rows = {
  A: {} as Record<string, string>,
  B: {} as Record<string, string>,
};

/** Create a full set of data for one organisation (as admin, bypassing RLS). */
async function seed(side: "A" | "B", t: { org: string; user: string }) {
  await admin.user.create({
    data: { id: t.user, email: `${t.user}@test.local`, name: side },
  });
  await admin.organization.create({
    data: {
      id: t.org,
      name: `Org ${side}`,
      slug: `slug-${t.org}`,
      ownerId: t.user,
    },
  });
  const membership = await admin.membership.create({
    data: { organizationId: t.org, userId: t.user, role: "OWNER" },
  });
  const project = await admin.project.create({
    data: { organizationId: t.org, name: `P-${side}`, createdBy: t.user },
  });
  const note = await admin.note.create({
    data: {
      organizationId: t.org,
      projectId: project.id,
      body: `secret-${side}`,
      createdBy: t.user,
    },
  });
  const invitation = await admin.invitation.create({
    data: {
      organizationId: t.org,
      email: `invitee-${side}@test.local`,
      role: "MEMBER",
      tokenHash: `hash-${t.org}`,
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  const auditLog = await admin.auditLog.create({
    data: { organizationId: t.org, action: "test.seed" },
  });
  rows[side] = {
    membership: membership.id,
    project: project.id,
    note: note.id,
    invitation: invitation.id,
    auditLog: auditLog.id,
  };
}

beforeAll(async () => {
  await seed("A", A);
  await seed("B", B);
});

afterAll(async () => {
  // Deleting the organisations cascades to all their tenant rows.
  await admin.organization.deleteMany({
    where: { id: { in: [A.org, B.org] } },
  });
  await admin.user.deleteMany({ where: { id: { in: [A.user, B.user] } } });
  await admin.$disconnect();
  await prisma.$disconnect();
});

/**
 * One entry per tenant table. Each says how to: list all rows, find by id,
 * update by id, delete by id, and create a new row inside a given org.
 * `updateMany`/`deleteMany` return how many rows they touched: for a row we
 * are not allowed to see, that number must be 0.
 */
type TableCase = {
  name: string;
  listOrgIds: (tx: Tx) => Promise<string[]>;
  find: (tx: Tx, id: string) => Promise<unknown>;
  update: (tx: Tx, id: string) => Promise<number>;
  remove: (tx: Tx, id: string) => Promise<number>;
  create: (tx: Tx, orgId: string) => Promise<unknown>;
  stillExists: (id: string) => Promise<boolean>; // checked as admin
};

const tables: TableCase[] = [
  {
    name: "Membership",
    listOrgIds: async (tx) =>
      (await tx.membership.findMany()).map((r) => r.organizationId),
    find: (tx, id) => tx.membership.findFirst({ where: { id } }),
    update: async (tx, id) =>
      (
        await tx.membership.updateMany({
          where: { id },
          data: { role: "ADMIN" },
        })
      ).count,
    remove: async (tx, id) =>
      (await tx.membership.deleteMany({ where: { id } })).count,
    create: (tx, orgId) =>
      tx.membership.create({
        data: { organizationId: orgId, userId: A.user, role: "OWNER" },
      }),
    stillExists: async (id) =>
      !!(await admin.membership.findUnique({ where: { id } })),
  },
  {
    name: "Invitation",
    listOrgIds: async (tx) =>
      (await tx.invitation.findMany()).map((r) => r.organizationId),
    find: (tx, id) => tx.invitation.findFirst({ where: { id } }),
    update: async (tx, id) =>
      (
        await tx.invitation.updateMany({
          where: { id },
          data: { role: "ADMIN" },
        })
      ).count,
    remove: async (tx, id) =>
      (await tx.invitation.deleteMany({ where: { id } })).count,
    create: (tx, orgId) =>
      tx.invitation.create({
        data: {
          organizationId: orgId,
          email: "x@test.local",
          role: "MEMBER",
          tokenHash: `evil-${randomUUID()}`,
          expiresAt: new Date(),
        },
      }),
    stillExists: async (id) =>
      !!(await admin.invitation.findUnique({ where: { id } })),
  },
  {
    name: "AuditLog",
    listOrgIds: async (tx) =>
      (await tx.auditLog.findMany()).map((r) => r.organizationId),
    find: (tx, id) => tx.auditLog.findFirst({ where: { id } }),
    update: async (tx, id) =>
      (
        await tx.auditLog.updateMany({
          where: { id },
          data: { action: "hacked" },
        })
      ).count,
    remove: async (tx, id) =>
      (await tx.auditLog.deleteMany({ where: { id } })).count,
    create: (tx, orgId) =>
      tx.auditLog.create({ data: { organizationId: orgId, action: "evil" } }),
    stillExists: async (id) =>
      !!(await admin.auditLog.findUnique({ where: { id } })),
  },
  {
    name: "Project",
    listOrgIds: async (tx) =>
      (await tx.project.findMany()).map((r) => r.organizationId),
    find: (tx, id) => tx.project.findFirst({ where: { id } }),
    update: async (tx, id) =>
      (await tx.project.updateMany({ where: { id }, data: { name: "hacked" } }))
        .count,
    remove: async (tx, id) =>
      (await tx.project.deleteMany({ where: { id } })).count,
    create: (tx, orgId) =>
      tx.project.create({
        data: { organizationId: orgId, name: "evil", createdBy: A.user },
      }),
    stillExists: async (id) =>
      !!(await admin.project.findUnique({ where: { id } })),
  },
  {
    name: "Note",
    listOrgIds: async (tx) =>
      (await tx.note.findMany()).map((r) => r.organizationId),
    find: (tx, id) => tx.note.findFirst({ where: { id } }),
    update: async (tx, id) =>
      (await tx.note.updateMany({ where: { id }, data: { body: "hacked" } }))
        .count,
    remove: async (tx, id) =>
      (await tx.note.deleteMany({ where: { id } })).count,
    create: (tx, orgId) =>
      tx.note.create({
        data: {
          organizationId: orgId,
          projectId: rows.B.project, // even attaching to B's real project
          body: "evil",
          createdBy: A.user,
        },
      }),
    stillExists: async (id) =>
      !!(await admin.note.findUnique({ where: { id } })),
  },
];

// Key into `rows` for each table name.
const rowKey: Record<string, string> = {
  Membership: "membership",
  Invitation: "invitation",
  AuditLog: "auditLog",
  Project: "project",
  Note: "note",
};

describe("the app database role is restricted", () => {
  it("is not a superuser and cannot bypass row-level security", async () => {
    // If this fails, every other test below would prove nothing, because a
    // superuser ignores row-level security.
    const result = await prisma.$queryRaw<
      { rolsuper: boolean; rolbypassrls: boolean }[]
    >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(result[0].rolsuper).toBe(false);
    expect(result[0].rolbypassrls).toBe(false);
  });
});

describe.each(tables)("tenant isolation on $name", (t) => {
  const ctxA = { orgId: A.org, userId: A.user };

  it("as Org A, lists ONLY Org A rows", async () => {
    const orgIds = await withTenant(ctxA, (tx) => t.listOrgIds(tx));
    expect(orgIds.length).toBeGreaterThan(0); // we do see our own data
    expect(new Set(orgIds)).toEqual(new Set([A.org])); // and nothing else
  });

  it("as Org A, cannot find Org B's row by its exact id", async () => {
    const found = await withTenant(ctxA, (tx) =>
      t.find(tx, rows.B[rowKey[t.name]]),
    );
    expect(found).toBeNull();
  });

  it("as Org A, cannot update Org B's row", async () => {
    const count = await withTenant(ctxA, (tx) =>
      t.update(tx, rows.B[rowKey[t.name]]),
    );
    expect(count).toBe(0);
  });

  it("as Org A, cannot delete Org B's row (and it still exists)", async () => {
    const count = await withTenant(ctxA, (tx) =>
      t.remove(tx, rows.B[rowKey[t.name]]),
    );
    expect(count).toBe(0);
    expect(await t.stillExists(rows.B[rowKey[t.name]])).toBe(true);
  });

  it("as Org A, cannot create a row that belongs to Org B", async () => {
    await expect(
      withTenant(ctxA, (tx) => t.create(tx, B.org)),
    ).rejects.toThrow();
  });

  it("with NO tenant context at all, sees zero rows (fails safe)", async () => {
    // Deliberately bypass our helpers and use the raw client.
    const orgIds = await prisma.$transaction((tx) => t.listOrgIds(tx));
    expect(orgIds).toEqual([]);
  });
});

describe("membership special rules", () => {
  it("withUser shows a user only THEIR OWN memberships", async () => {
    const mine = await withUser(A.user, (tx) => tx.membership.findMany());
    expect(mine.map((m) => m.organizationId)).toEqual([A.org]);
  });

  it("a user cannot add themselves to someone else's organisation", async () => {
    // The classic attack: "make me an OWNER of Org A".
    await expect(
      withUser(B.user, (tx) =>
        tx.membership.create({
          data: { organizationId: A.org, userId: B.user, role: "OWNER" },
        }),
      ),
    ).rejects.toThrow();
    // Double-check as admin that nothing was written.
    expect(
      await admin.membership.count({
        where: { organizationId: A.org, userId: B.user },
      }),
    ).toBe(0);
  });

  it("withTenant refuses to run without ids", async () => {
    await expect(
      withTenant({ orgId: "", userId: A.user }, async () => 1),
    ).rejects.toThrow();
  });
});
