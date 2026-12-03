# Rules — DocuAlert Engineering, Security & AI Boundaries

**Document Version:** 1.0  
**Applies To:** All developers and AI coding assistants working in the `DocuAlert` repository.

---

## 1. Golden Rules (Non-Negotiable)

1. **Strict Fixed Tech Stack:** Use ONLY `HTML`, `CSS`, `JavaScript`, `Node.js`, `Electron JS`, `AES-256`, and `Cloudflare R2`. No technology outside this stack is permitted.
2. **Single Root Folder:** Every file and subfolder MUST live inside the single project root (`DocuAlert/`). Never create sibling repositories, separate frontend/backend `package.json` files, or files outside the root.
3. **Mandatory AES-256 Encryption:** Every uploaded document image or file MUST be encrypted with **AES-256-GCM** in memory before leaving the backend. Unencrypted uploads are strictly forbidden.
4. **Cloudflare R2 Only (Zero Local File Storage):** Never store uploaded document images or files in a local `uploads/` directory on the server disk. Store encrypted blobs exclusively in a **private Cloudflare R2 bucket**.
5. **Zero Committed Secrets:** Never commit `.env`, `ENCRYPTION_KEY`, Cloudflare R2 credentials, Gmail App Passwords, or SMS API keys to Git. Always keep `.env` in `.gitignore` and keep `.env.example` updated with placeholder keys only.

---

## 2. What to Use (Approved Stack & Libraries)

### 2.1 Approved Runtime & Core Technologies
- **Frontend:** Semantic HTML5, modern CSS3 (Custom Properties, Grid, Flexbox), Vanilla ES6+ JavaScript (`fetch`, `async/await`, DOM APIs).
- **Backend:** Node.js (v18 or v20 LTS) using CommonJS or ESM consistently across the entire backend (prefer **CommonJS** `require/module.exports` for simplest compatibility with `server.js` and `desktop/main.js`).
- **Desktop:** Electron JS with `contextIsolation: true` and `nodeIntegration: false` in renderer windows.
- **Cryptography:** Node.js built-in `crypto` module (`aes-256-gcm`, `crypto.randomBytes`, `crypto.randomUUID`, `crypto.scryptSync` / `timingSafeEqual`).

### 2.2 Approved NPM Packages (Whitelist)

| Package | Purpose | Notes |
| --- | --- | --- |
| `express` | HTTP server, static file hosting (`frontend/`), REST API routing | Keep middleware lean and explicit |
| `dotenv` | Load environment variables from `.env` in development | Never override Render production env vars |
| `multer` | Parse `multipart/form-data` uploads | **MUST** use `multer.memoryStorage()` only |
| `@aws-sdk/client-s3` | S3-compatible client for Cloudflare R2 (`PutObject`, `GetObject`, `DeleteObject`) | Official AWS SDK v3 modular client |
| `nodemailer` | Send Email expiry reminders via Gmail App Password / SMTP | Graceful no-op/log if credentials absent |
| `cors` *(optional)* | Clean CORS headers when frontend/backend run on separate origins | Prefer explicit allowed origin via `CORS_ORIGIN` |
| `helmet` *(optional)* | Secure HTTP response headers | Configure CSP carefully so inline/local assets work |
| `electron` *(devDependency)* | Desktop application runtime | Launched via `npm run electron` |
| `electron-builder` *(devDependency)* | Build Windows `.exe` installer/portable app | Outputs to `dist/` (gitignored) |

> **Rule for adding any new package:** Before installing any library not listed above, check if Node.js built-ins (e.g., `crypto`, `fs/promises`, `path`, global `fetch`) or vanilla browser APIs already solve the problem. Keep `package.json` minimal and varsity-presentable.

---

## 3. What to Avoid (Prohibited Practices & Anti-Patterns)

### 3.1 Prohibited Technologies
- **NO Frontend Frameworks or Build Chains:** Do NOT use React, Vue, Angular, Svelte, Next.js, Nuxt, Vite, Webpack, TypeScript, Tailwind CSS, Bootstrap CDN, or jQuery.
- **NO Alternate Backend Languages/Runtimes:** Do NOT introduce Python, PHP, Java, Go, Ruby, or Deno.
- **NO Heavy External Database Servers:** Do NOT require MongoDB Atlas, PostgreSQL, MySQL, or Redis unless explicitly re-scoped later; keep metadata self-contained in `backend/data/*.json` (with optional encrypted R2 backup).
- **NO Deprecated Crypto:** Do NOT use `crypto.createCipher` (deprecated), MD5, SHA-1, ECB mode (`aes-256-ecb`), static/hardcoded IVs, or weak `Math.random()` for security values.

### 3.2 Prohibited Code & Security Patterns
- **Never hardcode `PORT`:** Always use `const PORT = process.env.PORT || 3000;`.
- **Never hardcode backend URLs in frontend JS:** Always read from `frontend/js/config.js` (defaulting to `""` / same-origin for unified Render deployment).
- **Never use `multer.diskStorage()`:** Raw uploaded files must stay in RAM buffers until encrypted and shipped to R2.
- **Never create public R2 links or presigned raw URLs:** R2 stores ciphertext only; decryption happens exclusively inside the authenticated backend route.
- **Never use `innerHTML` with untrusted user input:** Prevent XSS by using `textContent`, `document.createElement`, or strict HTML escaping on document names, types, and connection notes.
- **Never expose stack traces or secret env values in API responses:** Log internal details on the server; send clean, sanitized messages to clients.
- **Never enable `nodeIntegration: true` in Electron `BrowserWindow`:** Always isolate renderer processes and expose minimal capabilities through `desktop/preload.js` via `contextBridge`.

