# Office deployment — single Windows server + UNC job folders

Deploy Precast Ops on **one Windows machine** for the whole office: Next.js, PostgreSQL 18, and access to your existing job-folder UNC share. Staff use a **Precast Ops desktop app** (thin Electron client) on each PC — not a browser bookmark.

**Before you start:** fill out [deployment-server-info.md](deployment-server-info.md).

For day-to-day dev commands see [COMMANDS.md](../COMMANDS.md).

---

## Architecture

```mermaid
flowchart LR
  subgraph clients [Staff PCs]
    E1[Electron app]
    E2[Electron app]
  end
  subgraph server [Windows App Server]
    Next[Next.js port 3000]
    PG[(PostgreSQL 18)]
    Chrome[Brave or Chrome]
  end
  subgraph storage [File share]
    UNC["\\\\SERVER\\Jobs"]
  end
  E1 -->|"http://precast-srv:3000"| Next
  E2 --> Next
  Next --> PG
  Next --> UNC
  Next --> Chrome
```

### Important behavior

- **Desktop UI** — staff use the **Precast Ops** Electron app on their PCs; it loads the server over HTTP on your LAN.
- **Job files** — stored on your UNC share; paths configured in Settings → Files & Folders.
- **PDF generation** — headless Brave/Chrome on the **server** ([`lib/quote-pdf.ts`](../lib/quote-pdf.ts)).
- **“Open in Explorer”** — opens a window on the **server**, not the user’s desk ([`lib/windows-explorer.ts`](../lib/windows-explorer.ts)). Staff should use the in-app Files browser or map the same UNC drive locally.
- **Authentication** — username-only on LAN today; do not expose to the public internet without password login ([`AGENTS.md`](../AGENTS.md)).
- **Electron-only rollout** — distribute the desktop installer; do not give staff browser shortcuts. LAN firewall restricts who can reach port 3000.

---

## Quick start (scripted)

Run PowerShell **as Administrator** on the server from the repo root after cloning to `C:\Apps\precastapp`:

```powershell
# 1. Check prerequisites (Node, PostgreSQL, Git, browser)
.\scripts\deploy\install-prerequisites.ps1

# 2. Verify service account can write to UNC paths
.\scripts\deploy\verify-unc-access.ps1 -JobsRoot "\\FILESERVER\PrecastJobs" -StockSubmittalsRoot "\\FILESERVER\StockSubmittals"

# 3. Copy .env.example to .env, edit DATABASE_URL, then deploy
Copy-Item .env.example .env
# ... edit .env ...
.\scripts\deploy\deploy-app.ps1

# 4. Smoke test (manual)
.\scripts\deploy\start-production.ps1

# 5. Install Windows service + firewall (after smoke test passes)
.\scripts\deploy\configure-firewall.ps1 -Subnet "192.168.1.0/24"
.\scripts\deploy\install-windows-service.ps1 -ServiceAccount "DOMAIN\svc-precastapp"

# 6. Build Electron installer (on dev machine or server — not each desk PC)
.\scripts\deploy\build-electron-client.ps1 -ServerUrl "http://precast-srv:3000"
```

Then complete **Phase 4** (app settings) in the desktop app and **Phase 7** (office rollout) below.

---

## Phase 1 — Prepare the Windows server

### Install prerequisites

