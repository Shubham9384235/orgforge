/**
 * /dashboard/billing: the billing portal.
 * Shows the current plan and subscription state, buttons to upgrade /
 * downgrade / cancel (owner only), and the payment history.
 * Everything displayed here is read from OUR database, which the webhook
 * keeps in sync with the payment provider.
 */
import Link from "next/link";
import { PLANS, getPlan, type PlanKey } from "@/config/plans";
import { formatInr } from "@/lib/email/billing-templates";
import { getProvider } from "@/lib/billing/provider";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";
import { cancelSubscription, changePlan, startCheckout } from "./actions";

const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "-");

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { userId, org, role } = await requireActiveOrg();
  const { error, notice } = await searchParams;
  const canManage = can(role, "billing:manage");

  const { sub, payments } = await withTenant(
    { orgId: org.id, userId },
    async (tx) => ({
      sub: await tx.subscription.findFirst({
        where: { organizationId: org.id },
      }),
      payments: await tx.payment.findMany({
        where: { organizationId: org.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    }),
  );

  const current = getPlan(org.planKey);
  const active = sub?.status === "active";
  const usingFake =
    process.env.NODE_ENV !== "production" && getProvider().name === "fake";

  return (
    <main className="mx-auto mt-16 max-w-2xl space-y-6 px-4 pb-16">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{org.name}: Billing</h1>
        <Link className="underline" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded bg-green-50 p-3 text-sm text-green-800">
          {notice}
        </p>
      )}

      {/* ---- Current state ---- */}
      <section className="space-y-2 rounded border border-gray-300 p-4 text-sm">
        <h2 className="text-lg font-semibold">
          {current.name} plan{" "}
          <span className="text-sm font-normal text-gray-500">
            {current.priceInr === 0
              ? "free"
              : `${formatInr(current.priceInr * 100)}/month (test mode)`}
          </span>
        </h2>
        {sub ? (
          <ul className="space-y-1 text-gray-700">
            <li>
              Subscription status: <b>{sub.status}</b>
            </li>
            {sub.status === "created" && (
              <li className="text-amber-700">
                Waiting for payment confirmation. This page updates once the
                provider confirms (refresh in a moment).
              </li>
            )}
            {sub.currentPeriodEnd && (
              <li>Current period ends: {fmt(sub.currentPeriodEnd)}</li>
            )}
            {sub.cancelAtPeriodEnd && (
              <li className="text-amber-700">
                Cancels on {fmt(sub.currentPeriodEnd)}, then moves to Free.
              </li>
            )}
            {sub.pendingPlanKey && (
              <li className="text-amber-700">
                Change to <b>{getPlan(sub.pendingPlanKey).name}</b> pending
                {sub.pendingChangeAt === "cycle_end"
                  ? ` (at period end, ${fmt(sub.currentPeriodEnd)})`
                  : " (waiting for payment)"}
                .
              </li>
            )}
            {sub.status === "past_due" && (
              <li className="text-red-700">
                Last payment failed. Paid features stay on until{" "}
                {fmt(sub.graceEndsAt)}.
              </li>
            )}
          </ul>
        ) : (
          <p className="text-gray-600">No subscription yet.</p>
        )}
        {usingFake && sub && (
          <Link className="underline" href="/dashboard/billing/fake-provider">
            Open the fake payment console (dev only)
          </Link>
        )}
      </section>

      {/* ---- Plan buttons (owner only) ---- */}
      {canManage ? (
        <section className="space-y-3 rounded border border-gray-300 p-4">
          <h2 className="font-semibold">Plans</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {(Object.keys(PLANS) as PlanKey[]).map((key) => {
              const p = PLANS[key];
              const isCurrent = key === org.planKey;
              return (
                <div key={key} className="space-y-2 rounded border p-3 text-sm">
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-gray-600">
                    {p.priceInr === 0 ? "₹0" : `₹${p.priceInr}`}/month
                  </div>
                  <ul className="text-xs text-gray-600">
                    <li>{p.limits.seats} seats</li>
                    <li>{p.limits.projects ?? "unlimited"} projects</li>
                    <li>{p.limits.notesPerMonth} notes/month</li>
                  </ul>
                  {isCurrent ? (
                    <span className="text-xs text-gray-500">Current plan</span>
                  ) : !sub || !active ? (
                    key !== "free" && (
                      <form action={startCheckout}>
                        <input type="hidden" name="plan" value={key} />
                        <button className="rounded bg-black px-3 py-1 text-white">
                          Subscribe
                        </button>
                      </form>
                    )
                  ) : (
                    <form action={changePlan}>
                      <input type="hidden" name="plan" value={key} />
                      <button className="rounded border px-3 py-1">
                        {PLANS[key].priceInr > current.priceInr
                          ? "Upgrade"
                          : "Downgrade"}
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
          {active && !sub?.cancelAtPeriodEnd && (
            <form action={cancelSubscription}>
              <button className="text-sm text-red-600 underline">
                Cancel subscription
              </button>
            </form>
          )}
        </section>
      ) : (
        <p className="text-sm text-gray-600">
          Only the owner can change the plan.
        </p>
      )}

      {/* ---- Payment history ---- */}
      <section className="space-y-2 rounded border border-gray-300 p-4">
        <h2 className="font-semibold">Payment history</h2>
        {payments.length === 0 ? (
          <p className="text-sm text-gray-600">No payments yet.</p>
        ) : (
          <ul className="divide-y text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex justify-between py-2">
                <span>{fmt(p.createdAt)}</span>
                <span>
                  {formatInr(p.amount)} · {p.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
