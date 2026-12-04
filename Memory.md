# Memory — DocuAlert Living Project State

> **Purpose:** This file is the single source of truth for current progress, active files, architectural decisions, and next steps.  
> **Rule:** **UPDATE THIS FILE REGULARLY** — at the end of every coding session, every completed phase, or whenever switching active files.

---

## 1. Current Status Snapshot

- **Last Updated:** 2026-12-04
- **Current Branch:** `feature/docualert`
- **Current Phase:** **Phase 7 Complete** → Ready to start **Phase 8: Testing, Render Live Deployment & Varsity Presentation Prep**
- **Overall Progress:** `7 / 8` Coding Phases Completed (`Pre-coding docs: 6 / 6 Complete` — **Web App + Electron Windows `.exe` Complete!**)
- **Active File Being Worked On:** `None` (Next up: `README.md`, end-to-end pre-deploy verification, Render Singapore live deploy)
- **Current Blocker(s):** Local `.env` / Render environment variables (`ENCRYPTION_KEY`, `R2_*`, optional `EMAIL_*` & `SMS_*`) needed for live cloud deployment verification in Phase 8.

---

## 2. Phase Tracker

| Phase | Name | Status | Notes |
| --- | --- | --- | --- |
| **Phase 0** | Pre-Coding Documentation (`PRD`, `Architecture`, `Rules`, `Phases`, `Design`, `Memory`) | **Done** | All 6 planning documents created from `docualert-details.md` & `docualert-live-deploy.md` |
| **Phase 1** | Project Foundation & Server Skeleton | **Done** | Root `package.json`, `.gitignore`, `.env.example`, folder scaffold, `constants.js`, atomic `storage.js`, `errorHandler.js`, `server.js`, starter `public/index.html` — verified (`npm audit` 0 vulnerabilities, `/api/health` 200 OK) |
| **Phase 2** | Core Security — AES-256 Encryption & Cloudflare R2 | **Done** | `encryption.js` (AES-256-GCM + unique 12-byte IV), `r2.js` (private S3-compatible client), `upload.js` (memoryStorage + magic-byte signature validation), `auth.js` (scrypt PIN + vault sessions), startup fail-fast checks — verified |
| **Phase 3** | Document CRUD, Metadata & Expiry Engine | **Done** | `dateStatus.js` (timezone-safe status), `documentService.js` (CRUD + AES-256/R2 + dashboard aggregation + renewal), `routes/documents.js` (8 REST endpoints), mounted in `server.js` — verified |
| **Phase 4** | Smart Reminder Engine & Multi-Channel Notifications | **Done** | `routes/user.js` (profile + Vault PIN auth), `services/notification.js` (In-App, Desktop queue, Nodemailer Email, High-Priority SMS live + demo audit), `services/reminder.js` (smart suggestions, deduplication, hourly scheduler), `routes/reminders.js`, `routes/notifications.js`, mounted in `server.js` — verified |
| **Phase 5** | Frontend Design System & Expiry Dashboard | **Done** | `tokens.css` (Light/Dark), `base.css` (responsive shell), `components.css`, `config.js`, `api.js`, `ui.js` (theme, drawer, live bell, toasts, modals), `index.html` & `dashboard.js` (KPIs, Expired Banner, Quick Renew Modal, High-Priority Email+SMS Watchlist) — verified |
| **Phase 6** | Guided Upload, Secure Gallery, Reminders & Settings UI | **Done** | `upload.html`/`upload.js` (dropzone + Smart Priority + AES-256/R2 strip), `gallery.html`/`gallery.js` (sensitive privacy shield + Vault PIN unlock + decrypted viewer/edit/renew/delete), `reminders.html`/`reminders.js` (smart add + High-Priority SMS audit log), `settings.html`/`settings.js` (profile, PIN lock, health tiles, test alert) — verified |
| **Phase 7** | Electron JS Desktop Application | **Done** | `electron/assets/icon.png` & `icon.ico`, hardened `preload.js` (`contextIsolation: true`), `main.js` (embedded Express launcher, System Tray background mode, Windows native OS notifications), `electron-builder` config — verified live Electron launch (`ELECTRON_SMOKE_OK`) + built `dist/DocuAlert-1.0.0-win-x64.exe` (106.28 MB) |
| **Phase 8** | Testing, Render Live Deployment & Varsity Presentation Prep | **Next** | `README.md`, full E2E verification, Render Singapore deploy guide & checklist |

---

## 3. Completed Work Log

