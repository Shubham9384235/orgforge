-- INVITE LINKS vs ROW-LEVEL SECURITY
--
-- Problem: a person clicking an invite link is not yet in the organisation, and
-- the app does not know which organisation the link is for. The normal rule
-- ("organizationId = app.org_id") would hide the invitation from them.
--
-- Solution: allow READING exactly one invitation row: the one whose hash equals
-- the variable app.invite_hash. The app sets that variable to the hash of the
-- token from the link, so only someone who HOLDS the secret token can see the
-- row. Policies are OR-ed together, so the normal tenant rule still applies too.
-- Writes (accepting) still go through the normal tenant rule, using the
-- organisation found on the verified invitation (see lib/invites/service.ts).
CREATE POLICY invitation_by_token ON "Invitation" FOR SELECT
  USING ("tokenHash" = current_setting('app.invite_hash', true));
