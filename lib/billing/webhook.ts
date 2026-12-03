/**
 * Webhook processing: the money-critical heart of billing.
 * (Answers PDF question 1: "a payment webhook is delivered three times: what
 * happens, and why is the user only charged/credited once?")
 *
 * A webhook is a message Razorpay POSTs to OUR server ("subscription charged!").
 * Three facts shape everything below:
 *   1. ANYONE can POST to our URL      -> verify the signature first.
 *   2. Razorpay RETRIES deliveries     -> processing must be idempotent
 *      (same event twice = same result as once).
 *   3. Messages can ARRIVE OUT OF ORDER -> never let an older event overwrite
 *      newer state.
 *
 * The flow for one delivery:
 *   verify signature (401 if wrong)
 *   -> parse JSON (400 if broken)
 *   -> open a transaction for the organisation named in the event
 *        -> INSERT the event id into WebhookEvent ... ON CONFLICT DO NOTHING
 *             0 rows inserted = we already handled it -> do nothing, answer 200
 *        -> ignore it if it is OLDER than the newest event already applied
 *        -> apply the change (subscription, org plan, payment, audit, emails)
 *   -> COMMIT: the event record and ALL the changes are saved together, or if
 *      anything throws, NONE are (so Razorpay's retry gets a clean second try).
 *
 * Why the unique-insert is safe even under concurrency: if two copies of the
 * same event arrive at the same instant, the second INSERT waits for the first
 * transaction. If the first commits, the second sees the conflict and does
 * nothing. If the first rolls back, the second proceeds. Exactly-once effect.
 */
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { PlanKey } from "@/config/plans";
import { getPlan } from "@/config/plans";
import { planKeyFromProviderPlan } from "@/lib/billing/plan-map";
import { verifySignature } from "@/lib/billing/razorpay";
import { getWebhookSecret } from "@/lib/billing/types";
import { prisma } from "@/lib/db";
import {
  paymentFailedEmail,
  receiptEmail,
} from "@/lib/email/billing-templates";
import { enqueueEmail } from "@/lib/email/outbox";
import { withTenant, type Tx } from "@/lib/tenancy/with-tenant";

export const GRACE_DAYS = 3;
const SYSTEM_ACTOR = "system:razorpay"; // who the audit log blames for webhook changes

// The parts of Razorpay's payload we read (everything else is ignored).
type SubEntity = {
  id: string;
  plan_id?: string;
  current_start?: number | null;
  current_end?: number | null;
  notes?: unknown;
};
type PaymentEntity = {
  id: string;
  amount: number;
  currency?: string;
  status?: string;
};
export type RazorpayEvent = {
  event: string;
  created_at?: number; // seconds since 1970, set by Razorpay
  payload?: {
    subscription?: { entity?: SubEntity };
    payment?: { entity?: PaymentEntity };
  };
};

export type WebhookOutcome =
  | "applied"
  | "duplicate"
  | "ignored_stale"
  | "ignored_unknown"
  | "ignored_type";

// Event types that change our state. Anything else is stored and ignored.
const HANDLED = new Set([
  "subscription.activated",
  "subscription.charged",
  "subscription.updated",
  "subscription.resumed",
  "subscription.pending", // a charge failed, Razorpay will retry
  "subscription.halted", // retries exhausted
  "subscription.cancelled",
  "subscription.completed",
]);

/**
 * Entry point used by the HTTP route (and by tests / the fake console).
 * Returns the HTTP status to answer with.
 */
export async function processWebhookRequest(input: {
  rawBody: string; // EXACT text of the request body
  signature: string | null; // X-Razorpay-Signature header
  eventIdHeader: string | null; // X-Razorpay-Event-Id header
}): Promise<{ status: number; outcome: string }> {
  // 1) Is it really from Razorpay? Do this BEFORE trusting anything in the body.
  if (!verifySignature(input.rawBody, input.signature, getWebhookSecret())) {
    return { status: 401, outcome: "bad_signature" };
  }

  // 2) Parse. A signed-but-unreadable body is our/their bug: 400, no retry storm.
  let event: RazorpayEvent;
  try {
    event = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, outcome: "bad_json" };
  }
  if (!event || typeof event.event !== "string") {
    return { status: 400, outcome: "bad_shape" };
  }

  // Razorpay sends a unique id per event in a header. If it were ever missing,
  // a hash of the body still identifies "this exact message".
  const eventId =
    input.eventIdHeader ??
    `body-${createHash("sha256").update(input.rawBody).digest("hex")}`;

  // Errors thrown here become HTTP 500 (the route does not catch them), which
  // tells Razorpay "please retry later". That is exactly what we want.
  const outcome = await applyEvent(event, eventId);
  return { status: 200, outcome };
}

