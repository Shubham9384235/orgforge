# OrgForge Build Journal

A plain-English story of how this project was planned, built and fixed, from the first idea to now. It is updated after every part. Read it top to bottom to understand the project; use it to prepare for interviews.

---

## 0. The big picture (read this first)

**What we are building:** OrgForge, a small "SaaS" (software you subscribe to). A person signs up, creates a company workspace (an *organisation*), invites teammates, and pays for a plan. Different plans unlock different limits.

**Why this project:** It was project A2 in the "Resume Project Vault" PDF. We picked it over A1 (a developer social network) because it shows skills fresher resumes rarely show: separating each company's data (multi-tenancy), permissions (roles), payments with webhooks, and usage limits.

**Words you will meet again**
| Word | Meaning in one line |
|---|---|
| Tenant / organisation | One customer company. Its data must never mix with another's. |
| RBAC | Role-Based Access Control: what each role (owner/admin/member) may do. |
| JWT | A signed token (here, stored in a cookie) that proves who you are. |
| Migration | A saved, replayable change to the database structure. |
| Webhook | A message the payment company sends to *our* server when something happens. |
| Idempotent | Doing it twice has the same effect as doing it once (important for payments). |
| Transaction | A group of database changes that all succeed or all fail together. |

**The tools and why**
| Tool | Job | Why this one |
|---|---|---|
| Next.js + TypeScript | Website + backend in one project | Most employers use it; TypeScript catches mistakes early |
| PostgreSQL | Database | Reliable, supports row-level security (needed for tenant isolation) |
| Prisma | Talks to the database from code | Typed queries, automatic migrations |
| Docker | Runs Postgres locally | Same database on any computer, no manual install |
| Auth.js (NextAuth v5) | Login and sessions | Standard, well tested; we did not invent our own security |
| Zod | Checks that input is valid | One rulebook for what "valid" means |
| Vitest | Runs tests | Fast, simple |
| GitHub Actions | Runs checks on every push | Proves the code works on a clean machine |

---

## 1. Planning (before any code)

1. Read the PDF and compared projects A1 and A2. Recommended A2. You agreed.
2. Wrote four documents in `docs/`:
   - `01-PRD.md`: what the product must do (requirements, plans, success metrics).
   - `02-architecture.md`: how it is built (diagram, database design, key decisions).
   - `03-build-plan.md`: a 5-week order of work with checkpoints.
   - `00-your-tasks.md`: what *you* must do each part (accounts, running things, learning).
