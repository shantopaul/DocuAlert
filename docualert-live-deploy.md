# DocuAlert – Live Deploy Guide

**Project:** DocuAlert – Document Expiry Manager
**Type:** Varsity / Virtual Project
**Stack:** HTML, CSS, JavaScript + Node.js (Backend) + Electron JS (Desktop)
**এই file-টা কিসের জন্য:** DocuAlert-এর web version-টা কীভাবে live-এ deploy করবে, সেটার step-by-step guide। Desktop version live deploy হয় না — সেটা আলাদা করে build করে share করতে হয়, সেটাও নিচে আছে।

> আগের details file: `docualert-details.md` — এই guide-টা সেই spec-এর উপর ভিত্তি করে লেখা। এখানে নতুন কোনো feature add করা হয়নি, শুধু deploy করার process দেওয়া হয়েছে।

---

## 1. Deploy-এর আগে বুঝে নাও — কী কী live যাবে, কী যাবে না

| Part | Live deploy হবে? | কীভাবে? |
| --- | --- | --- |
| Web version — Frontend (HTML, CSS, JS) | হ্যাঁ | Render / Vercel / Netlify-তে |
| Web version — Backend (Node.js) | হ্যাঁ | Render-এ Web Service হিসেবে |
| Desktop version (Electron JS) | না | `.exe` build করে share করতে হবে |
| Reminder / Notification system | হ্যাঁ, backend-এর সাথেই চলবে | Backend-এ cron / timer দিয়ে |
| Encrypted gallery files | হ্যাঁ, backend-এর storage-এ | Free plan-এ কিছু limit আছে — নিচে দেখো |

**সহজ কথায়:** Live deploy মানে শুধু web version-টা internet-এ চালু করা, যাতে Sir / অন্য কেউ link-এ click করলেই DocuAlert খুলতে পারে। Desktop app-টা live link হয় না।

---

## 2. Deploy করার আগে যা যা ready থাকতে হবে

Deploy শুরু করার আগে এই checklist-টা মিলিয়ে নাও। একটাও missing থাকলে deploy মাঝপথে আটকে যাবে।

### 2.1 Code ready checklist

- [ ] Frontend আর Backend একই GitHub repo-তে আছে
- [ ] `package.json`-এ `start` script আছে — যেমন: `"start": "node server.js"`
- [ ] Backend `process.env.PORT` use করে — নিজে থেকে fixed port (যেমন 3000) hardcode করা যাবে না
- [ ] Frontend-এ backend-এর URL hardcode করা নাই — `config.js` বা environment variable দিয়ে URL দেওয়া আছে
- [ ] `.gitignore`-এ `node_modules`, `.env`, `uploads/` (যদি থাকে) add করা আছে
- [ ] `.env.example` file আছে — যাতে কী কী secret লাগবে, সেটা বোঝা যায়, কিন্তু আসল value নাই

### 2.2 Project structure — এমন হলে deploy সহজ হবে

এটা একটা suggested structure। তোমার code-এর structure একটু আলাদা হলেও সমস্যা নাই, শুধু `server.js` আর `public/`-এর জায়গাটা ঠিক থাকলেই হবে।

```
docualert/
├── package.json
├── server.js              # Node.js backend — entry point
├── .env.example
├── .gitignore
├── public/                # Frontend — HTML, CSS, JS
│   ├── index.html         # Dashboard
│   ├── upload.html
│   ├── style.css
│   ├── app.js
│   └── config.js          # Backend API URL এখানে থাকবে
├── routes/                # (যদি আলাদা করে থাকো)
├── utils/
│   └── encryption.js      # AES-256 encryption logic
├── uploads/               # Encrypted files — git-এ যাবে না
└── electron/              # Desktop version — Electron code
    └── main.js
```

### 2.3 Account যা যা লাগবে — সব free

| Account | কেন লাগবে | Cost |
| --- | --- | --- |
| GitHub | Code রাখার জন্য | Free |
| Render | Backend + Frontend host করার জন্য | Free plan আছে |
| Gmail (optional) | Email reminder পাঠানোর জন্য | Free — App Password লাগবে |
| SMS provider (optional) | High priority-র জন্য SMS | Free trial / paid — varsity demo-তে optional |

> Varsity demo-র জন্য শুধু GitHub + Render-ই যথেষ্ট। Email আর SMS ছাড়াও dashboard + in-app reminder দেখানো যাবে।

---