/** Which organisation is this about? We stored its id in the subscription's `notes` at checkout. */
function readOrgId(sub: SubEntity | undefined): string | null {
  const notes = sub?.notes;
  if (notes && typeof notes === "object" && !Array.isArray(notes)) {
    const id = (notes as Record<string, unknown>).orgId;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

const toDate = (secs: number | null | undefined) =>
  typeof secs === "number" ? new Date(secs * 1000) : null;

/** Store an event we will not act on, so we still have a record of it. */
async function recordOnly(
  eventId: string,
  event: RazorpayEvent,
  outcome: WebhookOutcome,
) {
  await prisma.webhookEvent.createMany({
    data: [
      {
        providerEventId: eventId,
        type: event.event,
        payload: event as unknown as Prisma.InputJsonValue,
        outcome,
        processedAt: new Date(),
      },
    ],
    skipDuplicates: true,
  });
}

async function applyEvent(
  event: RazorpayEvent,
  eventId: string,
): Promise<WebhookOutcome> {
  if (!HANDLED.has(event.event)) {
    await recordOnly(eventId, event, "ignored_type");
    return "ignored_type";
  }
  const sub = event.payload?.subscription?.entity;
  const orgId = readOrgId(sub);
  if (!sub?.id || !orgId) {
    await recordOnly(eventId, event, "ignored_unknown");
    return "ignored_unknown";
  }

  // Everything below happens in ONE transaction, scoped to this organisation
  // (so row-level security applies to the webhook handler too).
  return withTenant({ orgId, userId: SYSTEM_ACTOR }, async (tx) => {
    // IDEMPOTENCY GATE: record the event id. skipDuplicates = ON CONFLICT DO
    // NOTHING, so count is 0 if we have seen this event before.
    const inserted = await tx.webhookEvent.createMany({
      data: [
        {
          providerEventId: eventId,
          type: event.event,
          payload: event as unknown as Prisma.InputJsonValue,
          outcome: "processing",
        },
      ],
      skipDuplicates: true,
    });
    if (inserted.count === 0) return "duplicate";

    // Mark how this event ended (inside the same transaction).
    const finish = async (outcome: WebhookOutcome) => {
      await tx.webhookEvent.update({
        where: { providerEventId: eventId },
        data: { outcome, processedAt: new Date() },
      });
      return outcome;
    };

    // The subscription must exist FOR THIS ORGANISATION. An event claiming
    // org A but carrying org B's subscription id finds nothing here.
    const row = await tx.subscription.findFirst({
      where: { organizationId: orgId, providerSubId: sub.id },
    });
    if (!row) return finish("ignored_unknown");

    // OUT-OF-ORDER GUARD: an event older than one we already applied must not
    // overwrite newer state (e.g. a late "activated" must not undo "team").
    const now = new Date();
    const eventTime = toDate(event.created_at) ?? now;
    if (row.lastEventAt && eventTime < row.lastEventAt) {
      return finish("ignored_stale");
    }

    await applyChange(tx, { event, sub, orgId, row, eventTime, now });
    return finish("applied");
  });
}

type SubscriptionRow = NonNullable<
  Awaited<ReturnType<Tx["subscription"]["findFirst"]>>
>;

async function applyChange(
  tx: Tx,
  c: {
    event: RazorpayEvent;
    sub: SubEntity;
    orgId: string;
    row: SubscriptionRow;
    eventTime: Date;
    now: Date;
  },
) {
  const { event, sub, orgId, row, eventTime, now } = c;
  const org = await tx.organization.findUnique({
    where: { id: orgId },
    select: { name: true, planKey: true },
  });
  if (!org) return;

  // Change the organisation's plan and leave a trail in the audit log.
  const setOrgPlan = async (planKey: PlanKey) => {
    if (org.planKey === planKey) return;
    await tx.organization.update({ where: { id: orgId }, data: { planKey } });
    await tx.auditLog.create({
      data: {
        organizationId: orgId,
        actorId: SYSTEM_ACTOR,
        action: "plan.changed",
        targetType: "Organization",
        targetId: orgId,
        metadata: { from: org.planKey, to: planKey, event: event.event },
      },
    });
  };

  // Queue an email to every owner (outbox: saved together with this change).
  const emailOwners = async (mail: { subject: string; html: string }) => {
    const owners = await tx.membership.findMany({
      where: { organizationId: orgId, role: "OWNER" },
      include: { user: { select: { email: true } } },
    });
    for (const o of owners)
      await enqueueEmail(tx, { to: o.user.email, ...mail });
  };

  switch (event.event) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.updated":
    case "subscription.resumed": {
      // Money is flowing: the plan is whatever the provider is billing now.
      const plan =
        planKeyFromProviderPlan(sub.plan_id) ?? (row.planKey as PlanKey);
      await setOrgPlan(plan);

      // If a requested change (upgrade/downgrade) has now taken effect, clear it.
      const changeDone = row.pendingPlanKey === plan;
      await tx.subscription.update({
        where: { id: row.id },
        data: {
          status: "active",
          planKey: plan,
          currentPeriodStart:
            toDate(sub.current_start) ?? row.currentPeriodStart,
          currentPeriodEnd: toDate(sub.current_end) ?? row.currentPeriodEnd,
          graceEndsAt: null, // a successful payment ends any grace period
          pendingPlanKey: changeDone ? null : row.pendingPlanKey,
          pendingChangeAt: changeDone ? null : row.pendingChangeAt,
          lastEventAt: eventTime,
        },
      });

      // A charge: record the payment and email a receipt, but only once per
      // payment (providerPaymentId is UNIQUE, a second insert adds nothing).
      const pay = event.payload?.payment?.entity;
      if (event.event === "subscription.charged" && pay?.id) {
        if (!Number.isFinite(pay.amount))
          throw new Error("payment amount is not a number");
        const created = await tx.payment.createMany({
          data: [
            {
              organizationId: orgId,
              providerPaymentId: pay.id,
              amount: Math.round(pay.amount),
              currency: pay.currency ?? "INR",
              status: pay.status ?? "captured",
            },
          ],
          skipDuplicates: true,
        });
        if (created.count === 1) {
          await tx.auditLog.create({
            data: {
              organizationId: orgId,
              actorId: SYSTEM_ACTOR,
              action: "billing.payment_succeeded",
              targetType: "Payment",
              targetId: pay.id,
              metadata: { amount: pay.amount, plan },
            },
          });
          await emailOwners(
            receiptEmail({
              orgName: org.name,
              planName: getPlan(plan).name,
              amountPaise: Math.round(pay.amount),
            }),
          );
        }
      }
      break;
    }

    case "subscription.pending": {
      // A charge failed; Razorpay will retry. Paid features stay on for a
      // grace period so one declined card does not instantly lock the customer out.
      const firstFailure = row.graceEndsAt === null;
      await tx.subscription.update({
        where: { id: row.id },
        data: {
          status: "past_due",
          graceEndsAt:
            row.graceEndsAt ?? new Date(now.getTime() + GRACE_DAYS * 86400_000),
          lastEventAt: eventTime,
        },
      });
      if (firstFailure) {
        await tx.auditLog.create({
          data: {
            organizationId: orgId,
            actorId: SYSTEM_ACTOR,
            action: "billing.payment_failed",
            targetType: "Subscription",
            targetId: row.id,
          },
        });
        await emailOwners(
          paymentFailedEmail({ orgName: org.name, graceDays: GRACE_DAYS }),
        );
      }
      break;
    }

    case "subscription.halted":
    case "subscription.cancelled":
    case "subscription.completed": {
      // Billing has ended: back to the Free plan. Existing data is kept, but
      // creating more is blocked by the Free limits (see lib/metering).
      await setOrgPlan("free");
      await tx.subscription.update({
        where: { id: row.id },
        data: {
          status:
            event.event === "subscription.halted" ? "halted" : "cancelled",
          cancelAtPeriodEnd: false,
          pendingPlanKey: null,
          pendingChangeAt: null,
          graceEndsAt: null,
          lastEventAt: eventTime,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: orgId,
          actorId: SYSTEM_ACTOR,
          action: `billing.${event.event.replace("subscription.", "")}`,
          targetType: "Subscription",
          targetId: row.id,
        },
      });
      break;
    }
  }
}
