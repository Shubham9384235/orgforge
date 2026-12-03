/**
 * Ends grace periods: if a payment failed and the customer did not fix it
 * within GRACE_DAYS, the organisation falls back to the Free plan.
 *
 * Run regularly by a scheduled job (app/api/cron/billing). It has no logged-in
 * user and no single organisation, so it first asks the database WHICH
 * organisations are overdue through a tiny SECURITY DEFINER function (see the
 * "billing_overdue_fn" migration): a function that is allowed to look across
 * tenants but can ONLY answer that one question. That is safer than giving the
 * whole job a key that bypasses row-level security.
 */
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/tenancy/with-tenant";

const SYSTEM_ACTOR = "system:cron";

export async function expireOverdueSubscriptions(now: Date = new Date()) {
  const overdue = await prisma.$queryRaw<{ org_id: string }[]>`
    SELECT org_id FROM billing_overdue_org_ids(${now})`;

  let downgraded = 0;
  for (const { org_id: orgId } of overdue) {
    await withTenant({ orgId, userId: SYSTEM_ACTOR }, async (tx) => {
      // Re-check inside the transaction: it may have been paid a second ago,
      // and this keeps the job safe to run twice (idempotent).
      const sub = await tx.subscription.findFirst({
        where: {
          organizationId: orgId,
          status: "past_due",
          graceEndsAt: { lt: now },
        },
      });
      if (!sub) return;
      await tx.organization.update({
        where: { id: orgId },
        data: { planKey: "free" },
      });
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: "halted",
          graceEndsAt: null,
          pendingPlanKey: null,
          pendingChangeAt: null,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: orgId,
          actorId: SYSTEM_ACTOR,
          action: "billing.grace_expired",
          targetType: "Subscription",
          targetId: sub.id,
          metadata: { to: "free" },
        },
      });
      downgraded++;
    });
  }
  return { downgraded };
}
