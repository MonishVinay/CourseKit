# Coursekit — Public Production Launch Guide

This guide walks through deploying **Coursekit** publicly on free-tier infrastructure for ~200 BITS Pilani Hyderabad students (up to ~50 concurrent registration users) at **$0/month**.

> **Important:** Do **not** deploy with `ENABLE_DEV_AUTH=true` or run `npm run seed` in production. Both are strictly for local testing.

---

## Architecture Overview

Coursekit deploys cleanly as a **single full-stack Node/Docker service** backed by **managed PostgreSQL**:

- **Managed PostgreSQL:** [Neon](https://neon.tech) or [Supabase](https://supabase.com) (free tier provides 0.5 GB storage, plenty for 200+ users and catalogues).
- **App Hosting:** [Render](https://render.com), [Koyeb](https://koyeb.com), or [Fly.io](https://fly.io) using the included [Dockerfile](Dockerfile).
  - Serving both the Fastify API and the built React frontend (`apps/web/dist`) from one origin avoids CORS complexity, keeps `HttpOnly; SameSite=Lax; Secure` session cookies working cleanly, and passes CSRF origin checks automatically.

---

## Step 1: Provision a Free PostgreSQL Database

1. Create a free PostgreSQL project on **Neon** or **Supabase**.
2. Copy the pooled/direct PostgreSQL connection string (with SSL enabled), e.g.:
   ```text
   postgres://USER:PASSWORD@HOST/coursekit?sslmode=require
   ```
3. Keep this handy as `DATABASE_URL`.

*(Why not PGlite in production? PGlite stores data on local container disk, which is ephemeral on free container hosts like Render/Koyeb. Managed PostgreSQL persists student profiles, drafts, follows, and registrations safely across redeploys and restarts.)*

---

## Step 2: Configure Google OAuth Credentials

Coursekit uses Google OAuth 2.0 (Authorization Code + PKCE) and restricts sign-in to verified student accounts matching `f<YYYY><4-digits>@hyderabad.bits-pilani.ac.in`.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project.
2. Go to **APIs & Services → OAuth consent screen**:
   - Choose **External** (unless you have admin rights in the BITS Google Workspace org to publish as **Internal**).
   - Set **App name** (`Coursekit`), support email, and developer contact.
   - Add scopes: `openid`, `email`, `profile`.
   - Under **Audience / Publishing status**, click **Publish App** so any `@hyderabad.bits-pilani.ac.in` student can sign in without being manually added as a test user. *(Basic `openid email profile` scopes do not require sensitive-scope verification.)*
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - **Application type:** Web application
   - **Authorized JavaScript origins:**
     `https://YOUR-DOMAIN` *(e.g. `https://coursekit-bphc.onrender.com`)*
   - **Authorized redirect URIs:**
     `https://YOUR-DOMAIN/api/auth/google/callback`
4. Copy the generated **Client ID** and **Client Secret**.

---

## Step 3: Generate Required Secrets

Generate two strong random secrets (32+ characters for `SESSION_SECRET`):

```bash
# Node one-liner (works on Windows/macOS/Linux)
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ADMIN_IMPORT_KEY=' + require('crypto').randomBytes(24).toString('hex'))"
```

---

## Step 4: Deploy the Container (Render / Koyeb / Fly.io)

1. Push this repository to a **private or public GitHub repository** (ensure `.env` and `data/local/` remain gitignored; verify `.gitignore` before pushing).
2. Create a new **Web Service** connected to your repo using **Docker** runtime (pointing at `Dockerfile`).
3. Configure these **Environment Variables** in your host dashboard:

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enforces security checks and `Secure` cookies |
| `PORT` | `4000` | Matches `EXPOSE 4000` in `Dockerfile` (or host default) |
| `HOST` | `0.0.0.0` | Required for container networking |
| `APP_ORIGIN` | `https://YOUR-DOMAIN` | Exact HTTPS origin of your deployed app |
| `API_PUBLIC_URL` | `https://YOUR-DOMAIN` | Same origin when served via `Dockerfile` |
| `DATABASE_URL` | `postgres://...?sslmode=require` | Neon / Supabase connection string |
| `SESSION_SECRET` | `<64-hex-char secret>` | Must be at least 32 characters |
| `COOKIE_SECURE` | `true` | Automatically enforced when `NODE_ENV=production` |
| `GOOGLE_CLIENT_ID` | `<your client id>` | From Step 2 |
| `GOOGLE_CLIENT_SECRET` | `<your client secret>` | From Step 2 |
| `GOOGLE_CALLBACK_URL` | `https://YOUR-DOMAIN/api/auth/google/callback` | Must match Google Console redirect URI exactly |
| `ENABLE_DEV_AUTH` | `false` | **Never** `true` in production (server refuses to boot if `true`) |
| `ADMIN_IMPORT_KEY` | `<random secret>` | Protects `POST /api/admin/import-catalogue` |
| `RATE_LIMIT_MAX` | `300` | Requests per minute per IP |

4. Deploy the service. On boot, `apps/api/dist/index.js` automatically runs SQL migrations (`001_init.sql` through `005_default_visibility_followers.sql`).
5. Confirm `https://YOUR-DOMAIN/api/health` returns:
   ```json
   {"status":"ok","env":"production"}
   ```
   and `https://YOUR-DOMAIN/api/auth/config` returns `"googleEnabled": true` and `"devAuthEnabled": false`.

> **Free-tier cold-start tip:** Render/Koyeb free containers spin down after ~15 minutes of inactivity. If desired during registration week, use a free uptime monitor (e.g., UptimeRobot) to ping `https://YOUR-DOMAIN/api/health` every 10–14 minutes.

---

## Step 5: Seed Curriculum & Import the Semester Catalogue

After the database tables are migrated, load the branch definitions (`data/seed/branches.json`), mandatory CDC data (`data/seed/CDCs.json` for `2-2`/`3-2`/`4-2` and other semesters, plus `data/seed/NewCDCs.json` automatically applied for `1-2`), and the Semester 2 course catalogue (`data/seed/2026-27-semester-2.json`).

Re-running `npm run import:curriculum` only updates `programmes`, `curriculum_versions`, `programme_requirements`, and `programme_requirement_options` inside a single transaction—it **does not modify or delete existing student profiles, timetables, or registered sections**.

Run these from your local machine against the production `DATABASE_URL` (replace `<YOUR_POSTGRES_URL>`):

### Windows PowerShell
```powershell
$env:DATABASE_URL = "<YOUR_POSTGRES_URL>"
npm run migrate
npm run import:curriculum
npm run import:catalogue -- data/seed/2026-27-semester-2.json
Remove-Item Env:DATABASE_URL
```

### macOS / Linux
```bash
DATABASE_URL="<YOUR_POSTGRES_URL>" npm run migrate
DATABASE_URL="<YOUR_POSTGRES_URL>" npm run import:curriculum
DATABASE_URL="<YOUR_POSTGRES_URL>" npm run import:catalogue -- data/seed/2026-27-semester-2.json
```

Expected output:
- `Curriculum imported: 56 programmes, 1780 requirement entries (with NewCDCs.json for 1-2).`
- `Catalogue imported: semester=2026-27-S2 (id=1), courses=405, sections=1021`

*(Do **not** run `npm run seed` against production.)*

---

## Step 6: Optional Custom Domain

1. Add your custom domain (e.g. `coursekit.yourdomain.com`) in Render/Koyeb/Cloudflare DNS and wait for TLS certificate provisioning.
2. Update these three env vars on your host and redeploy:
   - `APP_ORIGIN=https://coursekit.yourdomain.com`
   - `API_PUBLIC_URL=https://coursekit.yourdomain.com`
   - `GOOGLE_CALLBACK_URL=https://coursekit.yourdomain.com/api/auth/google/callback`
3. Update **Authorized JavaScript origins** and **Authorized redirect URIs** in Google Cloud Console to match.

---

## Step 7: Post-Launch Verification Checklist

1. Visit `https://YOUR-DOMAIN` — confirm **only** "Continue with BITS Google Account" appears (no dev quick-login buttons).
2. Sign in with a real `@hyderabad.bits-pilani.ac.in` student account (`f<YYYY><NNNN>@hyderabad.bits-pilani.ac.in`):
   - Verify onboarding prompts for single/dual/awaiting-dual branch & semester.
   - Verify a non-BITS Gmail account is rejected.
3. Open **Catalogue & CDCs** — verify `405` courses for `2026–27 Semester 2` load cleanly.
4. Open **Timetable Builder** — add a course, reload the page, and confirm persistence in PostgreSQL.
5. Check `POST /api/auth/dev/login` returns `404` in production.

---

## Ongoing Operations: Importing Future Semesters & Backups

### Uploading a New Semester Catalogue (No Code Changes Required)
Upload a future semester `.json` or `.zip` directly over HTTPS using your `ADMIN_IMPORT_KEY`:

```bash
curl -X POST https://YOUR-DOMAIN/api/admin/import-catalogue \
  -H "x-admin-import-key: YOUR_ADMIN_IMPORT_KEY" \
  -F "file=@path/to/next-semester.json"
```

### Database Backup & Restore
Run before major catalogue updates or periodically:

```bash
# Backup
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "coursekit-backup-$(date +%F).dump"

# Restore
pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-acl --clean --if-exists coursekit-backup-2026-12-24.dump
```
