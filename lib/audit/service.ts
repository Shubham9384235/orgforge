/**
 * Reading the audit log ("who did what, when") for one organisation.
 *
 * Two independent gates decide whether someone may see it:
 *   1. ROLE : can(role, "audit:view")      -> Owner and Admin only
 *   2. PLAN : hasFeature(plan, "auditLog") -> Pro and Team only
 * And the plan also decides HOW FAR BACK they may look (retention):
 * Free 7 days, Pro 30, Team 365 (see config/plans.ts).
 *
 * Note: retention here only HIDES older rows, it does not delete them. Hiding
 * is reversible (upgrade and the history is back); deleting is not.
 */
import type { Role } from "@prisma/client";
import { getPlan, hasFeature } from "@/config/plans";
import { prisma } from "@/lib/db";
import { can } from "@/lib/rbac/permissions";
import { withTenant } from "@/lib/tenancy/with-tenant";

export const AUDIT_PAGE_SIZE = 25;

/** Both gates in one place (pure function, easy to test). */
export function canViewAuditLog(role: Role | null, planKey: string): boolean {
  return can(role, "audit:view") && hasFeature(planKey, "auditLog");
}

/** The oldest moment this plan may look back to. */
export function auditCutoff(planKey: string, now: Date = new Date()): Date {
  const days = getPlan(planKey).auditRetentionDays;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/** "billing.payment_succeeded" -> "Billing: payment succeeded" (for display). */
export function describeAction(action: string): string {
  const [area = "", ...rest] = action.split(".");
  const what = rest.join(" ").replace(/_/g, " ");
  const head = area.charAt(0).toUpperCase() + area.slice(1);
  return what ? `${head}: ${what}` : head;
}

export type AuditRow = {
  id: string;
  createdAt: Date;
  action: string;
  actorLabel: string; // a name, an email, or "System"
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
};

/**
 * One page of events, newest first.
 * `cursor` = the id of the last row of the previous page (omit for page 1).
 * Returns `nextCursor` when there is another page.
 */
export async function listAuditEvents(opts: {
  orgId: string;
  userId: string;
  planKey: string;
  cursor?: string;
  now?: Date;
}): Promise<{ rows: AuditRow[]; nextCursor: string | null }> {
  const cutoff = auditCutoff(opts.planKey, opts.now);

  const events = await withTenant(
    { orgId: opts.orgId, userId: opts.userId },
    (tx) =>
      tx.auditLog.findMany({
        // organizationId is filtered by the database policy too (RLS); we also
        // say it explicitly so the query uses the (org, createdAt) index.
        where: { organizationId: opts.orgId, createdAt: { gte: cutoff } },
        // `id` as a tie-breaker keeps the order stable when two events share a timestamp.
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: AUDIT_PAGE_SIZE + 1, // one extra row = "is there a next page?"
        ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      }),
  );

  const hasMore = events.length > AUDIT_PAGE_SIZE;
  const page = hasMore ? events.slice(0, AUDIT_PAGE_SIZE) : events;

  // Turn actor ids into readable names (one query for the whole page).
  const userIds = [
    ...new Set(
      page.map((e) => e.actorId).filter((id): id is string => !!id),
    ),
  ];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const byId = new Map(users.map((u) => [u.id, u.name ?? u.email]));

  const rows = page.map((e) => ({
    id: e.id,
    createdAt: e.createdAt,
    action: e.action,
    actorLabel: !e.actorId
      ? "Unknown"
      : e.actorId.startsWith("system:")
        ? `System (${e.actorId.slice("system:".length)})`
        : (byId.get(e.actorId) ?? "A removed user"),
    targetType: e.targetType,
    targetId: e.targetId,
    metadata: e.metadata,
  }));

  return {
    rows,
    nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
  };
}
