/**
 * Server actions for Projects and Notes (the "product" our tenants use).
 *
 * Every action follows the same recipe:
 *   1. requireActiveOrg()   -> logged in + working inside an organisation
 *   2. can(role, ...)       -> is this role allowed?
 *   3. validate the input   -> Zod
 *   4. withTenant(...)      -> database work, only touching THIS organisation
 *   5. consume()/release()  -> plan limits, in the SAME transaction as the work
 */
"use server";

import { redirect } from "next/navigation";
import { LimitError, consume, release } from "@/lib/metering/usage";
import { can } from "@/lib/rbac/permissions";
import { requireActiveOrg } from "@/lib/tenancy/require-org";
import { withTenant } from "@/lib/tenancy/with-tenant";
import { noteSchema, projectSchema } from "@/lib/validation";

const LIST = "/dashboard/projects";

// Go to a page with a red error message in the URL.
function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

export async function createProject(formData: FormData) {
  const { userId, org, role } = await requireActiveOrg();
  if (!can(role, "data:write"))
    fail(LIST, "You do not have permission to do that");

  const parsed = projectSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success)
    fail(LIST, parsed.error.issues[0]?.message ?? "Invalid name");

  try {
    await withTenant({ orgId: org.id, userId }, async (tx) => {
      // Limit check + increment, atomically, in the same transaction as the insert.
      await consume(tx, {
        orgId: org.id,
        planKey: org.planKey,
        metric: "projects",
      });
      await tx.project.create({
        data: {
          organizationId: org.id,
          name: parsed.data.name,
          createdBy: userId,
        },
      });
    });
  } catch (e) {
    // A LimitError is an expected, user-facing situation; anything else is a bug.
    if (e instanceof LimitError) fail(LIST, e.message);
    throw e;
  }
  redirect(LIST);
}

export async function deleteProject(formData: FormData) {
  const { userId, org, role } = await requireActiveOrg();
  if (!can(role, "data:write"))
    fail(LIST, "You do not have permission to do that");

  const id = String(formData.get("projectId") ?? "");
  await withTenant({ orgId: org.id, userId }, async (tx) => {
    // deleteMany: returns how many rows were deleted (0 if it is not ours).
    // Notes inside the project disappear with it (cascade in the schema).
    const res = await tx.project.deleteMany({
      where: { id, organizationId: org.id },
    });
    // Only give the slot back if a project was really deleted.
    if (res.count > 0) await release(tx, { orgId: org.id, metric: "projects" });
  });
  redirect(LIST);
}

export async function createNote(formData: FormData) {
  const { userId, org, role } = await requireActiveOrg();
  const projectId = String(formData.get("projectId") ?? "");
  const page = `${LIST}/${projectId}`;
  if (!can(role, "data:write"))
    fail(page, "You do not have permission to do that");

  const parsed = noteSchema.safeParse({
    projectId,
    body: formData.get("body"),
  });
  if (!parsed.success)
    fail(page, parsed.error.issues[0]?.message ?? "Invalid note");

  try {
    await withTenant({ orgId: org.id, userId }, async (tx) => {
      // The project must exist in THIS organisation (row-level security makes
      // other organisations' projects invisible, so this also blocks cross-org notes).
      const project = await tx.project.findFirst({
        where: { id: projectId, organizationId: org.id },
      });
      if (!project) throw new Error("PROJECT_NOT_FOUND");

      await consume(tx, {
        orgId: org.id,
        planKey: org.planKey,
        metric: "notes",
      });
      await tx.note.create({
        data: {
          organizationId: org.id,
          projectId,
          body: parsed.data.body,
          createdBy: userId,
        },
      });
    });
  } catch (e) {
    if (e instanceof LimitError) fail(page, e.message);
    if (e instanceof Error && e.message === "PROJECT_NOT_FOUND")
      fail(LIST, "Project not found");
    throw e;
  }
  redirect(page);
}

export async function deleteNote(formData: FormData) {
  const { userId, org, role } = await requireActiveOrg();
  const projectId = String(formData.get("projectId") ?? "");
  const page = `${LIST}/${projectId}`;
  if (!can(role, "data:write"))
    fail(page, "You do not have permission to do that");

  await withTenant({ orgId: org.id, userId }, (tx) =>
    tx.note.deleteMany({
      where: {
        id: String(formData.get("noteId") ?? ""),
        organizationId: org.id,
      },
    }),
  );
  // Note: deleting a note does NOT give back monthly usage. The meter counts
  // notes CREATED this month, so deleting and re-adding cannot be used to cheat.
  redirect(page);
}