---

## 4. Coding Conventions & File Discipline

- **Naming:**
  - Files & folders: `lowercase` or `camelCase` consistently matching `Architecture.md` (e.g., `encryption.js`, `dateStatus.js`, `errorHandler.js`).
  - Variables & functions: `camelCase`; constants: `UPPER_SNAKE_CASE`; CSS classes: clean semantic kebab-case (e.g., `.doc-card`, `.badge-expired`, `.modal-backdrop`).
- **Modular Separation:**
  - `routes/` handle HTTP parsing, validation, and responses only—no raw crypto or R2 SDK calls inside route files.
  - `utils/encryption.js` owns all AES-256 logic.
  - `utils/r2.js` owns all Cloudflare R2 S3 SDK calls.
  - `services/reminder.js` owns priority schedules, expiry scanning, and deduplication.
  - `services/notification.js` owns In-App, Email, Desktop queue, and SMS dispatching.
- **Atomic Data Writes:** Write JSON files via a temp file + rename (`storage.js`) to prevent corrupted JSON if the server stops mid-write.
- **Pure Date Calculations:** Normalize dates to UTC/local midnight (`YYYY-MM-DD`) in `dateStatus.js` so timezone shifts never produce off-by-one expiry counts.

---

## 5. Error Handling Standards

### 5.1 Backend Error Handling
- Wrap all `async` route handlers cleanly (try/catch or `asyncHandler` helper) and forward unexpected errors to `backend/middleware/errorHandler.js`.
- Use consistent HTTP status codes and JSON shape:
  ```json
  {
    "success": false,
    "error": {
      "code": "INVALID_FILE_TYPE",
      "message": "Only JPG, PNG, WebP, and PDF files up to 10 MB are allowed."
    }
  }
  ```
- **Specific Failure Rules:**
  - **Validation errors (`400`):** Missing document name, invalid category/priority, expiry date missing when `reminderNeeded === true`, unsupported file MIME type, or file > 10 MB.
  - **Auth errors (`401` / `403`):** Missing or invalid owner PIN/token when accessing protected decrypt endpoints.
  - **Not Found (`404`):** Document or reminder ID does not exist.
  - **Encryption / Decryption failures (`500`):** If `ENCRYPTION_KEY` is missing on startup, **fail fast** with a clear console error. If decryption fails (wrong key or tampered ciphertext), return `500` with code `DECRYPTION_FAILED` and never leak raw key material.
  - **Cloudflare R2 failures (`502` / `503`):** Catch S3 network/credential errors cleanly, do NOT save orphan metadata if R2 upload fails, and return actionable error message (`STORAGE_UNAVAILABLE`).
  - **Email / SMS failures (Non-Blocking):** Never crash the reminder scheduler or document upload if Gmail SMTP or an SMS provider fails or is unconfigured. Catch the error, log the failure reason in the notification audit entry, and ensure In-App + Desktop alerts still succeed.

### 5.2 Frontend Error Handling
- All API calls go through `frontend/js/api.js`, which checks `response.ok`, parses `{ error.message }`, and throws a structured `ApiError`.
- Display clear, non-intrusive toast notifications or inline form validation errors—never leave buttons stuck in a disabled loading state (always reset UI state in `finally`).
- Never use jarring browser `alert()` for standard feedback; use styled toast notifications and confirmation modals.

---

## 6. Boundaries for AI Assistants

When an AI assistant works on DocuAlert, it MUST strictly follow these boundaries:

1. **Read Project Docs First:** Before writing or modifying code, consult `PRD.md`, `Architecture.md`, `Rules.md`, `Phases.md`, `Design.md`, and `Memory.md`.
2. **Respect Phase Order:** Build incrementally following `Phases.md`. Do not jump ahead and build unrequested future-scope features (e.g., family multi-tenant accounts or OCR) unless explicitly asked by the user.
3. **Zero Scope Creep & Zero Stack Drift:** Never swap Vanilla HTML/CSS/JS for React/Tailwind or replace Cloudflare R2 with local disk storage "for convenience." If R2 credentials are not yet configured locally during development, warn the user and request `.env` configuration rather than silently bypassing R2.
4. **Never Touch `.env` Secrets Carelessly:** Never print, log, echo, or hardcode real secret keys. Only create/edit `.env.example` with safe placeholder values.
5. **Keep Changes Minimal & Verifiable:** After completing a module or phase, test it (syntax check, API/unit verification, server startup check) before moving on.
6. **Mandatory `Memory.md` Updates:** Update `Memory.md` at the end of every phase or meaningful milestone—recording completed items, files currently in progress, key decisions, and blockers.
7. **Ask Before Breaking Changes:** If a requirement conflicts between files or requires changing a data schema/API contract after Phase 2+, surface the conflict clearly and ask the user before proceeding.