### 2026-12-04 — Pre-Coding Specification & Planning Suite
- Reviewed source specifications: `docualert-details.md` and `docualert-live-deploy.md`.
- Created `PRD.md` — full requirements, personas, guided upload options, AES-256 + R2 security, smart priority reminders, supervisor-requested High-priority SMS feature, data model, user flows, and acceptance criteria.
- Created `Architecture.md` — fixed stack, system & sequence diagrams, single-root folder layout, full REST API contract, AES-256-GCM + Cloudflare R2 pipeline, env variables, and Render + Electron deployment architecture.
- Created `Rules.md` — approved whitelist libraries, prohibited frameworks/patterns, coding conventions, backend/frontend error handling, and strict AI boundaries.
- Created `Phases.md` — 8 incremental, independently verifiable phases from setup to live Render deployment and Electron `.exe` build.
- Created `Design.md` — "Vault Trust & Expiry Clarity" design system, Light/Dark CSS custom property tokens, semantic expiry palette, typography (`Plus Jakarta Sans`, `Inter`, `JetBrains Mono`), layout grid, and accessibility rules.
- Created `Memory.md` — initialized living progress tracker.
- Connected local Git repository (`main` branch) to private GitHub remote `https://github.com/shantopaul/DocuAlert.git` and pushed initial documentation suite.

### 2026-12-04 — Phase 1: Project Foundation & Server Skeleton (`feature/docualert`)
- Initialized root `package.json`, `.gitignore`, and `.env.example`; installed core dependencies (`express`, `dotenv`, `multer@2.x`, `@aws-sdk/client-s3`, `nodemailer@10.x`, `cors`) with `0` `npm audit` vulnerabilities.
- Scaffolded directory structure (`public/css`, `public/js`, `backend/config`, `backend/middleware`, `backend/routes`, `backend/utils`, `backend/services`, `backend/data`, `electron/assets`) and implemented immutable domain constants in `backend/config/constants.js`.
- Implemented serialized atomic JSON persistence layer in `backend/utils/storage.js` (auto-bootstraps `documents.json`, `reminders.json`, `notifications.json`, `user.json`).
- Implemented `AppError`, `asyncHandler`, `notFoundHandler`, and centralized JSON `errorHandler` in `backend/middleware/errorHandler.js`.
- Implemented Express server entry point in `server.js` (honors `process.env.PORT || 3000`, serves `public/`, exposes `GET /api/health` with safe boolean readiness flags) and starter `public/index.html`.
- Verified all Phase 1 tasks via automated assertions (constants, 10 concurrent atomic writes, `/api/health` 200 OK, `/api/unknown` 404 JSON, malformed JSON 400 handling, static `/` 200 OK, and live `PORT=4123 node server.js` smoke test).

### 2026-12-04 — Phase 2: Core Security — AES-256 Encryption & Cloudflare R2 (`feature/docualert`)
- Implemented `backend/utils/encryption.js` (`aes-256-gcm`, 256-bit key validation, unique random 12-byte IV per upload, 16-byte GCM auth tag tamper detection, zero secret leakage).
- Implemented `backend/utils/r2.js` (`@aws-sdk/client-s3` targeting private Cloudflare R2 endpoint, `vault/<docId>/<timestamp>.enc` opaque keys, `application/octet-stream` uploads, stream-to-Buffer downloads, permanent deletes, and `checkR2Connection`).
- Implemented `backend/middleware/upload.js` (strict `multer.memoryStorage()`, 10 MB limit, MIME allowlist, and JPEG/PNG/WebP/PDF magic-byte signature verification — zero local disk writes).
- Implemented `backend/middleware/auth.js` (`scrypt` + `timingSafeEqual` owner Vault PIN verification, expiring bearer session tokens, and `requireVaultAccess` middleware).
- Wired `encryption.js` & `r2.js` checks into `server.js` health flags and production fail-fast startup validation.
- Verified all Phase 2 security requirements via automated test suite (AES-256-GCM round-trip, IV uniqueness, 1-byte ciphertext & authTag tamper rejection, wrong/missing key rejection, mock R2 S3 upload/download/delete/404, memory-only multipart upload, spoofed MIME & >10 MB rejection, Vault PIN & session auth, production fail-fast check).

### 2026-12-04 — Phase 3: Document CRUD, Metadata & Expiry Engine (`feature/docualert`)
- Implemented `backend/utils/dateStatus.js` (strict `YYYY-MM-DD` UTC-midnight parser, timezone-safe `getDaysRemaining`, priority-aware `computeDocumentStatus`, sanitized `toPublicDocument`, and `sortSoonestExpiringFirst`).
- Implemented `backend/services/documentService.js` (metadata validation, smart defaults, AES-256-GCM + R2 upload/decrypt/replace/delete orchestration with rollback protection, auto-synced reminder records, dashboard aggregation, and expired-document renewal with milestone reset).
- Implemented `backend/routes/documents.js` exposing all 8 `/api/documents` endpoints (`GET /dashboard`, `GET /`, `POST /`, `GET /:id`, `GET /:id/file` with `requireVaultAccess` + `Cache-Control: no-store`, `PUT /:id`, `POST /:id/renew`, `DELETE /:id`) and mounted in `server.js`.
- Verified all Phase 3 endpoints end-to-end (upload, encryption, filtering, soonest-first sorting, dashboard KPIs, decrypted file streaming, file replacement + old R2 cleanup, renewal transitioning `Expired → Valid` + milestone reset, R2 + reminder deletion, and live `server.js` mount check).