## 3. সবচেয়ে সহজ উপায় — Render-এ Full App Deploy (Recommended)

একটাই service-এ frontend + backend একসাথে deploy করা — এটাই DocuAlert-এর জন্য সবচেয়ে সহজ।

### Step 1 — Code GitHub-এ push করো

```bash
cd docualert
git init
git add .
git commit -m "DocuAlert - initial version for live deploy"
git branch -M main
git remote add origin https://github.com/shantopaul/docualert.git
git push -u origin main
```

> Repo-টা public রাখলে Sir সরাসরি code-ও দেখতে পারবেন। Private রাখলেও deploy করা যাবে।

### Step 2 — Render-এ account খুলে Web Service বানাও

1. [render.com](https://render.com)-এ যাও → GitHub দিয়ে sign up / login করো
2. Dashboard-এ **New → Web Service**-এ click করো
3. তোমার `docualert` repo-টা select করো
4. এই setting গুলো দাও:

| Field | Value |
| --- | --- |
| Name | `docualert` |
| Region | Singapore (Bangladesh থেকে সবচেয়ে কাছে) |
| Branch | `main` |
| Runtime | `Node` |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Instance Type | `Free` |

5. **Create Web Service**-এ click করো

Render প্রথমবার 2–5 মিনিট সময় নিবে build করতে। Build success হলে একটা live URL দিবে, যেমন:

```
https://docualert.onrender.com
```

এই URL-টাই তোমার live DocuAlert link।

### Step 3 — Backend-এ static frontend serve করা

Backend-এ এই code-টা থাকতে হবে, যাতে একই URL-এ frontend-ও খোলে:

```js
// server.js — এর ভিতরে
const express = require('express');
const path = require('path');
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// তোমার API routes এখানে
// app.use('/api/documents', ...);
// app.use('/api/reminders', ...);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`DocuAlert live on port ${PORT}`);
});
```

> যদি plain Node.js (Express ছাড়া) use করে থাকো, তাহলে `http` module দিয়ে `public/` folder-এর file serve করতে হবে — logic একই, শুধু code আলাদা।

### Step 4 — Environment Variables set করো

Render Dashboard → তোমার service → **Environment** → **Add Environment Variable**:

| Variable | Value / Note |
| --- | --- |
| `PORT` | Render নিজে থেকে দিবে — নিজে set করতে হবে না |
| `ENCRYPTION_KEY` | AES-256-এর জন্য 32 character-এর secret key — নিজে একটা strong key বানাও, কাউকে share করবে না |
| `NODE_ENV` | `production` |
| `EMAIL_USER` | (যদি email reminder চালু করো) তোমার Gmail address |
| `EMAIL_PASS` | (যদি email reminder চালু করো) Gmail App Password — normal password না |
| `SMS_API_KEY` | (যদি SMS চালু করো) SMS provider-এর API key |

**Important:**

- `.env` file কখনো GitHub-এ push করবে না।
- `ENCRYPTION_KEY` একবার set করার পর change করবে না — change করলে আগের encrypted file গুলো আর decrypt হবে না।
- প্রতিটা variable add করার পর Render নিজে থেকে service-টা restart করবে।

### Step 5 — Live link test করো

URL খুলে এইগুলো check করো:

- [ ] Dashboard খুলছে কিনা
- [ ] নতুন document upload করা যাচ্ছে কিনা
- [ ] Upload-এর সময় reminder / type / sensitive / category option আসছে কিনা
- [ ] Upload করা document encrypted অবস্থায় save হচ্ছে কিনা
- [ ] Expired / Expiring Soon / Valid — dashboard-এ ঠিকভাবে দেখাচ্ছে কিনা
- [ ] Reminder set করা যাচ্ছে কিনা

সব ঠিক থাকলে live deploy done।

---

## 4. আলাদা করে deploy করতে চাইলে — Frontend আলাদা, Backend আলাদা

যদি frontend আর backend আলাদা রাখতে চাও, তাহলে এই উপায়টা use করো। Varsity project-এর জন্য Section 3-ই যথেষ্ট, এটা optional।

### 4.1 Backend — Render-এ (Section 3-এর মতোই)

- Render-এ Web Service বানাও, শুধু backend code deploy করো
- URL হবে যেমন: `https://docualert-api.onrender.com`

### 4.2 Frontend — Vercel বা Netlify-তে

**Vercel-এ:**

1. [vercel.com](https://vercel.com)-এ GitHub দিয়ে login করো
2. **Add New → Project** → `docualert` repo select করো
3. Root Directory: `public` select করো (frontend যেখানে আছে)
4. Deploy-এ click করো
5. URL পাবে যেমন: `https://docualert.vercel.app`

**Netlify-তে:** একই process — **Add new site → Import from Git** → Publish directory: `public`

### 4.3 Frontend থেকে Backend connect করা

`public/config.js`-এ backend-এর URL দাও:

```js
// config.js
const API_BASE_URL = "https://docualert-api.onrender.com";
// Local-এ test করার সময়: "http://localhost:3000"
```

> এই URL-টা hardcode না করে config file-এ রাখলে পরে backend-এর URL change হলেও শুধু এক জায়গায় change করলেই হবে।

### 4.4 CORS allow করতে হবে

Backend আলাদা domain-এ থাকলে frontend থেকে request block হবে। Backend-এ এটা add করো:

```js
// server.js
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', 'https://docualert.vercel.app');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
  next();
});
```

> Local test-এর সময় origin `http://localhost:3000` বা `http://127.0.0.1:5500` allow করতে হতে পারে।

---

## 5. Reminder system live-এ কীভাবে চলবে

DocuAlert-এর reminder system backend-এ চলবে — frontend বন্ধ থাকলেও backend চলতে থাকবে।

### 5.1 Reminder check করার উপায়

Backend-এ একটা timer / cron থাকবে, যেটা নিয়মিত check করবে কোন document expire হতে যাচ্ছে:

- প্রতি 1 ঘণ্টায় একবার check করা — varsity demo-র জন্য যথেষ্ট
- Check করার সময়: আজকের date + expiry date compare করা
- Expiring Soon হলে: Email + In-app notification
- High priority হলে: Email + In-app + SMS

```js
// সহজ উদাহরণ — প্রতি ঘণ্টায় check
setInterval(checkExpiringDocuments, 60 * 60 * 1000);
// Server start হওয়ার সাথে সাথে একবার check
checkExpiringDocuments();
```

### 5.2 Render Free Plan-এর একটা limit — জেনে রাখো

Render-এর Free Web Service 15 মিনিট inactive থাকলে sleep-এ চলে যায়। তখন প্রথম request-এ 30–50 second লাগতে পারে wake up হতে।

**Varsity demo-তে এটা সমস্যা না**, কারণ Sir link খোলার পর একটু wait করলেই app খুলে যাবে। কিন্তু reminder system-এর জন্য এটা একটা issue — server sleep-এ থাকলে timer-ও থেমে থাকবে।

**Demo-র জন্য solution:**

- Presentation-এর 10 মিনিট আগে live link-টা একবার খুলে server-টা wake up করে রাখো
- অথবা demo-র সময় dashboard-এ manually reminder দেখাও

**Real use-এর জন্য solution (future):** Paid plan ($7/month) নিলে server আর sleep করবে না।

### 5.3 Email reminder — Gmail দিয়ে

1. Google Account → Security → 2-Step Verification ON করো
2. App Passwords → নতুন App Password বানাও (নাম: DocuAlert)
3. সেই 16-digit password-টা Render-এর `EMAIL_PASS`-এ দাও
4. Backend-এ Nodemailer দিয়ে email পাঠাও

> Gmail-এর normal password দিয়ে email পাঠানো যাবে না — App Password-ই use করতে হবে।

### 5.4 SMS reminder — High priority-র জন্য

- SMS-এর জন্য Twilio / Vonage / local SMS provider লাগবে
- Free trial-এ সাধারণত limited SMS পাওয়া যায়
- Varsity demo-তে SMS live না দেখাতে পারলেও, code-এ SMS function থাকলে আর dashboard-এ "SMS will be sent" দেখালে Sir বুঝবেন feature-টা ready

> SMS ছাড়া deploy আটকে থাকবে না — SMS optional, Email + In-app দিয়েই demo করা যাবে।

---

## 6. Desktop version (Electron JS) — Live deploy না, Build করে share করা

Electron app-টা website-এর মতো live link হয় না। এটা install করার মতো file বানাতে হয়।

### Step 1 — Build করো

```bash
# Electron project folder-এ
npm install
npm run build
# অথবা electron-builder use করলে:
npx electron-builder --win
```

Build success হলে `dist/` folder-এ `.exe` file তৈরি হবে।

### Step 2 — Share করো

- `.exe` file-টা Google Drive-এ upload করে link share করো
- অথবা GitHub repo-তে **Releases**-এ upload করো — সেখান থেকে Sir download করতে পারবেন

### Step 3 — Desktop notification test করো

- `.exe` install করে app open করো
- একটা test document add করো যেটা কাল expire হবে
- Desktop notification আসছে কিনা check করো

> Web version live থাকলে desktop version demo-র জন্য mandatory না — web version দিয়েই সব feature দেখানো যাবে।

---

## 7. Custom Domain লাগাতে চাইলে (Optional)

Render-এর free URL (`docualert.onrender.com`) দিয়েই demo করা যাবে। তবুও নিজের domain চাইলে:

1. Render Dashboard → Service → **Settings → Custom Domain**
2. Domain add করো — যেমন: `docualert.shantopaul.com`
3. তোমার domain provider-এ (যেখানে domain কিনেছো) CNAME record add করো — Render সেটা দেখিয়ে দিবে
4. SSL certificate Render নিজে থেকে free-তে দিয়ে দিবে

> Custom domain না থাকলেও কোনো সমস্যা নাই — এটা optional step।

---

## 8. Deploy-এর পর update করবা কীভাবে

Code-এ কোনো change করলে আবার deploy করতে হবে না আলাদা করে — শুধু GitHub-এ push করলেই হবে।

```bash
git add .
git commit -m "Fix: dashboard expiry calculation"
git push origin main
```

Render / Vercel নিজে থেকে নতুন code detect করে আবার build করে deploy করে দিবে। 2–5 মিনিট wait করলেই live site-এ update দেখা যাবে।

---

## 9. Common Problems আর Solution

| Problem | কারণ | Solution |
| --- | --- | --- |
| Live link খুলছে না / Application failed | Start command ভুল, বা `PORT` hardcode করা | `process.env.PORT` use করো, `npm start` ঠিক আছে কিনা check করো |
| প্রথমবার খুলতে 30–50 sec লাগছে | Render Free plan sleep করে | Normal — wait করো, server wake up হবে |
| Frontend খুলছে কিন্তু API কাজ করছে না | Backend URL ভুল, বা CORS block | `config.js`-এ URL check করো, backend-এ CORS allow করো |
| Upload করা document দেখা যাচ্ছে না | `ENCRYPTION_KEY` change হয়ে গেছে, বা file save হয়নি | Key একই আছে কিনা check করো, Render-এ file storage temporary — restart-এ file মুছে যেতে পারে |
| Email যাচ্ছে না | Gmail App Password ভুল, বা 2-Step Verification off | App Password নতুন করে বানিয়ে Render-এ update করো |
| Reminder আসছে না | Server sleep-এ আছে, বা timer চলছে না | Demo-র আগে link খুলে server wake up করো |
| Build fail হচ্ছে | `node_modules` GitHub-এ push হয়ে গেছে, বা Node version mismatch | `.gitignore`-এ `node_modules` add করো, Render-এ Node version `18` বা `20` set করো |

---

## 10. Final Live Check — Sir-কে দেখানোর আগে

- [ ] Live URL খুলছে — `https://docualert.onrender.com`
- [ ] Dashboard-এ Expired / Expiring Soon / Valid দেখা যাচ্ছে
- [ ] একটা test document upload করে দেখানো যাচ্ছে
- [ ] Upload-এর সময় reminder / type / sensitive / category option আসছে
- [ ] AES-256 encryption-এর কথা বলা যাবে — file encrypted অবস্থায় store হচ্ছে
- [ ] High priority document-এর জন্য Email + SMS-এর plan বোঝানো যাবে
- [ ] Desktop version-এর `.exe` ready আছে (যদি দেখাতে চাও)
- [ ] GitHub repo link ready আছে

---

## Summary — এক নজরে

1. Code GitHub-এ push করো
2. Render-এ Free Web Service বানাও — Build: `npm install`, Start: `npm start`
3. Environment Variable-এ `ENCRYPTION_KEY` আর `NODE_ENV=production` set করো
4. Live URL test করো — dashboard, upload, reminder সব check করো
5. Email / SMS থাকলে সেগুলোর key add করো — না থাকলেও demo চলবে
6. Update করতে হলে শুধু GitHub-এ push করো — Render নিজে deploy করে দিবে
7. Desktop version-এর জন্য `.exe` build করে Drive / GitHub Releases-এ share করো

**Live deploy-এর জন্য শুধু GitHub + Render-ই যথেষ্ট। বাকি সব optional।**
