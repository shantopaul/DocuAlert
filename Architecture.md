# Architecture — DocuAlert: Document Expiry Manager

**Document Version:** 1.0  
**Architecture Style:** Unified Monorepo (Single Root Folder) — Modular Node.js Backend + Vanilla Web Frontend + Electron Desktop Wrapper  
**Storage & Security Pattern:** In-Memory AES-256-GCM Encryption → Private Cloudflare R2 Object Storage

---

## 1. Fixed Technology Stack

The project operates under a **strictly fixed stack** so that both the **Web version** and **Desktop version** are built from one shared codebase:

| Layer | Technology | Role / Implementation |
| --- | --- | --- |
| **Frontend (UI)** | **HTML5, CSS3, Vanilla JavaScript (ES6+)** | Responsive multi-page / view-based UI inside `frontend/` — zero frontend frameworks. |
| **Backend (Server)** | **Node.js (v18 / v20 LTS)** + **Express.js** | REST API, static asset hosting (`frontend/`), business logic, AES-256 crypto, R2 SDK, reminder scheduler. |
| **Desktop App** | **Electron JS** (`desktop/`) | Native Windows desktop shell wrapping the same frontend + system tray + native OS notifications. |
| **Encryption** | **AES-256 (`aes-256-gcm`)** via Node built-in `crypto` | Mandatory server-side encryption/decryption of every document file buffer with unique random IV & auth tag. |
| **File / Image Storage** | **Cloudflare R2** via `@aws-sdk/client-s3` | Private S3-compatible object storage for encrypted document blobs. Zero local disk file storage. |
| **Metadata Storage** | **JSON Data Store** (`backend/data/*.json`) | Lightweight, zero-setup structured JSON persistence with atomic file writes (documents, reminders, notifications, user profile). |
| **File Upload Handling** | **Multer (`memoryStorage`)** | Parses `multipart/form-data` strictly in RAM (`req.file.buffer`) so raw files never touch disk. |
| **Email Service** | **Nodemailer** (Gmail App Password / SMTP) | Sends expiry alert emails for Medium & High priority documents. |
| **SMS Service** | **HTTPS REST (`fetch` / Twilio / Vonage / Local SMS)** | Sends mobile SMS alerts for High-priority documents (with safe Demo/Audit fallback when API key is unset). |
| **Deployment (Web)** | **Render (Free Web Service, Singapore Region)** | Hosts single Node.js service serving both `/api/*` and `frontend/` static files. |
| **Packaging (Desktop)** | **electron-builder** | Builds distributable Windows `.exe` installer/portable binary in `dist/`. |

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer (Same HTML / CSS / JS)"]
        WEB["Web Browser\n(Desktop & Mobile)"]
        ELECTRON["Electron Desktop App\n(main.js + System Tray +\nNative OS Notifications)"]
    end

    subgraph Server["Node.js + Express Backend (server.js + backend/)"]
        STATIC["Static Asset Server\n(frontend/)"]
        AUTH["Owner Session / PIN\nMiddleware"]
        ROUTES["REST API Routes\n(/api/documents, /api/reminders,\n/api/notifications, /api/user)"]
        CRYPTO["AES-256-GCM Utility\n(backend/utils/encryption.js)"]
        R2UTIL["Cloudflare R2 Client\n(backend/utils/r2.js)"]
        SCHED["Reminder Scheduler\n(backend/services/reminder.js)\nHourly + Startup Check"]
        NOTIF["Notification Dispatcher\n(backend/services/notification.js)"]
        DATA[("Metadata Store\nbackend/data/*.json")]
    end

    subgraph External["External Cloud Services"]
        R2[("Cloudflare R2\nPrivate Bucket\n(Encrypted Blobs Only)")]
        SMTP["Gmail / SMTP\n(Email Alerts)"]
        SMS["SMS Gateway\n(High-Priority SMS)"]
    end

    WEB -->|HTTPS / REST| STATIC
    WEB -->|JSON & Multipart| ROUTES
    ELECTRON -->|Loads UI + Polls Alerts| ROUTES
    ROUTES --> AUTH
    AUTH --> DATA
    ROUTES -->|Raw Buffer in RAM| CRYPTO
    CRYPTO -->|Encrypted Ciphertext| R2UTIL
    R2UTIL <-->|S3-Compatible API| R2
    SCHED -->|Reads Expiry Dates| DATA
    SCHED --> NOTIF
    NOTIF -->|In-App & Desktop Feed| DATA
    NOTIF -->|Medium & High| SMTP
    NOTIF -->|High Priority Only| SMS
