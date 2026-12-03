/**
 * Guard for "after login, go back to where you were" (the `next` URL param).
 *
 * Danger: an attacker could send a victim to /login?next=https://evil.com and,
 * after a real login, bounce them to a fake site ("open redirect").
 * So we only accept paths that stay on OUR site: they must start with a single "/".
 */
export function safeNext(next: string | undefined | null): string {
  if (!next) return "/dashboard";
  // "//evil.com" and "/\evil.com" are treated by browsers as other websites.
  if (
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.startsWith("/\\")
  ) {
    return "/dashboard";
  }
  return next;
}
