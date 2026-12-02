# PRD: OrgForge — Multi-Tenant SaaS Starter with Subscriptions

Source: Resume Project Vault 2026, project A2 (credit in SKILL.md). Working name "OrgForge" is a placeholder.
Status: Draft v1 · Owner: you · Target: 5 weeks part-time

## 1. Summary
Users sign up, create an organisation (tenant), invite teammates with roles, and subscribe to a paid plan. Features are gated by plan tier and usage is metered. The product is deliberately small in domain so that the engineering depth (tenancy, RBAC, billing, idempotency) is the focus.

## 2. Goals
1. Demonstrate production-shaped SaaS fundamentals end to end, deployed at a public URL.
2. Make every PDF "must answer" question answerable by pointing at code and a test:
   - Webhook delivered 3x → charged/applied once.
   - Org A can never read Org B's rows → show the code path.
   - Mid-cycle downgrade → every record that changes.
3. Produce at least two measured numbers (see section 9) for the resume bullet.

## 3. Non-goals
Real money, invoicing/tax/GST, SSO/SAML, mobile apps, a rich domain product, i18n, enterprise-scale infra.

## 4. Personas
- **Owner**: creates org, manages billing, can delete org.
- **Admin**: manages members and invites, views audit log; no billing.
- **Member**: uses the product within plan limits.
- **Invitee**: receives an email link, accepts, joins an org.

## 5. The metered "product" (the thing tenants use)
Pick one tiny domain so limits have something to count. Recommended: **Projects + Notes** (each org creates projects; each project has notes). Metered actions: projects created, notes created, seats, and API calls/month. Keep this domain under ~10% of total effort.

## 6. Plans (single source of truth: `config/plans.ts`)
| | Free | Pro | Team |
|---|---|---|---|
| Seats | 2 | 5 | 25 |
| Projects (hard limit) | 3 | 20 | unlimited |
| Notes / month (soft at 80%, hard at 100%) | 100 | 2,000 | 20,000 |
| Audit log retention | 7 days | 30 days | 365 days |
| Feature flag: export CSV | no | yes | yes |
| Feature flag: audit log UI | no | yes | yes |
Prices are test-mode values (e.g. Pro ₹499/mo, Team ₹1,999/mo).

## 7. Functional requirements
Priority: P0 = must ship, P1 = should, P2 = stretch.

### Auth and organisations
- P0 FR-1 Sign up / sign in (email+password via NextAuth credentials, plus Google OAuth).
- P0 FR-2 Create org; creator becomes Owner. A user can belong to many orgs; an org switcher selects the active one.
- P0 FR-3 Invite by email: signed, expiring (72h), single-use token; accept flow handles existing and new users. Invites can be revoked.
- P0 FR-4 RBAC with Owner/Admin/Member through one `can(user, action, resource)` function. No inline role checks elsewhere.
- P1 FR-5 Transfer ownership; remove member; leave org.

### Tenant isolation
- P0 FR-6 Every tenant table has `organization_id`. All data access goes through a tenant-scoped repository that cannot run without an org id.
- P0 FR-7 Defence in depth: Postgres Row-Level Security policies keyed on a per-request setting (`app.org_id`), so a missed filter in app code still returns zero rows.
- P0 FR-8 Automated test proves cross-tenant read, update and delete all fail.

### Billing
- P0 FR-9 Checkout creates a Razorpay subscription in test mode for Pro or Team.
- P0 FR-10 Webhook endpoint: verify signature on raw body, store event id in `webhook_events` (unique), process in a transaction, return 200 for duplicates without re-applying.
- P0 FR-11 Handle events: subscription activated, charged, halted/failed, cancelled, plan changed.
- P0 FR-12 Billing portal page: current plan, upgrade, downgrade, cancel, payment history.
- P0 FR-13 Downgrade rules: effective at period end; if usage exceeds the new plan's limits, block downgrade with an actionable message (or require removing seats/projects first).
- P1 FR-14 Failed payment: grace period of 3 days, then fall back to Free with read-only over-limit data.

### Metering and feature flags
- P0 FR-15 Counter increments atomically in the same transaction as the metered action; hard limit returns 402/403 with a clear error; soft limit shows a warning.
- P0 FR-16 Usage dashboard: per-metric used / limit, reset date.
- P0 FR-17 Feature flags resolved from plan config via one `hasFeature(org, key)` helper.

### Audit and email
- P0 FR-18 Audit log (actor, action, target, metadata, ip, timestamp) for: invite sent/accepted/revoked, role change, member removed, plan change, org deletion.
- P0 FR-19 Transactional email via Resend: invite, receipt, payment failed. Sent through an outbox table so a failed send does not fail the request.
- P1 FR-20 Soft delete of org with 7-day restore, then hard delete job.

## 8. Non-functional requirements
- **Security**: bcrypt/argon2 hashes, CSRF-safe session cookies (httpOnly, SameSite), rate limit on auth and invite endpoints, Zod validation on every input, secrets only via env.
- **Correctness**: money-affecting paths are idempotent and transactional.
- **Performance**: p95 < 200 ms for list endpoints at 10k notes/org seeded (measured with k6 or autocannon).
- **Operability**: structured logs with `org_id` and `request_id`; `/api/health`; one-command local run via Docker Compose.
- **Quality**: TypeScript strict; CI runs lint, typecheck, tests on every push (this is the project's C1 add-on).

## 9. Success metrics (what you will measure, for the resume)
| Metric | How |
|---|---|
| Duplicate webhook deliveries applied exactly once | Test fires the same event 3x and 20x concurrently; assert 1 state change |
| Cross-tenant leakage | Test matrix across all tenant tables: 0 leaked rows |
| List endpoint p95 latency before/after index on `(organization_id, created_at)` | k6 on seeded data, EXPLAIN ANALYZE |
| Test coverage on billing + tenancy modules | Vitest coverage report |
| Clone-to-running time for a stranger | Stopwatch with a friend, target < 10 min |

## 10. Risks and open questions
| Risk | Mitigation |
|---|---|
| Razorpay subscription test flow quirks | Build a thin `BillingProvider` interface; keep a fake provider for tests |
| Prisma and RLS interplay (needs `SET LOCAL` in a transaction) | Spike this in week 1 before building on top |
| Scope creep into the "product" domain | Fixed domain: Projects + Notes only |
| Email deliverability on free tier | Use Resend onboarding domain; log emails in dev |
Open: Stripe vs Razorpay (default Razorpay for India fit). Hosting DB: Neon or Supabase (default Neon).

## 11. Definition of done
All P0 requirements shipped; the three PDF questions answered in SKILL.md with code links; live URL plus 2–3 min demo video; README with diagram and Limitations; five-part quality checklist from the PDF passes.
