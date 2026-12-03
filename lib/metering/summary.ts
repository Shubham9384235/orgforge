/**
 * One call that gathers everything the "Plan & usage" panel needs.
 * Shared by the dashboard and the projects page.
 */
import { getUsage } from "@/lib/metering/usage";
import { seatLimit, seatsInUse } from "@/lib/metering/seats";
import { withTenant } from "@/lib/tenancy/with-tenant";

export async function getUsageSummary(opts: {
  orgId: string;
  userId: string;
  planKey: string;
}) {
  return withTenant({ orgId: opts.orgId, userId: opts.userId }, async (tx) => ({
    usage: await getUsage(tx, { orgId: opts.orgId, planKey: opts.planKey }),
    seats: {
      used: await seatsInUse(tx, opts.orgId),
      limit: await seatLimit(tx, opts.orgId),
    },
  }));
}
