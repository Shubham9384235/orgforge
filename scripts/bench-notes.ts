/**
 * Benchmark: how much does a database index speed up listing notes?
 *
 * Run (after `npm run db:seed`):   npm run bench:notes
 *
 * It measures two list queries the way the app runs them (restricted app role,
 * inside withTenant, so row-level security is included), 300 times each, and
 * prints p50 / p95 latency (p95 = "95% of requests were at least this fast",
 * the number people quote because it shows the slow tail, not the average).
 *
 *   Q1  "latest 50 notes of the whole organisation"
 *   Q2  "latest 50 notes of ONE project"   (what a project page needs)
 *
 * under three index setups:
 *   A  NO index on Note except the primary key       (the "before")
 *   B  the index we have: (organizationId, createdAt DESC, id)
 *   C  B plus a composite for Q2: (organizationId, projectId, createdAt DESC)
 *
 * The script changes indexes using the ADMIN connection, and ALWAYS puts the
 * database back to setup B at the end (even after an error). Use only on a
 * development database.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { prisma } from "../lib/db";
import { withTenant } from "../lib/tenancy/with-tenant";

const ORG = "seed-org-1";
const PROJECT = "seed-proj-1-1";
const RUNS = 300;
const WARMUP = 30;

const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL }),
});

const OLD_IDX = "Note_organizationId_createdAt_id_idx";
const NEW_IDX = "Note_organizationId_projectId_createdAt_idx";

async function setIndexes(setup: "A" | "B" | "C") {
  // Identifiers are fixed constants in this file, never user input.
  await admin.$executeRawUnsafe(`DROP INDEX IF EXISTS "${OLD_IDX}"`);
  await admin.$executeRawUnsafe(`DROP INDEX IF EXISTS "${NEW_IDX}"`);
  if (setup === "B" || setup === "C") {
    await admin.$executeRawUnsafe(
      `CREATE INDEX "${OLD_IDX}" ON "Note"("organizationId", "createdAt" DESC, "id")`,
    );
  }
  if (setup === "C") {
    await admin.$executeRawUnsafe(
      `CREATE INDEX "${NEW_IDX}" ON "Note"("organizationId", "projectId", "createdAt" DESC)`,
    );
  }
  // Refresh the planner's statistics so it chooses plans fairly.
  await admin.$executeRawUnsafe(`ANALYZE "Note"`);
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}

async function measure(run: () => Promise<unknown>) {
  for (let i = 0; i < WARMUP; i++) await run();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    await run();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { p50: percentile(times, 0.5), p95: percentile(times, 0.95) };
}

const ctx = { orgId: ORG, userId: "bench-user" };
const q1 = () =>
  withTenant(ctx, (tx) =>
    tx.note.findMany({
      where: { organizationId: ORG },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  );
const q2 = () =>
  withTenant(ctx, (tx) =>
    tx.note.findMany({
      where: { organizationId: ORG, projectId: PROJECT },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  );

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Dev only.");
  const total = await admin.note.count({ where: { organizationId: ORG } });
  if (total < 1000) throw new Error("Run `npm run db:seed` first.");
  const all = await admin.note.count();
  console.log(`Notes in ${ORG}: ${total}; in the whole table: ${all}\n`);

  const rows: string[] = [];
  try {
    for (const setup of ["A", "B", "C"] as const) {
      await setIndexes(setup);
      const r1 = await measure(q1);
      const r2 = await measure(q2);
      const f = (n: number) => n.toFixed(2).padStart(7);
      rows.push(
        `| ${setup} | ${f(r1.p50)} | ${f(r1.p95)} | ${f(r2.p50)} | ${f(r2.p95)} |`,
      );
    }
  } finally {
    await setIndexes("B"); // always restore the real schema
    await admin.$disconnect();
    await prisma.$disconnect();
  }
  console.log("| setup | Q1 p50 ms | Q1 p95 ms | Q2 p50 ms | Q2 p95 ms |");
  console.log("|---|---|---|---|---|");
  console.log(rows.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
