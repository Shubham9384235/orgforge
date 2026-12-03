/**
 * WEBHOOK TESTS: the answer to PDF question 1
 * ("A payment webhook is delivered three times. What exactly happens in your
 * system, and why does the user only get charged/credited once?")
 *
 * Integration tests against the real database. Events are built and SIGNED with
 * lib/billing/fake.ts and sent through processWebhookRequest(), the very
 * function the real HTTP route calls.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "@/lib/db";
import { buildFakeEvent, type FakeEventInput } from "@/lib/billing/fake";
import { processWebhookRequest } from "@/lib/billing/webhook";

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});

const run = randomUUID().slice(0, 8);
const createdOrgs: string[] = [];
const createdUsers: string[] = [];

/** Fresh organisation + owner + a subscription waiting for its first payment. */
async function setup() {
  const id = randomUUID().slice(0, 8);
  const orgId = `bw-org-${run}-${id}`;
  const userId = `bw-user-${run}-${id}`;
  const subId = `sub_test_${id}`;
  await admin.user.create({
    data: { id: userId, email: `${userId}@test.local` },
  });
  await admin.organization.create({
    data: {
      id: orgId,
      name: `Org ${id}`,
      slug: `s-${orgId}`,
      ownerId: userId,
      planKey: "free",
    },
  });
  await admin.membership.create({
    data: { organizationId: orgId, userId, role: "OWNER" },
  });
  await admin.subscription.create({
    data: {
      organizationId: orgId,
      providerSubId: subId,
      planKey: "pro",
      status: "created",
    },
  });
  createdOrgs.push(orgId);
  createdUsers.push(userId);
  return { orgId, userId, subId };
}

/** Build + deliver an event. Returns what the HTTP route would answer. */
const send = (e: ReturnType<typeof buildFakeEvent>, signature = e.signature) =>
  processWebhookRequest({
    rawBody: e.raw,
    signature,
    eventIdHeader: e.eventId,
  });

const org = (orgId: string) =>
  admin.organization.findUniqueOrThrow({ where: { id: orgId } });
const sub = (orgId: string) =>
  admin.subscription.findUniqueOrThrow({ where: { organizationId: orgId } });
const payments = (orgId: string) =>
  admin.payment.count({ where: { organizationId: orgId } });
const emails = (userId: string) =>
  admin.emailOutbox.count({ where: { to: `${userId}@test.local` } });

const T0 = new Date("2026-12-01T10:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

afterAll(async () => {
  await admin.organization.deleteMany({ where: { id: { in: createdOrgs } } });
  await admin.emailOutbox.deleteMany({
    where: { to: { in: createdUsers.map((u) => `${u}@test.local`) } },
  });
  await admin.user.deleteMany({ where: { id: { in: createdUsers } } });
  await admin.$disconnect();
  await prisma.$disconnect();
});

describe("signature check", () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    s = await setup();
  });

  const charged = () =>
    buildFakeEvent({
      type: "subscription.charged",
      subId: s.subId,
      orgId: s.orgId,
      planKey: "pro",
      payment: { id: `pay_${randomUUID()}`, amount: 49900 },
    });

  it("rejects a forged signature with 401 and changes NOTHING", async () => {
    const r = await send(charged(), "0".repeat(64));
    expect(r.status).toBe(401);
    expect((await org(s.orgId)).planKey).toBe("free");
    expect(await payments(s.orgId)).toBe(0);
  });

  it("rejects a missing signature", async () => {
    expect((await send(charged(), null as unknown as string)).status).toBe(401);
  });

  it("rejects a valid signature on a TAMPERED body", async () => {
    const e = charged();
    const tampered = e.raw.replace("49900", "1");
    const r = await processWebhookRequest({
      rawBody: tampered,
      signature: e.signature,
      eventIdHeader: e.eventId,
    });
    expect(r.status).toBe(401);
  });

  it("answers 400 to a signed but unreadable body", async () => {
    const { createHmac } = await import("node:crypto");
    const raw = "not json{{";
    const sig = createHmac("sha256", "dev-webhook-secret")
      .update(raw)
      .digest("hex");
    expect(
      (
        await processWebhookRequest({
          rawBody: raw,
          signature: sig,
          eventIdHeader: "x",
        })
      ).status,
    ).toBe(400);
  });
});

