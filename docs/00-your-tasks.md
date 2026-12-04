# Your Tasks (beginner guide)

Split of work: **I write the code in small parts; you do the things only you can do** (accounts, running Docker, trying the app, and learning what each part does). Every part ends with a "Learn" box. Write those answers in your own words in `SKILL.md`; that file is what makes this project yours in an interview.

## Part 0: Foundation (DONE by me, needs 3 things from you)
Built: Next.js + TypeScript app, Postgres via Docker, Prisma schema (users, orgs, memberships, invitations, audit log), `/api/health`, a first test, and a CI pipeline.

**You do:**
1. Open **Docker Desktop** and wait until it says "Engine running". (Not running yet, so the database could not start.)
2. In a terminal in this folder run, one at a time:
   ```powershell
   docker compose up -d
   npx prisma migrate dev --name init
   npm run dev
   ```
3. Open http://localhost:3000/api/health. You should see `{"status":"ok","db":"up"}`.
4. Make a free **GitHub** account (if you don't have one), create an empty repo named `orgforge`, and tell me the URL. CI runs there.

**Learn (write 2-3 lines each in SKILL.md):**
- What is a container, and why use Docker for the database?
- What is a migration, and why not edit tables by hand?
- What does `npm test` / `npm run lint` / `npm run typecheck` each catch?

## Upcoming parts (I build, you try and answer)
| Part | I build | You do | Learn |
|---|---|---|---|
| 1 Auth | Sign up / sign in (email + Google) | Create a Google OAuth test client (I'll give steps) | Password hashing, sessions vs tokens |
| 2 Orgs + RBAC | Create org, switcher, `can()` | Click through as Owner/Admin/Member | Why one permission function |
| 3 Tenant isolation | Scoped queries + Postgres RLS + tests | Try to break it (I'll show how) | PDF question 2 |
| 4 Invites | Signed expiring links + email | Make a free **Resend** account, give me the API key via `.env` (never paste it in chat) | Tokens, hashing, expiry |
| 5 Plans + metering | Limits, usage dashboard | Hit a limit on purpose | Atomic counters, race conditions |
| 6 Billing | Razorpay test checkout + webhooks | Make a free **Razorpay** account, enable test mode, add keys to `.env` | PDF questions 1 and 3 |
| 7 Audit + hardening | Audit log, rate limits, validation | Review the log | Defence in depth |
| 8 Ship | Deploy to Vercel + Neon, demo video | Make **Vercel** and **Neon** accounts; record the demo | Env vars, production vs dev |

## Ground rules
- Secrets (API keys, passwords) go only in `.env`, never in chat and never in git. Razorpay stays in **test mode**: no real money.
- After each part: run `npm run lint && npm run typecheck && npm test`. All green before moving on.
- Don't skip the Learn boxes. If you can't explain a part, ask me and I'll explain it before we continue.

---

## Part 1: Email + password auth (DONE by me)
Built: `/signup`, `/login`, protected `/dashboard`, bcrypt hashing, Zod validation, Auth.js (JWT session). Google sign-in is deferred to a later part.

**You do:**
1. With `npm run dev` running, open http://localhost:3000/signup and create an account. You should land on the dashboard.
2. Click Log out, then log in again. Try a wrong password and a duplicate signup; read the error messages.
3. Open http://localhost:3000/dashboard in a private window; you should be sent to /login.
4. Optional: run `npm run db:studio` and look at the `User` table. Confirm `passwordHash` is not your real password.

**Learn (write in SKILL.md):**
- Why hash passwords instead of encrypting them? What does the salt do?
- The PDF asks: why refresh tokens instead of one long-lived JWT? (We use a JWT session now; think about what we would change for short-lived access tokens.)
- Why does login return the same error for "no such email" and "wrong password"?

---

## Part 2: Organisations and roles (DONE by me)
Built: create an organisation, owner role, org switcher, member list, one `can()` permission function. Also: comments added to all code, `docs/04-build-journal.md` (full story), and your Learn questions now live in `SKILL.md` (top of the file).

**You do:**
1. Run `npm run dev`, log in, and create an organisation (e.g. "Acme"). The dashboard should say "you are OWNER · plan: free".
2. Create a second organisation. A "Switch organisation" box appears; click between them.
3. Try creating an org named "A" (one letter). You should see an error message.
4. Optional: `npm run db:studio` and look at the `Organization`, `Membership` and `AuditLog` tables. Find your rows.
5. Read `docs/04-build-journal.md`, then answer the Part 0, 1 and 2 questions in `SKILL.md` in your own words.

---

## Part 3: Tenant isolation (DONE by me)
Built: database-level security (Postgres Row-Level Security) so one organisation can never see another's data, a restricted database login for the app, 34 attack tests, and CI that runs them against a real database.

**You do:**
1. **Restart the dev server** (stop `npm run dev` with Ctrl+C, run it again). `.env` changed: the app now logs in as the restricted `orgforge_app` role. Open http://localhost:3000/api/health: it should still say `{"status":"ok","db":"up"}`.
2. Log in and check the dashboard still works: your orgs, switcher, members, creating a new org. (This proves the refactor did not break anything.)
3. Run the tests yourself and read the output: `npm test`. Docker must be running.
4. **Break it on purpose** (this is the best way to learn). Run each line separately:
   ```powershell
   docker exec project1-db-1 psql -U orgforge -d orgforge -c "ALTER TABLE \"Note\" DISABLE ROW LEVEL SECURITY;"
   npm test
   docker exec project1-db-1 psql -U orgforge -d orgforge -c "ALTER TABLE \"Note\" ENABLE ROW LEVEL SECURITY;"
   npm test
   ```
   The first `npm test` should show failures on "Note"; the second should be all green. If it is not green at the end, tell me.
5. Open https://github.com/Shubham9384235/orgforge/actions and check the latest run is green (CI now starts a database).
6. Read the Part 3 section of `docs/04-build-journal.md`, then answer the Part 3 questions in `SKILL.md` (and finish any unanswered Part 0-2 ones).

---

## Part 4: Email invitations (DONE by me, needs your Resend key)
Built: invite by email with 72-hour single-use links, an accept page, cancel button, audit log entries, 22 new tests.

**You do, part A: get the Resend key (about 3 minutes)**
1. Go to https://resend.com and sign up (free). Use the email you want invitations to be able to reach in testing.
2. In the Resend dashboard open **API Keys** -> **Create API Key**. Name it `orgforge-dev`, permission **Sending access**. Copy the key (starts with `re_`). It is shown only once.
3. Open the file `.env` in this project (NOT `.env.example`) and set:
   ```
   RESEND_API_KEY="re_...your key..."
   EMAIL_FROM="OrgForge <onboarding@resend.dev>"
   ```
   Never paste the key in chat, in code, or into `.env.example`. `.env` is ignored by git.
4. Restart `npm run dev` (Ctrl+C, then run again), because `.env` changed.

**You do, part B: try it**
Important Resend rule: without your own verified domain, Resend only delivers to the email you signed up with. So:
1. Log in as the account that owns an organisation. In "Invite someone", invite **your Resend signup email**. If that is the same address as your OrgForge login, create a second OrgForge account first with another email (it will not receive mail, that is fine), and use the link fallback below.
2. Click "Send invite". Green message "Invitation emailed to ..." means Resend accepted it. Check that inbox (and spam).
3. If it says "email could not be sent", copy the link shown in the green box. That is the designed fallback.
4. Open the link in a **private window**. Sign up with the invited email (or log in), then press "Accept invitation". You should land on the dashboard inside the organisation with the invited role.
5. Try to break it: open the same link again (should say already used); cancel a pending invite and open it (should say cancelled); open it while logged in as a different email (should refuse).
6. Optional: `npm run db:studio` and look at the `Invitation` table: the `tokenHash` column must NOT look like the token in your link.

**Learn:** read the Part 4 section of `docs/04-build-journal.md`, then answer the Part 4 questions in `SKILL.md`.

---

## Part 5: Plans, limits and usage (DONE by me)
Built: Free/Pro/Team limits, Projects + Notes, usage bars, seat limits, CSV export (Pro/Team only), dev plan switcher, 17 new tests.

**You do:**
1. Restart `npm run dev` (new database table and a regenerated client).
2. Log in, open the dashboard: you should see a **Plan: Free** panel with bars for Seats, Projects, Notes. Click **Open projects**.
3. **Hit the project limit on purpose:** create 3 projects (the 3rd turns the bar red), then try a 4th. You should see a red message about the Free plan limit. Delete one: the bar goes down and you can create again.
4. **Hit the notes limit** is 100, which is a lot of clicking. Shortcut: open a project, add a few notes and watch the bar. (The automated test covers the full limit and the race.)
5. **Feature flag:** on a project page, Free shows "CSV export is available on Pro and Team". On the dashboard use **Dev: switch plan** (only the owner sees it) and choose **Pro**. Now an "Export CSV" link appears; download it. Switch back to **Free** and type the export URL by hand in the browser; you should get "not included in your plan". That is the server-side check.
6. **Seat limit:** on Free (2 people), with just you in the org, invite one person (fits). Invite a second different email: you should be refused with a seat message. Switch to Pro and it works.
7. **Race proof (optional):** `npm test`. Find "20 simultaneous requests for 5 slots: exactly 5 succeed" in the output.
8. Read the Part 5 section of `docs/04-build-journal.md`, answer the Part 5 questions in `SKILL.md`.

**Coming next:** Part 6 = payments with Razorpay (needs your test keys). I will give you exact steps when we start.

---

## Part 6: Billing (DONE by me; works WITHOUT any account via the fake provider)

**Step 1: try it with the fake payment provider (no account, 10 minutes)**
1. Restart `npm run dev`. Log in as the owner of an organisation. Dashboard -> **Billing**.
2. Click **Subscribe** under Pro. You land on the **Fake payment provider** page. Notice your plan is still Free: coming back from a payment page proves nothing.
3. Press **1. Customer pays**. Go back to Billing: plan is **Pro**, status active, one payment in the history. (That ran the real webhook code.)
4. **Delivered many times:** go to `npm test` and read the "delivered 3 times" and "20 times at the same instant" tests. (Optional: run only them with `npx vitest run tests/billing/webhook.test.ts`.)
5. On Billing click **Upgrade** on Team, then on the fake page press **2. Next billing cycle charges**: plan becomes Team.
6. Click **Downgrade** on Pro: it says "scheduled for the end of the period" and your plan stays Team. Press **2. Next billing cycle** again: now it becomes Pro. (That is PDF question 3.)
7. Make the downgrade fail on purpose: with Pro, invite people until you have 3+ seats, then try Downgrade to Free or Cancel. You get a message telling you what to remove.
8. Press **3. A payment fails**: Billing shows "Last payment failed, features stay until ...". **1/2** again clears it. **4** or **5** drops you to Free.
9. Open `npm run db:studio`: look at the tables `WebhookEvent`, `Payment`, `EmailOutbox`, `Subscription`, `AuditLog`.

**Step 2: connect real Razorpay in TEST mode (do when ready; no real money)**
1. Sign up at https://razorpay.com. In the dashboard make sure the switch at the top says **Test Mode**.
2. **Settings -> API Keys -> Generate Test Key.** Copy the Key Id (`rzp_test_...`) and the Key Secret (shown once).
3. Put them in your `.env` (NOT `.env.example`, remember the Resend lesson):
   ```
   RAZORPAY_KEY_ID="rzp_test_..."
   RAZORPAY_KEY_SECRET="..."
   ```
4. Create the plans in your account and copy the two printed lines into `.env`:
   ```powershell
   npm run billing:setup-plans
   ```
5. Webhooks need a **public URL**, which `localhost` is not. Two options:
   - **Easiest: wait for Part 8** (deploy), then use the deployed URL.
   - **Now:** use a tunnel such as `ngrok http 3000` (free account) which gives you `https://something.ngrok-free.app`. I will not install it for you.
6. In Razorpay: **Settings -> Webhooks -> Add New Webhook.** URL = `<public url>/api/webhooks/razorpay`. Choose a secret (any long random text) and put the SAME text in `.env` as `RAZORPAY_WEBHOOK_SECRET="..."`. Tick the events: `subscription.activated`, `.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `.updated`, `.resumed`.
7. Restart `npm run dev`. The fake console disappears (real keys are used). Subscribe to Pro; pay with Razorpay's test card (their docs list test card numbers, e.g. search "Razorpay test card"). Watch the webhook arrive and the plan change.
8. Tell me what happens, or paste errors (never paste the secrets). Razorpay's real behaviour for plan changes has details I could not test from here.

**Step 3: learn**
Read the Part 6 section of `docs/04-build-journal.md` (it contains the full answers to PDF questions 1 and 3), then answer the Part 6 questions in `SKILL.md`. These are the answers interviewers will actually ask.

## Part 7: Audit log, rate limits, headers, member management (DONE by me)

No new accounts or keys. I already applied the new `RateLimit` table migration to your Docker database. Only if you ever reset the database (or use a fresh clone), run these once:
```powershell
npx prisma migrate deploy
npx prisma generate
```
Then restart `npm run dev` and try:
1. **Audit log:** Dashboard -> **Audit log**. On Free you see an upgrade message. Use the dev plan switch to go to Pro: now you see events (org created, plan changed...). Try the Member role (in another browser/profile): "only owners and admins".
2. **Members:** invite a second account (use your own other email), accept the invite, then as the owner try **Remove** and the role dropdown. Log in as that member and try **Leave**. Check that the audit log recorded each action. Check that you, the owner, have no Leave button.
3. **Rate limit (login):** on `/login` type a wrong password 11 times for one email. The 11th time the message changes to "Too many attempts". (Wait 15 minutes, or run `docker exec project1-db-1 psql -U orgforge -d orgforge -c 'DELETE FROM "RateLimit";'` to reset.)
4. **Security headers:** in Chrome press F12 -> Network -> click the `login` request -> Response Headers: you should see `Content-Security-Policy`, `X-Frame-Options`, etc. If any page looks broken (missing styles or scripts), look at the Console for "Refused to ..." messages and tell me.
5. **Learn:** read section 10 of `docs/04-build-journal.md`, then answer the Part 7 questions in `SKILL.md`.

## Week 5 (part 1): seed data, benchmark, end-to-end test (DONE by me)

No accounts needed. Try:
1. **Seed data:** `npm run db:seed` (already run once on your database). Log in as `seed@orgforge.local` / `seed-password-123`, switch between "Seed Org 1/2/3", open a project: it says "Showing the latest 50 of 1000 notes".
2. **Benchmark:** `npm run bench:notes` (about 1 minute). Compare your numbers with the table in section 11.2 of `docs/04-build-journal.md`. Yours will differ a little; that is normal.
3. **End-to-end test:** stop your own `npm run dev` first (or leave it: the test reuses a running server), then `npm run test:e2e`. Want to WATCH the browser click through? `npx playwright test --headed`.
4. **GitHub:** after my push, open the Actions tab. There are now two jobs: `checks` and `e2e`. Tell me if `e2e` is red.
5. **Learn:** read section 11 of the journal and answer the Week 5 questions in `SKILL.md`.

## Week 5 (part 2): Deploy (IN PROGRESS: needs your accounts)

Everything is in **`docs/05-deploy.md`**. In short:
1. ~~**Neon:**~~ **DONE.** Project `icy-unit-17301335` (Singapore, Postgres 18). I created the `orgforge_app` role, wrote `.env.neon` (git ignores it, so never commit or share it), applied all migrations, and `npm run db:check` passed on Neon.
   - For Vercel's `DATABASE_URL`, open `.env.neon` and copy the value of the `DATABASE_URL` line (the one with `orgforge_app` and `-pooler`), without the quotes. Never use the `DATABASE_ADMIN_URL` line.
   - You can see the tables in the Neon console under **Tables**.
2. **Resend:** rotate the key (the old one was exposed).
3. **Vercel:** import the GitHub repo, add the 5 environment variables, deploy, add `AUTH_URL`, redeploy. Then tell me the URL and I smoke-test it.
4. **Razorpay test mode:** after the site is live.
Never paste passwords or keys into the chat: put them in `.env.neon` or Vercel's settings and just say "done".
