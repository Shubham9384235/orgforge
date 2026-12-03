/**
 * Tests for rate limiting (lib/ratelimit.ts). The pure helpers need nothing;
 * the counter tests use the real database (Docker must be running).
 * Time is simulated by passing `now`, so nothing here sleeps.
 */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  clientIp,
  limiterKey,
  purgeOldRateLimits,
  rateLimit,
  windowStartFor,
} from "@/lib/ratelimit";

const run = randomUUID().slice(0, 8);
const key = (n: string) => limiterKey(`test:${run}`, n);

afterAll(async () => {
  // Remove only the rows this test file created (their keys start with the hash
  // of nothing predictable, so we delete by recent windows we used).
  await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: new Date("2001-01-01") } },
  });
  await prisma.$disconnect();
});

// Fixed fake clocks in the year 2000 so these rows never mix with real ones.
const T0 = new Date("2000-01-01T00:00:10Z");
const T_NEXT_WINDOW = new Date("2000-01-01T00:01:10Z");

describe("pure helpers", () => {
  it("rounds time down to the start of its window", () => {
    const start = windowStartFor(new Date("2000-01-01T00:07:42Z"), 15 * 60);
    expect(start.toISOString()).toBe("2000-01-01T00:00:00.000Z");
  });

  it("never stores the raw identifier in the key", () => {
    const k = limiterKey("login:acct", "alice@example.com|1.2.3.4");
    expect(k).not.toContain("alice");
    expect(k).not.toContain("1.2.3.4");
    expect(k.startsWith("login:acct:")).toBe(true);
  });

  it("takes the first address of x-forwarded-for", () => {
    const h = new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" });
    expect(clientIp(h)).toBe("9.9.9.9");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("the counter", () => {
  it("allows up to the limit, then blocks", async () => {
    const k = key("sequence");
    const results = [];
    for (let i = 0; i < 5; i++) {
      results.push(await rateLimit({ key: k, limit: 3, windowSec: 60, now: T0 }));
    }
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false, false]);
    expect(results[0]?.remaining).toBe(2);
    expect(results[3]?.remaining).toBe(0);
    // 10s into a 60s window -> 50s until it resets.
    expect(results[3]?.retryAfterSec).toBe(50);
  });

  it("starts fresh in the next time window", async () => {
    const k = key("reset");
    for (let i = 0; i < 4; i++) {
      await rateLimit({ key: k, limit: 3, windowSec: 60, now: T0 });
    }
    const later = await rateLimit({
      key: k,
      limit: 3,
      windowSec: 60,
      now: T_NEXT_WINDOW,
    });
    expect(later.allowed).toBe(true);
  });

  it("keeps different keys separate", async () => {
    const a = key("A");
    const b = key("B");
    for (let i = 0; i < 4; i++) {
      await rateLimit({ key: a, limit: 3, windowSec: 60, now: T0 });
    }
    const other = await rateLimit({ key: b, limit: 3, windowSec: 60, now: T0 });
    expect(other.allowed).toBe(true);
  });

  it("lets exactly `limit` through when 25 requests arrive at once", async () => {
    const k = key("race");
    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        rateLimit({ key: k, limit: 5, windowSec: 60, now: T0 }),
      ),
    );
    // One atomic statement per attempt: no two requests see the same number.
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });

  it("purges old windows but keeps recent ones", async () => {
    const recent = key("recent");
    await rateLimit({ key: recent, limit: 3, windowSec: 60 }); // real "now"
    const purged = await purgeOldRateLimits(24);
    expect(purged).toBeGreaterThan(0); // the year-2000 rows
    const stillThere = await prisma.rateLimit.count({ where: { key: recent } });
    expect(stillThere).toBe(1);
    await prisma.rateLimit.deleteMany({ where: { key: recent } });
  });
});