### 2026-12-04 — Phase 4: Smart Reminder Engine & Multi-Channel Notifications (`feature/docualert`)
- Implemented `backend/routes/user.js` (`GET/PUT /api/user` with email/mobile validation & scrypt PIN hashing, `POST /api/user/auth` session issuance, `POST /api/user/lock`).
- Implemented `backend/services/notification.js` (In-App notification writer, Electron desktop queue, Nodemailer styled HTML/text Email sender, and Supervisor-requested High-Priority SMS sender supporting Twilio live API + Demo Audit Log fallback with non-blocking error isolation).
- Implemented `backend/services/reminder.js` (smart type/category priority recommendation engine, reminder CRUD synchronized with documents, milestone deduplication engine, hourly + startup scheduler with clean shutdown).
- Implemented `backend/routes/reminders.js` (`POST /suggest`, `POST /run-check`, `GET/POST/PUT/DELETE`) and `backend/routes/notifications.js` (`GET /`, `GET /desktop-pending`, `PATCH /read-all`, `PATCH /:id/read`, `POST /test`), mounted all in `server.js`.
- Verified all Phase 4 features end-to-end (user profile/PIN auth, smart suggestions for High/Medium/Low, run-check triggering alerts with zero duplicate spam on repeat run, atomic Electron desktop queue consumption, High-priority SMS demo audit log, injected live Email/SMS dispatch, and non-blocking SMTP/SMS failure isolation).

### 2026-12-04 — Phase 5: Frontend Design System & Expiry Dashboard (`feature/docualert`)
- Implemented pure vanilla CSS design system from `Design.md`: `public/css/tokens.css` (Light + Dark `[data-theme="dark"]` tokens), `public/css/base.css` (responsive desktop sidebar + sticky topbar + mobile slide-over drawer), and `public/css/components.css` (KPI cards, Expired Banner, badges, channel chips, tables, watchlist, modals, notification drawer, forms, toasts).
- Implemented shared frontend core: `public/js/config.js` (dynamic `API_BASE_URL`, zero hardcoded localhost), `public/js/api.js` (centralized fetch + Bearer vault token + Blob decryption client), and `public/js/ui.js` (XSS-safe escaping, theme persistence, live notification bell & drawer, AES-256 + R2 sidebar health pill, toasts, modals).
- Built Expiry Dashboard in `public/index.html` and `public/js/dashboard.js` featuring 4 clickable KPI cards, Urgent Expired Action Callout Banner, Expiry Radar table with status tabs & live search, High-Priority Watchlist with active Email + SMS indicators, Category counts, manual Check Reminders CTA, and Quick Renew Modal.
- Verified all Phase 5 assets (`200 OK` + MIME types), zero hardcoded localhost URLs, all 29 dashboard DOM refs + 13 shell DOM refs matched in `index.html`, Light/Dark CSS tokens, and responsive breakpoints.

### 2026-12-04 — Phase 6: Guided Upload, Secure Gallery, Reminders & Settings UI (`feature/docualert`)
- Extended `public/css/components.css` with drag-drop zone, security assurance strip, radio choice cards, smart suggestion box, gallery grid, frosted sensitive privacy shields, decrypted viewer canvas, SMS audit payload bubbles, and settings status tiles.
- Built `public/upload.html` + `public/js/upload.js` with drag-and-drop preview, all guided upload choices (Reminder Needed, Type, Sensitivity, Category, Dates, Priority, Connection Note), live Smart Priority & SMS channel preview, and multipart AES-256 + R2 upload.
- Built `public/gallery.html` + `public/js/gallery.js` with multi-facet filter bar, frosted Sensitive card privacy shields, on-demand decrypted image/PDF modal viewer with automatic Blob URL revocation, seamless Owner Vault PIN unlock modal on `401 VAULT_LOCKED`, Edit modal, Renew modal, and permanent R2 Delete confirmation modal.
- Built `public/reminders.html` + `public/js/reminders.js` with Smart Add Reminder builder, Active Reminders table (pause/resume/remove), manual Check Reminders trigger, and Notification & High-Priority SMS Delivery Audit Log displaying exact SMS payloads.
- Built `public/settings.html` + `public/js/settings.js` with Owner profile & alert contacts (Email + Mobile SMS), channel toggles, Vault PIN lock management, live `/api/health` security tiles, and Send Test High-Priority Alert button.
- Verified all 5 HTML pages & 5 JS controllers (`200 OK`, 172 page DOM refs + 65 shared shell refs matched, zero hardcoded `localhost`, zero browser `alert()`/`confirm()`).

