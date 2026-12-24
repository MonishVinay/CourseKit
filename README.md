# Coursekit

A privacy-first social timetable planning platform built exclusively for **BITS Pilani Hyderabad Campus** students.

---

## Architecture Overview

- **`packages/shared`**: TypeScript domain engine shared by backend and frontend:
  - Campus email validator & username/batch parser (`fYYYYNNNN@hyderabad.bits-pilani.ac.in` → e.g. `5-0047`, batch `2025`)
  - Mid-semester & comprehensive exam parser (normalizes date windows, `FN`/`AN` slots, and PDF typos)
  - Class timing + exam clash analyzer & incomplete exam warning detector
  - Minimal-disruption alternative section solver for registration adjustments (strictly preserves confirmed registrations)
- **`apps/api`**: Fastify + TypeScript REST API + PostgreSQL (`pg` for production/Neon/Supabase/Docker, `@electric-sql/pglite` for zero-setup local dev & CI tests):
  - Google OAuth 2.0 (PKCE + `state` CSRF protection) restricted to verified `@hyderabad.bits-pilani.ac.in` student emails
  - Opaque `HttpOnly`, `SameSite=Lax` cookie sessions stored SHA-256 hashed in PostgreSQL
  - Optimistic concurrency (`version` + `FOR UPDATE` transactions) on timetable mutations
  - In-memory ETag-cached active semester catalogue (`304 Not Modified`) to minimize free-tier DB reads
  - Backend-enforced privacy controls (`mutuals` default, `followers`, `nobody`; `shareDrafts` toggle)
- **`apps/web`**: React 19 + Vite + Tailwind CSS v4 SPA featuring:
  - Landing / Login (with development-only test login drawer)
  - First-time academic onboarding (single degree, dual degree, awaiting 2nd-degree allocation)
  - Student dashboard, Course Catalogue & CDC explorer (branch-only & branch+batch+semester modes)
  - Interactive weekly timetable grid (Mon–Sat) + responsive mobile day-by-day agenda view
  - Draft manager (create, rename, duplicate, delete, set main)
  - Manual registration workspace (Start Registration copy, per-section registered tracking, alternative suggestions)
  - Social student search, follow/unfollow, mutual vs one-way badges, and shared timetable comparison
  - Profile & privacy settings

---

## Local Development Setup

### Prerequisites
- Node.js `>= 22` (tested on Node `24.16.0`)
- npm `>= 10`

### 1. Configure environment variables
```bash
cp .env.example .env
```
By default, `.env.example` uses `DATABASE_URL=pglite://./data/local/coursekit.pgdata` (in-process WebAssembly PostgreSQL), so no external database daemon is required. If you prefer Docker PostgreSQL:
```bash
docker compose up -d
# Then set DATABASE_URL=postgres://coursekit:coursekit_dev_password@localhost:5432/coursekit in .env
```

### 2. Install dependencies, migrate, import datasets, and seed dev accounts
```bash
npm install
npm run setup:local
```
This runs:
1. `npm run migrate` — applies SQL migrations in `apps/api/migrations/`
2. `npm run import:curriculum` — imports `data/seed/branches.json` and `data/seed/CDCs.json`
3. `npm run import:catalogue -- data/seed/2026-27-semester-2.json` — imports the active semester catalogue
4. `npm run seed` — populates development-only test student accounts, follows, and sample timetables

### 3. Run the development servers
```bash
npm run dev
```
- Web UI: `http://localhost:5173`
- API Server: `http://localhost:4000`

### Development Test Accounts
*(Available only when `NODE_ENV !== 'production'` and `ENABLE_DEV_AUTH=true`)*

| Username | Email | Profile |
|---|---|---|
| `5-9047` | `f20259047@hyderabad.bits-pilani.ac.in` | Single degree `A7` (CS), Sem `2-2` |
| `4-9101` | `f20249101@hyderabad.bits-pilani.ac.in` | Dual degree `B3A7` (Econ + CS), Sem `3-2` (mutual with `5-9047`) |
| `4-9205` | `f20249205@hyderabad.bits-pilani.ac.in` | Single degree `AA` (ECE), Sem `3-2` (`followers` visibility) |
| `3-9318` | `f20239318@hyderabad.bits-pilani.ac.in` | Single degree `A3` (EEE), Sem `4-2` (`nobody` visibility) |
| `5-9112` | `f20259112@hyderabad.bits-pilani.ac.in` | Awaiting 2nd-degree (`B5`), Sem `1-2` |
| `4-9412` | `f20249412@hyderabad.bits-pilani.ac.in` | Onboarding pending (for testing onboarding flow) |

---

## Database Migrations & Repeatable Catalogue Imports

### Run migrations
```bash
npm run migrate
```

### Import a new semester catalogue (CLI)
Supports both `.json` and `.zip` archives matching `schemaVersion: 1`:
```bash
npm run import:catalogue -- path/to/2026-27-semester-2.zip
```

### Import via HTTP (Admin Key protected)
Set `ADMIN_IMPORT_KEY` in `.env`, then POST a `.json` or `.zip` file:
```bash
curl -X POST http://localhost:4000/api/admin/import-catalogue \
  -H "x-admin-import-key: $ADMIN_IMPORT_KEY" \
  -F "file=@data/seed/2026-27-semester-2.json"
```

---

## Testing

```bash
# Unit + Integration + 200-student / 50-concurrent-user load tests
npm test

# End-to-end Playwright browser tests
npm run test:e2e
```

---

## Free-Tier Deployment Recommendation

For ~200 students and up to 50 concurrent registration users at **$0/month**:

1. **Database — Neon (Free Tier)** or **Supabase (Free Tier)**:
   - Managed PostgreSQL (`0.5 GB` storage, more than 20× what 200 users + catalogues require).
   - Set `DATABASE_URL=postgres://...?sslmode=require`.
2. **Full-Stack Container — Render Web Service (Free Tier)** or **Koyeb (Free Nano)** or **Fly.io**:
   - Build with the included `Dockerfile` (serves both the Fastify API and the static Vite SPA from a single origin, keeping `HttpOnly; SameSite=Lax; Secure` cookies simple and eliminating CORS preflights).
   - Set `NODE_ENV=production`, `ENABLE_DEV_AUTH=false`, a strong 32+ char `SESSION_SECRET`, `COOKIE_SECURE=true`, `APP_ORIGIN=https://your-app.onrender.com`, and Google OAuth credentials (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`).
   - Remember to configure Google Cloud Console OAuth Authorized Redirect URI to `https://your-domain/api/auth/google/callback` and restrict Workspace/user verification appropriately.

---

## Backup & Recovery

### Logical Database Backup (`pg_dump`)
```bash
# Backup (run periodically or before importing a new semester)
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "coursekit-backup-$(date +%F).dump"

# Restore into a fresh PostgreSQL database
pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-acl --clean --if-exists coursekit-backup-2026-08-01.dump
```

### Local PGlite Backup
Stop the server and copy `./data/local/coursekit.pgdata` to a safe backup directory. Restore by replacing the folder while the server is stopped.