```

---

## 3. Core Application Flows

### 3.1 Document Upload & AES-256 → R2 Pipeline
Raw files **never** touch the local filesystem and **never** enter Cloudflare R2 unencrypted.

```mermaid
sequenceDiagram
    participant U as User (Web / Electron)
    participant API as Express Route (/api/documents)
    participant M as Multer (MemoryStorage)
    participant ENC as encryption.js (AES-256-GCM)
    participant R2 as r2.js (Cloudflare R2)
    participant DB as backend/data/documents.json

    U->>API: POST /api/documents (multipart/form-data)
    API->>M: Buffer uploaded file in RAM
    API->>API: Validate metadata (type, category, dates, priority, sensitivity)
    API->>ENC: encryptBuffer(fileBuffer, ENCRYPTION_KEY)
    ENC-->>API: { encryptedBuffer, iv, authTag }
    API->>R2: uploadEncryptedFile(r2Key, encryptedBuffer)
    R2-->>API: 200 OK (Stored in Private Bucket)
    API->>DB: Save document record (metadata + r2Key + iv + authTag)
    opt reminderNeeded === true
        API->>DB: Attach smart reminder schedule based on type/category/priority
    end
    API-->>U: 201 Created (Document metadata + computed status)
```

### 3.2 Secure Gallery View & On-Demand Decryption
```mermaid
sequenceDiagram
    participant U as Owner (Web / Electron)
    participant API as GET /api/documents/:id/file
    participant DB as documents.json
    participant R2 as Cloudflare R2 (Private)
    participant ENC as encryption.js (AES-256-GCM)

    U->>API: Request document preview/download (with Owner auth)
    API->>DB: Lookup document (r2Key, iv, authTag, mimeType)
    API->>R2: downloadEncryptedFile(r2Key)
    R2-->>API: encryptedBuffer (ciphertext)
    API->>ENC: decryptBuffer(encryptedBuffer, iv, authTag, ENCRYPTION_KEY)
    ENC-->>API: originalBuffer (plaintext in RAM)
    API-->>U: Stream buffer with Content-Type + Cache-Control: no-store
```

### 3.3 Document Deletion Pipeline
1. Client sends `DELETE /api/documents/:id`.
2. Backend fetches document metadata (`r2Key`).
3. If `r2Key` exists, backend calls `deleteEncryptedFile(r2Key)` on Cloudflare R2 first.
4. Backend removes the document record and any linked reminder/notification entries from `backend/data/`.
5. Returns `200 OK`.

### 3.4 Smart Reminder & Multi-Channel Notification Flow
1. On server startup (`server.js`) and every 1 hour (`setInterval`), `reminder.js` scans all documents where `reminderNeeded === true`.
2. For each document, compute `daysRemaining = diffInDays(expiryDate, today)` and status (`Expired`, `Expiring Soon`, `Valid`).
3. Determine milestone eligibility based on `priority`:
   - **High:** `60, 30, 15, 7, 3, 1, 0` days before expiry (plus expired follow-up).
   - **Medium:** `30, 14, 7, 1, 0` days before expiry.
   - **Low:** `14, 3, 0` days before expiry.
4. Check deduplication log (`reminders.json` / `sentMilestones`) so each milestone fires only once per renewal cycle.
5. Dispatch via `notification.js`:
   - **All Priorities:** Save In-App notification record (which Electron also polls to show native OS Desktop notifications).
   - **Medium & High:** Send formatted Email via Nodemailer (if `EMAIL_USER` & `EMAIL_PASS` exist; otherwise record as `"Email skipped (not configured)"` in log).
   - **High Only:** Send SMS to user's mobile number (if `SMS_API_KEY` exists; otherwise record structured `"SMS Ready / Demo Log"` entry showing exact phone & message payload for varsity presentation).

### 3.5 Electron Desktop Flow
- `desktop/main.js` launches a `BrowserWindow` displaying DocuAlert.
- **Backend Connection Mode:**
  - **Local Embedded Mode (default):** Starts the local `server.js` Express server on an available local port (or `http://localhost:3000`) and loads it into the `BrowserWindow`.
  - **Remote Sync Mode (optional):** Points to the live Render URL via configuration.