### 2026-12-04 — Phase 7: Electron JS Desktop Application (`feature/docualert`)
- Generated 256×256 DocuAlert Vault Shield desktop icons (`electron/assets/icon.png` and `electron/assets/icon.ico`).
- Implemented hardened `electron/preload.js` using `contextBridge.exposeInMainWorld('docuAlertDesktop', ...)` with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- Implemented `electron/main.js` with single-instance lock, writable `userData` storage when packaged, embedded Express backend launcher (with optional `DOCUALERT_REMOTE_URL` remote mode), Windows System Tray background operation (hide-to-tray on close), and 30-second `/api/notifications/desktop-pending` native OS Notification polling.
- Added `electron` + `electron-builder` `devDependencies` (production `npm audit --omit=dev` remains `0` vulnerabilities) and configured `package.json` `"build"` for portable Windows x64 `.exe` packaging.
- Verified real Electron runtime launch (`ELECTRON_SMOKE_OK` with `DocuAlert — Expiry Dashboard` & `/api/health === "ok"`) and built standalone `dist/DocuAlert-1.0.0-win-x64.exe` (106.28 MB, gitignored).

### 2026-12-04 — Root Folder Standardization (`backend/`, `frontend/`, `desktop/`)
- Renamed `public/` → `frontend/` and `electron/` → `desktop/` via `git mv` so root directories read cleanly as `backend/`, `frontend/`, and `desktop/`.
- Updated `server.js` static path (`frontend/`), `package.json` scripts (`desktop` & `electron` → `desktop/main.js`) and `electron-builder` file/icon paths, plus updated `Architecture.md`, `Rules.md`, `Design.md`, and `Phases.md`.
- Verified web server static serving (`200 OK` on all 5 pages + assets) and live Electron smoke test (`desktop/main.js` → `ELECTRON_SMOKE_OK`).
- Created comprehensive root `README.md` documenting full project overview, features, fixed stack, AES-256 + Cloudflare R2 pipeline, `backend/`/`frontend/`/`desktop/` structure, Smart Priority matrix, REST API reference, local setup, Electron `.exe` build, Render deploy guide, and security summary.

### 2026-12-04 — Professional Login & Sign Up Authentication System (`feature/docualert`)
- Added `users` store in `backend/utils/storage.js` and implemented `backend/services/authService.js` (`scrypt` + random salt password hashing, `timingSafeEqual` verification, HMAC-SHA256 signed session tokens with 7-day / 24-hour TTL and logout revocation).
- Added `/api/auth` routes (`GET /status`, `POST /signup`, `POST /login`, `GET /me`, `POST /logout`) and enforced `requireAuth` + per-user data isolation across `/api/documents`, `/api/reminders`, `/api/notifications`, and `/api/user` (keeping `X-Vault-Token` separate for optional Vault PIN Lock).
- Built split-screen SaaS Vault Login & Sign Up page (`frontend/login.html`, `frontend/css/auth.css`, `frontend/js/auth.js`) with Light/Dark theme switcher, segmented Sign In / Create Account tabs, password visibility toggles, live 4-level password strength meter, and confirm-password matching.
- Updated `frontend/js/api.js`, `frontend/js/ui.js`, and `frontend/css/base.css` with automatic session guard redirection (`login.html?next=...`), logged-in user avatar/profile card, and Sign Out button across all 5 app pages.
- Verified full auth lifecycle (401 guard, signup, duplicate rejection, login, multi-user isolation, Vault PIN separation, logout revocation, 30 `auth.js` DOM bindings, and live Electron smoke test).

### 2026-12-04 — Cloudflare D1 Serverless SQLite Integration (`feature/docualert`)
- Implemented `backend/utils/d1.js` using Cloudflare's official D1 HTTP REST API (zero extra npm packages) with automatic schema creation for 5 relational SQLite tables: `users`, `documents`, `reminders`, `notifications`, and `app_settings`.
- Integrated D1 seamlessly into `backend/utils/storage.js` (uses Cloudflare D1 SQLite automatically when `D1_DATABASE_ID` + `CLOUDFLARE_API_TOKEN` are set, with atomic local JSON fallback for isolated tests / offline mode).
- Exposed `d1Configured` and `databaseProvider` in `GET /api/health` (`server.js`) and updated `.env.example` & `README.md`.
- Configured local `.env` with `docualert-db` and ran live SQL verification (all 5 tables created in Cloudflare D1, live Signup/Login/Cleanup passed, `/api/health` reports `databaseProvider: "cloudflare-d1-sqlite"`).

### 2026-12-04 — Guided Upload UI/UX, Brand Color & Mobile Optimization (`feature/docualert`)
- Added `.upload-hero` with Deep Navy → Teal → Secure Emerald brand styling (`--hero-gradient`) and an interactive 3-step progress bar (`upload-step-1`, `upload-step-2`, `upload-step-3`) in `frontend/upload.html` and `frontend/js/upload.js`.
- Upgraded `.dropzone` and `#file-preview-box` in `frontend/css/components.css` and `frontend/upload.html` with gradient tint hover/dragover feedback, format pills (`JPG`, `PNG`, `WebP`, `PDF`, `Max 10 MB`), `.is-has-file` state, and touch-friendly `Replace` / `Remove` actions.
- Added quick one-tap Document Type preset chips (`#doc-type-chips`) synced two-way with `#doc-type` and horizontal mobile chip scrolling, enhanced `.choice-card` radio indicators (`min-height: 60px`), WCAG-checked `.btn-vault-submit` brand gradient button, `16px` mobile inputs to avoid auto-zoom, and full-width stacked mobile submit bar above `.mobile-bottom-nav`.
- Verified `node --check frontend/js/upload.js`, CSS brace balance (`tokens.css`: 3, `components.css`: 275), all 26 `upload.js` DOM bindings, and `200 OK` responses on `/upload.html`, `/css/components.css`, and `/js/upload.js` from `server.js`.

