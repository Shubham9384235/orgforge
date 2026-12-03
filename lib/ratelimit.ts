/**
 * Rate limiting = "at most N tries per time window", per key.
 *
 * Why we need it: without it, a script can try millions of passwords on /login,
 * create millions of fake accounts, or spam invitation emails through us.
 *
 * How it works (a "fixed window" counter stored in Postgres):
 *   - Time is cut into slots, e.g. 15 minutes each. A slot is identified by
 *     its start time.
 *   - For every (key, slot) we keep ONE row with a counter.
 *   - Each attempt does ONE atomic statement: "insert counter=1, or add 1 if
 *     the row already exists" and returns the new number. Two requests at the
 *     same instant cannot both read the same old value, because it is a single
 *     statement (same trick as usage metering in Part 5).
 *   - If the number is above the limit, the attempt is refused.
 *
 * Why Postgres and not Redis? On Vercel every request may run in a different
 * short-lived server, so a counter kept in memory would be useless. We already
 * have a database, so we use it. (At much bigger scale you would move this to
 * Redis; see the "what I would do at 100x" notes.)
 *
 * Known weakness of fixed windows: someone can do N tries at the very end of
 * one slot and N more at the start of the next. Acceptable for this project.
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";

export type RateLimitResult = {
  allowed: boolean; // may this attempt go ahead?
  remaining: number; // tries left in this slot (0 when blocked)
  retryAfterSec: number; // seconds until the next slot starts
};

/** Start of the time slot that `now` falls into. Pure function: easy to test. */
export function windowStartFor(now: Date, windowSec: number): Date {
  const ms = windowSec * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms);
}

/**
 * Turn a name like "login:ip" plus an identifier (an IP, an email) into the key
 * we store. The identifier is hashed so we never keep raw emails / IPs in this
 * table.
 */
export function limiterKey(name: string, identifier: string): string {
  const hash = createHash("sha256").update(identifier).digest("hex");
  return `${name}:${hash.slice(0, 32)}`;
}

/**
 * Count one attempt for `key` and say whether it is allowed.
 * `now` can be passed in by tests to simulate time passing.
 */
export async function rateLimit(opts: {
  key: string;
  limit: number; // max attempts per window
  windowSec: number; // window length in seconds
  now?: Date;
}): Promise<RateLimitResult> {
  const now = opts.now ?? new Date();
  const start = windowStartFor(now, opts.windowSec);

  // ONE atomic statement: insert 1, or add 1 to the existing counter.
  // RETURNING gives us the value AFTER our own increment.
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count")
    VALUES (${opts.key}, ${start}, 1)
    ON CONFLICT ("key", "windowStart")
    DO UPDATE SET "count" = "RateLimit"."count" + 1
    RETURNING "count"`;
  const count = Number(rows[0]?.count ?? 1);

  const windowEnd = start.getTime() + opts.windowSec * 1000;
  return {
    allowed: count <= opts.limit,
    remaining: Math.max(0, opts.limit - count),
    retryAfterSec: Math.max(1, Math.ceil((windowEnd - now.getTime()) / 1000)),
  };
}

/**
 * Best-effort client IP from request headers.
 * Behind Vercel / a proxy the real address is the FIRST entry of
 * x-forwarded-for. Caveat: if the app is ever exposed WITHOUT a trusted proxy,
 * a client could fake this header. Because of that we also limit by email,
 * which an attacker cannot fake.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip") || "unknown";
}

/** Housekeeping: delete counters of slots that ended long ago. */
export async function purgeOldRateLimits(
  olderThanHours = 24,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanHours * 3600 * 1000);
  const res = await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: cutoff } },
  });
  return res.count;
}

// The limits in one place (like config/plans.ts) so they are easy to tune.
export const LIMITS = {
  // Password guessing: per email+IP pair, and a wider cap per IP.
  loginPerAccount: { limit: 10, windowSec: 15 * 60 },
  loginPerIp: { limit: 30, windowSec: 15 * 60 },
  // Account creation: per IP.
  registerPerIp: { limit: 5, windowSec: 60 * 60 },
  // Invitations (each one sends an email): per user.
  invitePerUser: { limit: 20, windowSec: 60 * 60 },
} as const;
