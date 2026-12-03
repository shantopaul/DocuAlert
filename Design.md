# Design System — DocuAlert: Document Expiry Manager

**Document Version:** 1.0  
**Implementation Medium:** Pure Vanilla CSS3 (`frontend/css/tokens.css`, `base.css`, `components.css`) — zero external CSS frameworks.  
**Targets:** Responsive Web Browser + Electron Desktop App (Windows)

---

## 1. Visual Identity & Design Philosophy

**Theme Concept: "Vault Trust & Expiry Clarity"**
DocuAlert handles sensitive personal records (Passports, NIDs, Licenses) and time-critical deadlines. The interface must immediately communicate two qualities:
1. **Security & Calm Authority:** Clean slate neutrals, refined deep blue/indigo trust accents, subtle borders, and unmistakable AES-256 encryption & sensitivity indicators.
2. **Instant Deadline Scannability:** Expiry status (`Expired`, `Expiring Soon`, `Valid`) and Priority (`High`, `Medium`, `Low`) use disciplined, color-blind-safe semantic palettes paired with explicit labels and icons—never relying on color alone.

---

## 2. Color System & Dual Themes

DocuAlert ships with a clean **Light Theme (Default)** and a refined **Dark Theme** toggled via `data-theme="dark"` on `<html>` and persisted in `localStorage`.

### 2.1 Brand & Accent Colors

| Token | Light Theme | Dark Theme | Usage |
| --- | --- | --- | --- |
| `--color-primary` | `#1E40AF` (Vault Royal Blue) | `#3B82F6` (Luminous Blue) | Primary CTA buttons, active sidebar nav, links |
| `--color-primary-hover` | `#1D4ED8` | `#60A5FA` | Primary button hover states |
| `--color-primary-soft` | `#EFF6FF` | `rgba(59, 130, 246, 0.16)` | Active nav pill background, info highlights |
| `--color-vault` | `#4F46E5` (Encrypted Indigo) | `#818CF8` | AES-256 shield badges, sensitive document locks |
| `--color-vault-soft` | `#EEF2FF` | `rgba(129, 140, 248, 0.16)` | Security banners & encryption badges |

### 2.2 Neutral Surfaces & Text Hierarchy

| Token | Light Theme | Dark Theme | Usage |
| --- | --- | --- | --- |
| `--bg-app` | `#F8FAFC` (Cool Slate 50) | `#0B1120` (Deep Slate 950) | Main application canvas |
| `--bg-surface` | `#FFFFFF` | `#111827` (Slate 900) | Cards, modals, forms, sidebar |
| `--bg-surface-subtle` | `#F1F5F9` (Slate 100) | `#1E293B` (Slate 800) | Table headers, secondary panels, input hover |
| `--border-default` | `#E2E8F0` (Slate 200) | `#1F2937` (Gray 800) | Card borders, dividers |
| `--border-strong` | `#CBD5E1` (Slate 300) | `#334155` (Slate 700) | Input borders, interactive outlines |
| `--text-primary` | `#0F172A` (Slate 900) | `#F8FAFC` (Slate 50) | Headings, primary values (≥ 12:1 contrast) |
| `--text-secondary` | `#475569` (Slate 600) | `#94A3B8` (Slate 400) | Metadata, descriptions, secondary labels (≥ 5.5:1) |
| `--text-muted` | `#64748B` (Slate 500) | `#64748B` (Slate 500) | Timestamps, helper hints |

### 2.3 Semantic Status Colors (Expiry Radar)

| Status | Foreground (Light / Dark) | Soft Background (Light / Dark) | Border | Meaning |
| --- | --- | --- | --- | --- |
| **Expired** | `#B91C1C` / `#FCA5A5` | `#FEF2F2` / `rgba(239, 68, 68, 0.16)` | `#FECACA` / `rgba(239,68,68,0.35)` | Past expiry date — action required |
| **Expiring Soon** | `#B45309` / `#FCD34D` | `#FFFBEB` / `rgba(245, 158, 11, 0.16)` | `#FDE68A` / `rgba(245,158,11,0.35)` | Approaching expiry within alert window |
| **Valid** | `#047857` / `#6EE7B7` | `#ECFDF5` / `rgba(16, 185, 129, 0.16)` | `#A7F3D0` / `rgba(16,185,129,0.35)` | Safe / active document |
| **Sensitive** | `#6D28D9` / `#C4B5FD` | `#F5F3FF` / `rgba(139, 92, 246, 0.16)` | `#DDD6FE` / `rgba(139,92,246,0.35)` | Sensitive document (Passport, NID) |