### 2026-12-04 — Secure Gallery UI/UX, Brand Color & Mobile Optimization (`feature/docualert`)
- Added `.gallery-hero` with Deep Navy → Teal → Secure Emerald branding (`--hero-gradient`), live vault metrics (`#gallery-stat-total`, `#gallery-stat-sensitive`, `#gallery-stat-soon`, `#gallery-stat-expired`), and one-tap `Sensitive Only` toggle (`#hero-sensitive-toggle-btn`) in `frontend/gallery.html` and `frontend/js/gallery.js`.
- Added swipeable quick expiry status pills (`#gallery-status-pills`) synced two-way with `#filter-status`, compact 2-column mobile `.filter-bar` with full-width search and `16px` touch controls, status top-accent bars on `.doc-card` (`doc-card--expired`, `doc-card--soon`, `doc-card--valid`), `.doc-card-decrypt-btn` brand CTA, and mobile-optimized viewer/modal sizing in `frontend/css/components.css`.
- Verified `node --check frontend/js/gallery.js`, CSS brace balance (`tokens.css`: 3, `components.css`: 312), all 47 `gallery.js` DOM bindings, and `200 OK` responses on `/gallery.html`, `/css/components.css`, and `/js/gallery.js` from `server.js`.

### 2026-12-04 — Smart Reminders & SMS Audit UI/UX, Brand Color & Mobile Optimization (`feature/docualert`)
- Added `.reminders-hero` with Deep Navy → Teal → Secure Emerald branding (`--hero-gradient`), live metrics (`#rem-stat-active`, `#rem-stat-high`, `#rem-stat-paused`, `#rem-stat-logs`), and prominent `Run Reminder Check Now` + `Alert Settings` actions in `frontend/reminders.html` and `frontend/js/reminders.js`.
- Added mobile card stack (`#reminders-mobile-list`) synced with `#reminders-tbody` toggle/remove actions so phones avoid horizontal table scrolling, plus branded panel icons (`.reminder-panel-icon`), milestone pills (`#rem-smart-milestones`), `.btn-vault-submit`, `.watchlist-item--high` SMS audit accents, and responsive `.audit-filter-group` touch buttons in `frontend/css/components.css`.
- Verified `node --check frontend/js/reminders.js`, CSS brace balance (`tokens.css`: 3, `components.css`: 325), all 19 `reminders.js` DOM bindings, and `200 OK` responses on `/reminders.html`, `/css/components.css`, and `/js/reminders.js` from `server.js`.

### 2026-12-04 — Settings & Security Profile UI/UX, Brand Color & Mobile Optimization (`feature/docualert`)
- Added `.settings-hero` with Deep Navy → Teal → Secure Emerald branding (`--hero-gradient`), live snapshot metrics (`#hero-status-aes`, `#hero-status-r2`, `#hero-status-pin`, `#hero-status-db`), and topbar `topbar-hide-mobile` polish in `frontend/settings.html` and `frontend/js/settings.js`.
- Upgraded `.toggle-row` checkboxes to sleek 44×24px pill switches with `--color-accent` active track, added `.reminder-panel-icon` panel headers, `.status-tile--ok` / `.status-tile--warn` highlights, `.btn-vault-submit` on `Save Settings`, `16px`/`44px+` mobile inputs, full-width mobile CTAs, and `prefers-reduced-motion` guard in `frontend/css/components.css`.
- Verified `node --check frontend/js/settings.js`, CSS brace balance (`tokens.css`: 3, `components.css`: 337), all 20 `settings.js` DOM bindings, and `200 OK` responses on `/settings.html`, `/css/components.css`, and `/js/settings.js` from `server.js`.

### 2026-12-04 — Decrypted Document Preview Modal Optimization (`feature/docualert`)
- Expanded `#viewer-modal` (`.modal--viewer` up to `980px` / `1340px` expanded via `#viewer-expand-btn`) with larger flush PDF stage (`.viewer-stage--pdf`, `height: clamp(340px, 56vh, 620px)`), `#toolbar=1&navpanes=0&view=FitH` PDF framing to hide the cramped sidebar thumbnail strip, `#viewer-pdf-bar` with `Open Full Tab` link (`#viewer-open-tab-link`) for mobile browsers, and click-to-zoom 1:1 image inspection (`is-zoomed`).
- Upgraded modal metadata (`#viewer-badges`, Countdown pill, conditional `Connection / Note`), `.btn-vault-submit` download button, and stacked 2-column mobile footer/meta styling in `frontend/gallery.html`, `frontend/js/gallery.js`, and `frontend/css/components.css`.
- Verified `node --check frontend/js/gallery.js`, CSS brace balance (`components.css`: 356), all 52 `gallery.js` DOM bindings, and `200 OK` on `/gallery.html`.

