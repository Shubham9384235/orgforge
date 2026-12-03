/**
 * "Which organisation is the user working in right now?"
 *
 * A person can belong to several organisations. We remember their choice in a
 * cookie named `active_org`. IMPORTANT security idea: a cookie is just text the
 * user can edit, so we NEVER trust it. Every request we re-check in the
 * database that this user really is a member of that org.
 *
 * (Part 3) The lookups below run through withUser(), so even the database
 * itself only reveals the user's OWN memberships here.
 */
import { cookies } from "next/headers";
import type { Role } from "@prisma/client";
import { withUser } from "@/lib/tenancy/with-tenant";

export const ACTIVE_ORG_COOKIE = "active_org";

/** Remember which org the user chose (same cookie settings every time). */
export async function rememberActiveOrg(orgId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true, // JavaScript in the page cannot read it (blocks XSS theft)
    sameSite: "lax", // not sent on cross-site POSTs (basic CSRF protection)
    path: "/",
  });
}

export type ActiveOrgContext = {
  org: { id: string; name: string; slug: string; planKey: string };
  role: Role;
};

/**
 * Returns the user's current org + their role in it, or null if they have no
 * organisation yet.
 */
export async function getActiveOrg(
  userId: string,
): Promise<ActiveOrgContext | null> {
  const cookieStore = await cookies();
  const wantedOrgId = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;

  return withUser(userId, async (tx) => {
    // Step 1: try the org named in the cookie, BUT only if the user is a member.
    // (Filtering by userId is what makes a forged cookie useless.)
    if (wantedOrgId) {
      const m = await tx.membership.findFirst({
        where: {
          userId,
          organizationId: wantedOrgId,
          organization: { deletedAt: null }, // ignore deleted orgs
        },
        include: { organization: true },
      });
      if (m) return toContext(m);
    }

    // Step 2: cookie missing or invalid -> fall back to their oldest membership.
    const first = await tx.membership.findFirst({
      where: { userId, organization: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      include: { organization: true },
    });
    return first ? toContext(first) : null;
  });
}

// Pick just the fields we need so we do not leak extra data around the app.
function toContext(m: {
  role: Role;
  organization: { id: string; name: string; slug: string; planKey: string };
}): ActiveOrgContext {
  const { id, name, slug, planKey } = m.organization;
  return { org: { id, name, slug, planKey }, role: m.role };
}
