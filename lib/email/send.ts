/**
 * Sending email through Resend (https://resend.com), using plain `fetch`.
 *
 * Design rule: sending email must NEVER crash the feature that asked for it.
 * If Resend is down, the key is missing or the address is not allowed, we
 * return { sent: false } and the caller carries on (for invitations the
 * dashboard then shows the link so you can share it manually).
 *
 * Environment variables (put them in .env, never in code):
 *   RESEND_API_KEY : your secret key from the Resend dashboard
 *   EMAIL_FROM     : sender, e.g. "OrgForge <onboarding@resend.dev>"
 *                    (onboarding@resend.dev works without owning a domain,
 *                     but Resend then only delivers to YOUR OWN account email)
 */

export type SendResult = { sent: boolean; error?: string };

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
}): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Local development without a key: say so in the terminal and move on.
    console.warn(
      `[email] RESEND_API_KEY not set, email to ${input.to} not sent ("${input.subject}")`,
    );
    return { sent: false, error: "no_api_key" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        // The key travels only in this header, and is never logged.
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM ?? "OrgForge <onboarding@resend.dev>",
        to: [input.to],
        subject: input.subject,
        html: input.html,
      }),
    });
    if (!res.ok) {
      // e.g. 403 when sending to an address Resend does not allow yet.
      console.error(`[email] Resend rejected the email: HTTP ${res.status}`);
      return { sent: false, error: `resend_${res.status}` };
    }
    return { sent: true };
  } catch {
    // Network problem: treat like any other failure.
    return { sent: false, error: "network" };
  }
}

/**
 * Make text safe to put inside HTML. Names typed by users (organisation name,
 * inviter name) must never be able to inject tags into our email.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
