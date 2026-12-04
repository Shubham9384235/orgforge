# Deploying OrgForge (Neon + Vercel)

**Who does what:** you create the accounts, copy values into places only you can see, and click buttons in dashboards. I run the commands on your computer and check that everything really works. **Never paste a password or secret into the chat.** Put them in files or dashboards; I only need to be told "done".

**Cost:** both free tiers are enough. No card is needed for either.

**Where it runs:** Singapore for both, the closest region to India that both services offer. Every page makes several database round-trips, so the app server and the database must be in the same region. `vercel.json` already pins the app to Singapore (`sin1`).

---

## Step 1: Neon (the database), about 10 minutes

1. Go to https://neon.tech and sign up (GitHub login is easiest).
2. Create a project:
   - Name: `orgforge`
   - Postgres version: **16** or newer (yours is 18; `db:check` confirmed it works)
   - Region: **AWS Asia Pacific (Singapore)**
3. Neon creates a database `neondb` and an owner role `neondb_owner`. That owner is our **admin** role, used only for migrations from your computer and never by the website.
4. **Create the restricted app role** (the one the website uses, so row-level security applies):
   - In PowerShell, make a strong password (it is printed only on your screen):
     ```powershell
     node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
     ```
   - In Neon, open **SQL Editor** and run this, pasting your password between the quotes:
     ```sql
     CREATE ROLE orgforge_app LOGIN PASSWORD 'PASTE_YOUR_PASSWORD' NOSUPERUSER NOBYPASSRLS;
     ```
   - Why do it by hand? Our migration would otherwise create this role with the development password `orgforge_app`, which must never exist on a public database. The migration sees that the role already exists and leaves it alone.
5. **Create the file `.env.neon`** in the project folder (next to `.env`). Git ignores it, like `.env`. Get the two connection strings from Neon's **Connect** button:
   ```
   # Migrations: owner role, DIRECT connection (turn "Connection pooling" OFF in the Connect dialog)
   DATABASE_ADMIN_URL="postgresql://neondb_owner:...@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
   # The app: orgforge_app + YOUR password, POOLED connection (host contains "-pooler")
   DATABASE_URL="postgresql://orgforge_app:YOUR_PASSWORD@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require"
   ```
   For the second line, copy the pooled string Neon shows and replace the user name and password with `orgforge_app` and your password.
6. Tell me **"Neon ready"**. I will then run, on your computer:
   - `prisma migrate deploy` against Neon, which creates every table, policy and function.
   - `npm run db:check`, which proves on Neon itself that the app role cannot bypass row-level security, that every tenant table has it switched on, and that a request with no tenant sees zero rows.

## Step 2: Rotate the Resend key (5 minutes; do it now if you have not)

The old key was in a commit that GitHub blocked, so treat it as exposed.

1. In Resend, open **API Keys**, delete the old key, and create a new one.
2. Put the new key in your local `.env` and keep it for Step 3.

## Step 3: Vercel (the website), about 15 minutes

1. Go to https://vercel.com and sign up **with GitHub**.
2. **Add New -> Project**, then import the `orgforge` repository. Framework: Next.js (detected). Leave the build settings as they are.
3. Before clicking Deploy, open **Environment Variables** and add these:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the **pooled** `orgforge_app` line from `.env.neon` |
   | `AUTH_SECRET` | a NEW secret: run `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
   | `CRON_SECRET` | another new secret (same command) |
   | `RESEND_API_KEY` | your NEW Resend key |
   | `EMAIL_FROM` | `OrgForge <onboarding@resend.dev>` |

   Do **not** add `DATABASE_ADMIN_URL`. The website never needs the admin role, and leaving it out means a bug in the site can never use it.
4. Click **Deploy**. When it finishes you get a URL like `https://orgforge-xxxx.vercel.app`.
5. Add one more variable, `AUTH_URL` = that URL. It is used for invitation links. Then **Deployments -> ... -> Redeploy**.
6. Tell me **"deployed: <the URL>"** (the URL is not secret). I will smoke-test it: health check, security headers, sign up, create an organisation and a project.

**What will not work yet:** clicking **Subscribe** on the live site shows an error. In production the fake payment provider is switched off on purpose, and real Razorpay keys come in Step 4. Everything else works.

## Step 4: Razorpay test mode (after the site is live)

Follow "Step 2: connect real Razorpay" in `docs/00-your-tasks.md`, with two differences:
- The webhook URL is `https://<your-vercel-url>/api/webhooks/razorpay`. No ngrok is needed.
- Put the Razorpay variables (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_PRO`, `RAZORPAY_PLAN_TEAM`) in **Vercel's** environment variables, then redeploy.

## About the scheduled job (cron)

`vercel.json` asks Vercel to call `/api/cron/billing` once a day. That call sends waiting emails, moves organisations whose grace period has ended to Free, and clears old rate-limit counters. Vercel automatically sends `CRON_SECRET` with it.

The free Vercel plan allows at most one run per day. That is fine because:
- receipt emails are also sent straight after each webhook;
- the grace period is 3 days, so a daily check is precise enough.

If you want it more often, a free service such as cron-job.org can call the same URL every 10 minutes with the header `Authorization: Bearer <CRON_SECRET>`.

## When you add a migration later

Run migrations against Neon from your computer **before** the new code goes live (I can do it with your `.env.neon`). The website itself never runs migrations: it has no admin rights, on purpose.
