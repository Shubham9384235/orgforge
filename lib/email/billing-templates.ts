/**
 * Billing emails: receipt and payment-failed. Anything typed by a user
 * (organisation name) is HTML-escaped before it goes into the message.
 */
import { escapeHtml } from "@/lib/email/send";

/** Paise -> "₹499.00". Money is stored as whole paise to avoid float errors. */
export function formatInr(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

export function receiptEmail(opts: {
  orgName: string;
  planName: string;
  amountPaise: number;
}) {
  return {
    subject: `Payment received for ${opts.orgName}`,
    html: `<p>Thanks! We received <b>${formatInr(opts.amountPaise)}</b> for the
      <b>${escapeHtml(opts.planName)}</b> plan of <b>${escapeHtml(opts.orgName)}</b>.</p>`,
  };
}

export function paymentFailedEmail(opts: {
  orgName: string;
  graceDays: number;
}) {
  return {
    subject: `Payment failed for ${opts.orgName}`,
    html: `<p>We could not charge your card for <b>${escapeHtml(opts.orgName)}</b>.
      Your paid features stay on for ${opts.graceDays} more days. Please update
      your payment method with Razorpay, otherwise the organisation moves to the Free plan.</p>`,
  };
}
