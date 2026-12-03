# Phases — DocuAlert Implementation Roadmap

**Document Version:** 1.0  
**Strategy:** Incremental, milestone-driven delivery where every phase ends in a runnable, verified state. Update `Memory.md` after finishing each phase.

---

## Phase Overview

| Phase | Focus Area | Primary Outcome |
| --- | --- | --- |
| **Phase 1** | Project Foundation & Server Skeleton | Single-root repo initialized, Express server running, `.env.example`, `.gitignore`, base data storage & health route |
| **Phase 2** | Core Security — AES-256 Encryption & Cloudflare R2 | Mandatory in-memory AES-256-GCM encryption + private R2 upload/download/delete pipeline verified |
| **Phase 3** | Document CRUD, Metadata & Expiry Engine | Full Document API (`/api/documents`), Multer memory upload, auto status calculation (`Valid` / `Expiring Soon` / `Expired`), Renewal workflow |
| **Phase 4** | Smart Reminder & Multi-Channel Notifications | Category/type priority intelligence, hourly scheduler, In-App, Email (Nodemailer), High-Priority SMS (live + demo audit), User Profile API |
| **Phase 5** | Frontend Design System & Core UI Shell | `tokens.css`, `base.css`, `components.css`, navigation shell, theme support, shared `config.js` / `api.js` / `ui.js`, Expiry Dashboard (`index.html`) |
| **Phase 6** | Guided Upload, Secure Gallery, Reminders & Settings UI | `upload.html`, `gallery.html` (decrypted viewer + sensitive guard), `reminders.html`, `settings.html`, notification drawer & quick renew modal |
| **Phase 7** | Electron JS Desktop Application | `desktop/main.js` + `preload.js`, embedded backend launch, System Tray background mode, native OS notifications, `.exe` build via `electron-builder` |
| **Phase 8** | Testing, Render Live Deployment & Varsity Presentation Prep | End-to-end verification, Render Singapore live deploy, GitHub repo polish, `README.md`, Supervisor demo checklist |

---

## Phase 1: Project Foundation & Server Skeleton

**Goal:** Establish the single-root Node.js workspace and verify the base HTTP server, configuration, and JSON persistence layer.

### Tasks
1. Initialize single root `package.json` with scripts (`start`, `dev`, `electron`, `build:win`) and core dependencies (`express`, `dotenv`, `multer`, `@aws-sdk/client-s3`, `nodemailer`, `cors`).
2. Create `.gitignore` (`node_modules/`, `.env`, `dist/`, `*.log`, `.DS_Store`) and `.env.example` listing all required keys without real values.
3. Create folder structure: `frontend/`, `backend/config/`, `backend/middleware/`, `backend/routes/`, `backend/utils/`, `backend/services/`, `backend/data/`, `desktop/`.
4. Implement `backend/config/constants.js` (categories, document types, priority rules, smart type→priority mappings, allowed MIME types, max file size).
5. Implement `backend/utils/storage.js` (atomic JSON file reader/writer with default bootstrapping for `documents.json`, `reminders.json`, `notifications.json`, `user.json`).
6. Implement `backend/middleware/errorHandler.js` and `server.js` (Express setup, `process.env.PORT || 3000`, static serving for `frontend/`, `GET /api/health`).

### Verification (Definition of Done)
- [ ] `npm install` succeeds cleanly from the root folder.
- [ ] `npm start` starts the server without errors using `process.env.PORT || 3000`.
- [ ] `GET /api/health` returns `200 OK` with JSON status flags (and zero leaked secrets).

---

## Phase 2: Core Security — AES-256 Encryption & Cloudflare R2

**Goal:** Build and verify the mandatory encryption and private cloud storage layer before any document endpoints are exposed.

### Tasks
1. Implement `backend/utils/encryption.js`:
   - Validate `process.env.ENCRYPTION_KEY` (256-bit key support).
   - `encryptBuffer(plainBuffer)` using `aes-256-gcm` with fresh 12-byte random IV → returns `{ encryptedBuffer, iv, authTag }`.
   - `decryptBuffer(encryptedBuffer, iv, authTag)` → returns original plaintext buffer or throws structured `DECRYPTION_FAILED`.
