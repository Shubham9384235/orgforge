/**
 * GET /api/export/projects/<id>: download a project's notes as a CSV file.
 *
 * Gated by TWO things, both checked on the server (hiding the link in the UI is
 * not security, anyone can type the URL):
 *   - the plan must include the "exportCsv" feature  -> 403 otherwise
 *   - the role must be allowed to read data          -> 403 otherwise
 */
import { auth } from "@/auth";
import { hasFeature } from "@/config/plans";
import { toCsv } from "@/lib/csv";
import { can } from "@/lib/rbac/permissions";
import { getActiveOrg } from "@/lib/tenancy/active-org";
import { withTenant } from "@/lib/tenancy/with-tenant";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const active = await getActiveOrg(session.user.id);
  if (!active) return new Response("No organisation", { status: 403 });
  if (!can(active.role, "data:read")) {
    return new Response("Forbidden", { status: 403 });
  }
  if (!hasFeature(active.org.planKey, "exportCsv")) {
    return new Response("CSV export is not included in your plan", {
      status: 403,
    });
  }

  const project = await withTenant(
    { orgId: active.org.id, userId: session.user.id },
    (tx) =>
      tx.project.findFirst({
        where: { id, organizationId: active.org.id },
        include: { notes: { orderBy: { createdAt: "asc" } } },
      }),
  );
  if (!project) return new Response("Not found", { status: 404 });

  const csv = toCsv([
    ["created_at", "note"],
    ...project.notes.map((n) => [n.createdAt.toISOString(), n.body]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="project-${project.id}.csv"`,
    },
  });
}
