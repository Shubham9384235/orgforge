/**
 * Billing actions: start checkout, change plan, cancel.
 *
 * Golden rule: these actions only ASK the provider to do something and record
 * our intention (pendingPlanKey, cancelAtPeriodEnd). They NEVER change the
 * organisation's plan. Only a verified webhook does that
 * (lib/billing/webhook.ts), because only the provider knows if money arrived.
 */
"use server";

import { redirect } from "next/navigation";
import { PLANS, type PlanKey } from "@/config/plans";
import { checkPlanChangeAllowed } from "@/lib/billing/downgrade";
import { getProvider } from "@/lib/billing/provider";
import { BillingProviderError, type PaidPlanKey } from "@/lib/billing/types";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";

const PAGE = "/dashboard/billing";

function go(kind: "error" | "notice", message: string): never {
  redirect(`${PAGE}?${kind}=${encodeURIComponent(message)}`);
}

// Common gate: logged in, in an org, and allowed to manage billing (owner only).
async function billingContext() {
  const c = await requireActiveOrg();
  if (!can(c.role, "billing:manage"))
    go("error", "Only the owner can manage billing");
  const sub = await withTenant({ orgId: c.org.id, userId: c.userId }, (tx) =>
    tx.subscription.findFirst({ where: { organizationId: c.org.id } }),
  );
  return { ...c, sub };
}

const isPaid = (p: string): p is PaidPlanKey => p === "pro" || p === "team";

/** Subscribe to a paid plan for the first time: create it at the provider, send the user to pay. */
export async function startCheckout(formData: FormData) {
  const { userId, org, sub } = await billingContext();
  const plan = String(formData.get("plan"));
  if (!isPaid(plan)) go("error", "Choose Pro or Team");
  if (sub && (sub.status === "active" || sub.status === "past_due")) {
    go("error", "You already have a subscription. Use Change plan instead.");
  }

  let created;
  try {
    created = await getProvider().createSubscription({
      orgId: org.id,
      planKey: plan,
    });
  } catch (e) {
    if (e instanceof BillingProviderError) go("error", e.message);
    throw e;
  }

  await withTenant({ orgId: org.id, userId }, async (tx) => {
    // upsert = create, or replace an earlier abandoned checkout (status "created").
    await tx.subscription.upsert({
      where: { organizationId: org.id },
      create: {
        organizationId: org.id,
        providerSubId: created.providerSubId,
        planKey: plan,
        status: "created",
      },
      update: {
        providerSubId: created.providerSubId,
        planKey: plan,
        status: "created",
        pendingPlanKey: null,
        pendingChangeAt: null,
        cancelAtPeriodEnd: false,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: org.id,
        actorId: userId,
        action: "billing.checkout_started",
        targetType: "Subscription",
        metadata: { plan },
      },
    });
  });
  // Off to the provider's payment page. The plan does NOT change yet.
  redirect(created.checkoutUrl);
}

/** Move between plans. Upgrade = now; downgrade = at the end of the paid period. */
export async function changePlan(formData: FormData) {
  const { userId, org, sub } = await billingContext();
  const target = String(formData.get("plan")) as PlanKey;
  if (!(target in PLANS)) go("error", "Unknown plan");
  if (!sub || sub.status !== "active")
    go("error", "You have no active subscription");
  if (target === sub.planKey) go("error", "You are already on that plan");
  if (sub.pendingPlanKey)
    go("error", "A plan change is already waiting to take effect");

  // Going to Free = cancelling at the end of the period.
  if (target === "free") return cancelSubscription();

  if (!isPaid(target)) go("error", "Unknown plan");
  const isUpgrade =
    PLANS[target].priceInr > PLANS[sub.planKey as PlanKey].priceInr;

  // A downgrade must not leave the organisation over its new limits.
  if (!isUpgrade) {
    const check = await withTenant({ orgId: org.id, userId }, (tx) =>
      checkPlanChangeAllowed(tx, { orgId: org.id, target }),
    );
    if (!check.ok)
      go("error", `Cannot downgrade yet. ${check.reasons.join(" ")}`);
  }

  try {
    await getProvider().changePlan({
      providerSubId: sub.providerSubId,
      planKey: target,
      when: isUpgrade ? "now" : "cycle_end",
    });
  } catch (e) {
    if (e instanceof BillingProviderError) go("error", e.message);
    throw e;
  }

  await withTenant({ orgId: org.id, userId }, async (tx) => {
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        pendingPlanKey: target,
        pendingChangeAt: isUpgrade ? "now" : "cycle_end",
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: org.id,
        actorId: userId,
        action: isUpgrade
          ? "billing.upgrade_requested"
          : "billing.downgrade_requested",
        targetType: "Subscription",
        targetId: sub.id,
        metadata: { from: sub.planKey, to: target },
      },
    });
  });
  go(
    "notice",
    isUpgrade
      ? "Upgrade requested. Your plan changes when the payment is confirmed."
      : "Downgrade scheduled for the end of your current billing period.",
  );
}

/** Cancel at the end of the period already paid for (the owner keeps access until then). */
export async function cancelSubscription() {
  const { userId, org, sub } = await billingContext();
  if (!sub || sub.status !== "active")
    go("error", "You have no active subscription");

  // Same rule as a downgrade: moving to Free must fit the Free limits.
  const check = await withTenant({ orgId: org.id, userId }, (tx) =>
    checkPlanChangeAllowed(tx, { orgId: org.id, target: "free" }),
  );
  if (!check.ok) go("error", `Cannot cancel yet. ${check.reasons.join(" ")}`);

  try {
    await getProvider().cancel({
      providerSubId: sub.providerSubId,
      atCycleEnd: true,
    });
  } catch (e) {
    if (e instanceof BillingProviderError) go("error", e.message);
    throw e;
  }

  await withTenant({ orgId: org.id, userId }, async (tx) => {
    await tx.subscription.update({
      where: { id: sub.id },
      data: { cancelAtPeriodEnd: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId: org.id,
        actorId: userId,
        action: "billing.cancel_requested",
        targetType: "Subscription",
        targetId: sub.id,
      },
    });
  });
  go(
    "notice",
    "Cancellation scheduled. You keep your plan until the period ends.",
  );
}