- **Background & Tray Support:** Closing the window minimizes DocuAlert to the Windows System Tray so background polling continues.
- **Desktop Notifications:** Electron periodically checks `/api/notifications/desktop-pending` (or receives an IPC event from the embedded reminder service) and fires native `new Notification({ title, body })` alerts, marking them delivered so they do not repeat.

---

## 4. Folder & File Structure (Single Root Monorepo)

All code lives inside a **single root folder** (`DocuAlert/` or `docualert/`), with a single `package.json` at the root.

```text
DocuAlert/                         # Single root folder (Git repo root)
├── package.json                   # Single dependency manifest & npm scripts
├── package-lock.json
├── server.js                      # Node.js + Express entry point (API + static + scheduler)
├── .env                           # Local secret keys (NEVER committed to Git)
├── .env.example                   # Template documenting required env variables
├── .gitignore                     # Ignores node_modules/, .env, dist/, temp files
├── README.md                      # Setup, usage, and deployment documentation
│
├── PRD.md                         # Project Requirement Document
├── Architecture.md                # System Architecture & API spec
├── Rules.md                       # Engineering rules, security & AI boundaries
├── Phases.md                      # Phased build roadmap
├── Design.md                      # Design system, colors, typography & UI tokens
├── Memory.md                      # Living progress tracker
│
├── frontend/                        # Frontend (HTML, CSS, Vanilla JS)
│   ├── index.html                 # Dashboard (Home screen: KPIs, Expired, Expiring Soon, High Priority)
│   ├── upload.html                # Guided Document Upload form
│   ├── gallery.html               # Secure Encrypted Gallery & Viewer modal
│   ├── reminders.html             # Smart Add/Manage Reminders & Priority schedules
│   ├── settings.html              # User Profile (Name, Email, Mobile, Access PIN) & Notification test
│   ├── css/
│   │   ├── tokens.css             # CSS variables (colors, typography, spacing, radii, shadows)
│   │   ├── base.css               # Reset, layout shell (sidebar, topbar, responsive grid)
│   │   └── components.css         # Cards, badges, forms, modals, tables, toasts, drawers
│   └── js/
│       ├── config.js              # Dynamic API_BASE_URL (same-origin default / configurable override)
│       ├── api.js                 # Centralized fetch wrapper + error handling + auth header
│       ├── ui.js                  # Shared UI helpers (nav active state, notification bell, toasts, theme toggle)
│       ├── dashboard.js           # Dashboard KPIs, soonest-expiring list, quick renew modal
│       ├── upload.js              # Guided upload form, smart type→category/priority defaults
│       ├── gallery.js             # Encrypted gallery grid, sensitive blur guard, decrypted preview modal
│       ├── reminders.js           # Smart reminder builder, priority preview, notification history
│       └── settings.js            # User profile & contact configuration + test notification triggers
│
├── backend/                       # Backend modules (strictly inside root folder)
│   ├── config/
│   │   └── constants.js           # Fixed categories, document types, priority rules, smart defaults
│   ├── middleware/
│   │   ├── auth.js                # Owner session / PIN verification middleware
│   │   ├── upload.js              # Multer memoryStorage config (file type & size validation)
│   │   └── errorHandler.js        # Centralized JSON error formatting
│   ├── routes/
│   │   ├── documents.js           # CRUD, encrypted file stream, renew endpoint, dashboard stats
│   │   ├── reminders.js           # Smart suggestion, reminder CRUD, manual trigger check
│   │   ├── notifications.js       # In-app list, mark read, desktop-pending feed, test alert
│   │   └── user.js                # Owner profile (email, phone), auth login/PIN setup
│   ├── utils/
│   │   ├── encryption.js          # AES-256-GCM encryptBuffer() & decryptBuffer()
│   │   ├── r2.js                  # Cloudflare R2 S3-compatible upload, download, delete
│   │   ├── storage.js             # Atomic JSON read/write helper for backend/data/
│   │   └── dateStatus.js          # Pure date diff & Valid / Expiring Soon / Expired calculator
│   ├── services/
│   │   ├── reminder.js            # Priority engine, hourly cron/interval checker, deduplication
│   │   └── notification.js        # In-app writer, Nodemailer Email sender, High-Priority SMS sender
│   └── data/                      # Structured JSON metadata files (runtime data)
│       ├── documents.json         # Document metadata + r2Key + encryption IV/AuthTag
│       ├── reminders.json         # Reminder schedules & sent milestone logs
│       ├── notifications.json     # In-app & desktop notification history + channel audit log
│       └── user.json              # Owner profile (name, email, mobile, hashed PIN/password)
│
└── desktop/                      # Desktop application (Electron JS)
    ├── main.js                    # BrowserWindow, embedded backend launcher, System Tray, OS Notifications
    ├── preload.js                 # Safe contextBridge API for desktop capabilities
    └── assets/                    # App icon (.ico / .png) for taskbar & tray
```