3. Wrote `SKILL.md` (the PDF's template). It is your personal notebook: decisions, bugs, numbers, interview answers. Interviewers can tell if you wrote it yourself.

**Approach rule:** build in small parts; after each part everything must pass lint, typecheck and tests before moving on.

---

## 2. Part 0: Foundation (project skeleton)

**Goal:** an app that starts, talks to a database, and is checked automatically.

**What I did**
1. Checked your computer had Node, Git and Docker. All present.
2. Created the Next.js app (TypeScript, Tailwind CSS for styling, ESLint for code checks).
3. Added Postgres in Docker (`docker-compose.yml`) and a `.env` file for settings (`.env.example` is the safe template that goes to GitHub; `.env` holds real values and is never uploaded).
4. Designed the first database tables in `prisma/schema.prisma`: User, Organization, Membership, Invitation, AuditLog.
5. Added `/api/health`, a URL that proves the app can reach the database.
6. Added a first test, a CI pipeline (`.github/workflows/ci.yml`), and pushed to GitHub.

**Problems and how they were fixed**
| # | What went wrong | Why | Fix |
|---|---|---|---|
| 1 | `create-next-app` refused the folder name "Project1" | npm package names cannot have capital letters | Created the app in a temporary lowercase folder, moved the files into your folder, renamed the package to `orgforge` |
| 2 | Installing dev tools failed with a version conflict (ERESOLVE) | Vitest needs a newer `@types/node` than the project had | Upgraded `@types/node` to v22 |
| 3 | npm gave us Prisma "8.0.0-rc" (a release candidate, not final) | npm's `latest` tag pointed at a pre-release | Pinned Prisma to the stable `7.10.1` so tools and client versions match |
| 4 | `prisma generate` / config errors | Prisma 7 changed: the database URL lives in `prisma.config.ts` and a "driver adapter" is required | Created `prisma.config.ts` and used `@prisma/adapter-pg` in `lib/db.ts` |
| 5 | `docker compose up` failed: cannot find engine | Docker Desktop was not running | Asked you to start Docker Desktop (a task only you could do) |
| 6 | `.env.example` was being ignored by git | The starter's `.gitignore` ignores every `.env*` file | Added the exception `!.env.example` |

**Lesson:** read error messages literally. Each one above named its own cause.

---

## 3. Part 1: Sign up and log in

**Goal:** a person can create an account and log in securely.

**How it works (follow one signup start to end)**
1. User types name/email/password in `components/auth-form.tsx`.
2. The form sends them to `POST /api/register` (`app/api/register/route.ts`).
3. The server checks them with Zod (`lib/validation.ts`). Bad input gets a 400 error.
4. If the email exists: 409 error. Otherwise the password is hashed with bcrypt (`lib/password.ts`) and the user row is saved. Only the hash is stored.
5. The form then calls Auth.js `signIn`. Auth.js runs `authorize` in `auth.ts`: find the user, compare hash, return the user.
6. Auth.js sets a signed cookie (JWT). The session holds only the user id.
7. The browser goes to `/dashboard`, which calls `auth()`; no session means redirect to `/login`.

**Security decisions worth remembering**
- Passwords are hashed with a random salt and a deliberately slow algorithm (cost 12).
- Same error for "no such email" and "wrong password" (no hints for attackers).
- Validation happens on the server too, because anyone can call the API without our form.
- Two signups with the same email at the same instant: the database's UNIQUE rule on email is the real guard; our code catches that error and returns 409.

**Problems and fixes**
| # | What went wrong | Fix |
|---|---|---|
| 7 | A very long single shell command failed with "unexpected EOF" and nothing ran | Wrote the files one by one with the file tool instead of one giant command |
| 8 | I mistakenly ran a global `npm i -g bcryptjs` once | Uninstalled it right away; it never touched the project |
| 9 | Prettier reformatted files after I wrote them | Harmless; re-read files before editing again |

**Checked by:** 5 unit tests, plus calling the real API: new user returned 201, duplicate 409, short password 400, logged-out dashboard redirected to /login. You confirmed the browser flow.

---

## 4. Comments and docs pass (your request)

You asked for code comments in beginner language everywhere, including the login page and the starter boilerplate I touched, plus this journal.

**What I did:** added explanatory comments to every file we own (database client, auth, register API, form, pages, schema, Docker, CI, tests). The default Next.js home page was boilerplate, so I replaced it with a tiny real home page (logged-in users go to the dashboard). Filled the Learn section in `SKILL.md`. It was empty before because the questions had only been written in `docs/00-your-tasks.md`, not in `SKILL.md`; now both exist and `SKILL.md` has places for your answers.

**Standing rules from now on:** every new file starts with a comment saying what it is for; non-obvious lines get a comment; this journal gets a new section per part.

---

## 5. Part 2: Organisations and roles

**Goal:** a logged-in user can create an organisation, become its Owner, switch between organisations, and the app has one single place that decides who may do what.

**What I built**
| File | What it does |
|---|---|
| `lib/rbac/permissions.ts` | The permission table and `can(role, action)`. Owner: everything. Admin: manage people and see audit log, not billing or deleting the org. Member: only use the product. No role: nothing. |
| `lib/tenancy/active-org.ts` | Works out which org the user is working in, from a cookie, but re-checks the database membership every time. |
| `app/dashboard/actions.ts` | Server actions: `createOrganization` and `switchOrganization`. |
| `app/dashboard/page.tsx` | Dashboard: your orgs, switcher, member list, create form. |
| `tests/rbac.test.ts` | Tests every role against the permission rules. |
| `lib/validation.ts` | Added `createOrgSchema` (name 2-60 characters). |

**Key decisions**
1. **One `can()` function.** If rules are scattered across pages you will forget one. One function = one place to fix, one place to test. Default is "deny".
2. **Never trust the cookie.** The `active_org` cookie is just text the user could edit. Every request we ask the database "is this user really a member of that org?". A forged cookie therefore gives nothing.
3. **Transaction on create.** Creating the org, the owner membership and the audit-log entry happen together. If the server died halfway, we would otherwise get an org with no owner.
4. **Random slug suffix.** Two companies named "Acme" would otherwise collide on the unique slug.
5. **Cookie flags.** `httpOnly` (page scripts cannot read it) and `sameSite: lax` (not sent on cross-site posts).

**Honest limitation for now:** this protects the *member list* by always filtering on the active org, but the database itself does not yet enforce isolation. Part 3 adds Postgres Row-Level Security so even a forgotten filter cannot leak data.

**Checked by:** typecheck, lint and 9 passing tests. The page itself needs you to click through (tasks in `docs/00-your-tasks.md`).

---

## 6. Part 3: Tenant isolation (the database refuses to leak)

**Goal:** make it impossible for a user in Org A to read or change Org B's data, *even if a programmer forgets a filter*. This answers PDF interview question 2.

**The problem in one picture.** Until now, safety depended on every query remembering `where organizationId = ...`. People forget. One forgotten filter in one page = one company sees another company's data. That is the worst bug a SaaS can have.

**The solution: two locks instead of one**
1. *Lock 1 (application):* queries go through `withTenant(...)`, which names the user and the organisation.
2. *Lock 2 (database):* Postgres **Row-Level Security (RLS)**. Each tenant table has a rule: "a row is visible only if its `organizationId` equals the current organisation". The database enforces this itself.

**How it works, step by step**
1. A request starts. `withTenant({orgId, userId}, fn)` opens a database transaction.
2. First thing inside it: `set_config('app.org_id', orgId, true)` and the same for `app.user_id`. The `true` means "only until this transaction ends", so identities cannot leak between requests.
3. Our queries run. For every row, Postgres evaluates the policy `organizationId = current_setting('app.org_id')`. Rows of other organisations simply do not exist as far as this query is concerned.
4. If someone forgets `withTenant`, the variable is unset, the policy compares to NULL, and the result is **zero rows**. Forgetting fails *safe*.

**Files**
| File | Role |
|---|---|
| `prisma/migrations/..._tenant_rls/migration.sql` | New tables Project and Note, the restricted `orgforge_app` role, and every RLS policy (hand-written SQL, heavily commented) |
| `lib/tenancy/with-tenant.ts` | `withTenant` (user + org) and `withUser` (user only) |
| `lib/tenancy/active-org.ts`, `app/dashboard/*` | Updated to use those helpers |
| `tests/tenancy/isolation.test.ts` | 34 tests that attack every tenant table |
| `.env` / `prisma.config.ts` | Two database logins: `DATABASE_URL` (restricted, used by the app) and `DATABASE_ADMIN_URL` (superuser, migrations and test setup only) |
| `.github/workflows/ci.yml` | Now starts a real Postgres so these tests run on every push |

**Key decisions**
1. **A separate, restricted database login for the app.** *Trap I avoided:* Postgres superusers (and table owners, unless forced) **ignore RLS completely**. Our Docker user is a superuser, so the app connecting as it would make all the security rules decorative. The app now logs in as `orgforge_app`, which cannot bypass RLS. A test checks this (`rolsuper = false`, `rolbypassrls = false`).
2. **Membership has special rules.** Before the app knows the active org it must ask "which orgs am I in?". So membership rows are *readable* by (current org) OR (my own user id), but *writable only inside the current org*. Without this split, a user could insert "I am OWNER of Org A" for any org. A test tries exactly that attack.
3. **New orgs choose their id first.** To create an org the app declares the new id as "current" for that one transaction, so the write rule (`organizationId = current org`) passes legitimately, and only for that org.
4. **`organizationId` is on every tenant table**, including Note (even though it could be derived through Project). It makes the policy one simple rule everywhere.
5. **Tests use two connections.** An admin connection (ignores RLS) seeds and verifies; the app connection attacks. Without the admin connection, tests could not tell "blocked by RLS" from "row never existed".

**What the tests do** (for each of Membership, Invitation, AuditLog, Project, Note): as user A, (a) list rows, only A's appear; (b) look up B's row by its exact id, not found; (c) update it, 0 rows changed; (d) delete it, 0 rows deleted and it still exists; (e) create a row for B, rejected; (f) with no context at all, zero rows. Plus the "add myself to someone else's org" attack and the role check.

**Proving the tests are not fake:** I deliberately turned RLS **off** on the Note table; six tests failed immediately; I turned it back on and they passed again. A security test that cannot fail proves nothing.

**Problems and fixes**
| # | What went wrong / risk | Fix |
|---|---|---|
| 10 | The Docker database user is a superuser, which silently bypasses RLS | Created the restricted `orgforge_app` role and split the two URLs |
| 11 | "Which orgs am I in?" could not work if membership was locked to one org | Split Membership policy into read (org OR own user) and write (org only) |
| 12 | Prisma cannot generate RLS SQL | Generated the table SQL with `--create-only`, then appended the policies by hand before applying |
| 13 | CI had no database, so the new tests would fail there | Added a Postgres service and `prisma migrate deploy` to the workflow |
| 14 | **CI failed on every push** at the typecheck step: `Cannot find name 'LayoutProps'` (all three red runs on GitHub). It passed on your computer. | `LayoutProps` is a type Next.js *generates* into the `.next` folder. Your machine had that folder from running the dev server; a fresh CI machine does not ("works on my machine"). Fix: the `typecheck` script now runs `next typegen` first. I reproduced the failure by cloning the repo into a clean folder, then confirmed lint, typecheck and all 43 tests pass there. Lesson: always test in a clean clone, because CI is a clean clone. |

**Honest limitations (also go in SKILL.md section 10)**
- The `Organization` and `User` tables are not under RLS (they are not "owned" by one tenant). Code must not list organizations carelessly; only read them through the user's memberships.
- The restricted role has a dev-only password written in the migration. In production, set a strong one with `ALTER ROLE orgforge_app PASSWORD '...'`.
- Developers must still use `withTenant`. If they do not, they get empty results (safe, but confusing). The tests and this journal exist to make that habit stick.

**Checked by:** typecheck, lint, 43 tests green (34 of them are the isolation matrix).

---

## 7. Part 4: Email invitations

**Goal:** an Owner or Admin invites a teammate by email. The teammate clicks a link, signs up or logs in, and joins the organisation with the invited role.

**How one invitation travels, start to end**
1. Admin submits the "Invite someone" form (`app/dashboard/team-actions.ts`). The action checks: logged in, has an active org, `can(role, "member:invite")`, valid email and role (OWNER can never be invited).
2. `createInvitation` (`lib/invites/service.ts`) makes a random 256-bit token, saves only its **SHA-256 hash**, sets expiry to 72 hours, cancels older pending invites to the same email, and writes an audit-log entry. All in one transaction.
3. The plain token goes into the link `…/invite/<token>` and is emailed through Resend (`lib/email/send.ts`). If sending fails (no key, Resend rejects, network), nothing crashes: the dashboard shows the link so it can be shared by hand.
4. The invitee opens `/invite/<token>`. The database normally hides invitations from non-members, so a special policy lets whoever *holds the token* read that one row (`invitation_by_token`, helper `withInviteToken`).
5. Not logged in? The page offers Sign up / Log in and returns here afterwards (`?next=`, checked by `safeNext` so it can only point at our own site).
6. Logged in with the *invited email*? The "Accept" button calls `acceptInvitation`. Logged in with a different email? The page explains and offers nothing.
7. `acceptInvitation` claims the invitation with **one atomic `UPDATE … WHERE acceptedAt IS NULL AND revokedAt IS NULL AND expiresAt > now`**. If it changed one row we add the membership and an audit entry, then set the active org cookie.

**Key decisions**
| Decision | Why |
|---|---|
| Store only the token hash | A database leak then contains no usable links (same idea as passwords) |
| SHA-256, not bcrypt, for tokens | The token is 256 random bits; nothing to brute-force, so a fast hash is fine and lets us look it up directly |
| Must log in with the invited email | A forwarded or leaked link is useless to anyone else |
| Single use via one atomic UPDATE | If the link is clicked twice at the same moment, Postgres makes the second wait, re-checks the WHERE, and the second claims nothing. A test fires three simultaneous accepts: exactly one wins |
| New policy `invitation_by_token` (read-only) | The visitor is not yet in any org, so normal row-level security would hide the invite. This opens exactly one row, only to the token holder; writes still use the normal tenant rule inside the verified org |
| Email failure never fails the invite | Email is a flaky external service; the feature must not depend on it |
| OWNER cannot be invited | Prevents privilege escalation through invitations |
| Escape HTML in emails | Org/person names are typed by users; without escaping they could inject HTML into our emails |
| `next` redirect allow-list | Otherwise `/login?next=https://evil.com` becomes an open redirect |

**Files**
| File | Role |
|---|---|
| `lib/invites/tokens.ts` | Generate and hash tokens |
| `lib/invites/service.ts` | Create, revoke, look up, accept; `inviteStatus` |
| `lib/email/send.ts`, `templates.ts` | Resend sender and email text |
| `lib/safe-redirect.ts` | `safeNext` |
| `prisma/migrations/…_invite_token_policy` | The read-by-token policy |
| `app/dashboard/team-actions.ts` | Invite / cancel actions |
| `app/invite/[token]/page.tsx`, `actions.ts` | The accept page and button |
| `tests/invites/*` | 22 new tests (unit + database) |

**Problems and fixes**
| # | Problem | Fix |
|---|---|---|
| 15 | RLS hid the invitation from the person holding the link (they belong to no org yet) | Added the token-based read policy instead of using the admin connection in the app |
| 16 | Resend's free plan without your own domain only delivers to your *own* account email, so inviting a real second person fails with 403 | The invite still gets created; the dashboard shows the link as a fallback. With a verified domain this limit disappears (production step) |
| 17 | After login, people landed on the dashboard instead of the invitation | Added the `next` parameter to the login/signup pages and form, guarded by `safeNext` |
| 18 | `rememberActiveOrg` was needed in two places | Moved it to `lib/tenancy/active-org.ts` |

**Honest limitations**
- Emails are sent directly after the invite is saved, not through a retry queue (an "outbox"). That arrives with the billing emails in Part 6.
- When email fails, the link is shown through the page URL once; it is single-use and expires, but it does sit in browser history.
- No rate limit on inviting yet (Part 7).

**Checked by:** typecheck, lint, 65 tests (22 new). Real email needs your Resend key.

---

## 8. Part 5: Plans, feature flags and usage limits

**Goal:** the three plans (Free / Pro / Team) really limit what an organisation can do, limits cannot be beaten by clicking fast, and the user can *see* how close they are.

**What exists now**
- `config/plans.ts`: the ONE file that says what each plan includes (seats, projects, notes per month, features). Everything else asks it.
- A product to limit: Projects containing Notes (`/dashboard/projects`).
- Three kinds of limit:
  1. **Projects**: hard limit, total count.
  2. **Notes**: monthly limit with a *soft* warning at 80% and a *hard* stop at 100%. A new month automatically starts a fresh counter row.
  3. **Seats**: members plus pending invitations.
- A feature flag: **CSV export** of a project's notes, only on Pro and Team.
- A "Plan & usage" panel with progress bars (green / amber / red).
- A dev-only plan switcher (so you can try all plans before real billing in Part 6).

**The hard problem: the race.** Free allows 3 projects, you have 2. Two clicks arrive at once. A naive "count, then insert" lets both pass (both see 2) and you end with 4. Our fix is one atomic SQL statement:
```
INSERT ... ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < limit RETURNING used
```
Postgres locks the counter row; the second request waits, sees the new number, its WHERE fails, no row is returned, and we refuse it. **A test fires 20 simultaneous requests at 5 free slots: exactly 5 succeed and the counter ends at exactly 100.**

**The counter shares the transaction with the action.** `consume()` runs inside the same `withTenant` transaction as the insert. If the insert then fails, everything rolls back, so the counter never counts something that did not happen (also tested).

**Seats use a different tool: an advisory lock.** Seats go up and down in several places, so instead of one counter we serialise seat changes per organisation with `pg_advisory_xact_lock`. Only one transaction at a time may hold the lock for an organisation; it is released automatically at commit. Inside the lock we count members + live invitations and compare with the plan.

**Decisions**
| Decision | Why |
|---|---|
| Plans in a code file, not the database | Reviewed in pull requests, type-checked, versioned with the code |
| Unknown plan text means Free | Safe default: a typo can never grant a paid plan |
| Counters per (org, metric, period) | A month rolling over is just a new row; no cron job needed to reset |
| Deleting a project gives the slot back; deleting a note does not | Projects limit *how many exist*; notes limit *how many you create per month*, so delete-and-re-add cannot cheat |
| Limit checks on the server, never only in the UI | Hiding a button is not security |
| CSV export checks plan AND role on the server | Anyone can type the URL |
| CSV cells starting with `= + - @` get an apostrophe | Stops "CSV injection": spreadsheets run such cells as formulas |
| Seat check happens BEFORE claiming an invitation | A refusal must change nothing (returning from a transaction commits it) |
| Dev plan switch refuses to run in production, owner only | Until Part 6 nothing else changes plans |

**Files**
| File | Role |
|---|---|
| `config/plans.ts` | Plan definitions, `getPlan`, `hasFeature` |
| `lib/metering/usage.ts` | `consume`, `release`, `getUsage`, periods, `LimitError` |
| `lib/metering/seats.ts` | Advisory lock, seats in use, seat limit |
| `lib/metering/summary.ts` | Gathers numbers for the panel |
| `components/usage-panel.tsx` | The progress-bar card |
| `app/dashboard/projects/*` | Pages and actions for projects and notes |
| `app/api/export/projects/[id]/route.ts` + `lib/csv.ts` | Gated CSV download |
| `app/dashboard/dev-actions.ts` | Dev-only plan switch |
| `prisma/migrations/…_usage_counter` | New table with row-level security |
| `tests/metering/*` | 17 new tests |

**Problems and fixes**
| # | Problem | Fix |
|---|---|---|
| 19 | After adding the table, TypeScript said `usageCounter` does not exist | Prisma 7's migrate does not regenerate the client; ran `npx prisma generate` (CI already does) |
| 20 | Returning "seat limit" from inside the accept transaction would have *committed* the claim of the invitation | Moved the seat check before the claim |
| 21 | Concurrent accepts by an existing member would be reported as "seat limit" instead of "already used" | The seat check skips people who are already members |
| 22 | **GitHub blocked my push** ("Push cannot contain secrets"). The real Resend API key had been pasted into `.env.example` (the template that is committed) instead of `.env` (private, git-ignored). | GitHub's secret scanning caught it before anything was published. I moved the key into `.env`, restored the empty placeholder in `.env.example`, rewrote the one unpushed commit, confirmed no key-like text remained in the diff, then pushed. Lesson: real secrets live ONLY in `.env`; `.env.example` is public. Because the key appeared in plain text in this working session, treat it as exposed and rotate it (create a new key in Resend, delete the old one). |

**Honest limitations**
- Seats and usage are checked at invite/accept and create time; if an owner downgrades a plan while over the new limit, Part 6 must handle that (blocking the downgrade).
- The dev plan switch is a stand-in; real plan changes arrive via payment webhooks in Part 6.
- No UI yet to remove members (seats can only free up by cancelling invitations).

**Checked by:** typecheck, lint, 82 tests (17 new), including the 20-way race.

---

## 9. Part 6: Billing (Razorpay subscriptions and webhooks)

**Goal:** an owner can subscribe to Pro or Team, upgrade, downgrade, cancel and see payment history. The plan changes ONLY when the payment provider tells us money moved, and that message can arrive twice, late, or out of order without breaking anything. This answers PDF questions 1 and 3.

**The one rule that shapes everything:** *we never trust the browser about money.* When the owner clicks Subscribe we create a subscription at Razorpay and send them to Razorpay's own payment page (we never see card details). Coming back to our site proves nothing, so the plan stays unchanged. Razorpay then sends a **webhook** (a signed message to our server), and only a verified webhook changes the plan.

**How the pieces fit**
```
Owner clicks Subscribe -> startCheckout -> provider.createSubscription -> Subscription row (status "created")
        -> redirect to Razorpay's page -> customer pays
Razorpay -> POST /api/webhooks/razorpay -> verify signature -> idempotency gate -> apply change (one transaction)
        -> Organization.planKey, Subscription, Payment, AuditLog, EmailOutbox  all commit together
Outbox worker / cron -> sends receipt email (retries on failure)
```

**Answer to PDF question 1: "a webhook is delivered 3 times, why only once?"**
1. *Signature:* we compute HMAC-SHA256 of the exact raw body with the shared secret and compare in constant time. Forged or tampered messages get 401 and change nothing.
2. *Idempotency gate:* first thing inside the transaction we `INSERT` the event id into `WebhookEvent` (unique column) with `ON CONFLICT DO NOTHING`. 0 rows inserted = seen before = do nothing, answer 200 ("stop retrying").
3. *Concurrency:* if two copies arrive at the same instant, the second INSERT waits for the first transaction; if it commits, the second sees the conflict. Test: 20 simultaneous deliveries, exactly 1 applied, 1 payment, 1 email.
4. *Second line of defence:* `Payment.providerPaymentId` is also unique, so even two *different* events carrying the same payment record it once.
5. *Atomic:* the event record and all changes commit together or not at all. If we crash midway, the event was never recorded, so Razorpay's retry gets a clean second attempt (we answer 500 on errors on purpose).

**Out of order:** every event has a provider timestamp. We keep `lastEventAt` and ignore any event older than that. A late "activated(Pro)" can't undo a newer "charged(Team)". Tested.

**Answer to PDF question 3: "a customer downgrades mid-cycle, every record that changes"**
- *At request time (nothing about the plan changes yet):* `checkPlanChangeAllowed` blocks the downgrade if seats or projects exceed the new plan (with an actionable message); then the provider is asked to switch at cycle end; `Subscription.pendingPlanKey = "pro"`, `pendingChangeAt = "cycle_end"`; an `AuditLog` row "billing.downgrade_requested". The customer keeps the higher plan they paid for until the period ends.
- *At period end (the next "charged" webhook for the new plan):* `Subscription.planKey` and `currentPeriodStart/End` update, `pendingPlanKey` clears, `Organization.planKey` changes, a `Payment` row is added for the new amount, an `AuditLog` "plan.changed" and "billing.payment_succeeded", an `EmailOutbox` receipt, and a `WebhookEvent` row records the delivery. Usage counters are untouched: limits are computed from the plan at check time, so new limits apply immediately.
- *Cancel* is the same shape: `cancelAtPeriodEnd = true` now; at the end a "cancelled" webhook moves the org to Free.

**Failed payments:** Razorpay's `subscription.pending` starts a 3-day **grace period** (`graceEndsAt`), paid features stay, the owner is emailed. A later success clears it. A scheduled job (`/api/cron/billing`) moves organisations with an expired grace period to Free.

**Reliability extras**
- **Email outbox:** the receipt email is queued as a row *in the same transaction* as the change; a worker sends it and retries with growing delays (2, 4, 8, 16 min, then gives up). Never lost, never sent for a rolled-back change. Two workers at once send each mail once (a claim UPDATE).
- **Provider interface + fake provider:** `lib/billing/types.ts` is the contract; Razorpay and a fake implement it. With no keys you get the **fake payment console** (`/dashboard/billing/fake-provider`) whose buttons send correctly-signed events through the *real* webhook code, so you can watch every scenario without an account.
- **Money is stored in paise (integers)**, never floats.
- **System tables:** `WebhookEvent` and `EmailOutbox` are not per-tenant. `Subscription` and `Payment` are, under row-level security.
- **SECURITY DEFINER function** `billing_overdue_org_ids(cutoff)` lets the cron job ask only "which orgs are overdue?" across tenants, instead of giving it a key that bypasses security.

**Files**
| File | Role |
|---|---|
| `lib/billing/types.ts`, `provider.ts` | Contract and provider selection |
| `lib/billing/razorpay.ts` | Real API calls + `verifySignature` |
| `lib/billing/fake.ts` | Fake provider + signed event builder |
| `lib/billing/webhook.ts` | The idempotent handler (read this one twice) |
| `lib/billing/downgrade.ts`, `grace.ts`, `plan-map.ts` | Rules, grace job, id mapping |
| `lib/email/outbox.ts`, `billing-templates.ts` | Outbox and emails |
| `app/api/webhooks/razorpay/route.ts`, `app/api/cron/billing/route.ts` | HTTP entry points |
| `app/dashboard/billing/*` | Billing page, actions, fake console |
| `scripts/setup-razorpay-plans.ts` | Creates Pro/Team plans at Razorpay |
| `prisma/migrations/…_billing`, `…_billing_overdue_fn` | Tables, RLS, SQL function |
| `tests/billing/*` | 22 tests |

**Problems and fixes**
| # | Problem | Fix |
|---|---|---|
| 23 | Circular import (provider imported fake, fake imported provider) | Moved the shared contract/helpers into `lib/billing/types.ts` |
| 24 | The webhook has no logged-in user, yet row-level security needs an organisation | The organisation id is stored in the subscription `notes` at checkout and comes back (signed) in every webhook; the handler runs `withTenant` for that org, and then requires the subscription row to exist *in that org* |
| 25 | The cron job needs to see all tenants' overdue subscriptions | A narrow SECURITY DEFINER SQL function instead of weakening the policy |
| 26 | Returning early from a transaction commits it | Applied the "check first, change after" order again (seat check earlier, idempotency gate here) |

**Honest limitations**
- The Razorpay calls are written from their public docs and covered by the fake provider and unit tests, but have not been exercised against the real Razorpay API in this session. Use test mode keys, run the setup script, and try the real flow with a tunnel or after deploying (steps in `docs/00-your-tasks.md`).
- A paid-to-paid change relies on Razorpay accepting `schedule_change_at`; check their docs for plan-change rules (same billing period, etc.) when testing.
- Refunds, invoices, tax/GST and proration are out of scope. Receipts are simple emails.
- Webhook payload bodies are stored (JSON) for debugging and may contain customer details; add a retention policy before real customers.
- The SECURITY DEFINER function needs the migration role to bypass row-level security (superuser or BYPASSRLS).

**Checked by:** typecheck, lint, 104 tests (22 new). I also switched the duplicate-event check off: the two "delivered more than once" tests failed, then passed again once restored.

---

## 10. Part 7: Audit log page, rate limiting, security headers, member management

**Goal:** make the app safer to put on the internet, and finish the "people" features that were still missing (remove, leave, change role). Four independent pieces.

### 10.1 Audit log page (`/dashboard/audit`)
Every important action already wrote a row to `AuditLog` (org created, invites, plan changes, payments...). Part 7 adds a page to *read* them.
- **Two gates, both must pass:** the role (`can(role, "audit:view")`: Owner and Admin) **and** the plan (`hasFeature(plan, "auditLog")`: Pro and Team). A Member sees "only owners and admins"; an Owner on Free sees how to upgrade. One function, `canViewAuditLog`, holds both gates.
- **Retention by plan:** Free 7 days, Pro 30, Team 365 (numbers live in `config/plans.ts` only). Older rows are *hidden*, not deleted, so upgrading brings the history back. We chose hiding because deleting is irreversible and nobody asked for deletion.
- **Paging:** newest first, 25 per page, using a "cursor" (the id of the last row you saw). Offset paging ("skip 5000 rows") gets slower the deeper you go and shifts when new rows arrive; a cursor does neither. Ties on the same timestamp are broken by id so the order is stable.
- **Names, not ids:** actor ids are turned into names with one extra query per page; ids starting with `system:` show as "System (razorpay)".
- Reading is still `withTenant`, so row-level security protects it like everything else. There is a test that another organisation's events never appear.
- Files: `lib/audit/service.ts`, `app/dashboard/audit/page.tsx`.

### 10.2 Rate limiting
**The problem:** nothing stopped a script from trying a million passwords, creating a million accounts, or spamming invite emails through our sender address.
**Design:** a "fixed window" counter. Time is cut into slots (e.g. 15 minutes). For each key and slot there is one row with a counter, and each attempt runs one atomic statement, `INSERT ... ON CONFLICT DO UPDATE count = count + 1 RETURNING count`. If the number is above the limit the attempt is refused. It is the same one-statement trick as usage metering in Part 5, so 25 simultaneous requests still let exactly `limit` through (there is a test).
**Why Postgres, not memory or Redis:** on Vercel each request can land on a different short-lived server, so a counter in memory would not be shared. We already have a database. Redis would be the answer at much larger scale.
**Where it is applied** (numbers in `LIMITS`, `lib/ratelimit.ts`):
| Endpoint | Key | Limit |
|---|---|---|
| Login | email + IP, and also IP alone | 10 / 15 min and 30 / 15 min |
| `/api/register` | IP | 5 / hour (answers 429 with a `Retry-After` header) |
| Send invitation | user | 20 / hour |
**Details worth knowing:**
- Keys are hashed (`login:acct:<sha256>`), so the table never holds raw emails or IPs.
- Login throws a special error with the code `rate_limited`, so the form can say "too many attempts" instead of the misleading "wrong password". It reveals nothing about whether an email exists.
- The IP comes from `x-forwarded-for`. That is trustworthy behind Vercel but could be faked if the app were exposed directly, which is why login is *also* limited per email.
- The cron job deletes counters of old slots.
- Known weakness: a fixed window allows a burst at the end of one slot and the start of the next. A sliding window fixes that at more cost.

### 10.3 Security headers (`next.config.ts`)
The browser reads these on every response and switches on protections:
- **Content-Security-Policy:** a whitelist of where scripts, styles and images may come from. It limits the damage of an injected script. We still need `'unsafe-inline'` because Next.js inlines small scripts; a nonce-based policy is future work. `'unsafe-eval'` is added only in development (hot reload).
- **`frame-ancestors 'none'` + `X-Frame-Options: DENY`:** nobody can embed our pages in an iframe (clickjacking).
- **`nosniff`:** the browser must trust our content types.
- **Referrer-Policy:** invite links contain tokens, so full URLs must not leak to other sites.
- **Permissions-Policy:** camera, microphone and location are off.
- **HSTS:** production only (on localhost it would cause confusion).
- `X-Powered-By` is removed.
- I deliberately did **not** set `form-action`, because after a server action we may redirect to Razorpay's hosted checkout page and a strict `form-action` could block it.
I checked them live with `curl -I` against the running dev server.

### 10.4 Removing members, leaving, changing roles
The rules are pure functions (`whyCannotRemove`, `whyCannotChangeRole` in `lib/members/service.ts`) used by **both** the page (which buttons to show) and the server (whether to obey), so the UI can never offer something the server would refuse, and the server never relies on the UI.
- Nobody can remove or demote the **owner** (an organisation must always have one), and the owner cannot leave.
- Anyone else may **leave** by themself.
- The owner may remove anyone; an **admin** may remove plain members only; a member removes nobody.
- Only the owner changes roles, between Admin and Member; there is no way to create a second Owner.
- The actor's role is read from the database inside the transaction, never from the form. A membership id from *another* organisation is simply "not found" (and row-level security would hide it too). A removal frees the seat automatically, because seats are counted, not stored.
- Every change writes an audit row (`member.removed`, `member.left`, `member.role_changed`), which now shows up on the audit page.

### Problems and decisions
| # | What happened | Decision |
|---|---|---|
| 27 | A counter in server memory would be useless on serverless hosting | Counters in Postgres, one atomic statement |
| 28 | Rate-limited logins would look like "wrong password" | A `CredentialsSignin` subclass carries the code `rate_limited` to the form |
| 29 | A strict `form-action` CSP could block the redirect to the payment provider | Left `form-action` out and documented why |
| 30 | Rate-limit tests would need to sleep for minutes | `rateLimit` accepts a `now` argument, and tests use fake clocks in the year 2000 so rows never mix with real ones |
| 31 | Hiding vs deleting old audit rows | Hide (reversible); deleting waits until someone asks |

**Honest limitations**
- **Not yet run end to end:** the login rate limit (the code is in `authorize`, the register limit was exercised with curl) and the new buttons and audit page in a browser. Tests cover the logic, not the clicks. Try them (see `docs/00-your-tasks.md`).
- Still missing: transferring ownership, deleting an organisation, a stricter nonce-based CSP, sliding-window limits, audit-log export. Org deletion and ownership transfer need thought about the subscription and are left for later.
- Remaining limit gap: an invite limit per user, not per organisation.

**Checked by:** lint, typecheck, 146 tests (42 new). I switched the limit check off (`allowed: true`): the "blocks after the limit" and "25 at once" tests failed, then passed again once restored.

---

## 11. Week 5 (part 1): seed data, a measurement, and the end-to-end test

Before deploying I closed two gaps from the build plan: the seed script (Week 2) and the Playwright journey test (Week 4, milestone M4).

### 11.1 Seed script (`npm run db:seed`, `scripts/seed.ts`)
- It creates the user `seed@orgforge.local` (password `seed-password-123`, development only) and 3 organisations on the Team plan. Each organisation gets 10 projects and 10,000 notes, with timestamps spread over 90 days. That is 30,000 notes in about 11 seconds.
- **Safe to re-run:** it deletes only organisations whose id starts with `seed-org-`, then recreates them. Running it twice still leaves exactly 30,000 seed notes (checked).
- It uses the admin connection, because inserting into several organisations at once is exactly what the restricted app role must not be able to do. It refuses to run when `NODE_ENV=production`.
- Rows are inserted in batches of 2,000 (`createMany`), not one by one: about 15 statements instead of 30,000.

### 11.2 Measuring the index (`npm run bench:notes`, `scripts/bench-notes.ts`)
The plan asked for "p95 before/after a composite index". Instead of installing k6, the script times the **real** query path (restricted role, `withTenant`, row-level security included) 300 times per case after 30 warm-up runs, under three index setups. It always restores the real schema at the end.

On the seeded data (10,000 notes in the measured organisation, 30,000 in the table, Docker Postgres on a laptop):

| Setup | Q1 "latest 50 notes in the org" p50 / p95 | Q2 "latest 50 notes of one project" p50 / p95 |
|---|---|---|
| A: primary key only | 17.5 / 20.3 ms | 14.2 / 16.3 ms |
| B: our index `(organizationId, createdAt DESC, id)` | 9.5 / 11.3 ms | 8.8 / 10.4 ms |
| C: B + `(organizationId, projectId, createdAt DESC)` | 9.0 / 11.6 ms | 8.7 / 10.7 ms |

**What it means:**
- The existing composite index cuts p95 by about 45% (20.3 → 11.3 ms).
- The extra project-level index (C) brought **no measurable gain** at this size, so I did **not** add it. An index you don't need still slows every insert.
- About 9 ms is a floor that indexes cannot remove: the transaction (`BEGIN`, `set_config`, query, `COMMIT`) costs several round-trips. At larger data sizes the gap between A and B grows, because a scan grows with the table and an index lookup barely does.
- These are laptop numbers, not production numbers. The same script can run against Neon after deploying.

**Fix found while doing this:** the project page loaded **every** note of a project. With 1,000 notes in one project that is a big page. It now shows the newest 50 and "Showing the latest 50 of N notes"; the CSV export still has everything.

### 11.3 End-to-end test (`npm run test:e2e`, `e2e/journey.spec.ts`)
Playwright drives a real Chromium through the whole journey: sign up → create an organisation → invite a teammate → create 3 projects and see the 4th refused ("plan limit of 3") → subscribe to Pro on the fake provider → "customer pays" → the plan is Pro → the 4th project now works → the audit log shows "Org: created" and "Plan: changed". It passes locally in about 30 seconds.
- It runs against the **dev** server on purpose: the fake payment provider exists only outside production.
- Each run uses a new email and its own `x-forwarded-for` value, so the Part 7 sign-up limit (5 per hour per IP) never blocks repeated runs. The limiter only uses that header as a label.
- CI has a new `e2e` job with its own Postgres. It installs Chromium and uploads the Playwright report (screenshots and trace) if the test fails.

### Problems and decisions
| # | What happened | Fix / decision |
|---|---|---|
| 32 | The first e2e run failed on `getByRole("alert")`: Next.js adds a hidden "route announcer" that also has `role="alert"` | Match the error text instead (`getByText(/plan limit of 3/)`). The app itself was right |
| 33 | The e2e run showed the browser tab title "Create Next App", left over from the scaffold | The title is now "OrgForge" |
| 34 | The first Playwright run could not find the browser: `playwright install chromium` downloads two parts (the full browser and a "headless shell"), and the second was still downloading | Waited for the download to finish |
| 35 | k6 would need another tool installed | A Node script that times the real query path, with p50/p95 and fixed warm-up |
| 36 | The composite index for project lists did not help at this size | Not added. Measured, not guessed |

**Checked by:** lint, typecheck, 146 Vitest tests, 1 Playwright journey (passes locally), and running the seed script twice.

---

## 12. Week 5 (part 2): getting ready to deploy

### 12.1 The production build had never been run, and it failed
Up to now everything ran in **development mode** (`npm run dev`) and in tests. Before deploying I ran `npm run build`, the command Vercel runs, for the first time. It stopped with *"Route /dashboard/audit: Next.js encountered uncached or runtime data during prerendering."*

**Why:** this project has `cacheComponents: true`. In that mode Next.js tries to build a static "shell" of every page ahead of time. A page that reads per-user data (the session cookie, the URL query, the database) must say what to show while that data loads, by putting it inside a `<Suspense>` boundary. The dev server does not enforce this rule; the production build does.

**Fix (from the Next.js docs bundled in `node_modules/next/dist/docs`):**
- **A `loading.tsx` file** in `app/dashboard`, `app/invite/[token]`, `app/login` and `app/signup`. Next.js automatically wraps the section's pages in a Suspense boundary with that placeholder.
- **The home page** is now fully static. Only a tiny `<RedirectIfLoggedIn />` part reads the session, inside its own `<Suspense>`.

The build output now marks the pages as "◐ Partial Prerender": static shell, live content streamed in.

**Side effect, written down honestly:** with streaming, a page that redirects (for example `/dashboard` when logged out) answers HTTP 200 and the redirect happens in the stream, instead of a 307. Browsers follow it normally; a `curl` without a browser just sees 200.

**Lesson (a classic):** if CI never runs the production build, it can be broken for weeks without anyone noticing. CI now runs `npm run build` after the tests.

### 12.2 Production mode checked locally
- I started `next start` (production mode) on port 3001, with port 3000 left to your dev server. A throw-away Playwright script then signed up, created an organisation and a project, and saw the Free-plan audit message. It also checked that the "Dev: switch plan" buttons are gone.
- The fake payment page is a fixed 404 in production. HSTS is on.

### 12.3 A bug that only production would have shown: `after()`
The webhook route started sending queued emails without waiting (`processOutbox().catch(...)`) and then returned. On a normal server that works. On **Vercel**, the function can be frozen as soon as the response is sent, so that work might never finish. Now it uses `after(() => processOutbox(...))` from `next/server`, which keeps the function alive for that work. It is still "best effort" (the docs say so too). The outbox table is the durable part: anything not sent is picked up by the cron job.

### 12.4 Deploy configuration
- **`vercel.json`:**
  - The app runs in Singapore (`sin1`), the same region as the Neon database. Each page makes several database round-trips; with the app in the US and the database in Asia, each one would cost about 200 ms.
  - The daily cron calls `/api/cron/billing` (the free plan allows one run per day).
- **`postinstall: prisma generate`:** Vercel caches installed packages, so the Prisma client must be regenerated on every install.
- **Least privilege:** the website only ever gets `DATABASE_URL` (the restricted `orgforge_app` role). Migrations run from your computer with the admin URL kept in `.env.neon`, a git-ignored file.
- **The app role on Neon is created by hand** with a strong password. Otherwise our migration would create it with the development password `orgforge_app`.
- **`npm run db:check`:** proves on the real database that the app role is not a superuser and cannot bypass row-level security, that RLS is on and forced for every tenant table, and that a request with no tenant sees zero rows. Its first local run "failed" on WebhookEvent and EmailOutbox. Those are system tables by design (Part 6), so the bug was in my list, not in the database.
- Step-by-step guide for your part: `docs/05-deploy.md`.

### Problems and decisions
| # | What happened | Fix / decision |
|---|---|---|
| 37 | `next build` failed: per-user pages without a loading boundary (Cache Components) | `loading.tsx` per section; static home page with a small Suspense part |
| 38 | CI never ran the production build | Added `npm run build` to CI |
| 39 | Un-awaited email sending after a webhook could be frozen on Vercel | `after()` from `next/server`; the outbox and cron stay the safety net |
| 40 | My migration would create the app role with a development password | Create `orgforge_app` by hand on Neon with a strong password; the migration skips it |
| 41 | `db:check` listed system tables as tenant tables | Fixed the list; it now explains why those two are excluded |
| 42 | I tried to stop "whatever is on ports 3000 and 3001" and it was blocked: port 3000 was probably your own dev server | Only stop processes I started; my test server used port 3001 |

---

## 13. Deploy (part 1): the Neon database

**What happened:** you created the Neon project and ran Neon's ready-made "connect my app" prompt. I read Neon's instructions first and did NOT follow them as written:
- `neon init` writes the connection string into `.env`. That would have replaced the local Docker database your dev server and tests use.
- It gives the app the **owner** role (`neondb_owner`). The owner can bypass row-level security, so every organisation could see every other organisation's data. Our whole Part 3 design depends on the app using the restricted `orgforge_app` role.
- It also adds `neon.ts`, two packages and agent add-ons the project does not need.

**What I did instead:**
1. Installed the official Neon CLI (`npm i -g neon`). You signed in through the browser (`neon login`), so no secret passed through the chat.
2. Checked the project: region `aws-ap-southeast-1` (Singapore, correct), but **Postgres 18**, not 16. Neon cannot change the version of an existing project, and our migrations only use standard features, so we kept it. `db:check` below confirms it works.
3. A one-off script fetched the owner's direct connection string with `neon cs`, created `orgforge_app` with a random 48-character password (`NOSUPERUSER NOBYPASSRLS`), and wrote `.env.neon`:
   - the owner role on the direct host, for migrations;
   - `orgforge_app` on the `-pooler` host, for the app.
   The password went straight from the script into the file. It was never printed.
4. `prisma migrate deploy` applied all 7 migrations to Neon.
5. `npm run db:check` on Neon: **all checks pass**.
   - The app role is not a superuser and cannot bypass RLS.
   - RLS is on and forced on all 8 tenant tables.
   - With no tenant chosen, the app role sees 0 rows.
   - The admin role can bypass RLS (the billing cron function needs this).

**Why the pooler is safe for us:** Neon's pooler (PgBouncer in "transaction mode") lends one real database connection to many requests, one transaction at a time. A setting made with plain `SET` would stay on that connection and leak to the next request, which might belong to a different organisation. Our `withTenant` uses `set_config(..., true)`, where `true` means "only for this transaction", so the tenant ID disappears when the transaction ends.

### Problems and decisions
| # | What happened | Fix / decision |
|---|---|---|
| 43 | Neon's setup prompt would overwrite `.env` and give the app the owner role | Used the Neon CLI only to read connection strings; created the restricted role ourselves |
| 44 | The project is Postgres 18 (local Docker and CI use 16) | Kept it; `db:check` passes. Possible later step: move Docker and CI to 18 to match |
| 45 | `getaddrinfo ENOTFOUND` the first time each new Neon host was used | Windows briefly cached the "not found" answer for the brand-new host name; a retry a few seconds later worked. Nothing to fix in the app |
| 46 | Creating the role through Neon's dashboard or API would add it to `neon_superuser` | Created it with SQL (`CREATE ROLE ... NOBYPASSRLS`), as the guide says |

---

## 14. What is next
You rotate the Resend key and set up Vercel (`docs/05-deploy.md`, Steps 2 and 3); I smoke-test the live URL. After that: real Razorpay test mode with the live webhook URL, a demo video, the remaining measurements (coverage, clone-to-run time), the README, and the final SKILL.md sections.
