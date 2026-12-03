/**
 * DEVELOPMENT-ONLY helper: switch the organisation's plan with one click so you
 * can test limits and feature flags before real billing exists.
 *
 * It is REMOVED (disabled) in production, and in Part 6 real plan changes will
 * come only from verified payment webhooks. Until then this is the only way a
 * plan changes, so it is guarded twice:
 *   - refuses to run when NODE_ENV is "production"
 *   - only an OWNER (can "billing:manage") may use it
 */
"use server";

import { redirect } from "next/navigation";
import { PLANS, type PlanKey } from "@/config/plans";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";

export async function devSetPlan(formData: FormData) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("devSetPlan is disabled in production");
  }
  const { userId, org, role } = await requireActiveOrg();
  if (!can(role, "billing:manage"))
    redirect("/dashboard?error=Only the owner can change the plan");

  const plan = String(formData.get("plan"));
  if (!(plan in PLANS)) redirect("/dashboard?error=Unknown plan");

  await withTenant({ orgId: org.id, userId }, async (tx) => {
    await tx.organization.update({
      where: { id: org.id },
      data: { planKey: plan },
    });
    await tx.auditLog.create({
      data: {
        organizationId: org.id,
        actorId: userId,
        action: "plan.changed",
        targetType: "Organization",
        targetId: org.id,
        metadata: {
          from: org.planKey,
          to: plan as PlanKey,
          source: "dev-switch",
        },
      },
    });
  });
  redirect("/dashboard?notice=Plan changed (dev switch)");
}
