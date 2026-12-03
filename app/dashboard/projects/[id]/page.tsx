/**
 * /dashboard/projects/<id>: one project with its notes, a form to add notes,
 * and (on plans that include it) a CSV export link: a "feature flag" demo.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasFeature } from "@/config/plans";
import { UsagePanel } from "@/components/usage-panel";
import { getUsageSummary } from "@/lib/metering/summary";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";
import { createNote, deleteNote } from "../actions";

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const { userId, org, role } = await requireActiveOrg();

  const project = await withTenant({ orgId: org.id, userId }, (tx) =>
    tx.project.findFirst({
      where: { id, organizationId: org.id },
      include: {
        // Only the newest 50: a project can hold thousands of notes and
        // sending them all to the browser would be slow (Week 5 measurement).
        // The full set is available through the CSV export.
        notes: { orderBy: { createdAt: "desc" }, take: 50 },
        _count: { select: { notes: true } },
      },
    }),
  );
  // Not found OR belongs to another organisation (invisible to us): same answer.
  if (!project) notFound();

  const { usage, seats } = await getUsageSummary({
    orgId: org.id,
    userId,
    planKey: org.planKey,
  });
  const canWrite = can(role, "data:write");
  const canExport =
    hasFeature(org.planKey, "exportCsv") && can(role, "data:read");

  return (
    <main className="mx-auto mt-16 max-w-2xl space-y-6 px-4 pb-16">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{project.name}</h1>
        <Link className="underline" href="/dashboard/projects">
          All projects
        </Link>
      </header>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <UsagePanel planKey={org.planKey} usage={usage} seats={seats} />

      {canWrite && (
        <form action={createNote} className="space-y-2">
          <input type="hidden" name="projectId" value={project.id} />
          <textarea
            name="body"
            required
            maxLength={2000}
            placeholder="Write a note..."
            className="w-full rounded border border-gray-300 px-3 py-2 text-black"
          />
          <button className="rounded bg-black px-3 py-2 text-white">
            Add note
          </button>
        </form>
      )}

      <div className="flex items-center justify-between text-sm">
        <span className="text-gray-600">
          {project._count.notes > project.notes.length
            ? `Showing the latest ${project.notes.length} of ${project._count.notes} notes`
            : `${project._count.notes} notes`}
        </span>
        {canExport ? (
          // Plain link: the browser downloads the file the route returns.
          <a className="underline" href={`/api/export/projects/${project.id}`}>
            Export CSV
          </a>
        ) : (
          <span className="text-gray-400">
            CSV export is available on Pro and Team
          </span>
        )}
      </div>

      <ul className="divide-y rounded border border-gray-300">
        {project.notes.map((n) => (
          <li key={n.id} className="flex items-start justify-between gap-4 p-3">
            <span className="whitespace-pre-wrap text-sm">{n.body}</span>
            {canWrite && (
              <form action={deleteNote}>
                <input type="hidden" name="projectId" value={project.id} />
                <input type="hidden" name="noteId" value={n.id} />
                <button className="text-sm text-red-600 underline">
                  Delete
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
