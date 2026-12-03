# Memory — DocuAlert Living Project State

> **Purpose:** This file is the single source of truth for current progress, active files, architectural decisions, and next steps.  
> **Rule:** **UPDATE THIS FILE REGULARLY** — at the end of every coding session, every completed phase, or whenever switching active files.

---

## 1. Current Status Snapshot

- **Last Updated:** 2026-12-04
- **Current Phase:** Pre-Coding / Documentation Complete → Ready to start **Phase 1: Project Foundation & Server Skeleton**
- **Overall Progress:** `0 / 8` Coding Phases Completed (`Pre-coding docs: 6 / 6 Complete`)
- **Active File Being Worked On:** `None` (Next up: `package.json`, `.gitignore`, `.env.example`, `server.js`)
- **Current Blocker(s):** None (Cloudflare R2 credentials & `ENCRYPTION_KEY` will be needed in `.env` before live R2 verification in Phase 2)

---

## 2. Phase Tracker

| Phase | Name | Status | Notes |
| --- | --- | --- | --- |
| **Phase 0** | Pre-Coding Documentation (`PRD`, `Architecture`, `Rules`, `Phases`, `Design`, `Memory`) | **Done** | All 6 planning documents created from `docualert-details.md` & `docualert-live-deploy.md` |
| **Phase 1** | Project Foundation & Server Skeleton | **Pending** | Next up — initialize `package.json`, folders, `server.js`, `storage.js`, `constants.js` |
| **Phase 2** | Core Security — AES-256 Encryption & Cloudflare R2 | **Pending** | `encryption.js`, `r2.js`, `upload.js` (memoryStorage), `auth.js` |
| **Phase 3** | Document CRUD, Metadata & Expiry Engine | **Pending** | `dateStatus.js`, `routes/documents.js`, Renewal endpoint |
| **Phase 4** | Smart Reminder Engine & Multi-Channel Notifications | **Pending** | `services/reminder.js`, `services/notification.js` (In-App, Email, High-Priority SMS), `routes/user.js` |
| **Phase 5** | Frontend Design System & Expiry Dashboard | **Pending** | `tokens.css`, `base.css`, `components.css`, `index.html`, `dashboard.js` |
| **Phase 6** | Guided Upload, Secure Gallery, Reminders & Settings UI | **Pending** | `upload.html`, `gallery.html`, `reminders.html`, `settings.html` |
| **Phase 7** | Electron JS Desktop Application | **Pending** | `electron/main.js`, `preload.js`, System Tray, OS Notifications, `.exe` build |
| **Phase 8** | Testing, Render Live Deployment & Varsity Presentation Prep | **Pending** | `README.md`, GitHub push, Render Singapore deploy, final demo check |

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

---

## 4. Files Currently Being Worked On

- *(No source code files in progress yet — ready to begin Phase 1.)*

| File | Phase | Status | Notes |
| --- | --- | --- | --- |
| `package.json` | Phase 1 | Next | Root manifest, dependencies, `start` & `electron` scripts |
| `.gitignore` | Phase 1 | Next | Exclude `node_modules/`, `.env`, `dist/` |
| `.env.example` | Phase 1 | Next | Document `ENCRYPTION_KEY`, `R2_*`, `EMAIL_*`, `SMS_*` |
| `server.js` | Phase 1 | Next | Express entry point serving `public/` & `/api/health` |

---

## 5. Key Decisions & Constraints Log

1. **Storage Reconciliation (`docualert-details.md` overrides older local disk notes in `docualert-live-deploy.md`):** Uploaded document images/files MUST be AES-256-GCM encrypted in memory (`multer.memoryStorage()`) and stored strictly in a **private Cloudflare R2 bucket**—never in a local `uploads/` folder. This also solves Render Free Tier ephemeral disk resets.
2. **Encryption Cipher Choice:** Standardized on Node.js built-in `aes-256-gcm` with a fresh 12-byte random IV per file and stored 16-byte authTag for tamper detection.
3. **Supervisor-Requested SMS Feature:** High-priority documents trigger **Email + In-App + Desktop + SMS**. When `SMS_API_KEY` is configured, live SMS dispatches via gateway; when unconfigured during local/varsity demo, the SMS service records a full structured Demo Audit entry in notifications so the exact SMS trigger and payload remain demonstrable.
4. **Fixed Stack Discipline:** Vanilla HTML5, CSS3, ES6 JavaScript, Node.js (Express), Electron JS, AES-256, Cloudflare R2 inside a single root folder. No React/Tailwind/external DB frameworks.

---

## 6. Environment & Credentials Readiness Checklist

- [ ] Node.js v18/v20 installed locally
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