### 2026-12-04 — 20 MB File Upload Cap & 200 MB Vault Storage Counter (`feature/docualert`)
- Increased per-file upload cap from `10 MB` to `20 MB` (`UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024`) in `backend/config/constants.js` and `frontend/js/upload.js`, and added `200 MB` total user vault quota (`MAX_TOTAL_STORAGE_BYTES = 200 * 1024 * 1024`).
- Added `computeStorageSummary()`, `assertStorageQuota()` (`413 STORAGE_QUOTA_EXCEEDED` enforced on create, file replacement, and renewal before encryption/R2 upload), and `GET /api/documents/storage` (plus `storage` in `GET /api/documents/dashboard`) in `backend/services/documentService.js` and `backend/routes/documents.js`.
- Added live `Used` / `Free` storage progress bars to `frontend/upload.html` (`#upload-storage-card`, with client-side free-space check before upload) and `frontend/gallery.html` (`.hero-storage-strip`, plus per-document file size badges on cards), shared `DocuAlertUI.formatBytes()` in `frontend/js/ui.js`, `API.getStorageSummary()` in `frontend/js/api.js`, and updated `(max 20 MB)` in `frontend/index.html`.
- Verified `GET /api/documents/storage`, `UPLOAD_LIMITS` (`20 MB` / `200 MB`), `node --check` on all edited JS files, CSS braces (`components.css`: 370), all DOM bindings (`upload.js`: 32, `gallery.js`: 57), and HTTP `200` on `/upload.html` and `/gallery.html`.

### 2026-12-04 — Smart Date & Data Input Power-Bar Optimization (`feature/docualert`)
- Added `initDatePowerBars()`, `parseFlexibleDate()`, `addMonthsToIso()`, and `refreshDatePowerBars()` in `frontend/js/ui.js` (auto-wired on shell init & modal open across Upload, Gallery Edit/Renew, and Dashboard Renew):
  - **1-Tap Issue Presets:** `Today`, `-1 Yr`, `-5 Yr`, `Clear`, plus direct flexible paste & `Type DD/MM` inline parser (`DD/MM/YYYY`, `DD-MM-YYYY`, `DDMMYYYY`, `YYYY-MM-DD`, `15 Aug 2030`).
  - **1-Tap Validity Presets & Live Countdown:** `+6 Mo`, `+1 Yr`, `+2 Yr`, `+5 Yr`, `+10 Yr` calculated automatically from `Issue Date` (or `Today`), paired with a live semantic countdown & date-range error hint (`Valid`, `Expiring soon`, `Expired`, `Expiry Date cannot be earlier than Issue Date`).
- Added type-aware `DOC_NAME_PLACEHOLDERS` in `frontend/js/upload.js` and styled `.date-power-bar`, `.date-chip`, `.date-quick-type`, and `.date-live-hint` (with `16px` / `32px+` mobile touch styling) in `frontend/css/components.css`.
- Verified `parseFlexibleDate` unit tests (including leap/invalid calendar guard), `node --check` on `ui.js` & `upload.js`, CSS braces (`components.css`: 390), and HTTP `200` on `/js/ui.js` & `/css/components.css`.

### 2026-12-04 — Branded Pagination Across Reminders Audit, Reminders Table & Gallery (`feature/docualert`)
- Added shared `DocuAlertUI.paginate()` and `DocuAlertUI.renderPagination()` helpers in `frontend/js/ui.js` plus responsive `.pagination-bar` styles (brand Navy → Emerald active page buttons, `38px+` mobile touch buttons, page-size selector) in `frontend/css/components.css`.
- Wired pagination in `frontend/reminders.html` & `frontend/js/reminders.js` for **Notification & High-Priority SMS Delivery Log** (`#audit-pagination-bar`, default `5 / page`, options `5 / 10 / 20`, filter resets to page 1) and **Scheduled Reminders** (`#reminders-pagination-bar`, default `6 / page`, options `6 / 12 / 24`, synced across desktop table & mobile cards).
- Wired pagination in `frontend/gallery.html` & `frontend/js/gallery.js` (`#gallery-pagination-bar`, default `9 / page`, options `6 / 9 / 18`, resets to page 1 cleanly on search/filter changes).
- Verified `paginate()` unit tests, `node --check` on `ui.js` / `reminders.js` / `gallery.js`, CSS braces (`components.css`: 408), all DOM bindings (`reminders.js`: 21, `gallery.js`: 58), and HTTP `200` on `/reminders.html` & `/gallery.html`.

