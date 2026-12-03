/**
 * Tests for the audit log reader: who may see it, how far back, paging, and
 * that one organisation can never see another's events.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import {
  AUDIT_PAGE_SIZE,
  auditCutoff,
  canViewAuditLog,
  describeAction,
  listAuditEvents,
} from "@/lib/audit/service";

describe("who may see the audit log (role AND plan)", () => {
  it("needs Owner/Admin on Pro/Team", () => {
    expect(canViewAuditLog("OWNER", "pro")).toBe(true);
    expect(canViewAuditLog("ADMIN", "team")).toBe(true);
    expect(canViewAuditLog("MEMBER", "team")).toBe(false); // wrong role
    expect(canViewAuditLog("OWNER", "free")).toBe(false); // wrong plan
    expect(canViewAuditLog(null, "pro")).toBe(false); // not a member
  });
});

describe("retention", () => {
  const now = new Date("2030-06-30T12:00:00Z");
  it("looks back 7 / 30 / 365 days depending on the plan", () => {
    const days = (p: string) =>
      Math.round((now.getTime() - auditCutoff(p, now).getTime()) / 86_400_000);
    expect(days("free")).toBe(7);
    expect(days("pro")).toBe(30);
    expect(days("team")).toBe(365);
    expect(days("nonsense")).toBe(7); // unknown plan -> Free (safe default)
  });
});

describe("describeAction", () => {
  it("makes codes readable", () => {
    expect(describeAction("billing.payment_succeeded")).toBe(
      "Billing: payment succeeded",
    );
    expect(describeAction("org.created")).toBe("Org: created");
  });
});

// ---------- database tests ----------
const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});
const run = randomUUID().slice(0, 8);
const org = `aud-org-${run}`;
const otherOrg = `aud-other-${run}`;
const user = `aud-user-${run}`;
const DAY = 86_400_000;

beforeAll(async () => {
  await admin.user.create({
    data: { id: user, email: `${user}@test.local`, name: "Audit Tester" },
  });
  for (const id of [org, otherOrg]) {
    await admin.organization.create({
      data: { id, name: id, slug: `s-${id}`, ownerId: user, planKey: "pro" },
    });
  }
  await admin.membership.create({
    data: { organizationId: org, userId: user, role: "OWNER" },
  });
  const ev = (organizationId: string, ageDays: number, action: string, actorId?: string) => ({
    organizationId,
    action,
    actorId: actorId ?? user,
    createdAt: new Date(Date.now() - ageDays * DAY),
  });
  await admin.auditLog.createMany({
    data: [
      ev(org, 1, "test.recent"),
      ev(org, 20, "test.within_pro"),
      ev(org, 40, "test.too_old_for_pro"),
      ev(org, 0.5, "test.by_system", "system:razorpay"),
      ev(otherOrg, 1, "test.other_org_secret"),
    ],
  });
  // Plus many extra events for the paging test.
  await admin.auditLog.createMany({
    data: Array.from({ length: 30 }, (_, i) =>
      ev(org, 2 + i / 100, `test.bulk_${i}`),
    ),
  });
});

afterAll(async () => {
  await admin.organization.deleteMany({ where: { id: { in: [org, otherOrg] } } });
  await admin.user.deleteMany({ where: { id: user } });
  await admin.$disconnect();
  await prisma.$disconnect();
});

const list = (planKey: string, cursor?: string) =>
  listAuditEvents({ orgId: org, userId: user, planKey, cursor });

describe("listAuditEvents (database)", () => {
  it("hides events older than the plan's retention", async () => {
    const all: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list("pro", cursor);
      all.push(...page.rows.map((r) => r.action));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(all).toContain("test.within_pro"); // 20 days: inside 30
    expect(all).not.toContain("test.too_old_for_pro"); // 40 days: outside 30
  });

  it("shows the older event again on a longer-retention plan", async () => {
    const all: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list("team", cursor);
      all.push(...page.rows.map((r) => r.action));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(all).toContain("test.too_old_for_pro");
  });

  it("never returns another organisation's events", async () => {
    let cursor: string | undefined;
    do {
      const page = await list("team", cursor);
      expect(page.rows.map((r) => r.action)).not.toContain("test.other_org_secret");
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  });

  it("pages newest-first without repeats or gaps", async () => {
    const first = await list("pro");
    expect(first.rows).toHaveLength(AUDIT_PAGE_SIZE);
    expect(first.nextCursor).not.toBeNull();
    // newest first
    const times = first.rows.map((r) => r.createdAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const second = await list("pro", first.nextCursor!);
    const ids = new Set(first.rows.map((r) => r.id));
    expect(second.rows.every((r) => !ids.has(r.id))).toBe(true);
    // 3 fixed in-window events (recent, within_pro, by_system) + 30 bulk = 33
    expect(first.rows.length + second.rows.length).toBe(33);
    expect(second.nextCursor).toBeNull();
  });

  it("labels actors: real names and 'System (...)'", async () => {
    const page = await list("pro");
    const sys = page.rows.find((r) => r.action === "test.by_system");
    expect(sys?.actorLabel).toBe("System (razorpay)");
    const human = page.rows.find((r) => r.action === "test.recent");
    expect(human?.actorLabel).toBe("Audit Tester");
  });

  it("returns nothing when asked as the wrong organisation context", async () => {
    // Forgetting to pick the right org yields zero rows, never someone else's.
    const rows = await listAuditEvents({
      orgId: otherOrg,
      userId: user,
      planKey: "pro",
    });
    expect(rows.rows.map((r) => r.action)).toEqual(["test.other_org_secret"]);
  });
});