### 2.4 Priority Badge Palette

| Priority | Dot / Text Accent | Pill Background | Channels Indicator |
| --- | --- | --- | --- |
| **High** | `#DC2626` (Crimson) | `#FEE2E2` (Light) / `rgba(220,38,38,0.18)` (Dark) | `Email + In-App + Desktop + SMS` |
| **Medium** | `#D97706` (Amber) | `#FEF3C7` (Light) / `rgba(217,119,6,0.18)` (Dark) | `Email + In-App + Desktop` |
| **Low** | `#2563EB` (Slate Blue) | `#DBEAFE` (Light) / `rgba(37,99,235,0.18)` (Dark) | `In-App + Desktop` |

---

## 3. Fonts & Typography

### 3.1 Font Stack
Use clean geometric sans-serif headings paired with highly readable UI body text and monospace numerals for dates/IDs. Include strong system fallbacks so the **Electron Desktop app works crisply even offline**.

- **Display / Headings:** `'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif`
- **Body / UI Controls:** `'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif`
- **Dates, Countdowns & Security Metadata:** `'JetBrains Mono', 'Cascadia Code', Consolas, monospace`

> **Loading Note:** Web pages may load `Plus Jakarta Sans`, `Inter`, and `JetBrains Mono` from Google Fonts with `display=swap` (or bundle local `.woff2` fonts inside `frontend/fonts/` for 100% offline Electron fidelity).

### 3.2 Type Scale

| Role | Font Family | Size (`rem` / `px`) | Weight | Line Height | Letter Spacing |
| --- | --- | --- | --- | --- | --- |
| **Page Title (`h1`)** | Display | `1.75rem` (28px) | `700` | `1.25` | `-0.02em` |
| **Section Heading (`h2`)** | Display | `1.25rem` (20px) | `600` | `1.3` | `-0.015em` |
| **Card Title (`h3`)** | Display | `1rem` (16px) | `600` | `1.4` | `-0.01em` |
| **KPI Metric Value** | Display + `tabular-nums` | `2rem` (32px) | `700` | `1.1` | `-0.025em` |
| **Body Default** | Body | `0.9375rem` (15px) | `400` | `1.55` | `0` |
| **Body Compact / Table** | Body | `0.875rem` (14px) | `400` / `500` | `1.45` | `0` |
| **Label / Form Caption** | Body | `0.8125rem` (13px) | `600` | `1.4` | `0.01em` |
| **Badge / Pill Text** | Body | `0.75rem` (12px) | `600` | `1.2` | `0.02em` |
| **Expiry Date / Days Left** | Mono + `tabular-nums` | `0.8125rem` (13px) | `500` | `1.3` | `0` |

**Typography Rules:**
- Always apply `font-variant-numeric: tabular-nums;` to KPI counts, expiry dates, and countdown days so numbers align cleanly in tables and cards.
- Keep body line length under `68ch` in forms and modal descriptions for effortless scanning.

---

## 4. Spacing, Radii, Elevation & Layout

### 4.1 Spacing Scale (4px Base Grid)
- `--space-1`: `4px` (tight icon-to-text gap)
- `--space-2`: `8px` (badge padding, compact stacks)
- `--space-3`: `12px` (form input internal padding, inline control gaps)
- `--space-4`: `16px` (standard card internal gap, grid gap)
- `--space-5`: `20px` (card padding)
- `--space-6`: `24px` (section spacing, modal padding)
- `--space-8`: `32px` (page container padding)