### 2026-12-04 — Custom Branded Calendar Popover Replacing Native Browser Popup (`feature/docualert`)
- Replaced the unstyled native gray calendar trigger with `.date-input-shell` + `.date-input-cal-btn` opening DocuAlert's custom `.doc-cal-popover` in `frontend/js/ui.js` and `frontend/css/components.css`:
  - **1-Click Month & Year Jump (`1950`–`2050`):** Instant dropdown navigation without clicking through years of monthly arrows, plus Navy → Emerald selected-date ring and Today outline.
  - **Integrated Flexible Entry & Clean Single-Line Presets:** Moved the `DD/MM/YYYY` / `15 Aug 2030` text box inside `.doc-cal-popover` so preset chips (`Today`, `-1 Yr`, `-5 Yr`, `Clear`, and `+6 Mo` .. `+10 Yr`) sit cleanly on a single compact line with zero field overlap or double-row clutter, plus centered mobile sheet backdrop support.
- Verified `ui.js` syntax + `parseFlexibleDate`/`paginate` helpers, CSS braces (`components.css`: 433), and HTTP `200` on `/js/ui.js` & `/css/components.css`.

### 2026-12-04 — Custom DocuAlert Vector Logo, Favicon Suite & Desktop Icons (`feature/docualert`)
- Designed bespoke Deep Vault Navy → Teal → Secure Emerald document-and-shield emblem (`frontend/assets/logo.svg`, `frontend/assets/favicon.svg`, `frontend/site.webmanifest`).
- Rendered 4× supersampled antialiased PNG and multi-resolution ICO assets (`frontend/favicon.ico`, `frontend/assets/favicon-32x32.png`, `frontend/assets/apple-touch-icon.png`, `frontend/assets/favicon-192x192.png`, `frontend/assets/favicon-512x512.png`, `desktop/assets/icon.png`, `desktop/assets/icon.ico`).
- Wired favicon/manifest links and `.brand-mark` (`assets/logo.svg`) across all 6 HTML pages (`index.html`, `upload.html`, `gallery.html`, `reminders.html`, `settings.html`, `login.html`) and updated `.brand-mark` container styles in `frontend/css/base.css` and `frontend/css/auth.css`.
- Visually verified `desktop/assets/icon.png` & `favicon-32x32.png`, checked CSS braces (`base.css`: 85, `auth.css`: 71), and confirmed HTTP `200` on all 12 static HTML + icon routes via `server.js`.

### 2026-12-04 — Windows Desktop `.exe` Build & Packaged Runtime Verification (`feature/docualert`)
- Updated `package.json` (`build.asarUnpack: ["desktop/assets/**"]`) and `desktop/main.js` (`resolveDesktopAsset()` + Windows `WINDOW_ICON_PATH` using `desktop/assets/icon.ico` alongside `icon.png` + `DOCUALERT_SMOKE_OUT` verification hook) so the new DocuAlert Swiss Vault logo & `.ico`/`.png` icons unpack cleanly outside ASAR for Win32 window, taskbar, tray, and toast notifications.
- Built portable Windows binary via `npm run build:win` producing `dist/DocuAlert-1.0.0-win-x64.exe` (~111.6 MB) and `dist/win-unpacked/DocuAlert.exe`.
- Verified Electron dev smoke test (`npx electron desktop/main.js`) and live packaged smoke tests on BOTH `dist/win-unpacked/DocuAlert.exe` (`EXIT=0`) and standalone `dist/DocuAlert-1.0.0-win-x64.exe` (`EXIT=0`, `healthStatus: "ok"`, `logoStatus: 200`, `iconExists: true`, `pngIconExists: true`, `isPackaged: true`).

### 2026-12-04 — Real NSIS Windows Installer & Live Cloud/Local Desktop App (`feature/docualert`)
- Added `nsis` Windows Installer target alongside `portable` in `package.json` (`oneClick: false`, `allowToChangeInstallationDirectory: true`, Desktop & Start Menu shortcuts, DocuAlert `icon.ico` for installer/uninstaller/header, producing `dist/DocuAlert-Setup-1.0.0-win-x64.exe` and `dist/DocuAlert-Portable-1.0.0-win-x64.exe`).
- Upgraded `desktop/main.js`, `desktop/preload.js`, and `frontend/js/ui.js` into a full production desktop app:
  - Added automatic Cloud/Local Vault mode manager (`https://docualert-7eym.onrender.com` default when installed without local `.env`, or Local Embedded Server) with Tray Menu `Vault Connection Mode` switcher persisted in `desktop-prefs.json`, branded Connecting/Offline fallback screen (`Retry Connection` / `Use Local Offline Vault`), and `safeLoadUrl()` handling Chromium `ERR_ABORTED` cleanly on unauthenticated `index.html` → `login.html` redirects.
  - Wired authenticated `docuAlertDesktop.setSessionToken(...)` sync between renderer (`ui.js`) and main process (`desktop/main.js`) so background tray polling and manual checks fire native Windows Toast notifications.
- Verified packaged binaries in BOTH modes (`dist/win-unpacked/DocuAlert.exe` Local `EXIT=0` + Cloud `EXIT=0`, plus `dist/DocuAlert-Portable-1.0.0-win-x64.exe` `EXIT=0`, `isPackaged: true`, `healthStatus: "ok"`, `iconExists: true`).

