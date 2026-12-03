/**
 * Authentication setup (Auth.js, also called NextAuth v5).
 *
 * What this file exports:
 *   - handlers : the HTTP endpoints Auth.js needs (/api/auth/*), wired up in
 *                app/api/auth/[...nextauth]/route.ts
 *   - auth()   : call it in any server code to get the logged-in user (or null)
 *   - signIn / signOut : functions to log in / out
 *
 * How login works here ("credentials" = email + password):
 *   1. The login form calls signIn("credentials", { email, password }).
 *   2. Auth.js runs our `authorize` function below.
 *   3. If authorize returns a user, Auth.js creates a signed session cookie
 *      (a JWT). If it returns null, login fails.
 */
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { clientIp, LIMITS, limiterKey, rateLimit } from "@/lib/ratelimit";
import { loginSchema } from "@/lib/validation";

// Thrown when someone logs in too often. The `code` travels to the browser so
// the login form can say "too many attempts" instead of "wrong password".
// (It reveals nothing about whether the email exists.)
class RateLimitedError extends CredentialsSignin {
  code = "rate_limited";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  // "jwt" = the session lives in a signed cookie, not in a database table.
  // (Auth.js requires this when using the Credentials provider.)
  session: { strategy: "jwt" },
  // If someone visits a protected page logged out, send them to our own page.
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      // Runs on every login attempt. Return a user object = success, null = fail.
      async authorize(raw, request) {
        // 1) Never trust input: check it has the right shape first.
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;

        // 1b) Part 7: rate limit password guessing. Two counters: one for this
        //     email from this IP, and a wider one for the IP alone (so someone
        //     cannot try many different emails from one machine). Both are
        //     counted on every attempt, before any password work is done.
        const ip = clientIp(request.headers);
        const perAccount = await rateLimit({
          key: limiterKey("login:acct", `${parsed.data.email}|${ip}`),
          ...LIMITS.loginPerAccount,
        });
        const perIp = await rateLimit({
          key: limiterKey("login:ip", ip),
          ...LIMITS.loginPerIp,
        });
        if (!perAccount.allowed || !perIp.allowed) throw new RateLimitedError();

        // 2) Find the user by email.
        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });

        // 3) No such user (or an account without a password) -> fail.
        //    We return null for BOTH "no user" and "wrong password" so an
        //    attacker cannot use the error to discover which emails exist.
        if (!user?.passwordHash) return null;

        // 4) Compare the typed password with the stored hash.
        const ok = await verifyPassword(
          parsed.data.password,
          user.passwordHash,
        );
        return ok ? { id: user.id, email: user.email, name: user.name } : null;
      },
    }),
  ],
  callbacks: {
    // `jwt` runs when the token is created: store the user's id inside it.
    // The session carries ONLY the id; everything else (roles, plan) is
    // looked up from the database on each request so it can never be stale.
    jwt({ token, user }) {
      if (user?.id) token.sub = user.id; // `sub` ("subject") = standard JWT field for the user id
      return token;
    },
    // `session` runs when we call auth(): copy the id from the token to the
    // session object that our pages see (session.user.id).
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
