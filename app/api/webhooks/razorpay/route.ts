/**
 * POST /api/webhooks/razorpay: where Razorpay sends payment events.
 *
 * Set this URL in the Razorpay dashboard (Settings -> Webhooks), with the same
 * secret you put in RAZORPAY_WEBHOOK_SECRET. All the real logic is in
 * lib/billing/webhook.ts; this file only reads the raw request.
 *
 * Answers:
 *   200 = handled (including "already handled before" and "ignored")
 *   400 = unreadable message,  401 = signature wrong
 *   500 = we failed: Razorpay will retry later (we WANT that)
 */
import { after } from "next/server";
import { processWebhookRequest } from "@/lib/billing/webhook";
import { processOutbox } from "@/lib/email/outbox";

export async function POST(req: Request) {
  // `.text()`, NOT `.json()`: the signature is computed over the EXACT bytes
  // Razorpay sent, so we must keep them untouched until verified.
  const rawBody = await req.text();

  const { status, outcome } = await processWebhookRequest({
    rawBody,
    signature: req.headers.get("x-razorpay-signature"),
    eventIdHeader: req.headers.get("x-razorpay-event-id"),
  });

  // Best effort: try to send queued emails right away, AFTER answering Razorpay.
  // `after()` matters on Vercel: a promise left running when the response is
  // sent can be frozen and never finish; after() keeps the function alive for
  // it. Still best effort: if it fails, the emails stay in the outbox and the
  // cron job sends them later (the outbox is the durable part).
  if (status === 200) {
    after(() => processOutbox({ limit: 5 }).catch(() => {}));
  }

  return Response.json({ outcome }, { status });
}
