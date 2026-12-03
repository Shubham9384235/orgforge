/**
 * The real Razorpay provider, using plain `fetch` (no SDK needed).
 * Docs: https://razorpay.com/docs/payments/subscriptions/
 *
 * Authentication: HTTP Basic with KEY_ID as user and KEY_SECRET as password.
 * Keys starting with `rzp_test_` act in TEST MODE (no real money moves).
 *
 * Also contains verifySignature(): how we know a webhook really came from
 * Razorpay and was not forged by someone who found our URL.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { razorpayPlanId } from "@/lib/billing/plan-map";
import {
  BillingProviderError,
  type BillingProvider,
} from "@/lib/billing/types";

const BASE = "https://api.razorpay.com/v1";

async function call<T>(
  method: "POST" | "PATCH",
  path: string,
  body: unknown,
): Promise<T> {
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new BillingProviderError(
      "Could not reach the payment provider. Try again.",
    );
  }
  if (!res.ok) {
    // Log the status only: never the request (keys) or customer details.
    console.error(`[razorpay] ${method} ${path} -> HTTP ${res.status}`);
    throw new BillingProviderError(
      "The payment provider rejected the request. Please try again later.",
    );
  }
  return (await res.json()) as T;
}

export const razorpayProvider: BillingProvider = {
  name: "razorpay",

  async createSubscription({ orgId, planKey }) {
    const sub = await call<{ id: string; short_url: string }>(
      "POST",
      "/subscriptions",
      {
        plan_id: razorpayPlanId(planKey),
        total_count: 120, // number of billing cycles (10 years of months)
        quantity: 1,
        customer_notify: 1, // Razorpay emails the customer too
        // `notes` come back to us in every webhook about this subscription.
        // That is how a webhook (which has no logged-in user) knows which
        // organisation it belongs to.
        notes: { orgId, planKey },
      },
    );
    // short_url = a payment page hosted by Razorpay (we never see card details).
    return { providerSubId: sub.id, checkoutUrl: sub.short_url };
  },

  async changePlan({ providerSubId, planKey, when }) {
    await call("PATCH", `/subscriptions/${providerSubId}`, {
      plan_id: razorpayPlanId(planKey),
      schedule_change_at: when === "now" ? "now" : "cycle_end",
      customer_notify: 1,
    });
  },

  async cancel({ providerSubId, atCycleEnd }) {
    await call("POST", `/subscriptions/${providerSubId}/cancel`, {
      cancel_at_cycle_end: atCycleEnd ? 1 : 0,
    });
  },
};

/**
 * Check a webhook signature.
 * Razorpay computes HMAC-SHA256(secret, EXACT raw request body) and sends it as
 * hex in the X-Razorpay-Signature header. We compute the same and compare.
 *  - It must be the RAW body text: re-serialising parsed JSON can change
 *    spacing/order and break the match.
 *  - timingSafeEqual compares in constant time, so response timing cannot be
 *    used to guess the signature byte by byte.
 */
export function verifySignature(
  rawBody: string,
  signature: string | null,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(
    createHmac("sha256", secret).update(rawBody).digest("hex"),
  );
  const given = Buffer.from(signature);
  // timingSafeEqual throws if lengths differ, so check length first.
  return expected.length === given.length && timingSafeEqual(expected, given);
}
