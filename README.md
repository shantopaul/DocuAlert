# DocuAlert — Document Expiry Manager

> **Secure AES-256 Encrypted Document Vault & Smart Multi-Channel Expiry Reminder System**  
> **Platforms:** Unified Web Application + Windows Desktop Application (Electron JS)  
> **Storage & Security:** In-Memory AES-256-GCM Encryption → Private Cloudflare R2 Object Storage

---

## Table of Contents

1. [Overview](#1-overview)
2. [Problem & Solution](#2-problem--solution)
3. [Key Features](#3-key-features)
4. [Technology Stack](#4-technology-stack)
5. [System Architecture & Encryption Pipeline](#5-system-architecture--encryption-pipeline)
6. [Project Folder Structure](#6-project-folder-structure)
7. [Smart Priority & Notification Matrix](#7-smart-priority--notification-matrix)
8. [REST API Reference](#8-rest-api-reference)
9. [Quick Start — Local Setup](#9-quick-start--local-setup)
10. [Environment Variables (`.env`)](#10-environment-variables-env)
11. [Running & Building the Desktop App (Electron JS)](#11-running--building-the-desktop-app-electron-js)
12. [Live Web Deployment on Render](#12-live-web-deployment-on-render)
13. [Security Architecture Summary](#13-security-architecture-summary)
14. [Project Documentation Suite](#14-project-documentation-suite)

---

## 1. Overview

**DocuAlert** is a full-stack **Web + Desktop Document Expiry Management System** designed to store important personal and official documents — such as **NID, Passport, Driving License, Birth Certificate, Academic Certificates, Trade License, and Vehicle Documents** — in a centralized, encrypted vault and notify users proactively before any document expires.

Every uploaded file is encrypted on the Node.js backend using **AES-256-GCM** (with a unique random 12-byte IV and 16-byte authentication tag per upload) strictly in memory before being stored in a **private Cloudflare R2 bucket**. Raw files never touch local server disks and are never exposed via public URLs.

Reminders are delivered across **four channels**:
- **In-App Notifications** (live bell drawer + expiry radar highlights)
- **Email Notifications** (Nodemailer via Gmail App Password / SMTP)
- **Desktop Native Notifications** (Electron JS + Windows System Tray background monitoring)
- **Mobile SMS Notifications for High-Priority Documents** *(supervisor-requested feature — triggers alongside Email for critical documents like Passports, NIDs, and Driving Licenses)*

---

## 2. Problem & Solution

| Everyday Problem | How DocuAlert Solves It |
| --- | --- |
| Important documents (Passport, NID, Driving License, Vehicle papers) have scattered expiry dates that are easy to forget. | Automatically tracks expiry dates, computes live status (`Expired`, `Expiring Soon`, `Valid`), and sends tiered alerts well ahead of deadlines. |
| Late renewals cause unnecessary delays, travel disruptions, and late fines. | Surfaces expired items in an urgent Dashboard banner with a one-click **Renew** workflow that resets alert milestones and restores `Valid` status. |
| Document scans sit loosely in phone galleries or desktop folders — disorganized and insecure. | Organizes documents across **7 categories**, marks **Sensitive** records with frosted privacy shields, and stores all files as **AES-256-GCM ciphertext** inside a **private Cloudflare R2 bucket**. |
| Users often miss emails when a critical document is about to expire. | High-priority documents trigger **Email + In-App + Desktop + Mobile SMS** alerts simultaneously. |

---

## 3. Key Features

- **Expiry Dashboard (`frontend/index.html`)**
  - Real-time KPI cards: **Total Stored**, **Expired**, **Expiring Soon**, and **Valid**.
  - Urgent **Expired Action Banner** with direct **Renew Now** modal.
  - **Expiry Radar** table sorted soonest-expiring first with status tabs and live search.
  - **High-Priority Watchlist** highlighting active **Email + SMS** coverage and Category counts.
  - Responsive Light & Dark themes (`[data-theme="dark"]`).

- **Guided Document Upload (`frontend/upload.html`)**
  - Drag-and-drop / file picker (JPG, PNG, WebP, PDF up to 10 MB) with client-side preview and magic-byte signature validation.
  - Structured metadata captured on upload: **Reminder Needed (`Yes`/`No`)**, **Document Type**, **Sensitivity (`Sensitive` / `Non-sensitive`)**, **Category**, **Issue & Expiry Dates**, **Priority**, and **Connection / Relation Note**.
  - Live **Smart Priority Recommendation** preview as Type and Category change.

- **Secure Encrypted Gallery (`frontend/gallery.html`)**
  - Multi-facet filtering by Status, Category, Priority, Sensitivity, and search keyword.
  - **Sensitive Privacy Shield:** Sensitive documents display a frosted shield tile instead of raw thumbnails.
  - **On-Demand Decrypted Viewer:** Downloads ciphertext from Cloudflare R2, decrypts in server RAM, streams with `Cache-Control: no-store`, and renders images or PDFs safely (with optional **Owner Vault PIN Lock**).
  - Full Edit, Renew, Download Decrypted Copy, and Permanent Delete (removes encrypted blob from R2 + metadata + linked reminders).

- **Smart Reminders & SMS Delivery Audit (`frontend/reminders.html`)**
  - Priority recommendation engine mapping Document Type & Category to optimal schedules and channels.
  - Hourly background scheduler + startup check + manual **"Run Reminder Check Now"** button.
  - Milestone deduplication prevents duplicate alert spam while firing each countdown stage cleanly.
  - **High-Priority SMS Audit Log** showing live gateway status or Demo Audit payload bubbles (`To: +8801...` + message text).

- **Owner Profile & Vault Lock Settings (`frontend/settings.html`)**
  - Configure Owner Name, Email, Mobile Number (for High-Priority SMS), and per-channel notification toggles.
  - Optional **Owner Vault PIN Lock** (`scrypt` hashed with random salt + `timingSafeEqual` verification + expiring session tokens).
  - Live `/api/health` readiness tiles + **"Send Test High-Priority Alert"** button.

- **Native Windows Desktop App (`desktop/`)**
  - Built with **Electron JS** sharing the exact same `frontend/` and `backend/` codebase.
  - Embeds the Node.js server automatically (or connects to a remote Render URL via `DOCUALERT_REMOTE_URL`).
  - Runs in the **Windows System Tray** when closed and polls `/api/notifications/desktop-pending` to show native OS Toast notifications.
  - Packages into a standalone portable Windows `.exe` (`dist/DocuAlert-1.0.0-win-x64.exe`).

---

## 4. Technology Stack

DocuAlert uses a single unified JavaScript stack across both Web and Desktop platforms:

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript (ES6+) | Responsive 5-page UI with Light/Dark themes — zero external UI frameworks |
| **Backend** | Node.js (v18/v20+) + Express.js | REST API, static asset hosting (`frontend/`), business logic, hourly scheduler |
| **Desktop App** | Electron JS + `electron-builder` | Hardened desktop shell, Windows System Tray, OS Toast notifications, `.exe` packaging |
| **Encryption** | AES-256-GCM (Node built-in `crypto`) | Mandatory in-memory authenticated encryption with unique 12-byte IV + 16-byte auth tag |
| **Cloud File Storage** | Cloudflare R2 (`@aws-sdk/client-s3`) | Private S3-compatible object storage for encrypted blobs (zero local file storage) |
| **Upload Handling** | Multer (`memoryStorage`) | Parses multipart uploads strictly in RAM with 10 MB limit + magic-byte validation |
| **Email Alerts** | Nodemailer | Styled HTML + plain-text reminders via Gmail App Password / SMTP |
| **SMS Alerts** | Twilio REST API / Demo Audit Mode | High-priority mobile SMS alerts with safe demo logging when carrier keys are unset |
| **Database** | **Cloudflare D1 (Serverless SQLite)** | Persistent relational SQLite tables (`users`, `documents`, `reminders`, `notifications`, `app_settings`) via official D1 REST API, with automatic local JSON fallback |

---

## 5. System Architecture & Encryption Pipeline

```text
Upload Pipeline:
Client (Web / Electron)
  ──(multipart/form-data)──► Multer memoryStorage (RAM Buffer, Magic-Byte Check)
  ──► AES-256-GCM Encrypt (Unique 12-Byte IV + 16-Byte Auth Tag)
  ──► Private Cloudflare R2 Bucket (vault/<docId>/<timestamp>.enc, application/octet-stream)
  ──► Atomic Metadata Save (backend/data/documents.json + auto-synced reminders.json)

View / Decrypt Pipeline:
Authorized Owner Request (+ Optional Vault PIN / Bearer Session)
  ──► Fetch Ciphertext Blob from Private Cloudflare R2
  ──► AES-256-GCM Decrypt & Verify Auth Tag in RAM
  ──► Stream Plaintext to Owner (Cache-Control: no-store, private)
```

---

## 6. Project Folder Structure

All code lives inside a **single root folder** (`DocuAlert/`) organized cleanly into **`backend/`**, **`frontend/`**, and **`desktop/`**:

```text
DocuAlert/
├── package.json                 # Single root manifest, npm scripts & electron-builder config
├── server.js                    # Express entry point (API + frontend static serving + scheduler)
├── .env.example                 # Template listing all required & optional env variables
├── .gitignore                   # Excludes node_modules/, .env, dist/, runtime data JSON
├── README.md                    # Full project documentation
│
├── backend/                     # Node.js API, Crypto, R2, Reminders & Notifications
│   ├── config/
│   │   └── constants.js         # Categories, document types, priority rules, smart defaults
│   ├── middleware/
│   │   ├── auth.js              # scrypt Owner Vault PIN hashing, sessions & requireVaultAccess
│   │   ├── errorHandler.js      # AppError, asyncHandler, 404 & centralized JSON error handler
│   │   └── upload.js            # Memory-only Multer + JPEG/PNG/WebP/PDF signature validator
│   ├── routes/
│   │   ├── documents.js         # CRUD, dashboard KPIs, decrypted file stream, renew endpoint
│   │   ├── reminders.js         # Smart suggest, reminder CRUD, manual run-check
│   │   ├── notifications.js     # In-app feed, mark read, Electron desktop queue, test alert
│   │   └── user.js              # Owner profile (email, mobile), Vault PIN auth & lock
│   ├── services/
│   │   ├── documentService.js   # Validation, AES-256 + R2 orchestration, renewal & dashboard math
│   │   ├── reminder.js          # Priority intelligence, deduplication & hourly scheduler
│   │   └── notification.js      # In-App, Desktop queue, Nodemailer Email & High-Priority SMS
│   ├── utils/
│   │   ├── encryption.js        # AES-256-GCM encryptBuffer() & decryptBuffer()
│   │   ├── r2.js                # Cloudflare R2 S3-compatible upload, download, delete & health
│   │   ├── storage.js           # Serialized atomic JSON file persistence
│   │   └── dateStatus.js        # Timezone-safe daysRemaining & Valid/Expiring Soon/Expired math
│   └── data/                    # Runtime metadata store (gitignored JSON files)
│
├── frontend/                    # Vanilla HTML5, CSS3, ES6 JavaScript Web UI
│   ├── index.html               # Expiry Dashboard (Home)
│   ├── upload.html              # Guided Document Upload
│   ├── gallery.html             # Secure Encrypted Gallery & Decrypted Viewer Modal
│   ├── reminders.html           # Smart Reminders Builder & High-Priority SMS Audit Log
│   ├── settings.html            # Owner Profile, Contacts, Vault PIN & Test Alerts
│   ├── css/
│   │   ├── tokens.css           # Light & Dark CSS custom property tokens
│   │   ├── base.css             # Reset, typography & responsive sidebar/topbar shell
│   │   └── components.css       # Cards, badges, dropzone, shields, modals, drawers, toasts
│   └── js/
│       ├── config.js            # Dynamic API_BASE_URL (same-origin default)
│       ├── api.js               # Centralized REST, FormData & Blob fetch client
│       ├── ui.js                # Theme toggle, mobile drawer, live notification bell, toasts
│       ├── dashboard.js         # Dashboard KPIs, radar filter, quick renew & reminder check
│       ├── upload.js            # Dropzone preview, smart priority & encrypted upload
│       ├── gallery.js           # Filters, sensitive shields, PIN unlock & decrypted viewer
│       ├── reminders.js         # Smart reminder builder & SMS/Email audit log
│       └── settings.js          # Profile, Vault PIN, live health tiles & test alert
│
└── desktop/                     # Electron JS Windows Desktop Wrapper
    ├── main.js                  # Embedded server launcher, System Tray & OS Toast poller
    ├── preload.js               # Hardened contextBridge API (contextIsolation: true)
    └── assets/
        ├── icon.png             # 256x256 Vault Shield tray/window icon
        └── icon.ico             # Windows executable icon
```

---

## 7. Smart Priority & Notification Matrix

DocuAlert automatically analyzes **Document Type** and **Category** to assign smart default priority, alert milestones, and notification channels:

| Priority | Typical Documents | Alert Milestones (Before Expiry) | Active Channels |
| --- | --- | --- | --- |
| **High** | Passport, NID, Driving License, Trade License | `60d`, `30d`, `15d`, `7d`, `3d`, `1d`, `Expiry Day` (+ Expired) | **Email + In-App + Desktop + Mobile SMS** |
| **Medium** | Vehicle Documents, Birth Certificate, Permits | `30d`, `14d`, `7d`, `1d`, `Expiry Day` (+ Expired) | **Email + In-App + Desktop** |
| **Low** | Academic Certificates, Personal, Other | `14d`, `3d`, `Expiry Day` (+ Expired) | **In-App + Desktop** |

---

## 8. REST API Reference

All endpoints return consistent JSON (`{ "success": true, "data": ... }` or `{ "success": false, "error": { "code", "message" } }`), except binary decrypted streams.

| Group | Method & Endpoint | Description |
| --- | --- | --- |
| **Health** | `GET /api/health` | Server readiness & boolean config flags (zero secrets exposed) |
| **User** | `GET /api/user` | Fetch owner profile, alert contacts & Vault Lock state |
| | `PUT /api/user` | Update name, email, mobile, notification toggles & Vault PIN |
| | `POST /api/user/auth` | Verify Owner Vault PIN and issue temporary Bearer session token |
| | `POST /api/user/lock` | Revoke active Vault session token |
| **Documents** | `GET /api/documents/dashboard` | Aggregated KPIs, Expired list, Upcoming list & High-Priority Watchlist |
| | `GET /api/documents` | List & filter documents (`?status=`, `?category=`, `?priority=`, `?sensitive=`, `?q=`) |
| | `POST /api/documents` | Multipart upload → AES-256-GCM encrypt → Cloudflare R2 store → auto-reminder |
| | `GET /api/documents/:id` | Single document metadata with live computed expiry status |
| | `GET /api/documents/:id/file` | Fetch ciphertext from R2 → decrypt in RAM → stream to owner (`no-store`) |
| | `PUT /api/documents/:id` | Update metadata and optionally replace encrypted file in R2 |
| | `POST /api/documents/:id/renew` | Renew expired/expiring document, reset alert milestones → `Valid` |
| | `DELETE /api/documents/:id` | Delete encrypted object from R2 + metadata + linked reminders |
| **Reminders** | `POST /api/reminders/suggest` | Smart priority, milestone schedule & channel suggestion |
| | `GET /api/reminders` | List active reminders with live days remaining |
| | `POST /api/reminders` | Attach or update a smart reminder on a document |
| | `PUT /api/reminders/:id` | Update priority, pause/resume, or reset milestones |
| | `DELETE /api/reminders/:id` | Remove reminder from document |
| | `POST /api/reminders/run-check` | Trigger an immediate reminder scan manually |
| **Notifications** | `GET /api/notifications` | Fetch in-app notifications, unread count & SMS audit count |
| | `GET /api/notifications/desktop-pending` | Atomically retrieve & mark delivered native Electron OS notifications |
| | `PATCH /api/notifications/read-all` | Mark all notifications as read |
| | `PATCH /api/notifications/:id/read` | Mark a single notification as read |
| | `POST /api/notifications/test` | Send a High-Priority multi-channel test alert |

---

## 9. Quick Start — Local Setup

### Prerequisites
- **Node.js** `v18+` or `v20+` LTS
- A free **Cloudflare R2** private bucket & API token (for encrypted file uploads)

### Installation & Run
```bash
# 1. Clone the repository
git clone https://github.com/shantopaul/DocuAlert.git
cd DocuAlert

# 2. Install dependencies from the single root folder
npm install

# 3. Create your local environment file
cp .env.example .env

# 4. Generate a 256-bit (64-hex-char) AES encryption key and paste into .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 5. Start the Web Server
npm start
```

Open **http://localhost:3000** in your browser.

### Available NPM Scripts
| Command | Description |
| --- | --- |
| `npm start` | Starts the Node.js + Express backend & web frontend (`node server.js`) |
| `npm run dev` | Starts the server with built-in Node watch mode (`node --watch server.js`) |
| `npm run desktop` | Launches the Electron JS desktop app (`electron desktop/main.js`) |
| `npm run electron` | Alias for `npm run desktop` |
| `npm run build:win` | Builds the standalone portable Windows `.exe` into `dist/` |

---

## 10. Environment Variables (`.env`)

Copy `.env.example` to `.env` (never commit `.env` to Git):

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | Auto on Render | HTTP port (`process.env.PORT \|\| 3000`) |
| `NODE_ENV` | Recommended | `development` or `production` (fails fast if `ENCRYPTION_KEY` is missing in production) |
| `ENCRYPTION_KEY` | **Yes** | 64-character hex string (32 bytes) for AES-256-GCM. **Never change after uploading files.** |
| `R2_ACCOUNT_ID` | **Yes** | Cloudflare Account ID for the R2 S3 endpoint |
| `R2_ACCESS_KEY_ID` | **Yes** | Cloudflare R2 API Token Access Key ID |
| `R2_SECRET_ACCESS_KEY` | **Yes** | Cloudflare R2 API Token Secret Access Key |
| `R2_BUCKET_NAME` | **Yes** | Private Cloudflare R2 bucket name (e.g., `docualert-vault`) |
| `D1_DATABASE_ID` | Recommended | Cloudflare D1 SQLite database UUID (`docualert-db`) for persistent cloud SQLite |
| `CLOUDFLARE_API_TOKEN` | Recommended | Cloudflare API Token with `Account → D1 → Edit` permission |
| `EMAIL_USER` | Optional | Gmail address for Email expiry reminders |
| `EMAIL_PASS` | Optional | 16-character Gmail **App Password** (requires 2-Step Verification) |
| `SMS_PROVIDER` | Optional | `demo` (default safe audit log) or `twilio` |
| `SMS_API_KEY` | Optional | Twilio Auth Token / SMS provider API key |
| `SMS_ACCOUNT_SID` | Optional | Twilio Account SID (when `SMS_PROVIDER=twilio`) |
| `SMS_FROM_NUMBER` | Optional | Verified Twilio sender phone number |
| `CORS_ORIGIN` | Optional | Allowed frontend origin(s) if hosting frontend & backend on separate domains |
| `DOCUALERT_REMOTE_URL` | Optional (Desktop) | Point the Electron desktop app to your live Render URL instead of the embedded local server |

---

## 11. Running & Building the Desktop App (Electron JS)

```bash
# Run the Electron desktop app locally
npm run desktop

# Package a standalone Windows x64 portable executable
npm run build:win
```

Build output:
```text
dist/DocuAlert-1.0.0-win-x64.exe
```

- When closed, DocuAlert minimizes to the **Windows System Tray** so background expiry polling continues delivering native OS Toast notifications.
- When packaged, metadata is stored safely in `%APPDATA%\DocuAlert\data` and optional desktop `.env` credentials can be placed in `%APPDATA%\DocuAlert\.env`.
- Share the `.exe` via **GitHub Releases** or **Google Drive**.

---

## 12. Live Web Deployment on Render

DocuAlert is structured for one-service live deployment on **Render (Free Plan)**:

1. Push your branch/code to GitHub (`main`).
2. Go to [render.com](https://render.com) → **New → Web Service** → connect `shantopaul/DocuAlert`.
3. Configure service settings:
   - **Name:** `docualert`
   - **Region:** `Singapore`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
4. Add Environment Variables under **Environment**:
   - `NODE_ENV=production`
   - `ENCRYPTION_KEY=<your-64-char-hex-key>`
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
   - *(Optional)* `EMAIL_USER`, `EMAIL_PASS`, `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_ACCOUNT_SID`, `SMS_FROM_NUMBER`
5. Click **Create Web Service** → Render builds and serves both the UI and API at `https://docualert.onrender.com`.

> **Note on Render Free Tier:** Free instances sleep after 15 minutes of inactivity (first request takes ~30–50 seconds to wake). Encrypted files remain completely safe across restarts because they are stored in **Cloudflare R2**.

---

## 13. Security Architecture Summary

- **Mandatory AES-256-GCM Encryption:** Authenticated encryption prevents both unauthorized reading and ciphertext tampering (`DECRYPTION_FAILED` on any modified byte).
- **Zero Local File Storage:** Multer operates exclusively in `memoryStorage()`; raw scans never write to disk.
- **Private Cloudflare R2 Bucket:** Opaque object keys (`vault/<docId>/<timestamp>.enc`) uploaded as `application/octet-stream` with zero public URL access.
- **Owner Vault PIN Lock:** Optional PIN hashed with `crypto.scryptSync` + random 16-byte salt and verified using `crypto.timingSafeEqual`.
- **Hardened Electron Renderer:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, minimal `contextBridge` API.
- **XSS & Secret Hygiene:** Strict HTML escaping on all dynamic UI content, `Cache-Control: no-store` on decrypted file streams, and zero secrets ever returned by `/api/health` or error payloads.

---

## 14. Project Documentation Suite

| Document | Description |
| --- | --- |
| [`PRD.md`](./PRD.md) | Complete Project Requirement Document (personas, features, data schema, flows, acceptance criteria) |
| [`Architecture.md`](./Architecture.md) | System diagrams, folder structure, REST API contract & AES-256 + R2 architecture |
| [`Rules.md`](./Rules.md) | Engineering standards, approved packages, security rules, error handling & AI boundaries |
| [`Phases.md`](./Phases.md) | 8-phase incremental development & verification roadmap |
| [`Design.md`](./Design.md) | "Vault Trust & Expiry Clarity" CSS design system, Light/Dark themes & typography |
| [`Memory.md`](./Memory.md) | Living progress log, completed phases & verification history |

---

**Author:** Shanto Paul  
**Repository:** https://github.com/shantopaul/DocuAlert
