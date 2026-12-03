/**
 * Safety check for a database (run it after migrating a NEW database, e.g. Neon):
 *
 *   npm run db:check
 *
 * It proves the security set-up really works on THIS database, instead of
 * assuming it does because it worked on Docker:
 *   1. every migration has been applied
 *   2. the APP role (DATABASE_URL) is not a superuser and cannot bypass
 *      row-level security; otherwise tenant isolation would silently be OFF
 *   3. row-level security is switched on (and forced) for every tenant table
 *   4. with no tenant chosen, the app role sees ZERO memberships (fails safe)
 *   5. the ADMIN role (DATABASE_ADMIN_URL) can bypass row-level security,
 *      which the billing cron's SECURITY DEFINER function relies on
 *
 * It only READS. It prints role names and yes/no answers, never passwords.
 */
import "dotenv/config";
import { Client } from "pg";

// WebhookEvent and EmailOutbox are deliberately NOT here: they are system
// tables shared by all tenants (see the "billing" migration), not tenant data.
const TENANT_TABLES = [
  "Membership",
  "Invitation",
  "AuditLog",
  "Project",
  "Note",
  "UsageCounter",
  "Subscription",
  "Payment",
];

let failures = 0;
function check(ok: boolean, label: string, hint = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && hint ? `\n      -> ${hint}` : ""}`);
  if (!ok) failures++;
}

async function connect(url: string | undefined, name: string) {
  if (!url) throw new Error(`${name} is not set`);
  // Neon (and most hosted Postgres) needs TLS; the URL's sslmode handles it.
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

async function main() {
  const admin = await connect(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
  const app = await connect(process.env.DATABASE_URL, "DATABASE_URL");
  try {
    // 1) migrations
    const migrations = await admin.query(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE finished_at IS NULL)::int AS unfinished
       FROM _prisma_migrations`,
    );
    const m = migrations.rows[0];
    check(m.n > 0 && m.unfinished === 0, `migrations applied (${m.n})`, "run: npx prisma migrate deploy");

    // 2) the app role
    const appRole = await app.query(
      `SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    const a = appRole.rows[0];
    console.log(`      app role: ${a.name}`);
    check(!a.rolsuper, "app role is NOT a superuser", "DATABASE_URL must use the orgforge_app role");
    check(!a.rolbypassrls, "app role can NOT bypass row-level security", "ALTER ROLE orgforge_app NOBYPASSRLS");

    // 3) RLS enabled + forced on every tenant table
    const rls = await admin.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relname = ANY($1) AND relkind = 'r'`,
      [TENANT_TABLES],
    );
    for (const t of TENANT_TABLES) {
      const row = rls.rows.find((r) => r.relname === t);
      check(
        !!row && row.relrowsecurity && row.relforcerowsecurity,
        `row-level security ON + FORCED on "${t}"`,
        "a migration did not run; run: npx prisma migrate deploy",
      );
    }

    // 4) fails safe: no tenant chosen -> zero rows, even if rows exist
    const total = (await admin.query(`SELECT count(*)::int AS n FROM "Membership"`)).rows[0].n;
    const seen = (await app.query(`SELECT count(*)::int AS n FROM "Membership"`)).rows[0].n;
    check(seen === 0, `app role without a tenant sees 0 of ${total} memberships`);

    // 5) the admin role
    const adminRole = await admin.query(
      `SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    const ad = adminRole.rows[0];
    console.log(`      admin role: ${ad.name}`);
    check(
      ad.rolsuper || ad.rolbypassrls,
      "admin role can bypass row-level security (needed by the billing cron function)",
      "the grace-period job would see no subscriptions; tell Claude this line failed",
    );
  } finally {
    await admin.end();
    await app.end();
  }
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  // Print only the message: connection errors can include the host, never the password.
  console.error("Error:", e instanceof Error ? e.message : e);
  process.exit(1);
});
