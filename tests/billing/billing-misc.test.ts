/**
 * Other billing tests: downgrade rules, the email outbox (with the network
 * faked), signature helper, plan-id mapping and the grace-period job.
 */
import { randomUUID } from "node:crypto";
import { createHmac } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import { checkPlanChangeAllowed } from "@/lib/billing/downgrade";
import { expireOverdueSubscriptions } from "@/lib/billing/grace";
import { planKeyFromProviderPlan } from "@/lib/billing/plan-map";
import { verifySignature } from "@/lib/billing/razorpay";
import { MAX_ATTEMPTS, enqueueEmail, processOutbox } from "@/lib/email/outbox";
import { periodStartFor } from "@/lib/metering/usage";
import { withTenant } from "@/lib/tenancy/with-tenant";

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});
const run = randomUUID().slice(0, 8);
const orgs: string[] = [];
const users: string[] = [];

async function makeOrg(planKey: string, memberCount = 1) {
  const id = randomUUID().slice(0, 8);
  const orgId = `bm-org-${run}-${id}`;
  const ownerId = `bm-owner-${run}-${id}`;
  await admin.user.create({
    data: { id: ownerId, email: `${ownerId}@test.local` },
  });
  users.push(ownerId);
  await admin.organization.create({
    data: { id: orgId, name: orgId, slug: `s-${orgId}`, ownerId, planKey },
  });
  orgs.push(orgId);
  await admin.membership.create({
    data: { organizationId: orgId, userId: ownerId, role: "OWNER" },
  });
  for (let i = 1; i < memberCount; i++) {
    const uid = `bm-m${i}-${run}-${id}`;
    await admin.user.create({ data: { id: uid, email: `${uid}@test.local` } });
    users.push(uid);
    await admin.membership.create({
      data: { organizationId: orgId, userId: uid, role: "MEMBER" },
    });
  }
  return { orgId, ownerId };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await admin.organization.deleteMany({ where: { id: { in: orgs } } });
  await admin.emailOutbox.deleteMany({
    where: { to: { startsWith: `bm-mail-${run}` } },
  });
  await admin.user.deleteMany({ where: { id: { in: users } } });
  await admin.$disconnect();
  await prisma.$disconnect();
});

describe("downgrade rules", () => {
  it("blocks a downgrade when seats or projects exceed the new plan", async () => {
    const { orgId, ownerId } = await makeOrg("pro", 4); // 4 people; Free allows 2
    await admin.usageCounter.create({
      data: {
        organizationId: orgId,
        metric: "projects",
        periodStart: periodStartFor("projects"),
        used: 5,
      },
    });
    const check = await withTenant({ orgId, userId: ownerId }, (tx) =>
      checkPlanChangeAllowed(tx, { orgId, target: "free" }),
    );
    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.reasons).toHaveLength(2);
      expect(check.reasons.join(" ")).toMatch(/people/);
      expect(check.reasons.join(" ")).toMatch(/projects/);
    }
  });

  it("allows it when everything fits", async () => {
    const { orgId, ownerId } = await makeOrg("pro", 2);
    const check = await withTenant({ orgId, userId: ownerId }, (tx) =>
      checkPlanChangeAllowed(tx, { orgId, target: "free" }),
    );
    expect(check.ok).toBe(true);
  });
});

describe("email outbox", () => {
  const mail = (n: string) => ({
    to: `bm-mail-${run}-${n}@test.local`,
    subject: "s",
    html: "<p>h</p>",
  });
  const enqueue = async (n: string) => {
    await prisma.$transaction((tx) => enqueueEmail(tx, mail(n)));
    return admin.emailOutbox.findFirstOrThrow({ where: { to: mail(n).to } });
  };

  it("sends queued mail once, even if two workers run together", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const row = await enqueue("a");
    await Promise.all([
      processOutbox({ limit: 1000 }),
      processOutbox({ limit: 1000 }),
    ]);
    const sentToThis = fetchMock.mock.calls.filter(
      (c) => JSON.parse(c[1].body).to[0] === row.to,
    );
    expect(sentToThis).toHaveLength(1);
    expect(
      (await admin.emailOutbox.findUniqueOrThrow({ where: { id: row.id } }))
        .status,
    ).toBe("sent");
  });

  it("a failed send stays queued with a later retry time, then gives up", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );
    const row = await enqueue("b");
    let now = new Date();
    await processOutbox({ limit: 1000, now });
    let cur = await admin.emailOutbox.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(cur.status).toBe("pending");
    expect(cur.attempts).toBe(1);
    expect(cur.nextAttemptAt.getTime()).toBeGreaterThan(now.getTime());
    // Not due yet: processing "now" again does nothing.
    await processOutbox({ limit: 1000, now });
    expect(
      (await admin.emailOutbox.findUniqueOrThrow({ where: { id: row.id } }))
        .attempts,
    ).toBe(1);
    // Time passes: keep failing until it gives up.
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      now = new Date(now.getTime() + 3600_000);
      await processOutbox({ limit: 1000, now });
    }
    cur = await admin.emailOutbox.findUniqueOrThrow({ where: { id: row.id } });
    expect(cur.status).toBe("failed");
    expect(cur.attempts).toBe(MAX_ATTEMPTS);
  });
});

describe("helpers", () => {
  it("verifySignature accepts the right HMAC only", () => {
    const body = '{"a":1}';
    const good = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifySignature(body, good, "s3cret")).toBe(true);
    expect(verifySignature(body, good, "other-secret")).toBe(false);
    expect(verifySignature(body + " ", good, "s3cret")).toBe(false);
    expect(verifySignature(body, "short", "s3cret")).toBe(false);
    expect(verifySignature(body, null, "s3cret")).toBe(false);
  });

  it("maps provider plan ids to our plan keys", () => {
    expect(planKeyFromProviderPlan("plan_fake_pro")).toBe("pro");
    expect(planKeyFromProviderPlan("plan_fake_team")).toBe("team");
    expect(planKeyFromProviderPlan("plan_unknown")).toBeNull();
    expect(planKeyFromProviderPlan(undefined)).toBeNull();
  });
});

describe("grace period job", () => {
  it("downgrades only organisations whose grace period has ended, and is safe to repeat", async () => {
    const expired = await makeOrg("pro");
    const stillInGrace = await makeOrg("pro");
    const mk = (orgId: string, graceEndsAt: Date) =>
      admin.subscription.create({
        data: {
          organizationId: orgId,
          providerSubId: `sub_${randomUUID()}`,
          planKey: "pro",
          status: "past_due",
          graceEndsAt,
        },
      });
    await mk(expired.orgId, new Date(Date.now() - 3600_000));
    await mk(stillInGrace.orgId, new Date(Date.now() + 86400_000));

    await expireOverdueSubscriptions();
    expect(
      (
        await admin.organization.findUniqueOrThrow({
          where: { id: expired.orgId },
        })
      ).planKey,
    ).toBe("free");
    expect(
      (
        await admin.subscription.findUniqueOrThrow({
          where: { organizationId: expired.orgId },
        })
      ).status,
    ).toBe("halted");
    expect(
      (
        await admin.organization.findUniqueOrThrow({
          where: { id: stillInGrace.orgId },
        })
      ).planKey,
    ).toBe("pro");

    const again = await expireOverdueSubscriptions(); // second run: nothing left for ours
    expect(again.downgraded).toBeGreaterThanOrEqual(0);
    expect(
      (
        await admin.organization.findUniqueOrThrow({
          where: { id: stillInGrace.orgId },
        })
      ).planKey,
    ).toBe("pro");
  });
});
