/**
 * Usage metering: counting what an organisation has used and enforcing the
 * limits of its plan (config/plans.ts).
 *
 * THE hard part is races. Imagine the Free plan allows 3 projects and the org
 * has 2. Two people click "Create project" at the same instant:
 *     naive code:  count = 2 (ok!)   count = 2 (ok!)  -> both create -> 4 projects!
 * Fix: do "check the limit AND increment" as ONE atomic SQL statement:
 *     INSERT ... ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < limit
 * Postgres locks the counter row, so the second request waits, sees used = 3,
 * the WHERE fails, and nothing is incremented -> it is refused.
 *
 * Also: `consume` runs INSIDE the same database transaction as the action it
 * meters (e.g. creating the note). If creating the note then fails, the
 * transaction rolls back and the counter goes back too: no phantom usage.
 */
import { getPlan, SOFT_LIMIT_RATIO, type Plan } from "@/config/plans";
import type { Tx } from "@/lib/tenancy/with-tenant";

export type Metric = "projects" | "notes";

type MetricDef = {
  label: string;
  /** "lifetime" = one row forever; "monthly" = a new row each calendar month. */
  period: "lifetime" | "monthly";
  limitOf: (plan: Plan) => number | null;
};

export const METRICS: Record<Metric, MetricDef> = {
  projects: {
    label: "Projects",
    period: "lifetime",
    limitOf: (p) => p.limits.projects,
  },
  notes: {
    label: "Notes this month",
    period: "monthly",
    limitOf: (p) => p.limits.notesPerMonth,
  },
};

// Stand-in for "unlimited" (largest value of a 32-bit integer column).
const UNLIMITED = 2_147_483_647;

/** The row key for a metric "now": epoch for lifetime, 1st of the month (UTC) for monthly. */
export function periodStartFor(metric: Metric, now: Date = new Date()): Date {
  if (METRICS[metric].period === "lifetime") return new Date(0);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** First moment of the next period (when a monthly counter resets), or null for lifetime. */
export function nextResetFor(
  metric: Metric,
  now: Date = new Date(),
): Date | null {
  if (METRICS[metric].period === "lifetime") return null;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** Thrown when a hard limit is hit. The message is safe to show to the user. */
export class LimitError extends Error {
  constructor(
    public metric: Metric,
    public limit: number,
    planName: string,
  ) {
    super(
      `You have reached the ${planName} plan limit of ${limit} ${METRICS[metric].label.toLowerCase()}. Upgrade your plan to add more.`,
    );
  }
}

/**
 * Use up one unit of a metric, atomically. Returns the new total.
 * Throws LimitError if the plan's hard limit would be exceeded.
 * Call inside withTenant(...) so it shares the transaction with the real action.
 */
export async function consume(
  tx: Tx,
  opts: { orgId: string; planKey: string; metric: Metric },
): Promise<number> {
  const plan = getPlan(opts.planKey);
  const limit = METRICS[opts.metric].limitOf(plan);
  const max = limit ?? UNLIMITED;
  const period = periodStartFor(opts.metric);

  // A limit of 0 would let the very first INSERT through, so refuse up front.
  if (max <= 0) throw new LimitError(opts.metric, max, plan.name);

  // The atomic "check and increment" (see the explanation at the top of the file).
  //  - first use of the period: the INSERT creates the row with used = 1
  //  - later uses: ON CONFLICT updates it, but ONLY IF used < max
  //  - RETURNING gives a row only when something was inserted/updated
  const rows = await tx.$queryRaw<{ used: number }[]>`
    INSERT INTO "UsageCounter" ("organizationId", "metric", "periodStart", "used")
    VALUES (${opts.orgId}, ${opts.metric}, ${period}, 1)
    ON CONFLICT ("organizationId", "metric", "periodStart")
    DO UPDATE SET "used" = "UsageCounter"."used" + 1
    WHERE "UsageCounter"."used" < ${max}
    RETURNING "used"`;

  // No row back = the WHERE failed = the limit is already reached.
  if (rows.length === 0) throw new LimitError(opts.metric, max, plan.name);
  return rows[0].used;
}

/** Give one unit back (e.g. when a project is deleted). Never goes below 0. */
export async function release(
  tx: Tx,
  opts: { orgId: string; metric: Metric },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "UsageCounter"
    SET "used" = GREATEST("used" - 1, 0)
    WHERE "organizationId" = ${opts.orgId}
      AND "metric" = ${opts.metric}
      AND "periodStart" = ${periodStartFor(opts.metric)}`;
}

export type UsageLine = {
  metric: Metric;
  label: string;
  used: number;
  limit: number | null; // null = unlimited
  percent: number; // 0-100, 0 when unlimited
  state: "ok" | "warn" | "full"; // warn = soft limit (80%), full = hard limit
  resetsOn: Date | null;
};

/** Everything the usage dashboard needs, for the CURRENT period of each metric. */
export async function getUsage(
  tx: Tx,
  opts: { orgId: string; planKey: string },
): Promise<UsageLine[]> {
  const plan = getPlan(opts.planKey);
  const counters = await tx.usageCounter.findMany({
    where: { organizationId: opts.orgId },
  });

  return (Object.keys(METRICS) as Metric[]).map((metric) => {
    const period = periodStartFor(metric).getTime();
    const used =
      counters.find(
        (c) => c.metric === metric && c.periodStart.getTime() === period,
      )?.used ?? 0;
    const limit = METRICS[metric].limitOf(plan);
    const ratio = limit ? used / limit : 0;
    return {
      metric,
      label: METRICS[metric].label,
      used,
      limit,
      percent: limit ? Math.min(100, Math.round(ratio * 100)) : 0,
      state:
        limit === null
          ? "ok"
          : ratio >= 1
            ? "full"
            : ratio >= SOFT_LIMIT_RATIO
              ? "warn"
              : "ok",
      resetsOn: nextResetFor(metric),
    };
  });
}
