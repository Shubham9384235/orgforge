/**
 * Database connection (Prisma client).
 *
 * Every file that needs to read/write the database does:
 *     import { prisma } from "@/lib/db";
 * and then e.g. `prisma.user.findUnique(...)`.
 *
 * Prisma 7 does not connect by itself; we give it a "driver adapter"
 * (PrismaPg) which uses the `pg` library and the DATABASE_URL from `.env`.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// In development, Next.js reloads files every time you save. Without the
// trick below, each reload would open a NEW database connection and you would
// quickly run out of connections. We keep one client on `globalThis`
// (a place that survives reloads) and reuse it.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

// Only cache it globally outside production (production never hot-reloads).
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
