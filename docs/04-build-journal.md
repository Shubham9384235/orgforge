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

## 7. What is next
- Part 4: email invitations. Part 5: plans and usage limits. Part 6: Razorpay test payments and webhooks (PDF questions 1 and 3). Part 7: audit log UI and hardening. Part 8: deploy and demo video.
