/**
 * Translates between OUR plan keys ("pro", "team") and the PROVIDER's plan ids
 * (Razorpay plans you create once, see `npm run billing:setup-plans`).
 * The ids come from environment variables, because test mode and live mode
 * have different ids.
 */
import type { PlanKey } from "@/config/plans";

// Ids used by the fake provider (development and tests).
export const FAKE_PLAN_IDS = {
  pro: "plan_fake_pro",
  team: "plan_fake_team",
} as const;

/** Our plan -> the id Razorpay knows. Throws if it was not configured. */
export function razorpayPlanId(planKey: "pro" | "team"): string {
  const id =
    planKey === "pro"
      ? process.env.RAZORPAY_PLAN_PRO
      : process.env.RAZORPAY_PLAN_TEAM;
  if (!id) {
    throw new Error(
      `RAZORPAY_PLAN_${planKey.toUpperCase()} is not set. Run: npm run billing:setup-plans`,
    );
  }
  return id;
}

/**
 * The id Razorpay sends in a webhook -> our plan key (or null if unknown).
 * Fake ids are always recognised so tests work whatever the environment says.
 */
export function planKeyFromProviderPlan(
  id: string | undefined,
): PlanKey | null {
  if (!id) return null;
  if (id === FAKE_PLAN_IDS.pro) return "pro";
  if (id === FAKE_PLAN_IDS.team) return "team";
  if (id === process.env.RAZORPAY_PLAN_PRO) return "pro";
  if (id === process.env.RAZORPAY_PLAN_TEAM) return "team";
  return null;
}
