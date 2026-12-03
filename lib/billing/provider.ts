/**
 * Chooses which billing provider the app uses right now.
 * (The contract itself, BillingProvider, lives in types.ts.)
 */
import { fakeProvider } from "@/lib/billing/fake";
import { razorpayProvider } from "@/lib/billing/razorpay";
import type { BillingProvider } from "@/lib/billing/types";

/** Real Razorpay if keys are configured; otherwise the fake one (never in production). */
export function getProvider(): BillingProvider {
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    return razorpayProvider;
  }
  if (process.env.NODE_ENV === "production") {
    // Refuse to fake payments on a live site.
    throw new Error("Razorpay keys are not configured");
  }
  return fakeProvider;
}
