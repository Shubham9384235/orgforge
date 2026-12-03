/**
 * Audit log page, /dashboard/audit: a read-only history of what happened in
 * the organisation (who invited whom, plan changes, payments, removals...).
 *
 * Access = role (Owner/Admin) AND plan (Pro/Team). Everyone else gets a
 * clear message instead of data. The data query itself is also protected by
 * the database (row-level security), so even a bug here could not show
 * another organisation's events.
 */
import Link from "next/link";
import { getPlan } from "@/config/plans";
import {
  auditCutoff,
  canViewAuditLog,
  describeAction,
  listAuditEvents,
} from "@/lib/audit/service";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { userId, org, role } = await requireActiveOrg();
  const { cursor } = await searchParams;
  const plan = getPlan(org.planKey);

  const back = (
    <Link href="/dashboard" className="text-sm underline">
      ← Back to dashboard
    </Link>
  );

  // Gate 1: role. Members never see this page's data.
  if (!can(role, "audit:view")) {
    return (
      <main className="mx-auto mt-16 max-w-2xl space-y-4 px-4">
        {back}
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-gray-600">
          Only owners and admins can view the audit log.
        </p>
      </main>
    );
  }

  // Gate 2: plan. Allowed role but Free plan -> explain how to unlock it.
  if (!canViewAuditLog(role, org.planKey)) {
    return (
      <main className="mx-auto mt-16 max-w-2xl space-y-4 px-4">
        {back}
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-gray-600">
          The audit log is not part of the {plan.name} plan. Upgrade to Pro (30
          days of history) or Team (1 year) to see who did what in{" "}
          {org.name}.
        </p>
        {can(role, "billing:manage") && (
          <Link
            href="/dashboard/billing"
            className="inline-block rounded bg-black px-4 py-2 text-white"
          >
            See plans
          </Link>
        )}
      </main>
    );
  }

  const { rows, nextCursor } = await listAuditEvents({
    orgId: org.id,
    userId,
    planKey: org.planKey,
    cursor,
  });
  const since = auditCutoff(org.planKey);

  return (
    <main className="mx-auto mt-16 max-w-3xl space-y-4 px-4 pb-16">
      {back}
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <p className="text-sm text-gray-500">
        {org.name} · {plan.name} plan keeps {plan.auditRetentionDays} days of
        history (showing since {since.toLocaleDateString()}).
      </p>

      {rows.length === 0 ? (
        <p className="text-gray-600">No events in this period.</p>
      ) : (
        <ul className="divide-y rounded border border-gray-300 text-sm">
          {rows.map((e) => (
            <li key={e.id} className="space-y-1 p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">{describeAction(e.action)}</span>
                <time className="text-gray-500" dateTime={e.createdAt.toISOString()}>
                  {e.createdAt.toLocaleString()}
                </time>
              </div>
              <div className="text-gray-600">
                by {e.actorLabel}
                {e.targetType ? ` · ${e.targetType}` : ""}
              </div>
              {/* Extra details (plan names, amounts...). React escapes the text,
                  so nothing stored here can run as HTML or script. */}
              {e.metadata != null && (
                <code className="block break-all text-xs text-gray-500">
                  {JSON.stringify(e.metadata)}
                </code>
              )}
            </li>
          ))}
        </ul>
      )}

      {nextCursor && (
        <Link
          href={`/dashboard/audit?cursor=${encodeURIComponent(nextCursor)}`}
          className="inline-block rounded border px-3 py-2 text-sm"
        >
          Older events →
        </Link>
      )}
    </main>
  );
}
