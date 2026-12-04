# Deployment Guide — Hostinger (Shared/Business) + Render.com

Architecture after deployment:

```
Phone APK / Browser
        │
        ▼
┌─────────────────────────────┐
│  Hostinger shared hosting   │
│  ┌───────────────────────┐  │
│  │ public_html/          │  │  ← Expo web build (static SPA)
│  │   index.html + assets │  │
│  └───────────────────────┘  │
│  ┌───────────────────────┐  │
│  │ laravel-api/          │  │  ← Laravel backend (subdomain docroot = /public)
│  │   api.yourdomain.com  │  │
│  └───────────────────────┘  │
│  MySQL database             │
│  Cron → queue:work          │
└──────────┬──────────────────┘
           │ HTTPS
           ▼
┌─────────────────────────────┐
│  Render.com (free tier)     │
│  eprms-omr (Docker)         │  ← OMR/OCR Python service
└─────────────────────────────┘
```

Shared hosting cannot run Python daemons or long-running workers — that is
why OMR lives on Render and the Laravel queue runs via cron.

---

## Step 0 — Prerequisites

| Requirement | Where |
|---|---|
| Hostinger Business/Premium plan (SSH + cron) | hPanel |
| GitHub repo with this project pushed | github.com |
| Render.com account (free) | render.com |
| Domain (free domain comes with annual plans, or use Hostinger temp domain) | hPanel |

Pick a URL scheme early — everything below assumes:

- Web app: `https://yourdomain.com`
- API: `https://api.yourdomain.com`  (subdomain; hPanel can point its document
  root to `laravel-api/public`)

If you only have one domain and no subdomain, deploy the API to a subdirectory
instead — see "Alternative" at the bottom.

---

## Step 1 — Deploy the OMR service to Render

1. Push this repo to GitHub (the root `render.yaml` is already configured).
2. In Render dashboard: **New → Blueprint** → select the repo → Apply.
   - It creates a Docker web service named `eprms-omr` using
     `omr-service/Dockerfile`, health-checked on `/health`.
   - `OMR_SERVICE_TOKEN` is auto-generated (Render env var).
3. Wait for the first deploy (~3–5 min), then verify:
   `https://eprms-omr.onrender.com/health` → `{"status":"ok",...}`
4. Copy these two values — needed for the Laravel `.env`:
   - Service URL: `https://<name>.onrender.com`
   - `OMR_SERVICE_TOKEN`: Render → service → Environment tab

**Free-tier caveat:** Render free services sleep after ~15 min idle and take
~30–60 s to wake. The first scan after idle will be slow; `OMR_SERVICE_TIMEOUT=120`
in the Laravel `.env` accounts for this. Upgrade to a paid plan later if needed.

---

## Step 2 — Create the MySQL database on Hostinger

1. hPanel → **Databases → MySQL Databases** → create:
   - Database: `u123456789_examdb`
   - User: `u123456789_eprms` + strong password
2. Export the local database:
   ```powershell
   .\deploy\export-database.ps1
   ```
   → produces `deploy/exam_printing_db.sql`
3. hPanel → **phpMyAdmin** → select the new DB → **Import** → choose the `.sql`.

---

## Step 3 — Deploy the Laravel API

1. Package it:
   ```powershell
   .\deploy\build-api.ps1
   ```
   → produces `deploy/upload/laravel-api.zip`
2. Upload the zip via **hPanel → File Manager** into `/home/uXXXXXXX/`
   (NOT inside `public_html`), then **Extract**. You should get
   `/home/uXXXXXXX/laravel-api/` with `app/`, `public/`, `artisan`, etc.
3. Create the subdomain: hPanel → **Domains → Subdomains** → `api.yourdomain.com`
   - Set its **document root / folder** to `laravel-api/public`.
   - If hPanel doesn't allow a custom docroot for subdomains, see "Alternative".
4. Create `.env` in `laravel-api/` — copy `deploy/laravel.env.production`,
   fill in all `<...>` placeholders:
   - `APP_KEY` — copy your local one, or generate via SSH: `php artisan key:generate`
   - `DB_*` — from Step 2
   - `APP_URL`, `CORS_ALLOWED_ORIGINS`, `OMR_SERVICE_URL`, `OMR_SERVICE_TOKEN`
   - `JWT_SECRET` — generate 64+ random chars
