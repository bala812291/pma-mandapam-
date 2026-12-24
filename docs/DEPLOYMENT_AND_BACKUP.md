# Deployment, Admin Setup, and Backup & Restore Guide

## 1. Supabase Setup
1. Create a new Supabase project in the **ap-south-1 (Mumbai)** region (closest to Tamil Nadu / `Asia/Kolkata`).
2. Obtain from **Project Settings -> API** and **Database**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (keep strictly server-side; never prefix with `VITE_`)
   - `DATABASE_URL` (Transaction Pooler or Direct Postgres connection string)
3. Run the SQL migrations in order (`supabase/migrations/001_schema.sql`, `002_rls.sql`, `003_seed.sql`) via Supabase SQL Editor or:
   ```bash
   npm run db:migrate
   ```
4. Create the initial Super Admin account:
   ```bash
   INITIAL_ADMIN_EMAIL="admin@yourtemple.org" INITIAL_ADMIN_PASSWORD="StrongPassword#2026" npm run db:seed
   ```
5. Verify the private Storage bucket `temple-bills` exists in Supabase Storage (created by `002_rls.sql`).

## 2. Deploying to Vercel
This project is configured via `vercel.json` to deploy:
- **Static Frontend + PWA**: Built with `npm run build` into `dist/`.
- **Serverless Express Backend**: `api/index.ts` running on Vercel Functions (Node.js Fluid Compute).

### Steps
1. Push this repository to GitHub/GitLab/Bitbucket (or deploy directly using Vercel CLI `vercel --prod`).
2. In Vercel Project Settings -> **Environment Variables**, configure:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `DATABASE_URL`
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `APP_TIMEZONE=Asia/Kolkata`
   - `SESSION_EXPIRY_SECONDS=28800`
3. Deploy! Vercel automatically builds `dist/` and routes `/api/*` to `/api/index.ts`.

## 3. Backup & Restore Procedures

### Application-Level Full JSON Snapshot
- Super Admins can export a complete JSON snapshot of all operational and ledger tables from **Settings -> Export Full JSON Backup** (`/api/admin/backup/export`).

### PostgreSQL Native Backup (`pg_dump`)
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f pma_temple_backup_$(date +%F).dump
```

### Restore Procedure (`pg_restore`)
```bash
pg_restore --dbname="$DATABASE_URL" --clean --if-exists --no-owner --no-acl pma_temple_backup_YYYY-MM-DD.dump
```

### Point-in-Time Recovery (PITR)
Enable Supabase Daily Backups / PITR in the Supabase Dashboard for automated production recovery.