---

## 5. REST API Contract

All API endpoints are prefixed with `/api` and return consistent JSON:
- **Success:** `{ "success": true, "data": ... }` (except binary file streams)
- **Error:** `{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human readable message" } }`

### 5.1 Health & Config
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns server status, R2 connectivity status, email/SMS configuration flags (no secrets). |

### 5.2 User & Owner Access
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/user` | Fetch owner profile (name, email, mobile, lock enabled status — never password hash). |
| `PUT` | `/api/user` | Update owner name, email, mobile number, and notification preferences. |
| `POST` | `/api/user/auth` | Verify owner PIN/passcode for protected document decryption (optional toggleable vault lock). |

### 5.3 Documents & Encrypted Vault
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/documents` | List all documents with dynamically computed `status` and `daysRemaining`. Supports query filters: `?status=`, `?category=`, `?priority=`, `?sensitive=`, `?q=`. |
| `GET` | `/api/documents/dashboard` | Returns aggregated KPIs (`total`, `expired`, `expiringSoon`, `valid`), soonest-expiring list, expired action list, and High-priority watchlist. |
| `GET` | `/api/documents/:id` | Get full metadata for a single document. |
| `POST` | `/api/documents` | Multipart upload (`file` + metadata). Encrypts file via AES-256-GCM → uploads to R2 → stores metadata. |
| `PUT` | `/api/documents/:id` | Update document metadata (and optionally replace encrypted file on R2, deleting the old R2 object). |
| `POST` | `/api/documents/:id/renew` | Renew an expired/expiring document with new `issueDate`, `expiryDate`, optional new file, and reset sent reminder milestones. |
| `GET` | `/api/documents/:id/file` | Downloads encrypted blob from R2, decrypts in RAM with AES-256-GCM, streams decrypted file with `Cache-Control: no-store`. |
| `DELETE` | `/api/documents/:id` | Deletes encrypted blob from R2 + deletes metadata & linked reminders. |

### 5.4 Smart Reminders
| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/reminders/suggest` | Given `{ documentType, category }`, returns smart recommended `{ priority, scheduleDays, channels, reason }`. |
| `GET` | `/api/reminders` | List all active reminders with associated document summary and next alert date. |
| `POST` | `/api/reminders` | Create or attach a reminder to an existing document. |
| `PUT` | `/api/reminders/:id` | Update reminder priority, enabled flag, or schedule. |
| `DELETE` | `/api/reminders/:id` | Remove a reminder. |
| `POST` | `/api/reminders/run-check` | Manually triggers an immediate reminder scan (useful for live varsity demo). |

### 5.5 Notifications (In-App, Email, SMS, Desktop)
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/notifications` | List in-app notifications with unread count and channel status (`inApp`, `email`, `sms`, `desktop`). |
| `PATCH` | `/api/notifications/:id/read` | Mark a notification as read. |
| `PATCH` | `/api/notifications/read-all` | Mark all notifications as read. |
| `GET` | `/api/notifications/desktop-pending` | Returns unread notifications not yet surfaced via Electron native OS notification, and marks them desktop-delivered. |
| `POST` | `/api/notifications/test` | Sends a test notification (In-App + optional Email/SMS test) to verify user contact setup. |

