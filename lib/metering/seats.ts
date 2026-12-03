/**
 * Seat limits: how many people (members + pending invitations) an organisation
 * may have, according to its plan.
 *
 * Why not use the atomic-counter trick from usage.ts? Seats go up AND down in
 * several places (accept invite, remove member...). Instead we SERIALISE all
 * seat changes of one organisation with a Postgres "advisory lock": inside a
 * transaction, only one request at a time can hold the lock for a given org, so
 * "count the seats, then add one" cannot interleave with another request.
 * The lock is released automatically when the transaction ends.
 */
import { getPlan } from "@/config/plans";
import type { Tx } from "@/lib/tenancy/with-tenant";

/** Wait until we are the only request changing this organisation's seats. */
export async function lockSeats(tx: Tx, orgId: string): Promise<void> {
  // hashtext() turns the org id into the number the lock API needs.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orgId}))`;
}

/** Seats currently taken: members plus invitations that could still be accepted. */
export async function seatsInUse(tx: Tx, orgId: string): Promise<number> {
  const [members, pending] = await Promise.all([
    tx.membership.count({ where: { organizationId: orgId } }),
    tx.invitation.count({
      where: {
        organizationId: orgId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    }),
  ]);
  return members + pending;
}

/** The seat limit of this organisation's plan (null = unlimited). */
export async function seatLimit(tx: Tx, orgId: string): Promise<number | null> {
  const org = await tx.organization.findUnique({
    where: { id: orgId },
    select: { planKey: true },
  });
  return getPlan(org?.planKey ?? "free").limits.seats;
}
