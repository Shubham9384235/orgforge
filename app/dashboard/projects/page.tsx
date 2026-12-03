/**
 * /dashboard/projects: the list of projects of the active organisation,
 * a form to create one, and the plan/usage panel (so you SEE the limit).
 */
import Link from "next/link";
import { UsagePanel } from "@/components/usage-panel";
import { getUsageSummary } from "@/lib/metering/summary";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";
import { createProject, deleteProject } from "./actions";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { userId, org, role } = await requireActiveOrg();
  const { error } = await searchParams;

  const projects = await withTenant({ orgId: org.id, userId }, (tx) =>
    tx.project.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { notes: true } } },
    }),
  );
  const { usage, seats } = await getUsageSummary({
    orgId: org.id,
    userId,
    planKey: org.planKey,
  });
  const canWrite = can(role, "data:write");

  return (
    <main className="mx-auto mt-16 max-w-2xl space-y-6 px-4 pb-16">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{org.name}: Projects</h1>
        <Link className="underline" href="/dashboard">
          Back to dashboard
        </Link>
      </header>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <UsagePanel planKey={org.planKey} usage={usage} seats={seats} />

      {canWrite && (
        <form action={createProject} className="flex gap-2">
          <input
            name="name"
            required
            placeholder="New project name"
            className="flex-1 rounded border border-gray-300 px-3 py-2 text-black"
          />
          <button className="rounded bg-black px-3 py-2 text-white">
            Create
          </button>
        </form>
      )}

      {projects.length === 0 ? (
        <p className="text-gray-600">No projects yet.</p>
      ) : (
        <ul className="divide-y rounded border border-gray-300">
          {projects.map((p) => (
            <li key={p.id} className="flex items-center justify-between p-3">
              <Link className="underline" href={`/dashboard/projects/${p.id}`}>
                {p.name}
              </Link>
              <span className="flex items-center gap-4 text-sm text-gray-600">
                {p._count.notes} notes
                {canWrite && (
                  <form action={deleteProject}>
                    <input type="hidden" name="projectId" value={p.id} />
                    <button className="text-red-600 underline">Delete</button>
                  </form>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
