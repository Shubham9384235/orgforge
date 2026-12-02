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

## 6. What is next
- Part 3: tenant isolation (scoped queries + Postgres Row-Level Security + a test that tries to break it). Answers PDF question 2.
- Part 4: email invitations. Part 5: plans and usage limits. Part 6: Razorpay test payments and webhooks (PDF questions 1 and 3). Part 7: audit log UI and hardening. Part 8: deploy and demo video.
