# Build Plan (5 weeks, ~12–15 hrs/week)

Follows the PDF's 8-step order, with a testing and CI track running throughout. Update `SKILL.md` at the end of each session (10 min).

## Week 0 (1–2 days): setup
- [ ] Create repo, copy SKILL.md template, fill sections 1–3.
- [ ] Scaffold Next.js + TS strict, ESLint, Prettier, `.env.example`, Docker Compose (Postgres).
- [ ] GitHub Actions: lint + typecheck + test on push (this is your C1 item; add deploy later).
- [ ] **Spike**: Prisma + `SET LOCAL app.org_id` + RLS in a transaction. Decide the pattern before building on it.

## Week 1: identity, tenancy, RBAC (PDF steps 1–3)
- [ ] Schema + migrations for User, Organization, Membership, Invitation, AuditLog.
- [ ] NextAuth: credentials + Google; session carries user id only.
- [ ] Org create + switcher; `withOrg()`; scoped repo; RLS migration.
- [ ] `can()` permission map + unit tests (table-driven: role × action).
- [ ] Invite flow: hashed token, 72h expiry, accept, revoke; Resend email (log in dev).
- [ ] **Test**: tenant-isolation matrix. Gate for moving on.

## Week 2: plans, domain, metering (steps 4, 6)
- [ ] `config/plans.ts`, `hasFeature()`, plan badge in UI.
- [ ] Projects + Notes CRUD under `withOrg` and `can()`.
- [ ] UsageCounter with atomic `UPDATE ... WHERE used < limit`; soft/hard limit errors; usage dashboard.
- [ ] Seed script (10k notes/org) for later perf measurement.
- [ ] **Test**: concurrent increments never exceed limit.

## Week 3: billing (step 5)
- [ ] `BillingProvider` interface; Fake provider for tests; Razorpay implementation.
- [ ] Checkout (create subscription, redirect, return page).
- [ ] Webhook route: raw body, HMAC verify, `webhook_events` idempotency, event handlers.
- [ ] Email outbox + cron sender (receipt, payment failed).
- [ ] **Tests**: bad signature rejected; same event ×3 sequential and ×20 concurrent → one change; out-of-order events.
- [ ] Use Razorpay CLI/dashboard test webhooks or ngrok/cloudflared for local delivery.

## Week 4: billing portal, audit, hardening (step 7)
- [ ] Upgrade / downgrade (with usage validation) / cancel; grace period on failure; period-end job.
- [ ] Audit log writes in all listed actions + UI (gated by plan, retention by plan).
- [ ] Rate limiting (auth, invites), Zod on all inputs, security headers.
- [ ] Soft-delete org + restore (P1), ownership transfer (P1).
- [ ] Playwright e2e: signup → create org → invite → upgrade (fake provider) → hit limit.

## Week 5: ship (step 8)
- [ ] Deploy: Vercel + Neon, env vars, Razorpay test webhook URL, cron via Vercel Cron.
- [ ] Measure: p95 before/after composite index (k6), coverage, clone-to-run time with a friend.
- [ ] README: diagram, decisions, limitations, run instructions, 2–3 min demo video, live URL.
- [ ] SKILL.md sections 4–10 finalised; rehearse the 3 questions aloud (<90 s each).
- [ ] Write the resume bullet from real numbers.

## Milestone gates
| Gate | Exit criterion |
|---|---|
| M1 end wk1 | Cross-tenant test matrix green; invites work end to end |
| M2 end wk2 | Limits enforced under concurrency |
| M3 end wk3 | Webhook idempotency tests green |
| M4 end wk4 | Full user journey e2e passes in CI |
| M5 end wk5 | Live URL, demo video, numbers in SKILL.md |

## If you fall behind (cut in this order)
1. Ownership transfer, org soft-delete, Google OAuth.
2. Playwright e2e (keep integration tests).
3. Never cut: RLS, webhook idempotency, audit log, metering.

## Test strategy
Unit (permissions, plan config) · Integration against a real Postgres container (tenancy, webhook, metering) · E2E happy path. Billing and tenancy modules aim at ≥ 85% coverage.

## Resume bullet (draft; replace with measured numbers)
"Built and deployed OrgForge, a multi-tenant SaaS (Next.js, TypeScript, PostgreSQL/Prisma) with org-level RBAC, Postgres row-level-security tenant isolation (0 cross-tenant leaks across N-table test matrix) and Razorpay subscription billing; idempotent webhook processing applies duplicate/concurrent deliveries exactly once; p95 list latency X→Y ms after composite indexing."

## Interview prep: where each answer lives
| Question | Code | Test |
|---|---|---|
| Webhook ×3 | `lib/billing/webhook.ts` | `tests/billing/webhook-idempotency.test.ts` |
| Org A vs B | `lib/tenancy/*`, RLS migration | `tests/tenancy/isolation.test.ts` |
| Mid-cycle downgrade | `lib/billing/downgrade.ts` | `tests/billing/downgrade.test.ts` |
