/**
 * The full user journey from the build plan (milestone M4), in a real browser:
 *
 *   sign up -> create an organisation -> invite a teammate
 *   -> hit the Free plan's project limit -> upgrade to Pro (fake provider)
 *   -> the limit is lifted -> the audit log shows what happened
 *
 * Every run uses a brand-new email and a made-up IP address (sent in the
 * x-forwarded-for header) so the sign-up rate limit from Part 7 never blocks
 * repeated runs.
 */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const run = randomUUID().slice(0, 8);
const email = `e2e-${run}@test.local`;
const password = "e2e-password-123";
// The rate limiter only uses this value as a label, so a unique string is enough.
const fakeIp = `e2e-${run}`;

test.use({ extraHTTPHeaders: { "x-forwarded-for": fakeIp } });

test("sign up, organise, invite, hit a limit, upgrade, audit", async ({ page }) => {
  // 1) Sign up. The form logs the new user in and goes to the dashboard.
  await page.goto("/signup");
  await page.getByPlaceholder("Name").fill("E2E Tester");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder(/Password/).fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();

  // 2) Create an organisation.
  const orgName = `E2E Org ${run}`;
  await page.getByPlaceholder("Organisation name").fill(orgName);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: new RegExp(orgName) })).toBeVisible();

  // 3) Invite a teammate. Whether or not the email could really be sent
  //    (no email key in CI), the invitation is created and listed.
  await page.getByPlaceholder("teammate@example.com").fill(`mate-${run}@test.local`);
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(/Invitation (emailed|created)/)).toBeVisible();
  await expect(page.getByText(`mate-${run}@test.local · MEMBER`)).toBeVisible();

  // 4) Free allows 3 projects. Create 3, then the 4th must be refused.
  await page.getByRole("link", { name: "Open projects" }).click();
  for (let i = 1; i <= 3; i++) {
    await page.getByPlaceholder("New project name").fill(`Project ${i}`);
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("link", { name: `Project ${i}` })).toBeVisible();
  }
  await page.getByPlaceholder("New project name").fill("Project 4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(/plan limit of 3/)).toBeVisible();

  // 5) Upgrade to Pro through the fake payment provider.
  await page.goto("/dashboard/billing");
  // The Pro card is the one whose button says Subscribe next to "Pro".
  const proCard = page.locator("div.rounded.border", { hasText: /^Pro/ });
  await proCard.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByRole("heading", { name: /Fake payment provider/ })).toBeVisible();
  await page.getByRole("button", { name: /1\. Customer pays/ }).click();
  await expect(page.getByText(/^Sent:/)).toBeVisible();

  // Only the signed webhook changes the plan; check that it did.
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("heading", { name: /Pro plan/ })).toBeVisible();

  // 6) The limit is lifted: the 4th project now works.
  await page.goto("/dashboard/projects");
  await page.getByPlaceholder("New project name").fill("Project 4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("link", { name: "Project 4" })).toBeVisible();

  // 7) Pro includes the audit log: our actions are recorded there.
  await page.goto("/dashboard/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByText("Org: created")).toBeVisible();
  await expect(page.getByText("Plan: changed")).toBeVisible();
});