5. Over SSH (hPanel → Advanced → SSH Access; Business plan includes SSH):
   ```bash
   cd ~/laravel-api
   php artisan config:cache
   php artisan route:cache
   php artisan migrate --force        # only if you skipped the SQL import
   chmod -R 775 storage bootstrap/cache
   ```
6. Enable free SSL: hPanel → **Security → SSL** → install Let's Encrypt on both
   the main domain and `api.` subdomain.
7. Verify: `https://api.yourdomain.com/api/v1/health` (or any known endpoint).

---

## Step 4 — Set up the queue worker via cron

Shared hosting has no daemon support, so the `database` queue is drained by a
cron job every minute (Hostinger's minimum interval):

hPanel → **Advanced → Cron Jobs**:

```bash
* * * * * cd /home/uXXXXXXX/laravel-api && /usr/bin/php artisan queue:work --stop-when-empty --tries=3 --max-time=55 >> /home/uXXXXXXX/queue.log 2>&1
```

This processes `ProcessStudentPaper` jobs (scan uploads) within ~1 minute of
upload. Each run exits when the queue is empty, so it never overlaps badly.

---

## Step 5 — Build and deploy the web app

1. Build:
   ```powershell
   .\deploy\build-web.ps1 -ApiUrl "https://api.yourdomain.com/api/v1"
   ```
   This bakes `EXPO_PUBLIC_API_URL` into the bundle (required — port `8002`
   is not reachable through shared hosting's proxy, so the app must call the
   API's public hostname), exports static files to `expo-app/dist/`, and stages
   them in `deploy/upload/public_html/` with the SPA `.htaccess`.
2. Upload **the contents** of `deploy/upload/public_html/` into Hostinger's
   `public_html/` (File Manager or FTP). The `.htaccess` must be included —
   it routes every URL back to `index.html` so Expo Router deep links work.
3. Visit `https://yourdomain.com` — the login screen should load, and login
   should succeed against the deployed API.

---

## Step 6 — Rebuild the Android APK

The APK must point at the deployed API, not the LAN IP:

1. Edit `expo-app/eas.json` — set `EXPO_PUBLIC_API_URL` in `preview` (and
   `production`) env to `https://api.yourdomain.com/api/v1`.
2. Build:
   ```powershell
   cd expo-app
   npx eas-cli build --platform android --profile preview
   ```
3. Distribute the resulting APK link. Phones no longer need to be on the
   office Wi-Fi — any internet connection works.

---

## Post-deploy checklist

- [ ] `https://yourdomain.com` loads the login page
- [ ] Login works (Admin / admin@minsu.edu.ph)
- [ ] `https://eprms-omr.onrender.com/health` returns ok
- [ ] Upload scanned paper → recognition completes within ~2 min
      (first one may be slow — Render cold start + 1-min cron tick)
- [ ] Printing request submit → queue → start works
- [ ] `queue.log` on the server shows `queue:work` runs every minute
- [ ] `APP_DEBUG=false` and `APP_ENV=production` in server `.env`

## Alternative: API in a subdirectory (no subdomain)

If hPanel can't point a subdomain at `laravel-api/public`:

1. Put `laravel-api/` outside `public_html` as usual.
2. Move `laravel-api/public/*` into `public_html/api/` and edit
   `public_html/api/index.php`:
   ```php
   require __DIR__.'/../../laravel-api/vendor/autoload.php';
   $app = require_once __DIR__.'/../../laravel-api/bootstrap/app.php';
   ```
   (adjust depth to your layout)
3. API URL becomes `https://yourdomain.com/api` — note the app already prefixes
   routes with `/api/v1`, so the final base is `https://yourdomain.com/api/api/v1`.
   To avoid the double `api`, rename the folder to e.g. `public_html/backend/`.
4. Use that base URL for `EXPO_PUBLIC_API_URL` and `CORS_ALLOWED_ORIGINS`.

## Rollback / re-deploy

- Web app: rebuild + re-upload `public_html` contents.
- API: re-zip + re-upload, then `php artisan config:cache` on the server.
- DB changes: `php artisan migrate --force` via SSH (never `--fresh` in prod).
