/**
 * Password hashing helpers (bcrypt).
 *
 * We NEVER store real passwords. We store a "hash": a one-way scrambled
 * version. You cannot turn a hash back into the password, you can only check
 * whether a typed password produces the same hash.
 * bcrypt also adds a random "salt" automatically, so two users with the same
 * password get different hashes (defeats pre-computed lookup tables).
 */
import bcrypt from "bcryptjs";

// "Cost" = how slow the hashing is on purpose. Each +1 doubles the time.
// Slow is good: it makes guessing millions of passwords very expensive.
const COST = 12;

/** Turn a typed password into a safe hash to store in the database. */
export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

/** Check a typed password against the stored hash (true = match). */
export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
