/**
 * Server Actions for the dashboard.
 *
 * A "server action" is a function marked "use server": the browser can call it
 * (e.g. from a <form action={...}>) but the code itself only runs on the
 * server, so it can safely use the database and check the logged-in user.
 */
"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { createOrgSchema } from "@/lib/validation";
import { ACTIVE_ORG_COOKIE } from "@/lib/tenancy/active-org";

// Same cookie settings every time we remember the chosen org.
async function rememberActiveOrg(orgId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, {
    httpOnly: true, // JavaScript in the page cannot read it (blocks XSS theft)
    sameSite: "lax", // not sent on cross-site POSTs (basic CSRF protection)
    path: "/",
  });
}

/** Create a new organisation; the creator becomes its OWNER. */
export async function createOrganization(formData: FormData) {
  // 1) Must be logged in.
  const session = await auth();
  if (!session?.user) redirect("/login");

  // 2) Validate the typed name.
  const parsed = createOrgSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    // Send the message back through the URL so the page can show it.
    const msg = encodeURIComponent(
      parsed.error.issues[0]?.message ?? "Invalid",
    );
    redirect(`/dashboard?error=${msg}`);
  }
  const { name } = parsed.data;

  // 3) Make a unique slug: "acme-corp-a1b2c3" (random suffix avoids clashes
  //    between two orgs that have the same name).
  const slug = `${slugify(name) || "org"}-${randomBytes(3).toString("hex")}`;

  // 4) Create everything in ONE transaction: either all three rows are saved
  //    or none are. Otherwise a crash midway could leave an org with no owner.
  const org = await prisma.$transaction(async (tx) => {
    const created = await tx.organization.create({
      data: { name, slug, ownerId: session.user.id },
    });
    // The creator becomes OWNER.
    await tx.membership.create({
      data: {
        organizationId: created.id,
        userId: session.user.id,
        role: "OWNER",
      },
    });
    // Audit log: a permanent record of who did what.
    await tx.auditLog.create({
      data: {
        organizationId: created.id,
        actorId: session.user.id,
        action: "org.created",
        targetType: "Organization",
        targetId: created.id,
      },
    });
    return created;
  });

  // 5) Make the new org the active one and reload the dashboard.
  await rememberActiveOrg(org.id);
  redirect("/dashboard");
}

/** Switch which organisation the user is working in. */
export async function switchOrganization(formData: FormData) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const orgId = String(formData.get("orgId") ?? "");

  // SECURITY: confirm the user is really a member before accepting the id.
  // Without this check, someone could post any org id and "enter" it.
  const membership = await prisma.membership.findFirst({
    where: {
      userId: session.user.id,
      organizationId: orgId,
      organization: { deletedAt: null },
    },
  });
  if (membership) await rememberActiveOrg(orgId);

  redirect("/dashboard");
}
