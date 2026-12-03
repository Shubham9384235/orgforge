/**
 * The FAKE payment console (development only): stands in for the Razorpay
 * payment page and for Razorpay's server events, so you can try every billing
 * situation without an account. Hidden in production.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProvider } from "@/lib/billing/provider";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";
import { fakeProviderEvent } from "./actions";

const BUTTONS = [
  {
    kind: "pay",
    label: "1. Customer pays (first payment)",
    hint: "Sends activated + charged: plan upgrades, payment recorded, receipt queued.",
  },
  {
    kind: "renew",
    label: "2. Next billing cycle charges",
    hint: "Sends charged. Applies a pending upgrade/downgrade.",
  },
  {
    kind: "fail",
    label: "3. A payment fails",
    hint: "Sends pending: grace period starts, failure email queued.",
  },
  {
    kind: "halt",
    label: "4. Retries exhausted",
    hint: "Sends halted: back to the Free plan.",
  },
  {
    kind: "cancel",
    label: "5. Cancellation takes effect",
    hint: "Sends cancelled: back to the Free plan.",
  },
];

export default async function FakeProviderPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string }>;
}) {
  // Only available with the fake provider and never in production.
  if (process.env.NODE_ENV === "production" || getProvider().name !== "fake")
    notFound();

  const { userId, org } = await requireActiveOrg();
  const { done } = await searchParams;
  const sub = await withTenant({ orgId: org.id, userId }, (tx) =>
    tx.subscription.findFirst({ where: { organizationId: org.id } }),
  );

  return (
    <main className="mx-auto mt-16 max-w-2xl space-y-4 px-4 pb-16">
      <h1 className="text-2xl font-semibold">
        Fake payment provider (dev only)
      </h1>
      <p className="text-sm text-gray-600">
        Pretend to be Razorpay. Each button sends a correctly signed webhook to
        the real handler. Organisation: <b>{org.name}</b>.
      </p>
      {done && (
        <p className="rounded bg-green-50 p-3 text-sm text-green-800">
          Sent: {done}
        </p>
      )}
      {!sub ? (
        <p>
          No subscription yet. Start a checkout from the billing page first.
        </p>
      ) : (
        <>
          <p className="text-sm">
            Subscription <code>{sub.providerSubId}</code>: status{" "}
            <b>{sub.status}</b>, plan <b>{sub.planKey}</b>
            {sub.pendingPlanKey && (
              <>
                , pending change to <b>{sub.pendingPlanKey}</b>
              </>
            )}
          </p>
          <ul className="space-y-3">
            {BUTTONS.map((b) => (
              <li key={b.kind} className="rounded border p-3">
                <form action={fakeProviderEvent} className="space-y-1">
                  <input type="hidden" name="kind" value={b.kind} />
                  <button className="rounded bg-black px-3 py-1 text-white">
                    {b.label}
                  </button>
                  <p className="text-xs text-gray-600">{b.hint}</p>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link className="underline" href="/dashboard/billing">
        Back to billing
      </Link>
    </main>
  );
}
