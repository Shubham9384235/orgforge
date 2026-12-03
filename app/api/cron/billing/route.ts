/**
 * GET /api/cron/billing: scheduled maintenance, called every few minutes by a
 * scheduler (Vercel Cron in Part 8, or any service that can call a URL).
 *   1. sends emails waiting in the outbox (and retries failed ones)
 *   2. moves organisations whose payment grace period ended to the Free plan
 *
 * Protected by a shared secret: the caller must send
 *   Authorization: Bearer <CRON_SECRET>
 * Without CRON_SECRET configured the endpoint is disabled (safe default).
 */
import { timingSafeEqual } from "node:crypto";
import { expireOverdueSubscriptions } from "@/lib/billing/grace";
import { processOutbox } from "@/lib/email/outbox";

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function GET(req: Request) {
  if (!authorised(req)) return new Response("Unauthorized", { status: 401 });
  const emails = await processOutbox();
  const grace = await expireOverdueSubscriptions();
  return Response.json({ emails, grace });
}