### 2026-12-04 — Executive GitHub `README.md` Upgrade (`feature/docualert`)
- Redesigned `README.md` with a centered SVG brand hero (`frontend/assets/logo.svg`), Shields.io status badges (`Live Demo`, `Node.js`, `Electron JS`, `Cloudflare R2 + D1`, `AES-256-GCM`), GitHub-native Mermaid encryption/architecture pipeline, updated project folder tree, collapsible 28-endpoint REST API & `.env` tables, `20 MB` / `200 MB` quota specs, custom calendar/viewer UX highlights, and real NSIS Windows Setup Installer (`DocuAlert-Setup-1.0.0-win-x64.exe`) instructions.
- Verified all 7 relative file references, all 8 GitHub heading anchors, and Mermaid syntax.

### 2026-12-04 — Team Alpha Academic Credits Section in `README.md` & Release `v1.0.0` (`main` + `feature/docualert`)
- Published GitHub Release `v1.0.0` (`DocuAlert-Setup-1.0.0-win-x64.exe` & `DocuAlert-Portable-1.0.0-win-x64.exe`) and updated GitHub About description, live Render homepage URL, and topics.
- Updated `README.md` bottom section (`13. Team Alpha & Academic Credits`) with DIU SE 235 / SE 236 course metadata, Instructor **Pranto Saha**, Section F1 / Batch 44, and all 5 Team Alpha members (IDs, `@diu.edu.bd` emails, and roles from `TeamAlpha_115_134_274_298_352.docx`).

### 2026-12-04 — Custom Production Domain Migration (`https://docualert.shantopaul.com`)
- Switched all production references, Electron desktop `LIVE_CLOUD_URL` & Tray Menu, `README.md` badges/links, `frontend/js/config.js` example, GitHub **About** homepage URL, and Release `v1.0.0` notes/installers exclusively to **`https://docualert.shantopaul.com`**.

---

## 4. Files Currently Being Worked On

- *(Phase 7 complete — ready to begin final Phase 8 polish, E2E test suite, and Render live deploy readiness!)*

| File | Phase | Status | Notes |
| --- | --- | --- | --- |
| `README.md` | Phase 8 | Next | Complete setup, AES-256 + Cloudflare R2 guide, Electron `.exe` guide, and Render Singapore deploy docs |
| `render.yaml` *(optional)* / Pre-deploy checks | Phase 8 | Next | Full E2E smoke test suite + Final Live Check verification |

---

## 5. Key Decisions & Constraints Log

1. **Storage Reconciliation (`docualert-details.md` overrides older local disk notes in `docualert-live-deploy.md`):** Uploaded document images/files MUST be AES-256-GCM encrypted in memory (`multer.memoryStorage()`) and stored strictly in a **private Cloudflare R2 bucket**—never in a local `uploads/` folder. This also solves Render Free Tier ephemeral disk resets.
2. **Encryption Cipher Choice:** Standardized on Node.js built-in `aes-256-gcm` with a fresh 12-byte random IV per file and stored 16-byte authTag for tamper detection.
3. **Supervisor-Requested SMS Feature:** High-priority documents trigger **Email + In-App + Desktop + SMS**. When `SMS_API_KEY` is configured, live SMS dispatches via gateway; when unconfigured during local/varsity demo, the SMS service records a full structured Demo Audit entry in notifications so the exact SMS trigger and payload remain demonstrable.
4. **Fixed Stack Discipline:** Vanilla HTML5, CSS3, ES6 JavaScript, Node.js (Express), Electron JS, AES-256, Cloudflare R2 inside a single root folder organized into `backend/`, `frontend/`, and `desktop/`. No React/Tailwind/external DB frameworks.

---

## 6. Environment & Credentials Readiness Checklist

- [x] Node.js v18/v20+ installed locally (verified `v24.22.1`, npm `11.7.0`)
- [ ] Local `.env` created from `.env.example` (never committed)
- [ ] `ENCRYPTION_KEY` generated (64 hex chars / 32 bytes)
- [ ] Cloudflare R2 private bucket created & `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` added
- [ ] *(Optional)* Gmail 2-Step Verification + App Password added (`EMAIL_USER`, `EMAIL_PASS`)
- [ ] *(Optional)* SMS provider key added (`SMS_API_KEY`)
- [x] GitHub repository linked (`https://github.com/shantopaul/DocuAlert.git`)
- [ ] Render Free Web Service configured (Singapore region)

---

## 7. How to Update `Memory.md` (Session Protocol)

Whenever you finish a task or pause work:
1. Update **Last Updated**, **Current Phase**, and **Active File Being Worked On** in Section 1.
2. Mark completed phases/files in Sections 2 and 4.
3. Append a concise dated bullet entry to Section 3 (**Completed Work Log**) noting what changed and how it was verified.
4. Record any newly resolved or discovered blockers/decisions in Section 5.
