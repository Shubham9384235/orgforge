/**
 * INTEGRATION tests for usage metering and seat limits (real database).
 *
 * The star test: 20 requests race for 5 slots; exactly 5 must win.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import {
  LimitError,
  consume,
  getUsage,
  periodStartFor,
  release,
} from "@/lib/metering/usage";
import { createInvitation, InviteError } from "@/lib/invites/service";
import { withTenant } from "@/lib/tenancy/with-tenant";

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});

const run = randomUUID().slice(0, 8);
const orgA = `use-a-${run}`;
const orgB = `use-b-${run}`;
const user = `use-user-${run}`;
const ctxA = { orgId: orgA, userId: user };
const ctxB = { orgId: orgB, userId: user };

beforeAll(async () => {
  await admin.user.create({ data: { id: user, email: `${user}@test.local` } });
  for (const id of [orgA, orgB]) {
    await admin.organization.create({
      data: { id, name: id, slug: `s-${id}`, ownerId: user, planKey: "free" },
    });
  }
  await admin.membership.create({
    data: { organizationId: orgA, userId: user, role: "OWNER" },
  });
});

afterAll(async () => {
  await admin.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  await admin.user.delete({ where: { id: user } });
  await admin.$disconnect();
  await prisma.$disconnect();
});

const usedOf = async (orgId: string, metric: string) =>
  (
    await admin.usageCounter.findFirst({
      where: { organizationId: orgId, metric },
    })
  )?.used ?? 0;

describe("consume() on the Free plan (3 projects)", () => {
  it("allows up to the limit, then refuses with a clear error", async () => {
    for (let i = 1; i <= 3; i++) {
      const used = await withTenant(ctxA, (tx) =>
        consume(tx, { orgId: orgA, planKey: "free", metric: "projects" }),
      );
      expect(used).toBe(i);
    }
    await expect(
      withTenant(ctxA, (tx) =>
        consume(tx, { orgId: orgA, planKey: "free", metric: "projects" }),
      ),
    ).rejects.toBeInstanceOf(LimitError);
    expect(await usedOf(orgA, "projects")).toBe(3); // the refused call changed nothing
  });

  it("release() gives a slot back, and never goes below zero", async () => {
    await withTenant(ctxA, (tx) =>
      release(tx, { orgId: orgA, metric: "projects" }),
    );
    expect(await usedOf(orgA, "projects")).toBe(2);
    for (let i = 0; i < 5; i++) {
      await withTenant(ctxA, (tx) =>
        release(tx, { orgId: orgA, metric: "projects" }),
      );
    }
    expect(await usedOf(orgA, "projects")).toBe(0);
  });
});

describe("races", () => {
  it("20 simultaneous requests for 5 slots: exactly 5 succeed", async () => {
    // Pro has 20 projects; use a metric with a small limit instead: Free notes
    // is 100, so first pre-fill 95 as admin, leaving exactly 5 slots.
    await admin.usageCounter.create({
      data: {
        organizationId: orgB,
        metric: "notes",
        periodStart: periodStartFor("notes"),
        used: 95,
      },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        withTenant(ctxB, (tx) =>
          consume(tx, { orgId: orgB, planKey: "free", metric: "notes" }),
        ),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(
      results.filter(
        (r) => r.status === "rejected" && r.reason instanceof LimitError,
      ),
    ).toHaveLength(15);
    expect(await usedOf(orgB, "notes")).toBe(100); // never 101+
  });

  it("if the action fails after consume(), the counter rolls back", async () => {
    const before = await usedOf(orgA, "notes");
    await expect(
      withTenant(ctxA, async (tx) => {
        await consume(tx, { orgId: orgA, planKey: "free", metric: "notes" });
        throw new Error("note insert failed");
      }),
    ).rejects.toThrow("note insert failed");
    expect(await usedOf(orgA, "notes")).toBe(before);
  });
});

describe("isolation and reporting", () => {
  it("one organisation cannot see another's counters", async () => {
    const seenFromA = await withTenant(ctxA, (tx) =>
      tx.usageCounter.findMany(),
    );
    expect(seenFromA.every((c) => c.organizationId === orgA)).toBe(true);
  });

  it("getUsage reports state: warn at 80%, full at 100%", async () => {
    // orgB notes = 100/100 from the race test
    const lines = await withTenant(ctxB, (tx) =>
      getUsage(tx, { orgId: orgB, planKey: "free" }),
    );
    const notes = lines.find((l) => l.metric === "notes")!;
    expect(notes.used).toBe(100);
    expect(notes.state).toBe("full");
    expect(notes.percent).toBe(100);
    // Same usage on the Pro plan (limit 2000) is fine.
    const onPro = await withTenant(ctxB, (tx) =>
      getUsage(tx, { orgId: orgB, planKey: "pro" }),
    );
    expect(onPro.find((l) => l.metric === "notes")!.state).toBe("ok");
    // 80 of 100 -> warn
    await admin.usageCounter.updateMany({
      where: { organizationId: orgB, metric: "notes" },
      data: { used: 80 },
    });
    const warn = await withTenant(ctxB, (tx) =>
      getUsage(tx, { orgId: orgB, planKey: "free" }),
    );
    expect(warn.find((l) => l.metric === "notes")!.state).toBe("warn");
  });
});

describe("seat limit (Free = 2 people)", () => {
  it("the owner + one pending invite fill the seats; a third is refused", async () => {
    // orgA has 1 member (owner). First invite fits (1 + 1 = 2).
    await createInvitation({
      orgId: orgA,
      actorId: user,
      email: `x1-${run}@test.local`,
      role: "MEMBER",
    });
    // Second invite to a DIFFERENT email would make 3 seats.
    await expect(
      createInvitation({
        orgId: orgA,
        actorId: user,
        email: `x2-${run}@test.local`,
        role: "MEMBER",
      }),
    ).rejects.toMatchObject({ code: "seat_limit" });
    await expect(
      createInvitation({
        orgId: orgA,
        actorId: user,
        email: `x2-${run}@test.local`,
        role: "MEMBER",
      }),
    ).rejects.toBeInstanceOf(InviteError);
  });

  it("re-inviting the SAME email replaces the old invite and still fits", async () => {
    await expect(
      createInvitation({
        orgId: orgA,
        actorId: user,
        email: `x1-${run}@test.local`,
        role: "ADMIN",
      }),
    ).resolves.toBeDefined();
  });

  it("upgrading the plan makes room", async () => {
    await admin.organization.update({
      where: { id: orgA },
      data: { planKey: "pro" },
    });
    await expect(
      createInvitation({
        orgId: orgA,
        actorId: user,
        email: `x2-${run}@test.local`,
        role: "MEMBER",
      }),
    ).resolves.toBeDefined();
  });
});