### 4.2 Border Radius
- `--radius-sm`: `6px` (small tags, inputs)
- `--radius-md`: `10px` (buttons, dropdowns, alerts)
- `--radius-lg`: `14px` (cards, tables, dropzones)
- `--radius-xl`: `18px` (modals, preview viewer)
- `--radius-full`: `9999px` (status pills, notification badges)

### 4.3 Elevation / Shadows
- **Cards (Light):** `0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 3px rgba(15, 23, 42, 0.04)` + `1px solid var(--border-default)`
- **Modals / Drawers:** `0 20px 25px -5px rgba(15, 23, 42, 0.14), 0 8px 10px -6px rgba(15, 23, 42, 0.08)`
- **Dark Mode Elevation:** Rely primarily on subtle surface lightness stepping (`#0B1120` → `#111827` → `#1E293B`) and crisp `1px` borders rather than heavy shadows.

### 4.4 Application Layout Shell
- **Desktop & Electron (`>= 1024px`):**
  - Left fixed **Sidebar** (`248px` width): Brand logo (`DocuAlert` + shield icon), 5 primary links (`Dashboard`, `Upload Document`, `Secure Gallery`, `Reminders`, `Settings`), and compact **AES-256 + R2 Status Pill** at the bottom.
  - Top **Header Bar** (`64px` height): Current page title, global quick search, **Notification Bell** (with unread count badge), Theme Toggle (Light/Dark), and primary `+ Upload Document` CTA.
  - Main Content Container: Max-width `1280px`, centered with `24px–32px` padding.
- **Tablet (`768px – 1023px`):** Collapsible slide-over sidebar + 2-column KPI grid.
- **Mobile (`< 768px`):** Sticky compact topbar with hamburger drawer + single-column cards + touch-friendly `44px` minimum tap targets.

---

## 5. Signature UI Components

### 5.1 Dashboard KPI Cards (4-Column Grid)
- Equal-height cards for **Total Documents**, **Expired**, **Expiring Soon**, and **Valid**.
- Each card features a left/top semantic accent bar, crisp SVG icon inside a tinted squircle, bold `tabular-nums` count, and a subtle clickable filter action (clicking "Expired" filters directly to expired items).

### 5.2 Expired Action Callout Banner
- Shown prominently at the top of the Dashboard whenever `expiredCount > 0`.
- Soft crimson surface (`--status-expired-bg`), warning icon, explicit list of expired items, and direct **"Renew Document"** buttons that open the Renewal Modal.

### 5.3 Secure Gallery Card & Sensitive Privacy Shield
- Displays document thumbnail/icon, Document Name, Category pill, Priority badge, Expiry countdown (`14d left` / `Expired 3d ago`), and AES-256 lock icon.
- **Sensitive Documents (`isSensitive: true`):** Never display raw image content in grid thumbnails; render an intentional frosted shield tile (`"Sensitive • AES-256 Encrypted • Click to Decrypt"`) until the user explicitly opens the Secure Viewer modal.

### 5.4 Guided Upload Form (`upload.html`)
- Split 2-column desktop layout (stacks on mobile):
  - **Left Column:** Drag-and-drop file zone (supports JPG, PNG, WebP, PDF up to 10 MB), client-side preview, and an inline security assurance strip (`AES-256-GCM Encrypted → Private Cloudflare R2`).
  - **Right Column:** Structured grouped inputs for Reminder Needed toggle (`Yes` / `No`), Document Type, Category, Sensitivity radio cards (`Sensitive` vs `Non-sensitive`), Issue & Expiry Dates, live Smart Priority Preview (showing which channels—including **SMS for High**—will activate), and Connection / Relation Note.

### 5.5 Notification Drawer & SMS Audit Badges
- Slide-down or slide-over panel from the header bell icon.
- Each alert shows document title, priority pill, time ago, and small channel chips (`In-App ✓`, `Email ✓`, `Desktop ✓`, `SMS ✓ / Demo Logged`) so both users and the university supervisor immediately see multi-channel coverage.

---

## 6. CSS Custom Properties Blueprint (`frontend/css/tokens.css`)

