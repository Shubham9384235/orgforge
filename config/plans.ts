/**
 * THE single source of truth for what each plan includes.
 *
 * To change a limit or unlock a feature for a plan, edit ONLY this file.
 * Nothing else in the app hard-codes numbers like "3 projects". Code asks:
 *   getPlan(org.planKey).limits.projects   or   hasFeature(planKey, "exportCsv")
 *
 * `null` for a limit means "unlimited".
 * Prices are TEST-MODE values (INR per month) used in Part 6 (billing).
 */

export type PlanKey = "free" | "pro" | "team";

export type Plan = {
  key: PlanKey;
  name: string;
  priceInr: number;
  limits: {
    seats: number | null; // members + pending invitations
    projects: number | null; // total projects (hard limit)
    notesPerMonth: number | null; // notes created per calendar month
  };
  auditRetentionDays: number;
  features: {
    exportCsv: boolean; // download notes as a CSV file
    auditLog: boolean; // see the audit log page (built in Part 7)
  };
};

export const PLANS: Record<PlanKey, Plan> = {
  free: {
    key: "free",
    name: "Free",
    priceInr: 0,
    limits: { seats: 2, projects: 3, notesPerMonth: 100 },
    auditRetentionDays: 7,
    features: { exportCsv: false, auditLog: false },
  },
  pro: {
    key: "pro",
    name: "Pro",
    priceInr: 499,
    limits: { seats: 5, projects: 20, notesPerMonth: 2000 },
    auditRetentionDays: 30,
    features: { exportCsv: true, auditLog: true },
  },
  team: {
    key: "team",
    name: "Team",
    priceInr: 1999,
    limits: { seats: 25, projects: null, notesPerMonth: 20000 },
    auditRetentionDays: 365,
    features: { exportCsv: true, auditLog: true },
  },
};

/** At this fraction of a limit we show a warning (the "soft limit"). */
export const SOFT_LIMIT_RATIO = 0.8;

/** Look up a plan by the text stored in the database. Unknown value -> Free (safe default). */
export function getPlan(planKey: string): Plan {
  return PLANS[planKey as PlanKey] ?? PLANS.free;
}

/** Does this plan include a feature? One helper used everywhere (feature flags). */
export function hasFeature(
  planKey: string,
  feature: keyof Plan["features"],
): boolean {
  return getPlan(planKey).features[feature];
}
