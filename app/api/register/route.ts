/**
 * Sign-up endpoint: POST /api/register
 *
 * Receives { name, email, password } as JSON, creates the user, and returns:
 *   201 = created, 400 = invalid input, 409 = email already taken.
 * (The browser then logs the new user in using Auth.js, see auth-form.tsx.)
 */
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { clientIp, LIMITS, limiterKey, rateLimit } from "@/lib/ratelimit";
import { signupSchema } from "@/lib/validation";

export async function POST(req: Request) {
  // Part 7: rate limit BEFORE doing any work, so a script cannot create
  // thousands of accounts (each one costs us a slow bcrypt hash + a DB row).
  const limited = await rateLimit({
    key: limiterKey("register:ip", clientIp(req.headers)),
    ...LIMITS.registerPerIp,
  });
  if (!limited.allowed) {
    return Response.json(
      { error: "Too many sign-up attempts. Please try again later." },
      // 429 = "Too Many Requests"; Retry-After tells well-behaved clients when to return.
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }

  // `.catch(() => null)` so a broken/empty body gives a clean 400, not a crash.
  const body = await req.json().catch(() => null);

  // Validate on the SERVER even though the form also checks: anyone can call
  // this URL directly without using our form.
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }
  const { name, email, password } = parsed.data;

  // Friendly check: is this email already used?
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return Response.json(
      { error: "Email already registered" },
      { status: 409 }, // 409 = "Conflict"
    );
  }

  try {
    await prisma.user.create({
      // We store the HASH, never the real password.
      data: { name, email, passwordHash: await hashPassword(password) },
    });
  } catch {
    // Two people signing up with the same email at the exact same moment can
    // both pass the check above. The database's UNIQUE rule on email stops
    // the second one, and we land here. It is the real safety net.
    return Response.json(
      { error: "Email already registered" },
      { status: 409 },
    );
  }
  return Response.json({ ok: true }, { status: 201 });
}
