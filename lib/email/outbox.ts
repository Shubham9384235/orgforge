/**
 * The email OUTBOX (a standard reliability pattern).
 *
 * Problem: when a payment succeeds we want to (1) update the database and
 * (2) email a receipt. If we send the email first and the database update then
 * fails, the customer got a receipt for nothing. If we update first and the
 * email service is down, the receipt is lost forever.
 *
 * Solution: don't send inside the request. Instead write a row to the
 * EmailOutbox table IN THE SAME TRANSACTION as the business change. Either both
 * are saved or neither. Then a separate worker (`processOutbox`) sends pending
 * rows and retries failures later with a growing delay.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email/send";

export const MAX_ATTEMPTS = 5;
const CLAIM_MINUTES = 10; // if a worker dies mid-send, the row is retried after this long

/** Queue an email. Pass the SAME `tx` as the business change so they commit together. */
export async function enqueueEmail(
  tx: Prisma.TransactionClient,
  mail: { to: string; subject: string; html: string },
) {
  await tx.emailOutbox.create({ data: mail });
}

/** Send what is due. Safe to run often and from several workers at once. */
export async function processOutbox(
  opts: { limit?: number; now?: Date } = {},
): Promise<{ sent: number; retried: number; failed: number }> {
  const now = opts.now ?? new Date();
  const result = { sent: 0, retried: 0, failed: 0 };

  const due = await prisma.emailOutbox.findMany({
    where: {
      status: { in: ["pending", "sending"] },
      nextAttemptAt: { lte: now },
    },
    orderBy: { createdAt: "asc" },
    take: opts.limit ?? 20,
  });

  for (const mail of due) {
    // CLAIM the row: this single UPDATE succeeds for only one worker, because
    // it also moves nextAttemptAt into the future (other workers' WHERE no
    // longer matches). count === 0 means somebody else took it.
    const claimed = await prisma.emailOutbox.updateMany({
      where: { id: mail.id, nextAttemptAt: { lte: now } },
      data: {
        status: "sending",
        attempts: { increment: 1 },
        nextAttemptAt: new Date(now.getTime() + CLAIM_MINUTES * 60_000),
      },
    });
    if (claimed.count === 0) continue;

    const attempts = mail.attempts + 1;
    const res = await sendEmail({
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
    });

    if (res.sent) {
      await prisma.emailOutbox.update({
        where: { id: mail.id },
        data: { status: "sent", lastError: null },
      });
      result.sent++;
    } else if (attempts >= MAX_ATTEMPTS) {
      await prisma.emailOutbox.update({
        where: { id: mail.id },
        data: { status: "failed", lastError: res.error ?? "unknown" },
      });
      result.failed++;
    } else {
      // Exponential backoff: wait 2, 4, 8, 16 minutes between attempts.
      await prisma.emailOutbox.update({
        where: { id: mail.id },
        data: {
          status: "pending",
          lastError: res.error ?? "unknown",
          nextAttemptAt: new Date(now.getTime() + 2 ** attempts * 60_000),
        },
      });
      result.retried++;
    }
  }
  return result;
}
