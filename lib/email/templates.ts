/**
 * Email contents. One function per email type keeps wording in one place.
 */
import { escapeHtml } from "@/lib/email/send";

export function inviteEmail(opts: {
  orgName: string;
  inviterName: string;
  role: string;
  link: string;
  hours: number;
}) {
  // Everything that came from a user is escaped before going into HTML.
  const org = escapeHtml(opts.orgName);
  const who = escapeHtml(opts.inviterName);
  return {
    subject: `${opts.inviterName} invited you to join ${opts.orgName}`,
    html: `
      <p>${who} invited you to join <b>${org}</b> as <b>${escapeHtml(opts.role)}</b>.</p>
      <p><a href="${opts.link}">Accept the invitation</a></p>
      <p>This link works once and expires in ${opts.hours} hours.
      If you did not expect this, you can ignore this email.</p>
    `,
  };
}
