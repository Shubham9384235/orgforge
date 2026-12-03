/**
 * Invitation tokens.
 *
 * An invitation link looks like  https://app/invite/<TOKEN>.
 * The TOKEN is a secret: whoever holds it can join the organisation (if the
 * email matches). So we treat it like a password:
 *   - generate it from a cryptographically secure random source,
 *   - store only its HASH in the database (a leaked database then contains no
 *     usable links),
 *   - give the real token only to the invited person (by email).
 */
import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes = 256 bits of randomness, written as URL-safe text. */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * One-way hash (SHA-256) used for storing/looking up tokens.
 * A fast hash is fine here (unlike passwords) because the token is already
 * long and random: there is nothing to "guess" by brute force.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