```css
:root {
  /* Typography */
  --font-display: 'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif;
  --font-body: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', 'Cascadia Code', Consolas, monospace;

  /* Brand & Vault */
  --color-primary: #1E40AF;
  --color-primary-hover: #1D4ED8;
  --color-primary-soft: #EFF6FF;
  --color-vault: #4F46E5;
  --color-vault-soft: #EEF2FF;

  /* Surfaces & Borders (Light Default) */
  --bg-app: #F8FAFC;
  --bg-surface: #FFFFFF;
  --bg-surface-subtle: #F1F5F9;
  --border-default: #E2E8F0;
  --border-strong: #CBD5E1;

  /* Text */
  --text-primary: #0F172A;
  --text-secondary: #475569;
  --text-muted: #64748B;
  --text-on-primary: #FFFFFF;

  /* Semantic Status */
  --status-expired: #B91C1C;
  --status-expired-bg: #FEF2F2;
  --status-expired-border: #FECACA;

  --status-soon: #B45309;
  --status-soon-bg: #FFFBEB;
  --status-soon-border: #FDE68A;

  --status-valid: #047857;
  --status-valid-bg: #ECFDF5;
  --status-valid-border: #A7F3D0;

  --status-sensitive: #6D28D9;
  --status-sensitive-bg: #F5F3FF;
  --status-sensitive-border: #DDD6FE;

  /* Radii & Shadows */
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 14px;
  --radius-xl: 18px;
  --radius-full: 9999px;
  --shadow-card: 0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 3px rgba(15, 23, 42, 0.04);
  --shadow-modal: 0 20px 25px -5px rgba(15, 23, 42, 0.14), 0 8px 10px -6px rgba(15, 23, 42, 0.08);

  /* Layout */
  --sidebar-width: 248px;
  --topbar-height: 64px;
  --transition-fast: 150ms cubic-bezier(0.2, 0, 0, 1);
}

[data-theme="dark"] {
  --color-primary: #3B82F6;
  --color-primary-hover: #60A5FA;
  --color-primary-soft: rgba(59, 130, 246, 0.16);
  --color-vault: #818CF8;
  --color-vault-soft: rgba(129, 140, 248, 0.16);

  --bg-app: #0B1120;
  --bg-surface: #111827;
  --bg-surface-subtle: #1E293B;
  --border-default: #1F2937;
  --border-strong: #334155;

  --text-primary: #F8FAFC;
  --text-secondary: #94A3B8;
  --text-muted: #64748B;

  --status-expired: #FCA5A5;
  --status-expired-bg: rgba(239, 68, 68, 0.16);
  --status-expired-border: rgba(239, 68, 68, 0.35);

  --status-soon: #FCD34D;
  --status-soon-bg: rgba(245, 158, 11, 0.16);
  --status-soon-border: rgba(245, 158, 11, 0.35);

  --status-valid: #6EE7B7;
  --status-valid-bg: rgba(16, 185, 129, 0.16);
  --status-valid-border: rgba(16, 185, 129, 0.35);

  --status-sensitive: #C4B5FD;
  --status-sensitive-bg: rgba(139, 92, 246, 0.16);
  --status-sensitive-border: rgba(139, 92, 246, 0.35);

  --shadow-card: 0 1px 2px rgba(0, 0, 0, 0.35);
  --shadow-modal: 0 24px 40px rgba(0, 0, 0, 0.55);
}
```

---

## 7. Accessibility & Interaction Standards

- **Contrast:** All text/background pairings must meet **WCAG 2.1 AA** (≥ 4.5:1 for normal text, ≥ 3:1 for large text and UI controls).
- **Focus States:** Every button, link, input, and modal trigger must show a visible `:focus-visible` outline (`2px solid var(--color-primary)`, `2px` offset).
- **Color Independence:** Statuses always pair color + clear label + crisp inline SVG icon (e.g., triangle alert for Expired, clock for Expiring Soon, check-circle for Valid, shield-lock for Sensitive).
- **Reduced Motion:** Respect `@media (prefers-reduced-motion: reduce)` by disabling non-essential hover/modal animations.
- **Icons:** Use clean, consistent inline SVGs (`18px–20px`, `stroke-width: 1.75`) rather than heavy external icon fonts or raw emojis in primary UI controls.
