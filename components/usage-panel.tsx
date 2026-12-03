/**
 * "Plan & usage" card: shows the plan name and a progress bar for every metered
 * resource (green = fine, amber = 80%+ soft limit, red = hard limit reached).
 * A server component: it receives ready-made data, no database access here.
 */
import { getPlan } from "@/config/plans";
import type { UsageLine } from "@/lib/metering/usage";

const BAR = { ok: "bg-green-500", warn: "bg-amber-500", full: "bg-red-500" };

export function UsagePanel({
  planKey,
  usage,
  seats,
}: {
  planKey: string;
  usage: UsageLine[];
  seats: { used: number; limit: number | null };
}) {
  const plan = getPlan(planKey);
  // Seats are shown with the same bars; build a line for them too.
  const seatPercent = seats.limit
    ? Math.min(100, Math.round((seats.used / seats.limit) * 100))
    : 0;
  const seatState =
    seats.limit && seats.used >= seats.limit
      ? "full"
      : seatPercent >= 80
        ? "warn"
        : "ok";

  const lines = [
    {
      key: "seats",
      label: "Seats (members + pending invites)",
      used: seats.used,
      limit: seats.limit,
      percent: seatPercent,
      state: seatState as "ok" | "warn" | "full",
      resetsOn: null as Date | null,
    },
    ...usage.map((u) => ({ ...u, key: u.metric })),
  ];

  return (
    <section className="space-y-3 rounded border border-gray-300 p-4">
      <h2 className="font-semibold">
        Plan: {plan.name}{" "}
        <span className="text-sm font-normal text-gray-500">
          {plan.priceInr === 0 ? "free" : `₹${plan.priceInr}/month (test mode)`}
        </span>
      </h2>
      {lines.map((l) => (
        <div key={l.key} className="space-y-1 text-sm">
          <div className="flex justify-between">
            <span>{l.label}</span>
            <span className="text-gray-600">
              {l.used} / {l.limit ?? "unlimited"}
              {l.resetsOn &&
                ` · resets ${l.resetsOn.toISOString().slice(0, 10)}`}
            </span>
          </div>
          <div className="h-2 rounded bg-gray-200">
            <div
              className={`h-2 rounded ${BAR[l.state]}`}
              style={{ width: `${l.percent}%` }}
            />
          </div>
          {l.state === "warn" && (
            <p className="text-amber-700">Almost at your limit.</p>
          )}
          {l.state === "full" && (
            <p className="text-red-700">Limit reached. Upgrade to add more.</p>
          )}
        </div>
      ))}
    </section>
  );
}
