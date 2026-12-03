/**
 * The FAKE billing provider: for development without a Razorpay account, and
 * for tests (no network).
 *
 * It pretends to create/change/cancel subscriptions, and `buildFakeEvent()`
 * produces webhook messages shaped like Razorpay's, correctly SIGNED. Those go
 * through the very same code as real webhooks (lib/billing/webhook.ts), so
 * testing with the fake provider really tests the real money logic.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { PlanKey } from "@/config/plans";
import { FAKE_PLAN_IDS } from "@/lib/billing/plan-map";
import { getWebhookSecret, type BillingProvider } from "@/lib/billing/types";

export const fakeProvider: BillingProvider = {
  name: "fake",
  async createSubscription({ orgId }) {
    const providerSubId = `sub_fake_${randomUUID().slice(0, 12)}`;
    // Our own "pretend Razorpay" page (dev only), where you can press buttons
    // that send signed webhooks.
    return {
      providerSubId,
      checkoutUrl: `/dashboard/billing/fake-provider?org=${encodeURIComponent(orgId)}`,
    };
  },
  async changePlan() {
    // Nothing to do: the fake console applies the change when you press its button.
  },
  async cancel() {},
};

export type FakeEventInput = {
  type: string; // e.g. "subscription.charged"
  subId: string;
  orgId: string;
  planKey?: PlanKey; // plan the event is about (default pro)
  createdAt?: Date; // when the provider says it happened (default now)
  periodStart?: Date;
  periodEnd?: Date;
  eventId?: string; // same id twice = a "retry" of the same event
  payment?: { id: string; amount: number }; // amount in paise
};

/** Build a Razorpay-shaped event plus its signature and event-id header values. */
export function buildFakeEvent(input: FakeEventInput) {
  const created = input.createdAt ?? new Date();
  const start = input.periodStart ?? created;
  const end = input.periodEnd ?? new Date(start.getTime() + 30 * 86400_000);
  const plan = input.planKey ?? "pro";
  const secs = (d: Date) => Math.floor(d.getTime() / 1000);

  const body = {
    entity: "event",
    account_id: "acc_fake",
    event: input.type,
    contains: input.payment ? ["subscription", "payment"] : ["subscription"],
    payload: {
      subscription: {
        entity: {
          id: input.subId,
          entity: "subscription",
          plan_id: plan === "free" ? "plan_unknown" : FAKE_PLAN_IDS[plan],
          status: input.type.replace("subscription.", ""),
          current_start: secs(start),
          current_end: secs(end),
          notes: { orgId: input.orgId, planKey: plan },
        },
      },
      ...(input.payment && {
        payment: {
          entity: {
            id: input.payment.id,
            amount: input.payment.amount,
            currency: "INR",
            status: "captured",
          },
        },
      }),
    },
    created_at: secs(created),
  };

  const raw = JSON.stringify(body);
  const signature = createHmac("sha256", getWebhookSecret())
    .update(raw)
    .digest("hex");
  return { raw, signature, eventId: input.eventId ?? `evt_${randomUUID()}` };
}
