# Architecture and Data Model

## Stack
Next.js 15 (App Router) · TypeScript strict · PostgreSQL (Neon) + Prisma · NextAuth (Auth.js) · Razorpay (test mode) · Resend · Zod · Vitest + Playwright · Docker Compose (local) · GitHub Actions · Vercel.

## System diagram
```
Browser ──> Next.js (Vercel)
             ├─ UI (RSC + client components)
             ├─ Route handlers / server actions
             │    └─ withOrg() middleware: session -> membership -> can() -> tenant ctx
             ├─ /api/webhooks/razorpay  (raw body, signature check, idempotent)
             └─ /api/cron/*  (outbox sender, grace-period expiry, hard delete)
                    │
        Tenant-scoped repo (requires orgId) ──> PostgreSQL
                                                 ├─ RLS policies on app.org_id
                                                 └─ unique(webhook_events.provider_event_id)
Razorpay ──webhook──> /api/webhooks/razorpay        Resend <── email outbox worker
```

## Key design decisions (fill the "gave up" column as you build)
| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Tenancy model | Shared DB, shared schema, `organization_id` + RLS | Schema-per-tenant, DB-per-tenant | Cheapest ops, fits scale; RLS gives defence in depth |
| Isolation enforcement | Scoped repo + Postgres RLS | App-level filters only | One missed `where` must not leak data |
| RBAC | Single `can()` + static permission map | Per-route role checks | One audit point, testable table |
| Webhook idempotency | Unique event id insert inside processing txn | In-memory dedupe, status checks only | Survives retries, restarts and concurrency |
| Metering | Counter row updated atomically with action | Count(*) at check time | Constant-time checks, no race with row lock/`UPDATE ... WHERE used < limit` |
| Email | Outbox table + cron worker | Send inline | Request never fails on email outage |
| Plan config | Code file `plans.ts` | DB table | Versioned, reviewable, type-safe |

## Data model (tenant tables marked T)
```
User(id, email unique, name, password_hash?, created_at)
Organization(id, name, slug unique, owner_id, plan_key, deleted_at?)
Membership(T, id, organization_id, user_id, role[OWNER|ADMIN|MEMBER], unique(org,user))
Invitation(T, id, organization_id, email, role, token_hash, expires_at, accepted_at?, revoked_at?)
Subscription(T, id, organization_id unique, provider_sub_id unique, plan_key, status,
             current_period_start, current_period_end, cancel_at_period_end, pending_plan_key?)
WebhookEvent(id, provider_event_id UNIQUE, type, payload jsonb, processed_at?, error?)
UsageCounter(T, organization_id, metric, period_start, used, PK(org,metric,period_start))
AuditLog(T, id, organization_id, actor_id, action, target_type, target_id, metadata jsonb, ip, created_at)
EmailOutbox(id, to, template, payload jsonb, status, attempts, next_attempt_at)
Project(T, id, organization_id, name, created_by, created_at)
Note(T, id, organization_id, project_id, body, created_by, created_at)
```
Indexes: `Note(organization_id, created_at DESC, id)`, `AuditLog(organization_id, created_at DESC)`, `Membership(user_id)`.
`Organization`, `User`, `WebhookEvent`, `EmailOutbox` are not tenant-scoped; access to them is limited to dedicated code paths.

## Core flows
**Webhook (answers PDF Q1)**: read raw body → verify HMAC with webhook secret → `BEGIN` → `INSERT webhook_events ... ON CONFLICT DO NOTHING` → if no row inserted, `COMMIT` and return 200 → else apply state change to `Subscription`/`Organization.plan_key`, write audit, enqueue receipt email → `COMMIT`. Out-of-order events: compare event timestamp/status precedence before applying.

**Tenant isolation (Q2)**: `withOrg()` resolves the active org from the session and verifies membership → opens a Prisma transaction → `SET LOCAL app.org_id = $1` → repo methods add `organization_id` and RLS enforces it independently. The test suite attempts cross-org access through every route.

**Downgrade (Q3)**: user requests Pro→Free → validate usage ≤ Free limits → set `pending_plan_key`, `cancel_at_period_end` → audit entry → on period-end webhook: switch `plan_key`, update `Subscription`, reset flags, UsageCounter limits take effect, email confirmation. Document each record touched in SKILL.md.

## Repo layout
```
/app            routes, route handlers, server actions
/lib/auth       NextAuth config, session helpers
/lib/tenancy    withOrg, scoped repo, RLS setup
/lib/rbac       permissions.ts, can()
/lib/billing    provider interface, razorpay.ts, fake.ts, webhook handler
/lib/metering   increment/check helpers
/config/plans.ts
/prisma         schema.prisma, migrations (incl. raw SQL for RLS)
/tests          unit, integration (real Postgres), e2e (Playwright)
/docs  /.github/workflows  docker-compose.yml  SKILL.md  README.md
```
