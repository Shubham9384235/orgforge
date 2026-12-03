/**
 * The ONLY door to tenant data.
 *
 * Why this file exists: the database enforces tenant isolation with Row-Level
 * Security (see the migration "tenant_rls"). Postgres has to be told, for each
 * request, WHO is asking and for WHICH organisation. We do that by setting two
 * variables (app.org_id, app.user_id) at the start of a database transaction.
 * The security rules then read those variables.
 *
 * Key facts:
 *  - set_config(name, value, true): the `true` means "only for this transaction".
 *    When the transaction ends the values vanish, so one request can never leak
 *    its identity into another request that reuses the same connection.
 *  - If you forget to use these helpers and call `prisma.note.findMany()`
 *    directly, no variable is set, the policies see NULL, and you get ZERO rows.
 *    Forgetting fails safe (empty) instead of unsafe (leaking).
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// `tx` is a Prisma client that runs inside the transaction.
export type Tx = Prisma.TransactionClient;

export type TenantContext = {
  orgId: string;
  userId: string;
};

/**
 * Run `fn` as "this user, inside this organisation".
 * Use for everything that reads or writes organisation data
 * (projects, notes, members, invitations, audit log...).
 */
export async function withTenant<T>(
  ctx: TenantContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  // Refuse to run without both ids: an empty id must never mean "everything".
  if (!ctx.orgId || !ctx.userId) {
    throw new Error("withTenant requires both orgId and userId");
  }
  return prisma.$transaction(async (tx) => {
    // Values are passed as bound parameters (the ${...}), never glued into the
    // SQL text, so they cannot be used for SQL injection.
    await tx.$queryRaw`SELECT set_config('app.org_id', ${ctx.orgId}, true), set_config('app.user_id', ${ctx.userId}, true)`;
    return fn(tx);
  });
}

/**
 * Run `fn` as "this user", with NO organisation chosen yet.
 * The only thing this unlocks is the user's OWN memberships ("which
 * organisations am I in?"), which is needed before an org can be selected.
 */
export async function withUser<T>(
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!userId) throw new Error("withUser requires a userId");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  });
}

/**
 * Run `fn` as "someone holding this invitation token (hash)".
 * The only thing this unlocks is READING the single invitation whose
 * tokenHash matches (see migration "invite_token_policy"). Used by the
 * "accept invitation" page before the user belongs to any organisation.
 */
export async function withInviteToken<T>(
  tokenHash: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!tokenHash) throw new Error("withInviteToken requires a tokenHash");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.invite_hash', ${tokenHash}, true)`;
    return fn(tx);
  });
}
