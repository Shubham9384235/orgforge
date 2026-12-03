/**
 * The dashboard, served at /dashboard. A SERVER component: it runs on the
 * server, talks to the database directly, and sends finished HTML to the browser.
 *
 * Shows: who is logged in, the organisations they belong to (with a switcher),
 * the active organisation's member list, and a form to create a new org.
 */
import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { can } from "@/lib/rbac/permissions";
import { getActiveOrg } from "@/lib/tenancy/active-org";
import { withTenant, withUser } from "@/lib/tenancy/with-tenant";
import { createOrganization, switchOrganization } from "./actions";
import { inviteMember, revokeInvite } from "./team-actions";
import Link from "next/link";
import { UsagePanel } from "@/components/usage-panel";
import { PLANS } from "@/config/plans";
import { getUsageSummary } from "@/lib/metering/summary";
import { devSetPlan } from "./dev-actions";
import {
  changeRoleAction,
  leaveOrganisationAction,
  removeMemberAction,
} from "./member-actions";
import { whyCannotChangeRole, whyCannotRemove } from "@/lib/members/service";

export default async function DashboardPage({
  searchParams,
}: {
  // In recent Next.js versions, searchParams is a Promise.
  searchParams: Promise<{
    error?: string; // red message
    notice?: string; // green message
    inviteLink?: string; // shown only when an email could not be sent
  }>;
}) {
  // Protect the page: no session -> go to login.
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { error, notice, inviteLink } = await searchParams;

  // All orgs this user belongs to (for the switcher).
  // withUser = "I am this user, no organisation chosen yet".
  const memberships = await withUser(session.user.id, (tx) =>
    tx.membership.findMany({
      where: { userId: session.user.id, organization: { deletedAt: null } },
      include: { organization: true },
      orderBy: { createdAt: "asc" },
    }),
  );

  // The org they are currently working in (null if they have none yet).
  const active = await getActiveOrg(session.user.id);

  // Member list: only load it if this role is allowed to see it.
  // withTenant = "I am this user, working inside THIS organisation": the
  // database itself will refuse to return rows from any other organisation.
  const members =
    active && can(active.role, "org:view")
      ? await withTenant(
          { orgId: active.org.id, userId: session.user.id },
          (tx) =>
            tx.membership.findMany({
              where: { organizationId: active.org.id },
              include: { user: { select: { name: true, email: true } } },
              orderBy: { createdAt: "asc" },
            }),
        )
      : [];

  // Part 5: plan and usage numbers for the active organisation.
  const summary = active
    ? await getUsageSummary({
        orgId: active.org.id,
        userId: session.user.id,
        planKey: active.org.planKey,
      })
    : null;

  // Part 4: may this user invite people? (one permission check, same function)
  const canInvite = !!active && can(active.role, "member:invite");

  // Pending (not accepted, not cancelled) invitations of the active org.
  const pendingInvites =
    active && canInvite
      ? await withTenant(
          { orgId: active.org.id, userId: session.user.id },
          (tx) =>
            tx.invitation.findMany({
              where: {
                organizationId: active.org.id,
                acceptedAt: null,
                revokedAt: null,
              },
              orderBy: { createdAt: "desc" },
            }),
        )
      : [];

  const card = "rounded border border-gray-300 p-4 space-y-3";

  return (
    <main className="mx-auto mt-16 max-w-2xl space-y-6 px-4 pb-16">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">
          Welcome, {session.user.name ?? session.user.email}
        </h1>
        {/* Inline server action: logs out then goes to /login. */}
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button className="rounded border px-3 py-2">Log out</button>
        </form>
      </header>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {notice && (
        <div className="space-y-2 rounded bg-green-50 p-3 text-sm text-green-800">
          <p>{notice}</p>
          {/* Fallback when the email could not be sent: share the link by hand. */}
          {inviteLink && (
            <input
              readOnly
              value={inviteLink}
              className="w-full rounded border bg-white px-2 py-1 text-black"
            />
          )}
        </div>
      )}

      {/* ---- Active organisation + members ---- */}
      {active ? (
        <section className={card}>
          <h2 className="text-lg font-semibold">
            {active.org.name}{" "}
            <span className="text-sm font-normal text-gray-500">
              you are {active.role} · plan: {active.org.planKey}
            </span>
          </h2>
          <ul className="divide-y text-sm">
            {members.map((m) => {
              // Same rule functions the server uses, so buttons only appear
              // when the server would actually accept the click.
              const isSelf = m.userId === session.user.id;
              const canRemoveThem =
                !isSelf && !whyCannotRemove(active.role, m.role, false);
              const canLeave = isSelf && !whyCannotRemove(active.role, m.role, true);
              const canChangeRole =
                !whyCannotChangeRole(active.role, m.role, "MEMBER", isSelf);
              return (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>{m.user.name ?? m.user.email}</span>
                  <span className="flex items-center gap-2">
                    {canChangeRole ? (
                      // Owner only: switch between Admin and Member.
                      <form action={changeRoleAction} className="flex gap-1">
                        <input type="hidden" name="membershipId" value={m.id} />
                        <select
                          name="role"
                          defaultValue={m.role}
                          className="rounded border border-gray-300 px-1 py-0.5 text-black"
                        >
                          <option value="MEMBER">Member</option>
                          <option value="ADMIN">Admin</option>
                        </select>
                        <button className="rounded border px-2">Save</button>
                      </form>
                    ) : (
                      <span className="text-gray-500">{m.role}</span>
                    )}
                    {canRemoveThem && (
                      <form action={removeMemberAction}>
                        <input type="hidden" name="membershipId" value={m.id} />
                        <button className="text-red-600 underline">Remove</button>
                      </form>
                    )}
                    {canLeave && (
                      <form action={leaveOrganisationAction}>
                        <input type="hidden" name="membershipId" value={m.id} />
                        <button className="text-red-600 underline">Leave</button>
                      </form>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <p className="text-gray-600">
          You are not in any organisation yet. Create one below.
        </p>
      )}

      {/* ---- Part 5: plan, usage and the product itself ---- */}
      {active && summary && (
        <>
          <UsagePanel
            planKey={active.org.planKey}
            usage={summary.usage}
            seats={summary.seats}
          />
          <Link
            href="/dashboard/projects"
            className="inline-block rounded bg-black px-4 py-2 text-white"
          >
            Open projects
          </Link>{" "}
          <Link
            href="/dashboard/billing"
            className="inline-block rounded border px-4 py-2"
          >
            Billing
          </Link>{" "}
          {/* Part 7: owners and admins see the link; the page itself also
              checks the plan, so Free shows an upgrade message. */}
          {can(active.role, "audit:view") && (
            <Link
              href="/dashboard/audit"
              className="inline-block rounded border px-4 py-2"
            >
              Audit log
            </Link>
          )}
          {/* Dev-only plan switch (see dev-actions.ts); hidden in production
              and for roles without billing rights. */}
          {process.env.NODE_ENV !== "production" &&
            can(active.role, "billing:manage") && (
              <form
                action={devSetPlan}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                <span className="text-gray-500">Dev: switch plan</span>
                {Object.values(PLANS).map((p) => (
                  <button
                    key={p.key}
                    name="plan"
                    value={p.key}
                    className={`rounded border px-2 py-1 ${
                      p.key === active.org.planKey ? "bg-black text-white" : ""
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </form>
            )}
        </>
      )}

      {/* ---- Invite people (only for roles that may: Owner / Admin) ---- */}
      {canInvite && (
        <section className={card}>
          <h2 className="font-semibold">Invite someone</h2>
          <form action={inviteMember} className="flex flex-wrap gap-2">
            <input
              name="email"
              type="email"
              required
              placeholder="teammate@example.com"
              className="min-w-0 flex-1 rounded border border-gray-300 px-3 py-2 text-black"
            />
            <select
              name="role"
              defaultValue="MEMBER"
              className="rounded border border-gray-300 px-2 py-2 text-black"
            >
              <option value="MEMBER">Member</option>
              <option value="ADMIN">Admin</option>
            </select>
            <button className="rounded bg-black px-3 py-2 text-white">
              Send invite
            </button>
          </form>
          {pendingInvites.length > 0 && (
            <ul className="divide-y text-sm">
              {pendingInvites.map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center justify-between py-2"
                >
                  <span>
                    {inv.email} · {inv.role}
                    {inv.expiresAt < new Date() && (
                      <span className="text-red-600"> (expired)</span>
                    )}
                  </span>
                  <form action={revokeInvite}>
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <button className="text-red-600 underline">Cancel</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ---- Switcher: one small form (button) per org ---- */}
      {memberships.length > 1 && (
        <section className={card}>
          <h2 className="font-semibold">Switch organisation</h2>
          <div className="flex flex-wrap gap-2">
            {memberships.map((m) => (
              <form key={m.id} action={switchOrganization}>
                <input type="hidden" name="orgId" value={m.organizationId} />
                <button
                  className={`rounded border px-3 py-1 text-sm ${
                    m.organizationId === active?.org.id
                      ? "bg-black text-white"
                      : ""
                  }`}
                >
                  {m.organization.name}
                </button>
              </form>
            ))}
          </div>
        </section>
      )}

      {/* ---- Create a new organisation ---- */}
      <section className={card}>
        <h2 className="font-semibold">Create a new organisation</h2>
        <form action={createOrganization} className="flex gap-2">
          <input
            name="name"
            required
            placeholder="Organisation name"
            className="flex-1 rounded border border-gray-300 px-3 py-2 text-black"
          />
          <button className="rounded bg-black px-3 py-2 text-white">
            Create
          </button>
        </form>
      </section>
    </main>
  );
}
