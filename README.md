<div align="center">

<img src="frontend/assets/logo.svg" alt="DocuAlert Logo" width="88" height="88" />

# DocuAlert

### Encrypted Document Vault & Multi-Channel Expiry Command Center

**Zero-Disk AES-256-GCM Encryption** · **Private Cloudflare R2** · **Cloudflare D1 SQLite** · **Web App + Windows Desktop Installer**

[![Live Web App](https://img.shields.io/badge/Live_Demo-docualert--7eym.onrender.com-059669?style=for-the-badge&logo=render&logoColor=white)](https://docualert-7eym.onrender.com)
[![Node.js](https://img.shields.io/badge/Node.js-18%20%2F%2020%2B-0f3d5e?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Electron Desktop](https://img.shields.io/badge/Desktop-Electron_JS-0f766e?style=for-the-badge&logo=electron&logoColor=white)](#9-windows-desktop-app--real-setup-installer)
[![Cloudflare R2 & D1](https://img.shields.io/badge/Cloudflare-R2_%2B_D1_SQL-f38020?style=for-the-badge&logo=cloudflare&logoColor=white)](#4-technology-stack)
[![Security](https://img.shields.io/badge/Cipher-AES--256--GCM-10b981?style=for-the-badge&logo=letsencrypt&logoColor=white)](#11-security-architecture-summary)

[Live Web App](https://docualert-7eym.onrender.com) · [Features](#2-platform-capabilities) · [Architecture](#5-system-architecture--encryption-pipeline) · [REST API](#7-rest-api-reference) · [Windows Installer](#9-windows-desktop-app--real-setup-installer) · [Quick Start](#8-quick-start--local-setup)

</div>

---

## 1. Overview

**DocuAlert** is a unified **Web + Windows Desktop Document Expiry Management System** built to safeguard critical personal and official documents — **Passports, National IDs (NID), Driving Licenses, Birth Certificates, Academic Certificates, Trade Licenses, and Vehicle Papers** — inside a zero-knowledge encrypted vault while delivering proactive multi-channel renewal alerts before any deadline passes.

Every file is **AES-256-GCM encrypted strictly in server RAM** with a unique 12-byte random IV and 16-byte authentication tag before being streamed into a **private Cloudflare R2 bucket**. Unencrypted files never touch local server disks and never receive public URLs. Metadata and multi-user accounts persist cleanly in **Cloudflare D1 Serverless SQLite** with atomic JSON fallback.

### Why DocuAlert?

| Real-World Problem | DocuAlert Solution |
| --- | --- |
| Expiry dates across Passports, NIDs, Licenses, and Permits are scattered and easily forgotten. | Live expiry engine computes real-time countdowns (`Expired`, `Expiring Soon`, `Valid`) with tiered advance alerts. |
| Late renewals lead to travel blocks, fines, and administrative delays. | Urgent **Expired Action Banner** with one-click **Renew** workflow resets alert milestones and restores `Valid` status. |
| Sensitive scans stored in phone galleries or cloud drives lack access isolation. | Per-user `scrypt` + HMAC authentication, **Sensitive Privacy Shields**, optional **Owner Vault PIN**, and **AES-256-GCM + Cloudflare R2** encryption. |
| Critical deadline emails are easily buried in crowded inboxes. | **High-Priority** documents escalate automatically across **In-App + Desktop Tray + Email + Mobile SMS**. |

---

## 2. Platform Capabilities

- **Account Authentication & Multi-User Isolation (`frontend/login.html`)**
  - Split-screen Swiss Vault authentication experience with Light/Dark theme persistence, `scrypt` salted password hashing, password strength meter, and HMAC-SHA256 Bearer sessions (`7-day` Remember Me / `24-hour` session).
- **Executive Expiry Dashboard (`frontend/index.html`)**
  - Vault Health ratio bar (`Valid` / `Expiring Soon` / `Expired`), 4 real-time KPI cards, Urgent **Expired Action Banner** with direct **Renew Now**, **Expiry Radar** (desktop table + responsive mobile cards), and High-Priority **SMS Watchlist**.
- **Guided Encrypted Upload & 200 MB Quota (`frontend/upload.html`)**
  - Drag-and-drop & camera upload for **JPG, PNG, WebP, and PDF up to 20 MB per file** with magic-byte signature validation.
  - Real-time **200 MB Vault Storage Meter** (`Used` + `Free Space` bar) enforced on both client and backend (`HTTP 413 STORAGE_QUOTA_EXCEEDED`).
  - Live **3-step progress bar**, 1-tap Document Type quick presets, **Smart Priority Recommendation** preview, and DocuAlert's custom **Branded Calendar Popover** (`1950–2050` Year jump, `+6 Mo`..`+10 Yr` validity calculator, flexible `DD/MM/YYYY` & `15 Aug 2030` parser).
- **Secure Encrypted Gallery & Document Viewer (`frontend/gallery.html`)**
  - Multi-facet filters, one-tap status & sensitivity toggles, **Sensitive Privacy Shields**, live Vault Storage bar, per-file size badges, and branded pagination (`6 / 9 / 18` per page).
  - **Expandable On-Demand Viewer Modal:** Decrypts ciphertext from Cloudflare R2 in server RAM (`Cache-Control: no-store`), renders wide horizontal-fit PDFs (`#navpanes=0&view=FitH` + mobile Full Tab launch), supports 1:1 click-to-zoom on image scans, and integrates with **Owner Vault PIN Lock**.
- **Smart Reminders & SMS Audit Log (`frontend/reminders.html`)**
  - Priority recommendation matrix, hourly background scheduler + manual **"Run Reminder Check Now"**, milestone deduplication, mobile card views, and paginated **Email + High-Priority SMS Delivery Log**.
- **Security Profile & Health (`frontend/settings.html`)**
  - Manage alert Email & Mobile numbers, toggle notification channels with fintech switches, configure optional **Owner Vault PIN Lock**, inspect live `/api/health` service tiles (`AES-256`, `R2`, `Email`, `SMS`), and trigger a **Test Multi-Channel Alert**.
- **Mobile-First Responsive Shell & Custom Branding**
  - Unified **Swiss Vault (Deep Navy `#0f3d5e` → Vault Teal `#0f766e` → Secure Emerald `#059669`)** Light theme and **Obsidian Navy** Dark theme (`theme-init.js` zero-flash switching), mobile bottom navigation bar, and bespoke vector **DocuAlert Logo & Favicon Suite**.

---

## 3. Smart Priority & Notification Matrix

| Priority | Typical Document Types | Alert Milestones (Before Expiry) | Active Channels |
| --- | --- | --- | --- |
| **High** | Passport, NID, Driving License, Trade License | `60d`, `30d`, `15d`, `7d`, `3d`, `1d`, `Expiry Day` (+ Expired) | **Email + In-App + Desktop + Mobile SMS** |
| **Medium** | Vehicle Documents, Birth Certificate, Permits | `30d`, `14d`, `7d`, `1d`, `Expiry Day` (+ Expired) | **Email + In-App + Desktop** |
| **Low** | Academic Certificates, Personal, Other | `14d`, `3d`, `Expiry Day` (+ Expired) | **In-App + Desktop** |

---

## 4. Technology Stack

| Layer | Technology | Role |
| --- | --- | --- |
| **Frontend** | HTML5, CSS3, Vanilla ES6+ JavaScript | Responsive 6-page Web UI with Light/Dark themes & PWA manifest — zero UI frameworks |
| **Backend** | Node.js (`v18+`/`v20+`) + Express.js | REST API, static asset hosting, multipart streaming, hourly reminder scheduler |
| **Database** | **Cloudflare D1 (Serverless SQLite)** | Persistent relational SQLite tables (`users`, `documents`, `reminders`, `notifications`, `app_settings`) with local JSON fallback |
| **Cloud Storage** | Cloudflare R2 (`@aws-sdk/client-s3`) | Private S3-compatible object vault storing encrypted `.enc` blobs (`200 MB` quota / user) |
| **Encryption** | Node `crypto` (`aes-256-gcm` & `scrypt`) | Authenticated in-memory encryption (unique 12-byte IV + 16-byte tag) & salted PIN/password hashing |
| **Upload Engine** | Multer (`memoryStorage`) | Pure RAM buffering (`20 MB` max/file) + JPEG/PNG/WebP/PDF magic-byte verification |
| **Alerts** | Nodemailer + Twilio / Demo Audit + Electron | Email, High-Priority Mobile SMS, In-App bell, and native Windows OS Toasts |
| **Desktop App** | Electron JS + `electron-builder` (NSIS + Portable) | Windows Setup Wizard (`Setup.exe`), Portable `.exe`, System Tray, Cloud/Local Vault switcher |

---

## 5. System Architecture & Encryption Pipeline

```mermaid
flowchart LR
    A[Web UI / Electron Desktop App] -->|HTTPS Multipart <= 20 MB| B[Multer RAM Buffer + Magic-Byte Check]
    B -->|200 MB Quota Check| C[AES-256-GCM Encrypt in RAM\nUnique 12B IV + 16B AuthTag]
    C -->|Ciphertext Only| D[(Private Cloudflare R2 Bucket\nvault/docId/timestamp.enc)]
    C -->|Metadata + AuthTag + IV| E[(Cloudflare D1 SQLite\n/ Local JSON Fallback)]
    E --> F[Hourly Expiry Scheduler]
    F --> G[In-App & Electron Tray Toasts]
    F --> H[Email via Nodemailer]
    F -->|High Priority| I[Mobile SMS Gateway / Audit Log]
```

**On-Demand Decryption:** When an authenticated owner opens a document in Secure Gallery (and unlocks Vault PIN if enabled), the backend fetches ciphertext from Cloudflare R2, verifies the 16-byte auth tag and decrypts strictly in memory, and streams plaintext back with `Cache-Control: no-store, private` and `X-Content-Type-Options: nosniff`.

---

## 6. Project Folder Structure

```text
DocuAlert/
├── package.json                       # Unified scripts & NSIS/Portable electron-builder config
├── server.js                          # Express app, static hosting, D1 init & reminder scheduler
├── .env.example                       # Environment template (copy to .env — never commit)
│
├── backend/
│   ├── config/constants.js            # 20 MB file cap, 200 MB quota, categories & priority rules
│   ├── middleware/
│   │   ├── auth.js                    # Bearer auth guard & scrypt Vault PIN access middleware
│   │   ├── errorHandler.js            # Structured JSON error handler & Multer limit mapping
│   │   └── upload.js                  # memoryStorage Multer + JPEG/PNG/WebP/PDF magic bytes
│   ├── routes/                        # auth.js, documents.js, reminders.js, notifications.js, user.js
│   ├── services/                      # authService.js, documentService.js, reminder.js, notification.js
│   └── utils/                         # d1.js, encryption.js, r2.js, storage.js, dateStatus.js
│
├── frontend/
│   ├── index.html | login.html        # Expiry Dashboard & Split-Screen Sign In / Sign Up
│   ├── upload.html | gallery.html     # Guided Upload (20 MB / 200 MB) & Encrypted Viewer Modal
│   ├── reminders.html | settings.html # Smart Reminders, SMS Audit Log & Security Settings
│   ├── favicon.ico | site.webmanifest # Root browser favicon & installable web manifest
│   ├── assets/                        # logo.svg, favicon.svg, favicon-32/192/512.png, apple-touch-icon.png
│   ├── css/                           # tokens.css, base.css, components.css, auth.css
│   └── js/                            # config.js, api.js, ui.js, auth.js, dashboard.js, upload.js, gallery.js, reminders.js, settings.js, theme-init.js
│
└── desktop/
    ├── main.js                        # Cloud/Local switcher, System Tray, OS Toasts & ASAR-unpacked icons
    ├── preload.js                     # Hardened contextBridge IPC API (sandbox: true)
    └── assets/                        # icon.png (256x256) & icon.ico (16/32/48/256px)
```

---

## 7. REST API Reference

All API responses use consistent JSON (`{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message" } }`), except decrypted file binary streams.

<details>
<summary><strong>Click to expand all 28 REST endpoints across Auth, Documents, Storage, Reminders & Notifications</strong></summary>

| Group | Method & Endpoint | Description |
| --- | --- | --- |
| **Health** | `GET /api/health` | Service readiness & configuration booleans (zero secrets leaked) |
| **Auth** | `GET /api/auth/status` | Active auth status check |
| | `POST /api/auth/signup` | Register a new account (`scrypt` hashed password) & issue token |
| | `POST /api/auth/login` | Authenticate credentials & issue Bearer session token |
| | `GET /api/auth/me` | Return current signed-in user profile |
| | `POST /api/auth/logout` | Revoke active session token |
| **User** | `GET /api/user` | Fetch owner profile, alert contacts & Vault PIN status |
| | `PUT /api/user` | Update name, email, SMS mobile, channel toggles & Vault PIN |
| | `POST /api/user/auth` | Verify Owner Vault PIN and issue temporary `X-Vault-Token` |
| | `POST /api/user/lock` | Revoke active Vault PIN unlock token |
| **Documents** | `GET /api/documents/dashboard` | KPIs, Expired list, Upcoming deadlines, Watchlist & Storage summary |
| | `GET /api/documents/storage` | Current vault `usedBytes`, `freeBytes`, `maxBytes` (`200 MB`), `fileCount` |
| | `GET /api/documents` | List & filter user documents (`status`, `category`, `priority`, `sensitive`, `q`) |
| | `POST /api/documents` | Upload (`<= 20 MB`) → Quota check → AES-256-GCM → R2 → Auto-reminder |
| | `GET /api/documents/:id` | Get single document metadata with live computed expiry status |
| | `GET /api/documents/:id/file` | Fetch R2 ciphertext → decrypt in RAM → stream plaintext (`no-store`) |
| | `PUT /api/documents/:id` | Update metadata and/or replace encrypted file in R2 |
| | `POST /api/documents/:id/renew` | Renew document expiry, reset alert milestones & restore `Valid` status |
| | `DELETE /api/documents/:id` | Permanently delete R2 ciphertext, metadata & linked reminders |
| **Reminders** | `POST /api/reminders/suggest` | Compute smart priority, milestones & alert channels from type/category |
| | `GET /api/reminders` | List reminders sorted by urgency |
| | `POST /api/reminders` | Create or update reminder schedule for a document |
| | `PUT /api/reminders/:id` | Toggle pause/resume, change priority, or reset sent milestones |
| | `DELETE /api/reminders/:id` | Delete reminder rule |
| | `POST /api/reminders/run-check` | Trigger an immediate manual expiry check scan |
| **Notifications** | `GET /api/notifications` | Fetch notifications, unread count & SMS audit records |
| | `GET /api/notifications/desktop-pending` | Retrieve & clear pending native Electron desktop notifications |
| | `PATCH /api/notifications/read-all` | Mark all notifications read |
| | `PATCH /api/notifications/:id/read` | Mark single notification read |
| | `POST /api/notifications/test` | Send High-Priority multi-channel test alert |

</details>

---

## 8. Quick Start — Local Setup

```bash
# 1. Clone the repository
git clone https://github.com/shantopaul/DocuAlert.git
cd DocuAlert

# 2. Install all backend & Electron dependencies
npm install

# 3. Copy environment template & generate a 64-hex-char AES-256 key
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 4. Start the web server (http://localhost:3000)
npm start
```

| NPM Script | Purpose |
| --- | --- |
| `npm start` | Runs Node.js + Express backend & web UI (`node server.js`) |
| `npm run dev` | Runs server with file watch mode (`node --watch server.js`) |
| `npm run desktop` | Launches the Electron desktop app locally (`electron desktop/main.js`) |
| `npm run build:win` | Builds both the **NSIS Setup Installer** and **Portable `.exe`** into `dist/` |

<details>
<summary><strong>Environment Variables Reference (<code>.env</code>)</strong></summary>

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | Auto on Render | HTTP port (`process.env.PORT \|\| 3000`) |
| `NODE_ENV` | Recommended | `development` or `production` (fails fast in production without `ENCRYPTION_KEY`) |
| `ENCRYPTION_KEY` | **Yes** | 64-character hex string (32 bytes) for AES-256-GCM. **Never change after uploading files.** |
| `R2_ACCOUNT_ID` | **Yes** | Cloudflare Account ID for R2 S3 endpoint |
| `R2_ACCESS_KEY_ID` | **Yes** | Cloudflare R2 API Token Access Key ID |
| `R2_SECRET_ACCESS_KEY` | **Yes** | Cloudflare R2 API Token Secret Access Key |
| `R2_BUCKET_NAME` | **Yes** | Private Cloudflare R2 bucket name (e.g., `docualert-vault`) |
| `D1_DATABASE_ID` | Recommended | Cloudflare D1 SQLite database UUID (`docualert-db`) |
| `CLOUDFLARE_API_TOKEN` | Recommended | Cloudflare API token with `Account → D1 → Edit` |
| `EMAIL_USER` / `EMAIL_PASS` | Optional | Gmail address + 16-character App Password for Email reminders |
| `SMS_PROVIDER` | Optional | `demo` (audit log default) or `twilio` |
| `SMS_API_KEY` / `SMS_ACCOUNT_SID` / `SMS_FROM_NUMBER` | Optional | Twilio credentials for live SMS dispatch |
| `CORS_ORIGIN` | Optional | Allowed frontend origin(s) when separated |
| `DOCUALERT_REMOTE_URL` | Optional (Desktop) | Override remote server URL in Electron desktop app |

</details>

---

## 9. Windows Desktop App & Real Setup Installer

```bash
# Run in desktop development mode
npm run desktop

# Build real Windows Setup Installer + Portable binary
npm run build:win
```

Generated installers in `dist/`:
- **Real Windows Installer (`NSIS`):** `dist/DocuAlert-Setup-1.0.0-win-x64.exe` — full install wizard (`per-user`, custom folder selection, Desktop & Start Menu shortcuts, Windows uninstaller, and branded `icon.ico`).
- **Portable Executable:** `dist/DocuAlert-Portable-1.0.0-win-x64.exe` — single zero-install executable.

**Desktop Capabilities:**
- Automatically connects installed builds to the **Live Cloud Vault** (`https://docualert-7eym.onrender.com`) if no local `.env` is present, with a **System Tray → Vault Connection Mode** switcher (`Live Cloud Vault` vs `Local Embedded Server`).
- Minimizes cleanly to the **Windows System Tray**, syncing authenticated session tokens so background expiry scans raise native Windows Toast notifications.

---

## 10. Live Web Deployment (Render)

Deployed live at **[https://docualert-7eym.onrender.com](https://docualert-7eym.onrender.com)** (Singapore region, Node runtime, `npm install --omit=dev` build, `npm start` command) backed by **Cloudflare R2** encrypted object storage and **Cloudflare D1** serverless SQLite.

---

## 11. Security Architecture Summary

- **AES-256-GCM Authenticated Encryption:** Every document upload gets a unique random 12-byte IV and 16-byte auth tag; 1-byte ciphertext or tag modification fails decryption (`DECRYPTION_FAILED`).
- **Zero Local Disk Footprint:** Multipart uploads use `multer.memoryStorage()` strictly in RAM with magic-byte validation (`FF D8 FF`, PNG header, `RIFF...WEBP`, `%PDF-`).
- **Cryptographic Identity & Vault Lock:** Passwords & optional Owner Vault PINs use `crypto.scryptSync` + per-record salt + `crypto.timingSafeEqual`; per-user queries enforce strict `userId` ownership isolation.
- **Hardened Electron Security:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, minimal `contextBridge` API, and `no-store` decrypted streams.

---

## 12. Project Documentation Suite

| Document | Purpose |
| --- | --- |
| [`PRD.md`](./PRD.md) | Product requirements, user personas, workflows & acceptance criteria |
| [`Architecture.md`](./Architecture.md) | End-to-end architecture, data flows & security boundaries |
| [`Rules.md`](./Rules.md) | Strict engineering standards, stack constraints & security rules |
| [`Phases.md`](./Phases.md) | 8-phase build & verification roadmap |
| [`Design.md`](./Design.md) | Swiss Vault design tokens, Light/Dark color architecture & typography |
| [`Memory.md`](./Memory.md) | Chronological development & verification log |

---

## 13. Team Alpha & Academic Credits

> **Course:** SE 235 / SE 236 — Desktop & Web Programming Lab *(Semester: 6th, Fall 2026)*  
> **Department:** Software Engineering, **Daffodil International University (DIU)**  
> **Group:** Team Alpha (`Section F1`, `Batch 44`)  
> **Course Instructor / Supervisor:** **Pranto Saha**, Lecturer, Department of Software Engineering, DIU

### Team Members

| No. | Full Name | Student ID | University Email | Project Role |
| :---: | --- | --- | --- | --- |
| 1 | **Shanto Paul** | `251-35-115` | [251-35-115@diu.edu.bd](mailto:251-35-115@diu.edu.bd) | Team Leader & Full-Stack Lead |
| 2 | **MD. Rahad Hasan** | `251-35-134` | [251-35-134@diu.edu.bd](mailto:251-35-134@diu.edu.bd) | Front-End Developer |
| 3 | **Mirza Mohammad Salah Uddin** | `251-35-274` | [251-35-274@diu.edu.bd](mailto:251-35-274@diu.edu.bd) | Back-End Developer |
| 4 | **Mithun Hossain** | `251-35-298` | [251-35-298@diu.edu.bd](mailto:251-35-298@diu.edu.bd) | Database / Desktop Developer |
| 5 | **Jannatul Ferdous Asha** | `251-35-352` | [251-35-352@diu.edu.bd](mailto:251-35-352@diu.edu.bd) | QA & Documentation |

---

<div align="center">

Built by **Team Alpha** · **Department of Software Engineering, Daffodil International University**  
**[Live Web App](https://docualert-7eym.onrender.com)** · **[Latest Release v1.0.0](https://github.com/shantopaul/DocuAlert/releases/tag/v1.0.0)** · **[GitHub Repository](https://github.com/shantopaul/DocuAlert)**

</div>