| Software | Notes |
|----------|-------|
| Node.js 22 LTS or 24 LTS | [nodejs.org](https://nodejs.org). The Scan In reader, which opens the scanned ticket PDFs, needs 22.13 or newer |
| Git for Windows | Clone/pull updates |
| PostgreSQL 18 | Service `postgresql-x64-18`; see [COMMANDS.md](../COMMANDS.md) |
| Brave or Google Chrome | Quote/drill-sheet PDFs |

Or run:

```powershell
.\scripts\deploy\install-prerequisites.ps1
```

### Service account

Create a dedicated account (e.g. `svc-precastapp`):

1. Grant **Log on as a service** (Local Security Policy → User Rights Assignment).
2. Grant **read/write** on the jobs UNC and stock submittals UNC (share + NTFS).
3. Verify:

```powershell
.\scripts\deploy\verify-unc-access.ps1 `
  -JobsRoot "\\FILESERVER\PrecastJobs" `
  -StockSubmittalsRoot "\\FILESERVER\StockSubmittals"
```

Run as the service account, or pass `-Credential` to the script.

### Firewall

Allow inbound TCP **3000** from your office subnet only:

```powershell
.\scripts\deploy\configure-firewall.ps1 -Subnet "192.168.1.0/24"
```

---

## Phase 2 — PostgreSQL

```powershell
Get-Service postgresql-x64-18

# Create database (once)
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h localhost -U postgres -d postgres -c "CREATE DATABASE precastapp;"
```

Optional: create a dedicated `precastapp` DB user instead of using `postgres`.

---

## Phase 3 — Deploy the application

1. Clone to a fixed path:

```powershell
git clone <your-repo-url> C:\Apps\precastapp
cd C:\Apps\precastapp
```

2. Create `.env` from [`.env.example`](../.env.example):

```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/precastapp"
NODE_ENV=production
# LAN HTTP — do not set SESSION_COOKIE_SECURE=true unless you add HTTPS
SESSION_COOKIE_SECURE=false
SETTINGS_RESET_PASSWORD=your-long-random-secret

# Optional — Send Quote via Office 365 SMTP
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_USER=quotes@yourcompany.com
SMTP_PASSWORD=your-app-password
SMTP_FROM=quotes@yourcompany.com
```

The mailbox used for `SMTP_USER` must have **SMTP AUTH** enabled in Microsoft 365. If MFA is on, create an **app password** and use that for `SMTP_PASSWORD`. `SMTP_FROM` must be the authenticated mailbox (or one it has Send As rights to).

3. Build and migrate:

```powershell
.\scripts\deploy\deploy-app.ps1
```

Or manually:

```powershell
npm ci
npx prisma migrate deploy
npx prisma generate
npm run build
```

4. **Seed or restore data**

Fresh office start:

```powershell
npm run db:seed
```

Copy from dev machine (on dev):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -h localhost -U postgres -d precastapp -Fc -f precastapp.dump
```

On server (after `migrate deploy`):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -h localhost -U postgres -d precastapp --clean --if-exists precastapp.dump
```

5. Smoke test:

```powershell
.\scripts\deploy\start-production.ps1
```

From another PC: open `http://SERVERNAME:3000` in a browser **once** to confirm the server is reachable (admin smoke test only — staff use the Electron app).

---

## Phase 4 — Configure paths and company settings

In the Precast Ops desktop app or a one-time browser session (admin user):

1. **Settings → Files & Folders**
   - Jobs root: your UNC (e.g. `\\FILESERVER\PrecastJobs`)
   - Stock submittals root
   - Quote PDF fallback directory (local on server if needed)
   - Click **Test write access** for each path

2. **Settings → Company / System** — logo, tax rate, estimators, drivers, etc.

3. **Settings → Users & Access** — add all staff with roles/permissions.

4. Optional — sync existing job folders into the file index:

```powershell
npm run db:sync-files
```

---

## Phase 5 — Windows service (24/7)

Uses [NSSM](https://nssm.cc/) to run `scripts/deploy/start-production.ps1` as a service.

1. Download NSSM or `winget install NSSM` if available.
2. Install the service:

```powershell
.\scripts\deploy\install-windows-service.ps1 `
  -AppRoot "C:\Apps\precastapp" `
  -ServiceAccount "DOMAIN\svc-precastapp" `
  -Port 3000
```

3. Service name: `PrecastApp` — set to **Automatic** start.

### Updates

One command (stops the service, pulls, runs the full deploy build, restarts,
health-checks, and restores the previous build if the new one fails):

```powershell
cd C:\Apps\precastapp
npm run deploy:update
```

After the update that first brings Scan In, and after any Node.js update on
the server, prove the scan reader there:

```powershell
npm run check:scan-reader
```

It reads a sample ticket page, draws a preview and files a test copy in a
scratch folder under the temp folder, then prints `[OK]` or `[FAIL]` lines.
It does not open the database or touch the app's `storage` folder. To read
a real scan as well, name the PDF: `npm run check:scan-reader -- "C:\Scans\today.pdf"`.

Equivalent manual steps, if you ever need them individually:

```powershell
Stop-Service PrecastApp
cd C:\Apps\precastapp
git pull
npm ci
npx prisma migrate deploy
npx prisma generate
npm run build
Start-Service PrecastApp
```

Or:

```powershell
.\scripts\deploy\deploy-app.ps1 -SkipSeed
Restart-Service PrecastApp
```

---

## Phase 6 — Electron client (staff PCs)

The Electron app is a thin shell ([`electron/main.mjs`](../electron/main.mjs)) that loads your server URL. It does **not** bundle Next.js, PostgreSQL, or Puppeteer.

### Build the installer

On a machine with Node.js (your dev PC or the app server):

```powershell
cd C:\Apps\precastapp
.\scripts\deploy\build-electron-client.ps1 -ServerUrl "http://precast-srv:3000"
```

Output: `dist/electron/Precast Ops Setup x.x.x.exe`

The server URL is baked into `electron/config.default.json` at build time. Staff can override it later via:

`%APPDATA%\Precast Ops\config.json`

```json
{ "serverUrl": "http://precast-srv:3000" }
```

### Install on each desk PC

1. Copy the installer from `dist/electron/` to a share, USB, or RMM deploy.
2. Run **Precast Ops Setup.exe** on each staff PC.
3. Silent install (optional): `Precast Ops Setup.exe /S`
4. Pin **Precast Ops** to the Start menu / taskbar.
5. Launch the app → sign in at `/login`.

### Local development with Electron

```powershell
# Terminal 1 — server
npm run dev

# Terminal 2 — desktop shell (defaults to http://localhost:3000)
npm run electron:dev
```

Override dev URL: `$env:PRECAST_SERVER_URL="http://localhost:3000"; npm run electron:dev`

### Client updates (auto-update from server)

Three machines are involved — keep them separate:

| Machine | Role | Repo path | IP / name (yours) |
|---------|------|-----------|-------------------|
| **Dev PC** | Write code, build installers, `git push` | `C:\Projects\precastapp` | Your desk PC |
| **Server** | Runs the app 24/7, hosts update files | `C:\Apps\precastapp` | `LIP-TITAN` / `192.168.1.20` |
| **Staff PCs** | Run Precast Ops desktop app only | *(no repo)* | Office workstations |

After the **first manual install** on each staff PC, desktop updates come from the **server** at `http://192.168.1.20:3000/updates/`. Clients check ~15 seconds after launch and every 4 hours.

---

#### A. Server app updates (quotes, jobs, UI — most changes)

**On the server only** — staff PCs need nothing:

```powershell
Stop-Service PrecastApp
cd C:\Apps\precastapp
git pull
.\scripts\deploy\deploy-app.ps1 -SkipInstall
Start-Service PrecastApp
```

Code reaches the server via **GitHub/GitLab**: you `git push` from the dev PC, then `git pull` on the server.

---

#### B. Desktop shell updates (Electron auto-update)

**Build on the dev PC.** **Host the files on the server.** Staff PCs update themselves.

**Step 1 — Dev PC:** commit/push your changes, then bump `version` in [`electron/package.json`](../electron/package.json) (e.g. `0.1.0` → `0.1.1`).

**Step 2 — Dev PC:** build and copy update files to the server over the network:

```powershell
cd C:\Projects\precastapp
git pull
.\scripts\deploy\publish-electron-update.ps1 `
  -ServerUrl "http://192.168.1.20:3000" `
  -CopyTo "\\LIP-TITAN\C$\Apps\precastapp\public\updates"
```

Use the server hostname or `\\192.168.1.20\C$\Apps\precastapp\public\updates` if the share path works better. You need write access to that folder (admin share or a file share you create).

**Step 3 — Server (once, first time only):** ensure the updates folder exists:

```powershell
New-Item -ItemType Directory -Path C:\Apps\precastapp\public\updates -Force
```

Also `git pull` on the server so `proxy.ts` allows `/updates` without login (if you haven’t already).

**Step 4 — Any PC:** verify the feed is live:

```powershell
Invoke-WebRequest "http://192.168.1.20:3000/updates/latest.yml"
```

**Step 5 — Staff PCs:** they see “Update ready — Restart now” on the next check. No manual reinstall.

**First install on each staff PC** is still manual (USB, share, or copy `dist\electron\Precast Ops Setup x.x.x.exe` from the dev PC after the build step).

---

#### C. Server URL change only

Edit `%APPDATA%\Precast Ops\config.json` on each staff PC, or publish a new desktop build from the dev PC with the new `-ServerUrl`.

See [`public/updates/README.md`](../public/updates/README.md).

---

## Phase 7 — Office rollout

See [office-rollout.md](office-rollout.md) for staff communication, desktop app install, and backup scheduling.

Summary:

1. Stable server URL baked into the Electron installer (e.g. `http://precast-srv:3000`).
2. Install **Precast Ops** desktop app on every staff PC — no browser bookmarks.
3. Explain **Explorer opens on server** — use in-app Files or mapped UNC drives.
4. Schedule backups (see [Backups](#backups) below).

---

## Backups

`scripts\backup-database.ps1` backs up everything the app can't rebuild:

- the database, as a `pg_dump` archive: `precastapp_<date>_<time>.dump`
- `storage\` (uploaded sheet PDFs, which are not in the database), as `precastapp-storage_<date>_<time>.zip`
- the signed delivery tickets filed on the Scan In tab (`storage\signed-tickets`, one
  scanned PDF per ticket), as a plain folder: `signed-tickets\<year>\<ticket>.pdf`.
  They are kept for good, so they are left out of the nightly zip (which would
  otherwise hold every signed ticket again each night). Each run copies only the
  new or changed files into the folder, and nothing in it is ever pruned.
- the approved drawings filed on Production → Approve Drawing
  (`storage\approved-drawings`, the signed drill sheets, one PDF per structure),
  the same way: `approved-drawings\<job>\<structure>.pdf`, only the new or
  changed files each run, never pruned. PDFs dropped on that screen and not
  approved yet (`storage\drawing-scans`) are not backed up.

All four go to `C:\Backups\precastapp`, which is on the same disk as the database. For
real protection send them off the server too: upload to Backblaze B2 (see
[Off-site copy to Backblaze B2](#off-site-copy-to-backblaze-b2)), copy to a NAS or
another PC's share, or both. Settings live in `.env` on the server:

```env
# BACKUP_DIR=C:\Backups\precastapp                     # default
# BACKUP_RETENTION_DAYS=30                               # local and share copies
# Cloud upload (optional, recommended):
BACKUP_B2_BUCKET=YOUR-BUCKET
BACKUP_B2_KEY_ID="YOUR_KEY_ID"
BACKUP_B2_KEY="YOUR_APPLICATION_KEY"
# BACKUP_B2_PREFIX=precastapp/                           # default folder in the bucket
# BACKUP_COPY_DIR=\\NAS\Backups\precastapp              # copy to a share (optional)
```

Each run appends an `OK`, `WARN` (local backup fine, share copy or cloud upload
failed) or `FAIL` line to `C:\Backups\precastapp\backup.log`.

### Off-site copy to Backblaze B2

The backup script uploads each night's `.dump` and `.zip`, and any new signed
tickets and approved drawings, straight to Backblaze's API with plain PowerShell
(`scripts\backup-b2.ps1`). There is nothing to install and nothing for antivirus
to block (Sophos removes `rclone.exe`, which an earlier version used). Each
upload is checked with a SHA-1 checksum. Old files in the bucket are removed by
the bucket's own lifecycle rule, and Object Lock keeps each upload undeletable
for 30 days, so even someone (or ransomware) with full control of the server
can't wipe the cloud copies.

1. **Create the bucket** (Backblaze web console → B2 → Buckets → Create a Bucket):
   - Name: anything unique, e.g. `liprecast-backups`; Files: **Private**
   - **Object Lock: Enable** (only possible at creation). Then set its default
     retention to **Governance, 30 days**.
   - Lifecycle Settings → custom rule: file name prefix **`precastapp/precastapp`**,
     **days till hide 90**, **days till delete 1**. This keeps about 90 days of
     nightly backups; storage cost for a few GB is cents a month. The prefix
     matches the nightly `.dump` and `.zip` only, so the signed tickets
     (`precastapp/signed-tickets/...`) and approved drawings
     (`precastapp/approved-drawings/...`) are kept for good. With a blank prefix
     each signed ticket would be hidden after 90 days and uploaded again by the
     next backup.
2. **Create an application key** (B2 → Application Keys → Add a New Application Key):
   access to **that bucket only**, type **Read and Write**. Copy the **keyID** and
   **applicationKey**; the key is shown only once.
3. **Add the bucket and key to `.env`** on the server, next to `DATABASE_URL` (which
   is already a secret kept only in that file):

   ```env
   BACKUP_B2_BUCKET=YOUR-BUCKET
   BACKUP_B2_KEY_ID="YOUR_KEY_ID"
   BACKUP_B2_KEY="YOUR_APPLICATION_KEY"
   ```

   Keep the quotes around the two key values. If `.env` still has
   `BACKUP_RCLONE_REMOTE` or `BACKUP_RCLONE_CONFIG` lines from the earlier rclone
   setup, delete them: they are no longer used, and the backup and the check keep
   reporting a problem while `BACKUP_RCLONE_REMOTE` is there without a bucket.
4. **Test**: `Start-ScheduledTask -TaskName "PrecastApp DB Backup"`, wait for it to
   finish, then `.\scripts\deploy\check-backup.ps1` should show `[OK]` lines for
   the cloud.

To restore from the cloud, download the files from the Backblaze web console
(B2 → Browse Files → your bucket → `precastapp/`, with the signed tickets in
`precastapp/signed-tickets/`) and follow [Restore](#restore).

### Install the scheduled task (once, elevated PowerShell on the server)

```powershell
cd C:\Apps\precastapp
.\scripts\deploy\install-backup-task.ps1 -At "02:00"
```

It asks for the password of the account it runs as (you, by default; pass
`-User DOMAIN\name` for another), so the task runs **whether or not anyone is
logged on**. Task Scheduler stores the password; re-run the script after that
account's password changes. The account needs write access to `BACKUP_COPY_DIR` (if
set).
`-User SYSTEM` needs no password but usually can't write to a network share.
Re-running replaces the existing **PrecastApp DB Backup** task.

Run it once right away to confirm:

```powershell
Start-ScheduledTask -TaskName "PrecastApp DB Backup"
```

### Check that backups are working

```powershell
cd C:\Apps\precastapp
.\scripts\deploy\check-backup.ps1
```

It shows whether the task is installed and runs while logged off, the last run
result, the newest `.dump` and storage `.zip` in each location and their age,
whether tonight's files reached the cloud bucket, and the last log lines.
Everything should read `[OK]`; it exits non-zero otherwise. Run it from an
administrator PowerShell: a window without administrator rights may not be able
to see the scheduled task, and then reports it as not found.

Run this check after every update and any time the server has been worked on.
`scripts\deploy\test-backup-script.ps1` is a separate self-check of the backup
scripts themselves; it works in a scratch folder against a stand-in for
Backblaze and touches no real data.

### The warning inside the app

The app watches the backup as well, so a backup that has stopped does not go
unnoticed between checks. Anyone who can manage users (the Admin role) sees a
strip under the page header, on every page, for as long as something is wrong:

| Strip | Shown when |
| --- | --- |
| Red: "No backup since ..." | the newest `.dump` in the backup folder is more than 26 hours old, so the nightly task is not running |
| Red: "The last backup failed ..." | the last run wrote a `FAIL` line to `backup.log` |
| Red: "No backup found." | the backup folder is missing or holds no `.dump` |
| Amber: "The last backup was not fully copied off the server ..." | the last run wrote a `WARN` line (share copy or cloud upload failed) |
| Amber: "The backup cannot be checked." | the account the app runs as may not read the backup folder |

Nothing is shown while the backup is healthy; **Settings** then shows a
**Backup** chip with the time of the last backup. Other users never see the
strip or the chip.

The app only reads the backup folder (`BACKUP_DIR`, or `C:\Backups\precastapp`)
and the `backup.log` in it, at most every 15 seconds. It does not look at the
scheduled task, the share or the cloud bucket themselves, so
`check-backup.ps1` stays the full check, and the strip says to run it. The app
reads `BACKUP_DIR` when it starts: restart the service after changing it. On a
PC used for development (`npm run dev`) the strip stays hidden unless the
backup folder exists there.

### Restore

Stop the app first, then:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -U postgres -h localhost `
    -d precastapp --clean --if-exists "C:\Backups\precastapp\<file>.dump"
Expand-Archive "C:\Backups\precastapp\precastapp-storage_<date>_<time>.zip" `
    -DestinationPath C:\Apps\precastapp\storage -Force
robocopy "C:\Backups\precastapp\signed-tickets" "C:\Apps\precastapp\storage\signed-tickets" /E
robocopy "C:\Backups\precastapp\approved-drawings" "C:\Apps\precastapp\storage\approved-drawings" /E
```

Restore the `.dump` and `.zip` with the same timestamp so sheet PDF sets match the
database rows that point to them. See [COMMANDS.md](../COMMANDS.md#database-backups)
for restoring into a scratch database to inspect first.

---

## Ongoing maintenance

| Task | Where | Action |
|------|-------|--------|
| Server app updates | **Server** | `npm run deploy:update` (stop → pull → build → start + rollback) |
| Push code to server | **Dev PC** then **Server** | Dev: `git push` → Server: `git pull` |
| Desktop shell updates | **Dev PC** → **Server** | Dev: bump `electron/package.json` version → `publish-electron-update.ps1 -CopyTo \\SERVER\...` → Staff restart when prompted |
| Server URL change only | **Staff PCs** | Edit `%APPDATA%\Precast Ops\config.json` |
| Schema changes | **Server** | `npx prisma migrate deploy` + `npx prisma generate` (via `deploy-app.ps1`) |
| Database + uploaded sheet PDF backup | **Server** | Nightly task from `install-backup-task.ps1`; check with `check-backup.ps1` ([Backups](#backups)) |
| Scan In reader check | **Server** | `npm run check:scan-reader` after a Node.js update, or when Scan In says the scan reader is not working |
| Job files | File share | Existing share backup policy |
| Re-index files | **Server** | `npm run db:sync-files` after bulk moves |

---

## Security checklist (internal LAN)

- App **not** reachable from the public internet
- Firewall limited to office subnet
- Plan password login before broad VPN exposure
- Strong `SETTINGS_RESET_PASSWORD` if data reset is enabled
- App runs under least-privilege service account with share access only

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `P1001` can't reach database | Start `postgresql-x64-18`; check `DATABASE_URL` |
| PDF — no browser found | Install Brave/Chrome or `npm run puppeteer:install` |
| Cannot write to jobs root | Fix UNC permissions for service account; test in Settings |
| Port 3000 unreachable | Firewall rule; service running; `Get-Service PrecastApp` |
| Electron — cannot connect | Server running; correct URL in installer or `%APPDATA%\Precast Ops\config.json`; on office LAN/VPN |
| Scan In: "the scan reader on this server is not working" | Run `npm run check:scan-reader` on the server and read the first `[FAIL]` line. The reader needs Node.js 22.13 or newer (`node --version`) and the packages `npm ci` installs. Restart `PrecastApp` after a fix. |
| Session cookie issues over HTTP | Leave `SESSION_COOKIE_SECURE` unset or `false` for LAN HTTP; set `true` only behind HTTPS. Restart app after `.env` change. |

---

## End-to-end smoke test

Use this checklist before wide office rollout:

1. **Server** — `PrecastApp` service running; `http://SERVERNAME:3000/login` loads from a test PC (browser OK for this step only).
2. **Build client** — `.\scripts\deploy\build-electron-client.ps1 -ServerUrl "http://SERVERNAME:3000"`.
3. **Install on second PC** — run the NSIS installer from `dist/electron/`.
4. **Login via Electron** — open Precast Ops → pick user → dashboard loads.
5. **Settings** — Files & Folders → test write on jobs root and stock submittals.
6. **PDF** — generate a quote PDF; confirm file on UNC share.
7. **Reboot server** — confirm `PrecastApp` starts automatically; Electron still connects.

See also [COMMANDS.md](../COMMANDS.md).
