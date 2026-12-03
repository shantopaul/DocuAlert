# PRD — DocuAlert: Document Expiry Manager

**Document Version:** 1.0  
**Project Name:** DocuAlert – Document Expiry Manager  
**Category:** Document Reminder & Secure Storage System  
**Project Type:** University (Varsity) / Virtual Project — Web + Desktop Application  
**Source References:** `docualert-details.md`, `docualert-live-deploy.md`

---

## 1. Executive Summary & What to Build

**DocuAlert** is a unified **Web + Desktop Document Expiry Management System** that lets users securely store important personal and official documents (e.g., NID, Passport, Driving License, Academic Certificates, Birth Certificate, Trade License, Vehicle Documents), organize them by category, type, and sensitivity, and receive **smart, priority-based expiry reminders** well before documents expire.

Every uploaded document image or file is **encrypted using AES-256 on the Node.js backend** before being stored in a **private Cloudflare R2 bucket** (never stored unencrypted and never stored on the server's local disk). Reminders are delivered across **four channels**: In-app notifications, Email, Desktop native notifications (via Electron), and **SMS / Mobile notifications for High-priority documents** (a dedicated feature requested by the project supervisor).

Both the **Web version** and the **Desktop version (Electron JS)** share a single codebase and a single fixed technology stack (`HTML`, `CSS`, `JavaScript`, `Node.js`, `Electron JS`, `AES-256`, `Cloudflare R2`).

---

## 2. Problem Statement

1. **Forgotten Expiry Dates:** People own many critical documents (Passport, NID, Driving License, Trade License, Vehicle papers) with scattered expiry dates that are hard to remember manually.
2. **Costly Renewal Delays:** Discovering an expired document only when urgently needed causes bureaucratic delays, renewal hassles, and potential late fines.
3. **Insecure & Disorganized Storage:** Document photos and PDFs sit randomly in phone galleries or desktop folders—difficult to find quickly and exposed if the device is shared or compromised.
4. **No Priority or Sensitivity Awareness:** Manually distinguishing sensitive vs. non-sensitive documents, deciding which ones need reminders, and escalating critical documents is error-prone.

**Solution:** A single encrypted vault and expiry radar that categorizes documents, encrypts files at rest with AES-256 in private Cloudflare R2 storage, clearly surfaces status on a live dashboard, and sends multi-channel alerts based on priority.

---

## 3. Project Objectives

- Store all important documents in one centralized, searchable vault.
- Track issue dates and expiry dates for every document, automatically computing live status (`Valid`, `Expiring Soon`, `Expired`).
- Send proactive, smart expiry reminders before deadlines so users can renew in time.
- Organize documents by **Category**, **Document Type**, **Sensitivity**, **Priority**, and **Connection / Relation notes**.
- Enforce mandatory **AES-256 encryption** on all document files and sensitive gallery content before upload to **Cloudflare R2**.
- Never store raw/unencrypted document files on local server disks or public storage links.
- Deliver a clear **Expiry Dashboard** highlighting Expired, Expiring Soon, Valid, upcoming deadlines, and High-priority items.
- Ship both a **Live Web App** (deployable on Render) and a **Windows Desktop App** (Electron `.exe`) from a single repository.

---

## 4. Targeted Users & Personas

### Primary Personas

| Persona | Profile | Core Needs |
| --- | --- | --- |
| **University Student / Young Adult** | Holds NID, Birth Certificate, Passport, Academic Transcripts, Student ID, Driving License. | Wants one secure place for scans instead of messy phone galleries, plus early reminders before travel or job applications. |
| **Working Professional / Commuter** | Manages Passport, Visas, Driving License, Vehicle Tax/Fitness/Insurance, Professional Certifications. | Needs high-priority Email + SMS + Desktop alerts so licenses or travel papers never lapse unexpectedly. |
| **Small Business Owner / Freelancer** | Tracks Trade License, TIN/BIN documents, Work Permits, Contracts, Identity records. | Needs category-wise organization, relation/connection notes (which document is for which purpose), and renewal tracking. |

### Secondary Stakeholders (Academic Context)

- **Course Instructor / Project Supervisor ("Sir"):** Evaluates live web deployment, AES-256 + R2 security workflow, clean single-root repository, priority-based reminder logic, and the supervisor-requested **SMS alert for High-priority documents**.

---

## 5. Core Features & Functional Requirements

### F1. User Profile & Contact Management (User Module)
- Maintain user profile details required for alerts and access:
  - Full Name
  - Email Address (used for Email expiry reminders)
  - Mobile Number (used for High-priority SMS reminders)
  - Owner authentication / access control so only the owner can decrypt and view stored documents.
- User contact details are strictly used for notifications.

### F2. Guided Document Upload & Metadata Capture (Document Module)
Uploading a document is a structured, guided flow rather than a bare file picker. During upload, the user specifies:
1. **Document Name** (e.g., `"Personal Passport"`, `"Motorbike Driving License"`).
2. **Document File / Image** (image or PDF scan).
3. **Reminder Needed?** (`Yes` / `No`) — If `No`, document is stored securely without scheduling expiry alerts.
4. **Document Type:** `NID`, `Passport`, `Driving License`, `Certificate`, `Birth Certificate`, `Trade License`, `Vehicle Document`, or `Other` (supports both passport-type and non-passport documents).
5. **Sensitivity Level:**
   - `Sensitive` (e.g., Passport, NID — marked with extra visual/access protection badge and optional re-verification/masked preview).
   - `Non-sensitive` (normal, lower-risk document).
6. **Category:**
   - `Identity` (NID, Birth Certificate)
   - `Travel` (Passport, Visa)
   - `Driving` (Driving License, Vehicle documents)
   - `Education` (Certificates, Transcripts)
   - `Professional` (Trade License, Work permits)
   - `Personal` (User custom documents)
   - `Other` (Uncategorized items)
7. **Dates:** Issue Date (optional/recommended) and Expiry Date (required if Reminder Needed = `Yes`, optional for non-expiring records).
8. **Priority:** `High`, `Medium`, or `Low` (auto-suggested smartly based on document type & category, overridable by user).
9. **Connection / Relation Note:** Optional text describing who the document belongs to, what it connects to, or what it is used for.

### F3. Document CRUD & Renewal Lifecycle
- **View:** View document metadata and securely fetch/decrypt the stored image/file on demand.
- **Edit:** Update metadata, priority, category, connection notes, or replace the file (which re-encrypts and cleans up the old R2 object).
- **Renew Expired / Expiring Document:** Dedicated **"Renew / Update Expiry"** action when a document is Expired or Expiring Soon—allows updating the new Issue Date, new Expiry Date, and optionally uploading the renewed scan. Upon update, status automatically transitions back to `Valid`.
- **Delete:** Deletes metadata record, associated reminders, AND permanently deletes the encrypted object from Cloudflare R2.
- **Filter & Search:** Filter documents by Status (`All`, `Expired`, `Expiring Soon`, `Valid`), Category, Sensitivity (`Sensitive` / `Non-sensitive`), Priority (`High` / `Medium` / `Low`), and keyword search by name/notes.

### F4. Secure Gallery & Encrypted Cloud Storage (Gallery / Storage Module)
- **Mandatory AES-256 Encryption:** No document image/file may ever be stored unencrypted.
- **Upload Pipeline:** `Client Upload → Node.js Backend (in-memory buffer) → AES-256 Encrypt → Upload Encrypted Blob to Private Cloudflare R2 Bucket → Save R2 Object Key + Encryption Metadata (IV/AuthTag) in Data Store`.
- **View/Decrypt Pipeline:** `Authorized User Request → Backend Fetches Encrypted Blob from R2 → AES-256 Decrypt in Memory → Stream/Return Decrypted File to Owner`.
- **Private Bucket Only:** Cloudflare R2 bucket has no public URL access; even if someone obtains an R2 object, it is unreadable ciphertext.
- **Zero Local Disk Storage:** Uploaded images/files are never persisted in local server folders.
- **Sensitive Badge & Safe Preview:** Sensitive documents display a blurred/protected card thumbnail in the gallery until explicitly opened by the authenticated owner.

### F5. Smart Priority-Based Reminder System (Reminder Module)
- **Smart Suggestion on Add/Edit Reminder:** Automatically infers recommended **Priority** and **Lead-time Schedule** based on Document Category and Document Type:
  - e.g., `Passport`, `NID`, `Driving License`, `Visa`, `Trade License` → defaults to **High** priority.
  - e.g., `Vehicle Document`, `Work Permit`, `Insurance` → defaults to **Medium** priority.
  - e.g., `Certificate`, `Personal`, `Other` → defaults to **Low** priority.
- **Priority Behaviour Matrix:**

| Priority | Example Documents | Reminder Schedule (Before Expiry) | Notification Channels |
| --- | --- | --- | --- |
| **High** | Passport, NID, Driving License, Visa | Frequent early alerts (e.g., 60d, 30d, 15d, 7d, 3d, 1d, and on Expiry Day) | **Email + In-App + Desktop + SMS** |
| **Medium** | Vehicle docs, Trade License, Permits | Standard alerts (e.g., 30d, 14d, 7d, 1d, and on Expiry Day) | **Email + In-App + Desktop** |
| **Low** | General certificates, Personal notes | Light alerts (e.g., 14d, 3d, and on Expiry Day) | **In-App + Desktop** |

- **Automated Status Calculation:**
  - `Expired`: `expiryDate < today`
  - `Expiring Soon`: `0 <= daysUntilExpiry <= threshold` (e.g., 30 days for High/Medium, 14 days for Low — or unified 30-day dashboard window)
  - `Valid`: `daysUntilExpiry > threshold` (or documents with no expiry date marked as `No Expiry / Valid`)
- **Duplicate Alert Prevention:** Track sent reminders (`lastNotifiedAt` / milestone log) so the hourly scheduler does not spam the user repeatedly for the same milestone.

### F6. Multi-Channel Notification System (Notification Module)
1. **In-App Notifications:**
   - Dedicated notification bell/drawer inside the web & desktop UI showing unread alerts, expired warnings, and channel dispatch status (e.g., `"Email sent"`, `"SMS sent / queued"`).
   - Actionable links to open or renew the affected document directly.
2. **Email Notifications:**
   - Sent via Nodemailer (Gmail App Password / SMTP) to the user's configured email address.
   - Includes document name, type, category, priority, exact expiry date, days remaining, and renewal CTA.
3. **Desktop Notifications (Electron):**
   - Native OS notifications triggered via Electron's Notification API.
   - Works even when the desktop app window is minimized to the system tray / running in the background.
4. **SMS / Mobile Notifications (Supervisor-Requested Feature):**
   - Triggered exclusively for **High-priority** expiring/expired documents in addition to Email and In-App alerts.
   - Message clearly states which document is expiring and its expiry date (e.g., `DocuAlert [HIGH]: Your Passport expires on 2026-12-18 (14 days left). Please renew soon.`).
   - Supports live provider integration (e.g., Twilio / Vonage / configurable webhook) when `SMS_API_KEY` is configured, plus a clean **Simulation / Demo Audit Log mode** when SMS credentials are absent so university demos still visibly verify SMS trigger payload & delivery intent.

### F7. Expiry Dashboard (Dashboard Module)
The Dashboard is the home screen of DocuAlert and provides an instant overview:
- **KPI Summary Cards:**
  - Total Stored Documents
  - **Expired** count (urgent red)
  - **Expiring Soon** count (amber warning)
  - **Valid** count (emerald green)
- **Urgent Action Banner / Expired Callout:** Lists expired documents with an explicit **"Take Action / Renew"** prompt.
- **Upcoming Expiries List:** Sorted chronologically so the soonest-expiring document always appears first, with a days-remaining countdown badge.
- **High-Priority Watchlist:** Dedicated section/filter highlighting High-priority documents and showing their active Email + SMS alert status.
- **Quick Actions:** One-click buttons to Upload Document, Add Reminder, Open Document Details, or Renew.

### F8. Dual Platform Delivery (Web + Electron Desktop)
- **Web Version:** Served by Node.js (`server.js` serving `public/`), accessible via browser locally and live on Render (`https://docualert.onrender.com`).
- **Desktop Version:** Electron JS wrapper (`electron/main.js`) loading the same frontend UI, connecting to the backend (embedded local Node.js server or configured remote API URL), supporting background tray operation and native OS notifications, and packageable into a Windows `.exe` via `electron-builder`.

---

## 6. Data Model (Document Entity)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | String (UUID) | Yes | Unique document identifier |
| `name` | String | Yes | User-friendly document name |
| `documentType` | Enum / String | Yes | `NID`, `Passport`, `Driving License`, `Certificate`, `Birth Certificate`, `Trade License`, `Vehicle Document`, `Other` |
| `category` | Enum | Yes | `Identity`, `Travel`, `Driving`, `Education`, `Professional`, `Personal`, `Other` |
| `isSensitive` | Boolean | Yes | `true` (Sensitive) or `false` (Non-sensitive) |
| `issueDate` | ISO Date String | No | Date the document was issued (`YYYY-MM-DD`) |
| `expiryDate` | ISO Date String | Conditional | Date the document expires (`YYYY-MM-DD`); required if `reminderNeeded` is `true` |
| `reminderNeeded` | Boolean | Yes | Whether expiry reminders are active |
| `priority` | Enum | Yes | `High`, `Medium`, `Low` |
| `r2Key` | String | Conditional | Private Cloudflare R2 object key for the encrypted file |
| `originalFileName` | String | Conditional | Original uploaded file name (encrypted or metadata-safe) |
| `mimeType` | String | Conditional | Original MIME type (e.g., `image/jpeg`, `image/png`, `application/pdf`) |
| `encryptionIv` | String (Hex/Base64) | Conditional | Unique Initialization Vector used for AES-256 encryption |
| `encryptionAuthTag` | String (Hex/Base64) | Conditional | GCM authentication tag verifying ciphertext integrity |
| `connectionNote` | String | No | Relation/connection note (whose document, purpose, related links/notes) |
| `status` | Computed Enum | Auto | `Valid`, `Expiring Soon`, `Expired` (computed dynamically from `expiryDate` vs current date) |
| `createdAt` | ISO Timestamp | Auto | Creation timestamp |
| `updatedAt` | ISO Timestamp | Auto | Last modification timestamp |

---

## 7. Primary User Flows

### Flow A: Upload & Encrypt a Document
1. User opens DocuAlert (Web or Electron Desktop) and clicks **Upload Document**.
2. User selects a file/image and fills out the guided form: Name, Document Type, Category, Sensitive/Non-sensitive, Issue/Expiry Date, Reminder Needed (`Yes`/`No`), Priority (smart-suggested), and Connection Note.
3. User submits → Frontend sends `multipart/form-data` to Backend.
4. Backend validates inputs, encrypts the file buffer with **AES-256-GCM**, uploads the encrypted blob to **Cloudflare R2**, and persists metadata + `r2Key` + IV/AuthTag.
5. If `reminderNeeded` is `true`, a smart reminder schedule is automatically attached.
6. Dashboard updates immediately with the new document's computed status.

### Flow B: View & Decrypt a Document from Secure Gallery
1. User clicks a document card in the Dashboard or Secure Gallery (sensitive items show a masked preview until opened).
2. Frontend requests the document file from Backend.
3. Backend verifies owner access, downloads the encrypted blob from Cloudflare R2, decrypts it in memory using `ENCRYPTION_KEY` + stored IV/AuthTag, and streams the original image/PDF to the frontend.
4. User views the decrypted document cleanly inside a modal viewer without ever exposing a public storage URL.

### Flow C: Smart Expiry Notification & Renewal
1. Backend scheduler checks all documents with `reminderNeeded = true` every hour (and on startup).
2. For documents hitting a priority milestone or becoming Expired:
   - Creates an **In-App notification**.
   - Triggers **Desktop notification** (when Electron client polls/receives alerts).
   - Sends **Email** (for Medium & High priority).
   - Sends **SMS** (for High priority).
3. When a document expires, Dashboard flags it under **Expired** with a **"Renew Now"** button.
4. User renews the document offline/externally, clicks **Renew**, enters the new Expiry Date (and optional new scan), and saves → status resets to **Valid**.

---

## 8. Non-Functional Requirements

- **Security:**
  - Mandatory AES-256 encryption (`aes-256-gcm`) with a unique cryptographically random IV per file.
  - Private Cloudflare R2 bucket only; zero public file links.
  - Secrets (`ENCRYPTION_KEY`, R2 keys, SMTP/SMS keys) strictly in `.env` and hosting platform Environment Variables—never committed to Git.
- **Reliability & Persistence:**
  - Storing encrypted files in Cloudflare R2 guarantees files survive Render Free Tier restarts/redeploys.
- **Usability & Responsiveness:**
  - Clean, intuitive interface usable on desktop monitors, laptops, Electron windows, and mobile browsers.
- **Maintainability:**
  - Single root folder, single `package.json`, single `npm install`, single `npm start` for web, and clear npm script for Electron.

---

## 9. Scope Boundaries

### In Scope
- Document CRUD, categorization, sensitivity tagging, and connection notes.
- Guided upload with AES-256 encryption + private Cloudflare R2 storage.
- Smart priority-based reminder engine (`High`, `Medium`, `Low`).
- Multi-channel alerts: In-App, Email, Desktop (Electron), and High-priority SMS.
- Expiry Dashboard (`Expired`, `Expiring Soon`, `Valid`, soonest-first sorting, High-priority list).
- Renewal workflow for expired documents.
- Web version (Render-ready) + Desktop version (Electron `.exe` buildable).

### Out of Scope (Current Release)
- Automatic government portal integration or automated online document renewal (DocuAlert alerts the user and tracks renewal; the user performs the official renewal themselves).
- Any technology outside the fixed stack (no React, Vue, Angular, Python, PHP, Java, etc.).

### Future Scope (Post-Varsity Enhancements)
- Multi-member family accounts sharing one workspace.
- Per-document custom reminder offset schedules (user-defined custom days).
- Advanced full-text OCR scanning and multi-facet search filters.

---

## 10. Success Criteria (Acceptance Checklist)

- [ ] User can upload a document with all required metadata options (reminder, type, sensitivity, category, dates, priority, connection note).
- [ ] Uploaded file is AES-256 encrypted before reaching Cloudflare R2 and can be decrypted & viewed only through the authenticated backend.
- [ ] Deleting a document removes both its metadata and its R2 object.
- [ ] Dashboard accurately categorizes and displays Total, Expired, Expiring Soon, Valid, soonest-expiring first, and High-priority documents.
- [ ] Reminder scheduler triggers In-App, Email (when configured), Desktop (in Electron), and High-priority SMS (live or demo-logged) without duplicate spamming.
- [ ] Expired documents show an explicit renewal action and transition back to `Valid` once renewed.
- [ ] Web app runs cleanly via `npm start` and deploys live on Render; Desktop app runs via Electron and builds into a Windows `.exe`.