2. Implement `backend/utils/r2.js`:
   - Configure `S3Client` pointing to `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` with `region: 'auto'`.
   - `uploadEncryptedFile(key, encryptedBuffer)` with `ContentType: 'application/octet-stream'`.
   - `downloadEncryptedFile(key)` returning a `Buffer`.
   - `deleteEncryptedFile(key)` permanently removing the object from R2.
3. Implement `backend/middleware/upload.js`:
   - Multer configured strictly with `multer.memoryStorage()`, 10 MB size cap, and MIME validation (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`).
4. Implement `backend/middleware/auth.js`:
   - Owner PIN/session check for protected document decryption (supports optional vault lock enabled in Settings).

### Verification (Definition of Done)
- [ ] Round-trip test: sample image buffer → `encryptBuffer` → ciphertext differs completely from plaintext → `decryptBuffer` matches original byte-for-byte.
- [ ] Tampering test: modifying 1 byte of ciphertext or authTag causes `decryptBuffer` to reject cleanly.
- [ ] R2 test (with valid `.env`): upload encrypted blob → verify private object exists in bucket → download & decrypt → delete object cleanly.
- [ ] Zero files written to local disk during upload/download.

---

## Phase 3: Document CRUD, Metadata & Expiry Engine

**Goal:** Deliver complete backend document management, status automation, dashboard aggregation, and expired-document renewal.

### Tasks
1. Implement `backend/utils/dateStatus.js`:
   - Timezone-safe day difference calculation (`daysRemaining`).
   - Status resolver (`Expired`, `Expiring Soon`, `Valid`) based on `expiryDate` and priority window.
2. Implement `backend/routes/documents.js`:
   - `POST /api/documents` — Validate fields → encrypt in RAM → upload to R2 → persist metadata → auto-create reminder if `reminderNeeded === true`.
   - `GET /api/documents` — Filter by `status`, `category`, `priority`, `sensitive`, search query `q`; sort soonest-expiring first by default.
   - `GET /api/documents/dashboard` — Aggregated counts (`total`, `expired`, `expiringSoon`, `valid`), `expiredDocs`, `upcomingDocs`, and `highPriorityDocs`.
   - `GET /api/documents/:id` — Single document metadata with computed status.
   - `GET /api/documents/:id/file` — Fetch encrypted blob from R2 → decrypt in RAM → stream with `Content-Type` & `Cache-Control: no-store`.
   - `PUT /api/documents/:id` — Update metadata and optionally replace R2 file (deleting old R2 object after new upload succeeds).
   - `POST /api/documents/:id/renew` — Update `issueDate`, `expiryDate`, optional new scan, clear old reminder sent milestones, recompute status → `Valid`.
   - `DELETE /api/documents/:id` — Delete R2 object + metadata + associated reminders.
3. Wire `/api/documents` into `server.js`.

### Verification (Definition of Done)
- [ ] Creating, listing, filtering, viewing (decrypted), editing, renewing, and deleting a document all work end-to-end via API.
- [ ] Deleting a document removes its encrypted blob from Cloudflare R2.
- [ ] Expired document automatically becomes `Valid` after `POST /api/documents/:id/renew`.

---

## Phase 4: Smart Reminder Engine & Multi-Channel Notifications

**Goal:** Implement priority-aware reminder intelligence, hourly background scanning, User Profile management, Email alerts, and High-Priority SMS alerts.

### Tasks
1. Implement `backend/routes/user.js`:
   - `GET /api/user` & `PUT /api/user` for Name, Email, Mobile Number, Vault Lock PIN (hashed via `scrypt`), and notification preferences.
   - `POST /api/user/auth` to unlock sensitive/vault view.
2. Implement `backend/services/notification.js`:
   - **In-App Writer:** Saves notification record to `notifications.json` with channel delivery metadata (`inApp`, `email`, `sms`, `desktopPending: true`).
   - **Email Sender (Nodemailer):** Styled HTML + plain-text expiry email using `EMAIL_USER` & `EMAIL_PASS` (Gmail App Password). Gracefully logs if unconfigured.
   - **High-Priority SMS Sender:** Sends concise mobile SMS containing document name + expiry date when `priority === 'High'`. Supports real SMS provider when configured (`SMS_API_KEY`) and structured **Demo / Simulation Audit Log** when unset so the supervisor can inspect exact SMS triggers live.
3. Implement `backend/services/reminder.js`:
   - Smart recommendation logic: maps `documentType` + `category` → suggested `priority`, milestone schedule (`High`, `Medium`, `Low`), and notification channels.
   - `checkExpiringDocuments()`: scans all active reminders, checks milestone eligibility, prevents duplicate sends per milestone, triggers `notification.js`.
   - Startup execution + hourly `setInterval(checkExpiringDocuments, 60 * 60 * 1000)` wired in `server.js`.
4. Implement `backend/routes/reminders.js` & `backend/routes/notifications.js`:
   - Smart suggest endpoint (`POST /api/reminders/suggest`), reminder CRUD, manual `POST /api/reminders/run-check`, notification list, mark-read, `/desktop-pending`, and `POST /api/notifications/test`.

### Verification (Definition of Done)
- [ ] `POST /api/reminders/suggest` returns `High` + Email/In-App/Desktop/SMS for Passport/NID/Driving License, `Medium` for Vehicle docs, `Low` for Personal/Other.
- [ ] Adding a test document expiring tomorrow and calling `POST /api/reminders/run-check` creates an In-App notification, marks `desktopPending`, attempts Email (if configured), and logs/sends SMS for High priority.
- [ ] Running `run-check` a second time does NOT create duplicate spam alerts for the same milestone.

---

## Phase 5: Frontend Design System & Expiry Dashboard

**Goal:** Implement the visual design system (`Design.md`) in clean vanilla CSS and build the primary Expiry Dashboard (`index.html`).

### Tasks
1. Create `frontend/css/tokens.css`, `frontend/css/base.css`, and `frontend/css/components.css` strictly adhering to `Design.md` (colors, Light/Dark themes, typography, status badges, responsive sidebar + mobile nav).
2. Create `frontend/js/config.js` (dynamic `API_BASE_URL`), `frontend/js/api.js` (centralized fetch + error handling), and `frontend/js/ui.js` (shared shell, active navigation, notification bell dropdown, toast notifications, theme toggle).
3. Build `frontend/index.html` & `frontend/js/dashboard.js`:
   - 4 KPI Cards: Total Documents, Expired, Expiring Soon, Valid.
   - Urgent Expired Action Banner with direct **"Renew Now"** modal trigger.
   - Upcoming Expiries table/list sorted soonest-first with countdown pills and category/sensitivity badges.
   - High-Priority Watchlist panel displaying active **Email + SMS** protection indicators.
   - Quick "Check Reminders Now" & "+ Upload Document" CTAs.

### Verification (Definition of Done)
- [ ] Dashboard loads live data from `/api/documents/dashboard` with zero console errors.
- [ ] Expired, Expiring Soon, and Valid states are visually unmistakable and WCAG AA legible in both Light and Dark themes.
- [ ] Responsive layout works cleanly at 1440px desktop, 1024px Electron default window, and 375px mobile width.

---

## Phase 6: Guided Upload, Secure Gallery, Reminders & Settings UI

**Goal:** Complete all remaining user-facing pages so every core workflow works seamlessly in the browser.

### Tasks
1. **Guided Upload (`frontend/upload.html` + `frontend/js/upload.js`):**
   - Drag-and-drop / file picker with local client-side image preview before encryption.
   - Step-by-step metadata controls: Reminder Needed (`Yes`/`No`), Document Type, Sensitivity (`Sensitive` / `Non-sensitive`), Category, Issue & Expiry Dates, Smart-suggested Priority badge (auto-updates as Type/Category changes), and Connection/Relation Note.
   - Clear visual indicator: *"Protected with AES-256 Encryption → Private Cloudflare R2"*.
2. **Secure Gallery (`frontend/gallery.html` + `frontend/js/gallery.js`):**
   - Filter bar (Status, Category, Sensitivity, Priority, Search).
   - Sensitive documents display a frosted/masked card state with a shield icon until explicitly opened by owner.
   - Decrypted Document Modal Viewer (supports images & PDF preview, metadata summary, Edit, Renew, and Delete with confirmation dialog).
3. **Smart Reminders (`frontend/reminders.html` + `frontend/js/reminders.js`):**
   - Smart Add Reminder form that calls `/api/reminders/suggest` live to display why a priority and channel set (including SMS for High) were recommended.
   - Active reminders list + Notification & SMS Delivery Audit History panel.
4. **Settings & User Profile (`frontend/settings.html` + `frontend/js/settings.js`):**
   - Edit Name, Email, Mobile Number (for SMS alerts), and optional Vault PIN lock.
   - System status panel (AES-256 active, Cloudflare R2 connected, Email status, SMS status) + **"Send Test Alert"** button.

### Verification (Definition of Done)
- [ ] User can upload a sensitive Passport scan, see it masked in Secure Gallery, open & decrypt it in the modal, renew it when expired, and delete it completely.
- [ ] All user-entered strings are safely escaped (no XSS via document name or connection notes).
- [ ] All forms show clear validation errors and toast feedback.

---

## Phase 7: Electron JS Desktop Application

**Goal:** Wrap DocuAlert into a native Windows desktop app with background tray operation and native OS notifications.

### Tasks
1. Create `desktop/preload.js` exposing a minimal, safe `window.docuAlertDesktop` bridge via `contextBridge`.
2. Create `desktop/main.js`:
   - Launches embedded Express backend (or connects to configured live URL) and waits until `/api/health` is ready before showing `BrowserWindow`.
   - Adds Windows **System Tray** icon with menu (`Open DocuAlert`, `Check Expiries Now`, `Quit`) so closing the window keeps reminders active in the background.
   - Polls `/api/notifications/desktop-pending` periodically and triggers native Electron `new Notification({ title, body })` alerts (clicking notification focuses the app).
3. Add app icon asset in `desktop/assets/` and configure `"build"` metadata in root `package.json` for `electron-builder`.
4. Verify `npm run electron` locally and build `.exe` with `npm run build:win`.

### Verification (Definition of Done)
- [ ] `npm run electron` opens the desktop app showing the full DocuAlert UI.
- [ ] Minimizing/closing to tray keeps background checks alive and fires a real Windows desktop notification for an expiring test document.
- [ ] `npm run build:win` generates a working `.exe` inside `dist/`.

---

## Phase 8: Testing, Render Live Deployment & Varsity Presentation Prep

**Goal:** Polish documentation, deploy the web version live on Render, and verify every demo scenario for the supervisor.

### Tasks
1. Write a clear root `README.md` (overview, features, stack, `.env` setup, local web & Electron run instructions, Render deploy instructions).
2. Run full pre-deploy verification checklist:
   - No hardcoded `PORT`, no hardcoded `localhost` URLs, `.env` excluded from Git, `.env.example` accurate.
   - Smoke-test Upload → AES-256 → R2 → Decrypt → Reminder → Renew → Delete.
3. Push repository to GitHub (`main` branch).
4. Deploy Web Service on Render (Singapore region, `npm install`, `npm start`) and configure Render Environment Variables (`ENCRYPTION_KEY`, `R2_*`, `NODE_ENV=production`, optional `EMAIL_*` & `SMS_*`).
5. Test live URL (`https://docualert.onrender.com`) across all checklist items in `docualert-live-deploy.md` Section 10.
6. Optionally upload the built Electron `.exe` to GitHub Releases / Google Drive and update `Memory.md` as 100% Complete.

### Verification (Definition of Done)
- [ ] Live Render URL loads Dashboard, uploads & encrypts a test file to Cloudflare R2, decrypts it back cleanly, and shows High-priority Email + SMS notification readiness.
- [ ] All 10 items in the Final Live Check pass.
