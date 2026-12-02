/**
 * Health check: GET /api/health
 *
 * Answers "is the app alive, and can it reach the database?".
 * Hosting platforms and monitoring tools call URLs like this to decide
 * whether your app is healthy.
 */
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    // The cheapest possible query: if this works, the database is reachable.
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", db: "up" });
  } catch {
    // 503 = "Service Unavailable": the app runs but a dependency is down.
    return Response.json({ status: "degraded", db: "down" }, { status: 503 });
  }
}
