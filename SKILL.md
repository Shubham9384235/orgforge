---
project: OrgForge (Multi-Tenant SaaS Starter)
track: full-stack
level: intermediate
started: 2026-12-02
shipped:
repo:
live:
---

# Learn log (YOUR answers, in your own words)
Rule: write each answer yourself, 2-4 lines, without copying. If you cannot, ask Claude to explain that topic first. Hints are only nudges.

## Part 0: Foundation
- Q: What is a container, and why use Docker for the database?
  A:
  (hint: think "same database on every machine, no manual install")
- Q: What is a migration, and why not edit tables by hand?
  A:
  (hint: history of changes, repeatable on another machine/production)
- Q: What does `npm test`, `npm run lint` and `npm run typecheck` each catch?
  A:
  (hint: behaviour bugs / style and suspicious code / wrong types)

## Part 1: Auth
- Q: Why hash passwords instead of encrypting them? What does the salt do?
  A:
  (hint: one-way; can the company read passwords back? what if two users share one?)
- Q: Why use refresh tokens instead of one long-lived JWT? (PDF question 1)
  A:
  (hint: what happens if a long-lived token is stolen? where is each stored?)
- Q: Why does login give the same error for "no such email" and "wrong password"?
  A:
  (hint: what could an attacker learn from different messages?)

## Part 2: Organisations and roles
- Q: Why put every permission rule in ONE function (`can`) instead of checking roles in each page?
  A:
  (hint: change one rule in one place; one place to test)
- Q: The active org is stored in a cookie. Why do we still check the database on every request?
  A:
  (hint: can a user edit their own cookie?)
- Q: Why create the org, the owner membership and the audit log inside one transaction?
  A:
  (hint: what if the server crashed between step 1 and step 2?)

## Part 3: Tenant isolation
- Q: A programmer forgets `where organizationId = ...` in one query. What stops a data leak? (PDF question 2: show the code path)
  A:
  (hint: database policies read app.org_id; trace withTenant -> set_config -> policy)
- Q: Why must the app connect as a restricted role instead of the Docker superuser?
  A:
  (hint: what do superusers do with row-level security?)
- Q: Why is `set_config(..., true)` set per transaction, and what could go wrong if it lasted for the whole connection?
  A:
  (hint: connections are reused by different requests)
- Q: What do you see if you forget withTenant, and why is that the right default?
  A:
  (hint: NULL never equals anything; "fails safe" vs "fails open")
- Q: Why does Membership have a different rule for reading than for writing?
  A:
  (hint: "which orgs am I in?" vs "make me OWNER of someone else's org")
- Q: How do you know your isolation tests are not passing for the wrong reason?
  A:
  (hint: what happened when RLS was switched off on one table?)

## Part 4: Invitations and email
- Q: Why do we store only a hash of the invitation token, and why is SHA-256 enough here when passwords need bcrypt?
  A:
  (hint: what does a database leak give an attacker? how random is the token?)
- Q: Two people click the same invite link at the same instant. How do you guarantee only one membership is created?
  A:
  (hint: ONE UPDATE with conditions in WHERE; what does Postgres do to the second one?)
- Q: Why must the logged-in email match the invited email?
  A:
  (hint: what if the link is forwarded or leaked?)
- Q: The invitee belongs to no organisation, yet must read one invitation row despite row-level security. How, and why is it safe?
  A:
  (hint: policy that matches a variable holding the token hash; read-only)
- Q: Resend is down when you send an invite. What happens and why was it designed that way?
  A:
  (hint: external services fail; should a failed email undo the invitation?)
