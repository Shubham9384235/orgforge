-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Note" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Project_organizationId_createdAt_idx" ON "Project"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Note_organizationId_createdAt_id_idx" ON "Note"("organizationId", "createdAt" DESC, "id");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =============================================================================
-- TENANT ISOLATION (Row-Level Security). Added by hand on top of the generated SQL.
--
-- Idea: the database itself refuses to show or change a row that belongs to a
-- different organisation, even if our application code forgets a filter.
--
-- 1) A restricted login role for the running app. The admin role (the one that
--    runs migrations) is a Postgres SUPERUSER, and superusers IGNORE row-level
--    security completely, so the app must NOT connect as that role.
-- 2) Per request, the app tells Postgres who is asking by setting two
--    transaction-local variables: app.org_id and app.user_id (see lib/tenancy/with-tenant.ts).
-- 3) Policies compare each row's organizationId with app.org_id.
-- =============================================================================

-- 1) The app role. DEV-ONLY default password; in production run
--    ALTER ROLE orgforge_app PASSWORD '<strong secret>' and put it in DATABASE_URL.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orgforge_app') THEN
    CREATE ROLE orgforge_app LOGIN PASSWORD 'orgforge_app' NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO orgforge_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO orgforge_app;
-- Tables created by FUTURE migrations get the same permissions automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO orgforge_app;

-- 2) Turn the security on. FORCE = apply it even to the table's owner.
ALTER TABLE "Membership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Membership" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Invitation" FORCE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog"   FORCE ROW LEVEL SECURITY;
ALTER TABLE "Project"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Project"    FORCE ROW LEVEL SECURITY;
ALTER TABLE "Note"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Note"       FORCE ROW LEVEL SECURITY;

-- 3) The rules. current_setting('app.org_id', true): the `true` means "return
--    NULL instead of an error if the variable was never set". NULL never equals
--    anything, so a request with NO tenant context sees ZERO rows (safe default).

-- Plain tenant tables: you only see / change rows of the current organisation.
-- USING = which existing rows are visible; WITH CHECK = which new/changed rows are allowed.
CREATE POLICY tenant_isolation ON "Invitation" FOR ALL
  USING ("organizationId" = current_setting('app.org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));
CREATE POLICY tenant_isolation ON "AuditLog" FOR ALL
  USING ("organizationId" = current_setting('app.org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));
CREATE POLICY tenant_isolation ON "Project" FOR ALL
  USING ("organizationId" = current_setting('app.org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));
CREATE POLICY tenant_isolation ON "Note" FOR ALL
  USING ("organizationId" = current_setting('app.org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));

-- Membership is special: before we know the active org we must ask
-- "which organisations am I in?", so a user may READ their own memberships
-- (userId match) as well as every membership of the current org.
-- But WRITES are allowed only inside the current org, so nobody can add
-- themselves to someone else's organisation.
CREATE POLICY membership_read ON "Membership" FOR SELECT
  USING (
    "organizationId" = current_setting('app.org_id', true)
    OR "userId" = current_setting('app.user_id', true)
  );
CREATE POLICY membership_insert ON "Membership" FOR INSERT
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));
CREATE POLICY membership_update ON "Membership" FOR UPDATE
  USING ("organizationId" = current_setting('app.org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.org_id', true));
CREATE POLICY membership_delete ON "Membership" FOR DELETE
  USING ("organizationId" = current_setting('app.org_id', true));
