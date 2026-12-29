# Recruitment Grader

A web application for scoring recruitment applications. Admin uploads a CSV, assigns graders, and the system randomly distributes applications. Graders score each application via a private link. Admin finalizes results with averaged scores and tie detection.

## Local Development

Run the unit tests with `npm test`.

### 1. Set up Turso (free)

1. Sign up at [turso.tech](https://turso.tech)
2. Install the CLI: `brew install tursodatabase/tap/turso`
3. Log in: `turso auth login`
4. Create a database: `turso db create recruitment`
5. Get the URL: `turso db show recruitment --url`
6. Create an auth token: `turso db tokens create recruitment`

### 2. Set up Google sign-in (free)

Everyone signs in with Google: admins and graders. There are no passwords or private links.

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. "UMA Recruitment").
2. **APIs & Services → OAuth consent screen**: choose **External**, fill in the app name and your email, and save. Under **Audience**, click **Publish app** so any Google account can sign in (only the `openid`, `email` and `profile` scopes are used, so Google doesn't need to review it).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**.
4. Under **Authorized redirect URIs** add both:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://<your-vercel-domain>/api/auth/google/callback`
5. Copy the **Client ID** and **Client secret**.

### 3. Configure environment

```bash
cp .env.example .env.local
# Fill in every value
```

| Variable | What it is |
|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Database (step 1) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in (step 2) |
| `SESSION_SECRET` | Random string, 32+ characters, used to sign the login cookie. Generate one with `openssl rand -base64 32`. Changing it signs everyone out. |
| `ADMIN_EMAILS` | Comma-separated Google emails that can set up rounds and open the dashboard |
| `APP_URL` | Optional. Your site's address (e.g. `https://uma-recruitment.vercel.app`) if sign-in redirects go to the wrong domain |

### 4. Run

```bash
npm install
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000) and sign in with Google. Admins go to `/setup` (or the dashboard once a round exists); graders go to `/grade`.

---

## How It Works

### Setup (admin)

1. Sign in with an `ADMIN_EMAILS` account and go to `/setup`
2. Upload your CSV file (any format — all columns are detected automatically)
3. Select which columns are **scored** (1–5) vs **context only** (shown to graders but not scored)
4. Enter graders: one `Name, email` per line (minimum 2 graders required). Use each grader's **Google account email** (Berkeley emails work): that's how they sign in.
5. Submit. You get one grading link (`/grade`) to send to every grader.
6. Optional, on the Confirm step: upload the **coffee chat responses** sheet as CSV (File → Download → CSV). It needs an `Applicant Email` and/or `Applicant (Full) Name` column. Each chat is matched to an application by applicant email (any email column on the application), then by name (ignoring case, accents, nicknames in parentheses and middle names). Graders see the matched chats on the application; chats with no matching application are listed on the dashboard.

### Grading

Each grader opens `/grade`, signs in with Google, and scores only the applications assigned to them (each application is assigned to exactly 2 graders). They can stop and resume at any time — scores are saved on each submission.

### Admin Dashboard

- Visit `/admin/dashboard` and sign in with Google (any `ADMIN_EMAILS` account)
- See real-time grading progress per grader and overall
- Expand any application row to see per-field score breakdown from each grader
- When ready, enter a top N number and click **Finalize**

### Results

After finalizing:
- Applications are ranked by **calibrated** average score. Each grader's scores are standardized against that grader's own average and spread (standard deviation), then mapped back onto the group's 1–5 scale, so a harsh or narrow grader counts the same as an easy or wide one. The dashboard shows each grader's average and spread.
- An application scored by only one grader is averaged over the scores it has (not penalized); one with no scores is left unranked
- **Ties are highlighted in yellow** — manual review can break them
- Export all results to CSV with the **Export CSV** button

### New Round (each recruitment cycle; UMA recruits in spring, starting January)

After finalizing, click **Export CSV** first, then **New Round** on the dashboard. New Round permanently wipes all applications, graders and scores and returns to `/setup` for the next cycle.

---

## Deployment: Vercel + Turso (both free)

1. Push this repo to GitHub
2. Import at [vercel.com/new](https://vercel.com/new)
3. Add every variable from the table above in Vercel → Project → Settings → Environment Variables
4. Add `https://<your-vercel-domain>/api/auth/google/callback` to the Google OAuth client's redirect URIs
5. Deploy

The DB schema is created automatically on first request — no migrations needed.

---

## Running Multiple Independent Instances

Each instance needs its own Vercel project and its own Turso database. Both are free.

For each additional instance:

1. **Create a new Turso database** in the Turso dashboard (different name each time). Copy its URL and auth token.
2. **Import the same GitHub repo** as a new Vercel project (Vercel → New Project → select the repo again).
3. **Set the new env vars** for that Vercel project (`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from step 1).
4. **Deploy.** Each project gets its own URL and a completely independent database.

Pushing code changes to the repo redeploys all projects automatically.

---

## Resetting a Database

Run these in the Turso shell (dashboard → your database → Shell tab):

```sql
DROP TABLE IF EXISTS scores;
DROP TABLE IF EXISTS assignments;
DROP TABLE IF EXISTS graders;
DROP TABLE IF EXISTS applications;
DROP TABLE IF EXISTS config;
```

Then visit `/setup` to start fresh.

---

## Recovering Admin Password

In the Turso shell:

```sql
-- View current password
SELECT admin_token FROM config WHERE id = 1;

-- Or set a new one
UPDATE config SET admin_token = 'newpassword' WHERE id = 1;
```