---

## 6. Encryption & Cloudflare R2 Design Details

### 6.1 AES-256-GCM Implementation (`backend/utils/encryption.js`)
- **Algorithm:** `aes-256-gcm` (Authenticated Encryption with Associated Data — provides both confidentiality and tamper detection).
- **Key:** 32-byte (256-bit) key loaded from `process.env.ENCRYPTION_KEY` (supports 64-character hex string or SHA-256 derived 32-byte buffer if a 32-char UTF-8 secret is provided, validated on startup).
- **IV (Nonce):** Fresh `crypto.randomBytes(12)` generated uniquely for **every** file upload (never reused).
- **Auth Tag:** 16-byte GCM authentication tag stored alongside `iv` in document metadata.
- **Immutability Warning:** Changing `ENCRYPTION_KEY` after uploading documents will make previously encrypted blobs undecryptable.

### 6.2 Cloudflare R2 Object Key Naming (`backend/utils/r2.js`)
- S3 endpoint format: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
- Region: `auto`
- Object key format: `vault/${documentId}/${timestamp}.enc`
- Content-Type in R2: `application/octet-stream` (obscures original file type at rest in R2).
- Bucket ACL: Strictly **Private** (no public domain / no `r2.dev` public access).

---

## 7. Environment Variables (`.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | Auto on Render | Server port (`process.env.PORT \|\| 3000`) |
| `NODE_ENV` | Recommended | `development` or `production` |
| `ENCRYPTION_KEY` | **Yes** | 32-byte (or 64-hex-char) secret key for AES-256-GCM |
| `R2_ACCOUNT_ID` | **Yes** | Cloudflare account ID for R2 S3 endpoint |
| `R2_ACCESS_KEY_ID` | **Yes** | Cloudflare R2 API Token Access Key ID |
| `R2_SECRET_ACCESS_KEY` | **Yes** | Cloudflare R2 API Token Secret Access Key |
| `R2_BUCKET_NAME` | **Yes** | Private Cloudflare R2 bucket name (e.g., `docualert-vault`) |
| `EMAIL_USER` | Optional | Gmail address for Nodemailer email reminders |
| `EMAIL_PASS` | Optional | 16-character Gmail App Password (not normal Gmail password) |
| `SMS_PROVIDER` | Optional | `twilio`, `vonage`, `custom`, or `demo` (default: `demo`) |
| `SMS_API_KEY` | Optional | SMS gateway API key / Twilio Auth Token |
| `SMS_ACCOUNT_SID` | Optional | Twilio Account SID (if using Twilio) |
| `SMS_FROM_NUMBER` | Optional | Sender phone number / sender ID |
| `CORS_ORIGIN` | Optional | Allowed frontend origin if frontend & backend are deployed separately |

---

## 8. Deployment & Build Architecture

### 8.1 Web Live Deploy (Render — Recommended Single Service)
- **Repo:** Single GitHub repository (`main` branch).
- **Build Command:** `npm install`
- **Start Command:** `npm start` (`node server.js`)
- **Region:** Singapore (lowest latency from Bangladesh).
- **Static Serving:** `server.js` serves `frontend/` via `express.static`, eliminating CORS friction when hosted together.
- **Persistent Storage Note:** Because encrypted files live in **Cloudflare R2**, files survive Render Free Tier restarts/sleep cycles. (Metadata in `backend/data/` can optionally mirror/backup to a special encrypted R2 state key `meta/state.enc` on every write so even metadata persists cleanly across Render Free Tier cold restarts!)

### 8.2 Desktop Packaging (Electron JS)
- **Run Desktop Locally:** `npm run electron`
- **Build Windows `.exe`:** `npm run build:win` (`electron-builder --win`)
- **Output:** `dist/` folder containing Windows installer / portable `.exe` ready to share via GitHub Releases or Google Drive.
