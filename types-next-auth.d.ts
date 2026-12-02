/**
 * TypeScript-only file (no runtime code).
 * By default Auth.js's session.user has no `id`. We store the id in the
 * session (see auth.ts), so here we TELL TypeScript that `id` exists.
 * Without this, `session.user.id` would show a type error.
 */
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}
