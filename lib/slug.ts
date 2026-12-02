/**
 * Turn a human name into a URL-safe "slug".
 *   "  Acme Corp!! "  ->  "acme-corp"
 * Used for organisation URLs/identifiers.
 */
export function slugify(name: string): string {
  return name
    .toLowerCase() // "Acme" -> "acme"
    .trim() // remove spaces at both ends
    .replace(/[^a-z0-9]+/g, "-") // any run of non-letters/digits becomes one "-"
    .replace(/^-+|-+$/g, "") // no "-" at the very start or end
    .slice(0, 48); // keep it short
}
