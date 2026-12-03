/**
 * Shared billing types and helpers. Kept in their own file so that provider.ts,
 * razorpay.ts and fake.ts can all import from here without importing each
 * other in a circle.
 *
 * The "billing provider" contract: the rest of the app never talks to Razorpay
 * directly, only to this interface. Two implementations exist:
 *   - razorpay.ts : the real thing (test mode with test keys, live with live keys)
 *   - fake.ts     : a pretend provider for development and tests, so the WHOLE
 *                   flow works without any account, and tests never use the network.
 * Why: swapping provider later (e.g. Stripe) means writing one new file.
 *
 * IMPORTANT principle for all billing code: the provider tells us about money
 * only through signed WEBHOOKS. We never grant a paid plan just because the user
 * came back to our site saying "I paid" (anyone can type that URL).
 */
import type { PlanKey } from "@/config/plans";

export type PaidPlanKey = Exclude<PlanKey, "free">;

export interface BillingProvider {
  name: "razorpay" | "fake";
  /** Start a subscription; returns where to send the user to pay. */
  createSubscription(input: {
    orgId: string;
    planKey: PaidPlanKey;
  }): Promise<{ providerSubId: string; checkoutUrl: string }>;
  /** Switch plan now (upgrade) or at the end of the paid period (downgrade). */
  changePlan(input: {
    providerSubId: string;
    planKey: PaidPlanKey;
    when: "now" | "cycle_end";
  }): Promise<void>;
  /** Stop billing, immediately or at the end of the period already paid for. */
  cancel(input: { providerSubId: string; atCycleEnd: boolean }): Promise<void>;
}

/** A provider call failed. The message is safe to show to the user. */
export class BillingProviderError extends Error {}

/**
 * The secret used to sign/verify webhooks. In development a default is used so
 * the fake flow works out of the box; in production it MUST be configured.
 */
export function getWebhookSecret(): string {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV !== "production") return "dev-webhook-secret";
  throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured");
}
