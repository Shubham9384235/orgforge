-- A narrowly-scoped function for the scheduled billing job.
--
-- Subscription rows are protected by row-level security, so the job (which acts
-- for NO particular organisation) normally sees nothing. Instead of weakening
-- the policy, we add a SECURITY DEFINER function: it runs with the privileges
-- of its OWNER (the migration/admin role, which bypasses row-level security)
-- and can only answer ONE question: "which organisations have an expired grace
-- period?". It returns ids only, never data.
--
-- NOTE for production: the role that runs migrations must be allowed to bypass
-- row-level security (a superuser, or a role with BYPASSRLS), otherwise this
-- function would return nothing.
CREATE FUNCTION billing_overdue_org_ids(cutoff timestamp)
RETURNS TABLE (org_id text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public -- security best practice for SECURITY DEFINER functions
AS $$
  SELECT "organizationId"
  FROM "Subscription"
  WHERE status = 'past_due' AND "graceEndsAt" IS NOT NULL AND "graceEndsAt" < cutoff
$$;

REVOKE ALL ON FUNCTION billing_overdue_org_ids(timestamp) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_overdue_org_ids(timestamp) TO orgforge_app;