describe("applying a payment", () => {
  it("activated + charged: plan upgrades, payment recorded, receipt queued, audited", async () => {
    const s = await setup();
    await send(
      buildFakeEvent({
        type: "subscription.activated",
        subId: s.subId,
        orgId: s.orgId,
        createdAt: at(0),
      }),
    );
    const r = await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        createdAt: at(1),
        payment: { id: `pay_${randomUUID()}`, amount: 49900 },
      }),
    );
    expect(r).toEqual({ status: 200, outcome: "applied" });
    expect((await org(s.orgId)).planKey).toBe("pro");
    expect((await sub(s.orgId)).status).toBe("active");
    expect(await payments(s.orgId)).toBe(1);
    expect(await emails(s.userId)).toBe(1);
    const audit = await admin.auditLog.findMany({
      where: { organizationId: s.orgId },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(["plan.changed", "billing.payment_succeeded"]),
    );
  });
});

describe("the same webhook delivered more than once (PDF question 1)", () => {
  it("delivered 3 times in a row: applied once, the other two are 'duplicate'", async () => {
    const s = await setup();
    const e = buildFakeEvent({
      type: "subscription.charged",
      subId: s.subId,
      orgId: s.orgId,
      createdAt: at(1),
      payment: { id: `pay_${randomUUID()}`, amount: 49900 },
    });
    const results = [await send(e), await send(e), await send(e)];
    expect(results.map((r) => r.outcome)).toEqual([
      "applied",
      "duplicate",
      "duplicate",
    ]);
    expect(results.every((r) => r.status === 200)).toBe(true); // always 200: "stop retrying"
    expect(await payments(s.orgId)).toBe(1); // charged ONCE
    expect(await emails(s.userId)).toBe(1); // ONE receipt
    expect(
      await admin.webhookEvent.count({ where: { providerEventId: e.eventId } }),
    ).toBe(1);
  });

  it("delivered 20 times AT THE SAME INSTANT: still applied exactly once", async () => {
    const s = await setup();
    const e = buildFakeEvent({
      type: "subscription.charged",
      subId: s.subId,
      orgId: s.orgId,
      createdAt: at(1),
      payment: { id: `pay_${randomUUID()}`, amount: 49900 },
    });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => send(e)),
    );
    expect(results.filter((r) => r.outcome === "applied")).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "duplicate")).toHaveLength(19);
    expect(await payments(s.orgId)).toBe(1);
    expect(await emails(s.userId)).toBe(1);
    expect((await org(s.orgId)).planKey).toBe("pro");
  });

  it("two DIFFERENT events for the SAME payment still record it once", async () => {
    // e.g. Razorpay sends the same payment inside two different events.
    const s = await setup();
    const payId = `pay_${randomUUID()}`;
    const mk = (createdAt: Date) =>
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        createdAt,
        payment: { id: payId, amount: 49900 },
      });
    await send(mk(at(1)));
    await send(mk(at(2))); // different event id, same payment id
    expect(await payments(s.orgId)).toBe(1);
    expect(await emails(s.userId)).toBe(1);
  });
});

describe("events arriving out of order", () => {
  it("an OLDER event arriving late does not undo newer state", async () => {
    const s = await setup();
    // newer: charged on the TEAM plan at t+10
    await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        planKey: "team",
        createdAt: at(10),
        payment: { id: `pay_${randomUUID()}`, amount: 199900 },
      }),
    );
    // older: "activated" for PRO from t+1, delivered late
    const late = await send(
      buildFakeEvent({
        type: "subscription.activated",
        subId: s.subId,
        orgId: s.orgId,
        planKey: "pro",
        createdAt: at(1),
      }),
    );
    expect(late.outcome).toBe("ignored_stale");
    expect((await org(s.orgId)).planKey).toBe("team");
    expect((await sub(s.orgId)).planKey).toBe("team");
  });
});

