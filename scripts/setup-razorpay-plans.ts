/**
 * One-time helper: creates the Pro and Team PLANS in your Razorpay account
 * (the provider needs to know the price of each plan) and prints their ids.
 *
 * Run:   npm run billing:setup-plans
 * Then copy the two printed lines into your .env file.
 *
 * It uses whatever keys are in .env: `rzp_test_...` keys create plans in TEST
 * mode (free, no real money). Running it twice creates duplicate plans, which
 * is harmless: just use the newest ids.
 */
import "dotenv/config";
import { PLANS } from "../config/plans";

async function createPlan(key: "pro" | "team") {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret)
    throw new Error(
      "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env first",
    );

  const plan = PLANS[key];
  const res = await fetch("https://api.razorpay.com/v1/plans", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      period: "monthly",
      interval: 1,
      item: {
        name: `OrgForge ${plan.name}`,
        amount: plan.priceInr * 100, // paise
        currency: "INR",
        description: `OrgForge ${plan.name} plan`,
      },
    }),
  });
  if (!res.ok)
    throw new Error(`Razorpay answered HTTP ${res.status} for ${key}`);
  return ((await res.json()) as { id: string }).id;
}

async function main() {
  console.log(`RAZORPAY_PLAN_PRO=${await createPlan("pro")}`);
  console.log(`RAZORPAY_PLAN_TEAM=${await createPlan("team")}`);
}

main().catch((e) => {
  console.error(String(e.message ?? e));
  process.exit(1);
});
