/**
 * Can an organisation move to a smaller plan?
 *
 * A downgrade must not silently leave the organisation over its new limits.
 * We check the things that are "stock" (how many exist right now):
 *   - seats in use  (members + pending invitations)
 *   - projects
 * and ask the owner to fix them first. Monthly note usage is NOT checked: it
 * resets every month, so it is not a reason to block.
 */
import { getPlan, type PlanKey } from "@/config/plans";
import { seatsInUse } from "@/lib/metering/seats";
import { periodStartFor } from "@/lib/metering/usage";
import type { Tx } from "@/lib/tenancy/with-tenant";

export type PlanChangeCheck = { ok: true } | { ok: false; reasons: string[] };

export async function checkPlanChangeAllowed(
  tx: Tx,
  opts: { orgId: string; target: PlanKey },
): Promise<PlanChangeCheck> {
  const target = getPlan(opts.target);
  const reasons: string[] = [];

  const seats = await seatsInUse(tx, opts.orgId);
  if (target.limits.seats !== null && seats > target.limits.seats) {
    reasons.push(
      `You have ${seats} people (members + pending invitations) but ${target.name} allows ${target.limits.seats}. Remove or cancel ${seats - target.limits.seats}.`,
    );
  }

  const projects =
    (
      await tx.usageCounter.findFirst({
        where: {
          organizationId: opts.orgId,
          metric: "projects",
          periodStart: periodStartFor("projects"),
        },
      })
    )?.used ?? 0;
  if (target.limits.projects !== null && projects > target.limits.projects) {
    reasons.push(
      `You have ${projects} projects but ${target.name} allows ${target.limits.projects}. Delete ${projects - target.limits.projects}.`,
    );
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