describe("failures, cancellations and strange input", () => {
  it("failed payment: grace period + email; a later success clears it", async () => {
    const s = await setup();
    await send(
      buildFakeEvent({
        type: "subscription.activated",
        subId: s.subId,
        orgId: s.orgId,
        createdAt: at(0),
      }),
    );
    await send(
      buildFakeEvent({
        type: "subscription.pending",
        subId: s.subId,
        orgId: s.orgId,
        createdAt: at(5),
      }),
    );
    let row = await sub(s.orgId);
    expect(row.status).toBe("past_due");
    expect(row.graceEndsAt).not.toBeNull();
    expect((await org(s.orgId)).planKey).toBe("pro"); // still paid during grace
    expect(await emails(s.userId)).toBe(1);

    await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        createdAt: at(8),
        payment: { id: `pay_${randomUUID()}`, amount: 49900 },
      }),
    );
    row = await sub(s.orgId);
    expect(row.status).toBe("active");
    expect(row.graceEndsAt).toBeNull();
  });

  it("halted and cancelled both drop the organisation to Free", async () => {
    for (const type of ["subscription.halted", "subscription.cancelled"]) {
      const s = await setup();
      await send(
        buildFakeEvent({
          type: "subscription.activated",
          subId: s.subId,
          orgId: s.orgId,
          createdAt: at(0),
        }),
      );
      expect((await org(s.orgId)).planKey).toBe("pro");
      await send(
        buildFakeEvent({
          type,
          subId: s.subId,
          orgId: s.orgId,
          createdAt: at(3),
        }),
      );
      expect((await org(s.orgId)).planKey).toBe("free");
    }
  });

  it("a requested downgrade is applied by the next charge and the pending marker clears", async () => {
    const s = await setup();
    await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        planKey: "team",
        createdAt: at(1),
        payment: { id: `pay_${randomUUID()}`, amount: 199900 },
      }),
    );
    await admin.subscription.update({
      where: { organizationId: s.orgId },
      data: { pendingPlanKey: "pro", pendingChangeAt: "cycle_end" },
    });
    await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: s.subId,
        orgId: s.orgId,
        planKey: "pro",
        createdAt: at(40000),
        payment: { id: `pay_${randomUUID()}`, amount: 49900 },
      }),
    );
    const row = await sub(s.orgId);
    expect(row.planKey).toBe("pro");
    expect(row.pendingPlanKey).toBeNull();
    expect((await org(s.orgId)).planKey).toBe("pro");
    expect(await payments(s.orgId)).toBe(2);
  });

  it("unknown subscription id: answered 200, nothing changes, no crash", async () => {
    const s = await setup();
    const r = await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: "sub_does_not_exist",
        orgId: s.orgId,
        createdAt: at(1),
        payment: { id: `pay_${randomUUID()}`, amount: 49900 },
      }),
    );
    expect(r).toEqual({ status: 200, outcome: "ignored_unknown" });
    expect((await org(s.orgId)).planKey).toBe("free");
    expect(await payments(s.orgId)).toBe(0);
  });

  it("an event naming org A but carrying org B's subscription changes neither", async () => {
    const a = await setup();
    const b = await setup();
    const r = await send(
      buildFakeEvent({
        type: "subscription.charged",
        subId: b.subId,
        orgId: a.orgId,
        createdAt: at(1),
        payment: { id: `pay_${randomUUID()}`, amount: 49900 },
      } satisfies FakeEventInput),
    );
    expect(r.outcome).toBe("ignored_unknown");
    expect((await org(a.orgId)).planKey).toBe("free");
    expect((await org(b.orgId)).planKey).toBe("free");
  });

  it("event types we do not handle are stored and ignored", async () => {
    const s = await setup();
    const r = await send(
      buildFakeEvent({
        type: "payment.authorized",
        subId: s.subId,
        orgId: s.orgId,
      }),
    );
    expect(r).toEqual({ status: 200, outcome: "ignored_type" });
  });
});