- Q: What is an "open redirect" and how does safeNext stop it?
  A:
  (hint: /login?next=https://evil.com)

## Part 5: Plans, limits and metering
- Q: Free allows 3 projects. Two requests arrive at the same instant when you have 2. Walk through exactly what happens, and why a naive "count then insert" fails.
  A:
  (hint: ONE statement: INSERT ... ON CONFLICT DO UPDATE ... WHERE used < limit; what does Postgres do to the second request?)
- Q: Why does `consume()` run in the same transaction as the insert of the note?
  A:
  (hint: what if the insert fails after the counter went up?)
- Q: Why are seats protected with an advisory lock instead of the same counter trick?
  A:
  (hint: seats change in several places and go up and down)
- Q: Why does deleting a project give a slot back, but deleting a note does not give back monthly usage?
  A:
  (hint: "how many exist" vs "how many created this month"; think of cheating)
- Q: The Export CSV link is hidden on the Free plan. Is that enough? What else protects it?
  A:
  (hint: type the URL by hand; where is the real check?)
- Q: What is CSV injection and what does csvCell do about it?
  A:
  (hint: a note that starts with =)
- Q: Why keep every plan limit in config/plans.ts only?
  A:
  (hint: changing one number; typos; tests)

## Part 6: Billing and webhooks
- Q: A payment webhook is delivered three times. What exactly happens in your system, and why does the user only get charged once? (PDF question 1: show the code path)
  A:
  (hint: signature -> INSERT event id ON CONFLICT DO NOTHING in a transaction -> 0 rows = duplicate; also Payment.providerPaymentId unique)
- Q: Two copies of the same webhook arrive at the exact same moment. What stops both from being applied?
  A:
  (hint: the second INSERT waits for the first transaction; what if the first rolls back?)
- Q: Why must the signature be checked against the RAW body and compared with timingSafeEqual?
  A:
  (hint: re-serialised JSON can differ; timing attacks)
- Q: A customer downgrades mid-cycle. Walk me through every record that changes, and when. (PDF question 3)
  A:
  (hint: request time vs. next charged webhook; Subscription, Organization, Payment, AuditLog, EmailOutbox, WebhookEvent)
- Q: Why doesn't the plan change when the customer returns from the payment page?
  A:
  (hint: anyone can open that URL; who actually knows money arrived?)
- Q: An old "activated" webhook arrives after a newer "charged" one. How do you avoid going backwards?
  A:
  (hint: lastEventAt and the provider's timestamp)
- Q: Why an email outbox instead of sending the receipt inside the webhook handler?
  A:
  (hint: what if the email service is down? what if the database change then rolls back?)
- Q: Why do we answer 500 on our own errors but 200 for duplicates and ignored events?
  A:
  (hint: what does Razorpay do with each answer?)
- Q: Why a provider interface and a fake provider?
  A:
  (hint: tests without network; swapping Stripe later; developing without an account)

## Part 7: Hardening and member management
- Q: Someone tries 1,000 passwords against one account. Walk through what stops them, and why is the counter in the database and not in server memory?
  A:
  (hint: one atomic INSERT ... ON CONFLICT ... RETURNING; serverless = many short-lived servers)
- Q: Why do we limit logins both per email+IP and per IP alone?
  A:
  (hint: one machine trying many emails; many machines trying one email; can x-forwarded-for be faked?)
- Q: Why do we hash the identifier inside the rate-limit key?
  A:
  (hint: what does that table reveal if it leaks?)
- Q: What can a fixed-window limiter not stop, and what would fix it?
  A:
  (hint: a burst at the end of one window and the start of the next)
- Q: The audit log needs the right role AND the right plan. Why two separate checks, and where does each live?
  A:
  (hint: can() vs hasFeature(); what if the plan is upgraded or a role changes?)
- Q: Why page the audit log with a cursor instead of "skip N rows"?
  A:
  (hint: slow at depth; rows added while you page; tie-breaking on id)
- Q: Why hide old audit rows by plan retention instead of deleting them?
  A:
  (hint: can you undo a delete? what happens on upgrade?)
- Q: What does each security header protect against: CSP, X-Frame-Options, nosniff, Referrer-Policy, HSTS?
  A:
  (hint: injected scripts, clickjacking, content guessing, tokens in URLs, downgrade to http)
- Q: Why does the same function decide which buttons to show and whether the server obeys? Why must the server still check?
  A:
  (hint: anyone can send a request without using your button)
- Q: Why can the owner never be removed or leave, and where is that enforced?
  A:
  (hint: an organisation with no owner; rule functions plus tests)

## Week 5: Seed data, measuring, end-to-end tests
- Q: Why measure p95 instead of the average?
  A:
  (hint: the slow tail is what users complain about; one slow request in 20)
- Q: The index cut p95 from about 20 ms to 11 ms. Why doesn't it get closer to 0, and why would the gap grow with more data?
  A:
  (hint: transaction round-trips; a scan grows with the table, an index lookup barely does)
- Q: The second composite index did not help. Why not just add it anyway?
  A:
  (hint: every insert must update every index; measure, don't guess)
- Q: Why does the seed script use the admin connection, and why is it safe to run twice?
  A:
  (hint: one script writing into many organisations; the "seed-org-" prefix)
- Q: What can an end-to-end test catch that the 146 Vitest tests cannot? What does it cost?
  A:
  (hint: pieces working together, real browser, real forms; slower, flakier, needs a browser)
- Q: Why does the e2e test send its own x-forwarded-for header?
  A:
  (hint: the sign-up rate limit from Part 7)

## Week 5: Deploying
- Q: The app worked perfectly in `npm run dev` but `npm run build` failed. Why can development and production behave differently, and what did we add to CI because of it?
  A:
  (hint: Cache Components rules are checked at build time; Suspense / loading.tsx)
- Q: What does loading.tsx do, and what is a "partial prerender"?
  A:
  (hint: static shell sent at once, per-user content streamed in)
- Q: Why did sending emails "without awaiting" work locally but could fail on Vercel? What does after() change, and why is it still not enough on its own?
  A:
  (hint: serverless functions freeze after the response; the outbox + cron are the durable part)
- Q: Why does the website get only DATABASE_URL and never the admin URL?
  A:
  (hint: least privilege; what could a bug or a leaked env var do with each?)
- Q: Why must the app server and the database be in the same region?
  A:
  (hint: several round-trips per page, about 200 ms each between continents)
- Q: What does `npm run db:check` prove that the tests on your laptop cannot?
  A:
  (hint: a different database, different default roles; is the app role really unable to bypass RLS THERE?)
- Q: Neon's one-click setup would have connected the app as `neondb_owner`. Everything would still have looked like it worked. What would actually have been broken, and how would you have noticed?
  A:
  (hint: the owner can bypass RLS, so tenant isolation is silently off; db:check fails "app role can NOT bypass RLS")
- Q: The app uses Neon's pooled connection. Why would a plain `SET app.org_id = ...` be dangerous there, and why is our `set_config(..., true)` safe?
  A:
  (hint: transaction-mode pooling shares one connection between many requests; "true" = only for this transaction)
- Q: Migrations use the direct (non-pooled) connection with the owner role. Why both choices?
  A:
  (hint: DDL needs owner rights; migrations hold locks and session state across several statements)

---

# 1. What this project is
<Two sentences: to a non-technical friend, then to an engineer.>

# 2. Problem it solves
<Why would anyone run this?>

# 3. Architecture
<Paste the diagram from docs/02-architecture.md once it matches reality.>

# 4. Key decisions and trade-offs
| Decision | Options I considered | What I chose | Why | What I gave up |
|---|---|---|---|---|

# 5. Skills demonstrated
- [ ] Multi-tenant architecture and data isolation. evidence:
- [ ] Role-based access control design. evidence:
- [ ] Payment gateway integration and webhook security. evidence:
- [ ] Idempotency and exactly-once handling of retried events. evidence:
- [ ] Feature flagging and usage metering. evidence:
- [ ] TypeScript end-to-end type safety with Prisma. evidence:
- [ ] CI pipeline (lint, typecheck, test, deploy). evidence:

# 6. Numbers I measured
| Metric | Before | After | How I measured it |
|---|---|---|---|
| p95 "latest 50 notes" (10k notes/org, 30k total, laptop Docker) | 20.3 ms (no index) | 11.3 ms (composite index) | `npm run bench:notes`, 300 runs after 30 warm-up, real RLS path |

# 7. Things that broke and how I fixed them
1. Symptom:
   Cause:
   Fix:
   Lesson:

# 8. What I would do differently at 100x scale
-
-
-

# 9. Interview answers I have rehearsed
Q: A payment webhook is delivered three times. What happens, and why is the user charged once?
A:

Q: How do you guarantee a user in Org A can never read Org B's rows? Show me the code path.
A:

Q: A customer downgrades mid-cycle. Walk me through every record that changes.
A:

# 10. Honest limitations
<Test-mode payments only, no tax/invoicing, etc.>

# 11. How to run it
```bash
git clone <repo> && cd <repo>
cp .env.example .env
docker compose up --build
# open http://localhost:3000
```
Required environment variables:

# 12. Credits
- Resume Project Vault 2026 by @pratham.codes (project A2 spec)
- roadmap.sh, awesome-scalability, project-based-learning (references from the vault)
