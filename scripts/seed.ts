/**
 * Seed script: fills the DEVELOPMENT database with a lot of realistic data so
 * we can (a) look at the app with real volume and (b) measure query speed
 * (see scripts/bench-notes.ts).
 *
 * Run:   npm run db:seed
 * Safe to run again: it first deletes the organisations it created last time
 * (their ids all start with "seed-org-"), then recreates them. It never
 * touches your own organisations.
 *
 * What it creates:
 *   - 1 user  seed@orgforge.local  (password: seed-password-123, DEV ONLY)
 *   - 3 organisations on the Team plan, each with 10 projects and 10,000 notes
 *   - note timestamps spread over the last 90 days
 *
 * It talks to the database with the ADMIN connection (DATABASE_ADMIN_URL)
 * because it inserts rows for several organisations at once, which the
 * restricted app role is (on purpose) not allowed to do.
 * It also REFUSES to run when NODE_ENV is "production".
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "../lib/password";

const ORGS = 3;
const PROJECTS_PER_ORG = 10;
const NOTES_PER_ORG = 10_000;
const BATCH = 2_000; // insert this many rows per statement
const SEED_EMAIL = "seed@orgforge.local";
const SEED_PASSWORD = "seed-password-123"; // dev only, never used anywhere real

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed a production database.");
  }
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("Set DATABASE_ADMIN_URL in .env first");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

  try {
    // 1) Remove what an earlier run created (cascade deletes projects/notes).
    const removed = await db.organization.deleteMany({
      where: { id: { startsWith: "seed-org-" } },
    });
    if (removed.count) console.log(`Removed ${removed.count} old seed orgs`);

    // 2) The seed user (created once, kept between runs).
    const user = await db.user.upsert({
      where: { email: SEED_EMAIL },
      update: {},
      create: {
        email: SEED_EMAIL,
        name: "Seed User",
        passwordHash: await hashPassword(SEED_PASSWORD),
      },
    });

    const now = Date.now();
    const NINETY_DAYS = 90 * 24 * 3600 * 1000;

    for (let o = 1; o <= ORGS; o++) {
      const orgId = `seed-org-${o}`;
      await db.organization.create({
        data: {
          id: orgId,
          name: `Seed Org ${o}`,
          slug: `seed-org-${o}`,
          ownerId: user.id,
          planKey: "team", // no limits in the way (we insert directly anyway)
          memberships: { create: { userId: user.id, role: "OWNER" } },
        },
      });

      const projectIds: string[] = [];
      for (let p = 1; p <= PROJECTS_PER_ORG; p++) {
        const id = `seed-proj-${o}-${p}`;
        projectIds.push(id);
        await db.project.create({
          data: { id, organizationId: orgId, name: `Project ${p}`, createdBy: user.id },
        });
      }

      // 3) Notes in batches. Timestamps are spread evenly over 90 days, newest last.
      for (let start = 0; start < NOTES_PER_ORG; start += BATCH) {
        const rows = [];
        for (let i = start; i < Math.min(start + BATCH, NOTES_PER_ORG); i++) {
          rows.push({
            id: `seed-note-${o}-${i}`,
            organizationId: orgId,
            projectId: projectIds[i % PROJECTS_PER_ORG]!,
            body: `Seed note ${i} for org ${o}`,
            createdBy: user.id,
            createdAt: new Date(now - NINETY_DAYS + (i / NOTES_PER_ORG) * NINETY_DAYS),
          });
        }
        await db.note.createMany({ data: rows });
      }
      console.log(`Org ${o}: ${PROJECTS_PER_ORG} projects, ${NOTES_PER_ORG} notes`);
    }

    console.log(`\nDone. Log in as ${SEED_EMAIL} / ${SEED_PASSWORD}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
