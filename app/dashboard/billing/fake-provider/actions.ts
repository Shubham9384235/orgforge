/**
 * Buttons of the FAKE payment console (development only).
 *
 * Each button builds a Razorpay-shaped event, SIGNS it with the webhook secret,
 * and feeds it to the SAME function the real webhook route uses
 * (processWebhookRequest). So you can watch real billing logic run without any
 * payment account: the only fake part is "who sends the message".
 */
"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import type { PlanKey } from "@/config/plans";
import { PLANS } from "@/config/plans";
import { buildFakeEvent } from "@/lib/billing/fake";
import { processWebhookRequest } from "@/lib/billing/webhook";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";

const BACK = "/dashboard/billing/fake-provider";

export async function fakeProviderEvent(formData: FormData) {
  if (process.env.NODE_ENV === "production")
    throw new Error("Disabled in production");
  const { userId, org, role } = await requireActiveOrg();
  if (!can(role, "billing:manage")) redirect(BACK);

  const sub = await withTenant({ orgId: org.id, userId }, (tx) =>
    tx.subscription.findFirst({ where: { organizationId: org.id } }),
  );
  if (!sub) redirect("/dashboard/billing");

  const kind = String(formData.get("kind"));
  const now = new Date();
  // Plan the next charge is for: a pending change if there is one, else the current one.
  const plan = (sub.pendingPlanKey ?? sub.planKey) as PlanKey;
  const amount = PLANS[plan].priceInr * 100; // paise
  const common = { subId: sub.providerSubId, orgId: org.id, planKey: plan };

  const events =
    kind === "pay" || kind === "renew"
      ? // A first payment sends "activated" then "charged"; a renewal sends "charged".
        [
          ...(kind === "pay"
            ? [
                buildFakeEvent({
                  ...common,
                  type: "subscription.activated",
                  createdAt: now,
                }),
              ]
            : []),
          buildFakeEvent({
            ...common,
            type: "subscription.charged",
            // Always a little later than the "activated" event above.
            createdAt: new Date(now.getTime() + 1000),
            periodStart: now,
            payment: { id: `pay_fake_${randomUUID().slice(0, 10)}`, amount },
          }),
        ]
      : kind === "fail"
        ? [
            buildFakeEvent({
              ...common,
              type: "subscription.pending",
              createdAt: now,
            }),
          ]
        : kind === "halt"
          ? [
              buildFakeEvent({
                ...common,
                type: "subscription.halted",
                createdAt: now,
              }),
            ]
          : kind === "cancel"
            ? [
                buildFakeEvent({
                  ...common,
                  type: "subscription.cancelled",
                  createdAt: now,
                }),
              ]
            : [];

  for (const e of events) {
    await processWebhookRequest({
      rawBody: e.raw,
      signature: e.signature,
      eventIdHeader: e.eventId,
    });
  }
  redirect(`${BACK}?done=${encodeURIComponent(kind)}`);
}
