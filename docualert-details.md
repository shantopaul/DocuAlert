# DocuAlert – Document Expiry Manager

**Category:** Document Reminder System

**Project type:** Virtual / Varsity Project

DocuAlert হলো এমন একটা system যেটা user-এর important documents manage করতে help করে, আর কোনো document expire হওয়ার আগেই smart ভাবে reminder দিয়ে দেয়।

আমাদের daily life-এ অনেক document থাকে — NID, passport, driving license, certificates — যেগুলোর একটা expiry date থাকে। বেশিরভাগ সময় আমরা সেই date-টা ভুলে যাই। Expire হয়ে যাওয়ার পর যখন দরকার পড়ে, তখন ঝামেলায় পড়তে হয়। DocuAlert ঠিক এই problem-টাই solve করবে।

> Sir-এর কাছে project idea-টা present করার পর Sir happy হয়েছেন এবং নিজে থেকে একটা feature add করতে বলেছেন — high priority document-এর জন্য mobile number-এ SMS / message notification। সেই feature-টা এই document-এ included আছে।

## Problem statement

- Important document কখন expire হবে, সেটা মনে রাখা কঠিন — একেক document-এর expiry একেক সময়ে।

- Passport, NID, driving license expire হয়ে গেলে renewal-এ সময় লাগে, অনেক ক্ষেত্রে extra hassle, এমনকি fine-ও হতে পারে।

- Document-এর ছবি বা copy phone-এর gallery-তে এলোমেলোভাবে থাকে — দরকারের সময় খুঁজে পাওয়া যায় না, আর secure-ও না।

- কোন document sensitive আর কোনটা normal, কোনটার reminder দরকার আর কোনটার দরকার নাই — এই organization-টা manually করা সম্ভব হয় না।

তাই এমন একটা system দরকার যেখানে সব document এক জায়গায় securely রাখা যাবে, category অনুযায়ী সাজানো থাকবে, আর expiry-র আগে automatically reminder আসবে।

## Project objectives

- সব important document একটা জায়গায় store করে রাখা

- প্রতিটা document-এর expiry date track করা

- Expire হওয়ার আগেই smart reminder দেওয়া — যাতে user আগে থেকেই renewal-এর action নিতে পারে

- Document গুলোকে category, type আর sensitivity অনুযায়ী organize করা

- Document-এর image / file AES-256 encryption দিয়ে securely store করা

- Encrypted image / file **Cloudflare R2**-তে store করা — server-এর local folder-এ না

- Expired, expiring soon আর valid document গুলো একটা dashboard-এ clearly দেখানো

- Web version আর desktop version — দুই জায়গা থেকেই ব্যবহার করা যায় এমন system বানানো

## Main features

### 1. Document tracking

User তার যেকোনো important document system-এ store করতে পারবে। যেমন:

- NID (National ID Card)
- Passport
- Driving License
- Academic Certificates
- Birth Certificate
- Trade License
- Vehicle documents
- অন্য যেকোনো document যেটার expiry আছে বা user track করতে চায়

শুধু passport-type document-ই না — যেকোনো data / document store করা যাবে। Document passport হোক বা non-passport, system দুইটাই handle করবে।

প্রতিটা document-এর সাথে user চাইলে একটা connection / link রাখতে পারবে — মানে document-টা কিসের সাথে related, কার document, বা কোন কাজে লাগে, সেটা note / relation হিসেবে add করে রাখা যাবে।

### 2. Expiry notifications

DocuAlert-এর main কাজ হলো expiry notification।

- Document expire হওয়ার আগেই user reminder পাবে
- Reminder কতদিন আগে আসবে, সেটা document-এর priority অনুযায়ী ঠিক হবে
- Expire হয়ে গেলে system সেটা আলাদাভাবে দেখাবে আর user-কে action নিতে বলবে — যেমন renew করতে হবে

### 3. Document categorization

সব document category অনুযায়ী organize করা থাকবে, যাতে খুঁজে পাওয়া সহজ হয়।

| Category | Example documents |
| --- | --- |
| Identity | NID, Birth Certificate |
| Travel | Passport, Visa |
| Driving | Driving License, Vehicle documents |
| Education | Certificates, Transcripts |
| Professional | Trade License, Work permits |
| Personal | User-এর নিজের custom documents |
| Other | যেগুলো উপরের কোনোটায় পড়ে না |

### 4. Secure storage — AES-256 encryption + Cloudflare R2

- Document-এর image আর file গুলো gallery-তে **AES-256 encryption** দিয়ে encrypted করে রাখা হবে
- Encrypted file গুলো **Cloudflare R2**-তে store করা হবে — server-এর local disk-এ না, R2 bucket-এ
- Sensitive document গুলোর জন্য extra care — সেগুলো sensitive হিসেবে mark করা থাকবে
- যাতে অন্য কেউ সহজে access করতে না পারে, সেটাই AES-256 encryption-এর উদ্দেশ্য — R2-তে থাকলেও file-টা encrypted অবস্থায়ই থাকবে, raw image কেউ দেখতে পারবে না

### 5. Expiry dashboard

একটা dashboard থাকবে যেখানে এক নজরে সব document-এর অবস্থা দেখা যাবে:

- **Expired** — যেগুলোর date already পার হয়ে গেছে
- **Expiring Soon** — যেগুলো খুব তাড়াতাড়ি expire হবে
- **Valid** — যেগুলো এখনো safe আছে

### 6. Desktop reminder app

- Desktop application থেকে directly notification আসবে
- App open না থাকলেও desktop notification দিয়ে user-কে জানানো হবে যে একটা document expire হতে যাচ্ছে

## Document upload — ছবি upload করার সময়ই সব option

Document upload করা DocuAlert-এর সবচেয়ে important step। শুধু ছবি তুলে বা file select করলেই হবে না — upload করার সময়ই system user-এর কাছ থেকে জেনে নিবে document-টা আসলে কী ধরনের।

Upload করার সময় user-কে এই option গুলো দেওয়া হবে:

1. **Reminder প্রয়োজন আছে কিনা?**
   - Yes — এই document-এর জন্য expiry reminder লাগবে
   - No — reminder লাগবে না, শুধু store করে রাখলেই হবে

2. **এটা কি ধরনের document?**
   - Document type select করতে হবে — NID, Passport, Driving License, Certificate, নাকি অন্য কিছু

3. **Sensitive নাকি non-sensitive?**
   - Sensitive — যেমন passport, NID — এগুলোর জন্য extra security
   - Non-sensitive — normal document, তুলনামূলক কম ঝুঁকির

4. **কোন category-র মধ্যে পড়ছে?**
   - Identity, Travel, Driving, Education, Professional, Personal, Other — এর মধ্যে থেকে category select করা যাবে

5. **Expiry date আছে কিনা, থাকলে কবে?**
   - Issue date আর expiry date add করা যাবে

6. **Document-এর সাথে connection / relation**
   - User চাইলে document-টার সাথে একটা connection রাখতে পারবে — কার document, কিসের জন্য দরকার, বা related কোনো note

এভাবে upload-এর সময়ই সব information নিয়ে নিলে পরে system-এর জন্য বোঝা সহজ হবে কোন document-এর কখন, কীভাবে reminder দিতে হবে।

## Secure gallery — AES-256 encryption দিয়ে data store করা হবে

এটা এই project-এর একটা core requirement — **encryption অবশ্যই use করতে হবে।**

Gallery-র মধ্যে যত data থাকবে, সব encrypted করে রাখা হবে।

- **Encryption method: AES-256 encryption**
- Document-এর image, file আর important data store করার সময় AES-256 দিয়ে encrypt করা হবে
- Passport হোক বা non-passport — যেকোনো document-ই encrypted অবস্থায় থাকবে
- User যখন নিজে document দেখবে, তখনই শুধু decrypt হয়ে original document দেখা যাবে
- Sensitive document-এর ক্ষেত্রে এই encryption আরও বেশি important, কারণ এগুলো leak হলে user-এর বড় ক্ষতি হতে পারে

সহজ কথায় — gallery-তে document থাকবে, কিন্তু raw / open অবস্থায় না। AES-256 encrypted অবস্থায় থাকবে, যাতে storage secure থাকে।

### Image storage — Cloudflare R2 use করা হবে

Document-এর image / file store করার জন্য **Cloudflare R2** use করা হবে।

- Upload করা image প্রথমে **AES-256 দিয়ে encrypt** করা হবে
- তারপর encrypted file-টাই **R2 bucket-এ upload** করা হবে — raw / original image কখনো R2-তে যাবে না
- Server-এর local folder-এ image store করা হবে না — সব image R2-তে থাকবে
- R2 bucket **private** থাকবে — public link দিয়ে কেউ সরাসরি image খুলতে পারবে না
- User যখন নিজের document দেখতে চাইবে, তখন backend R2 থেকে encrypted file নামিয়ে decrypt করে দেখাবে
- Document delete করলে R2 থেকে ওই file-টাও delete করে দেওয়া হবে
- Node.js backend R2-এর সাথে S3-compatible API দিয়ে connect করবে

Flow-টা হবে এমন:

```
Upload → AES-256 Encrypt → Cloudflare R2-তে Store → দেখার সময় R2 থেকে এনে Decrypt → User-কে দেখানো
```

> R2 শুধু storage — encryption-এর কাজটা আগেই Node.js backend-এ হবে। R2-তে file থাকলেও সেটা encrypted অবস্থায়ই থাকবে।

## Add Reminder — smart ভাবে category আর type বুঝে reminder set করা

শুধু upload-এর সময় না, **Add Reminder / Reminder set করার সময়ও** system smart ভাবে কাজ করবে।

Reminder set করার সময় system:

- এটা কি category-র reminder, সেটা বুঝে নিবে
- এটা কি ধরনের document, সেটা বোঝার চেষ্টা করবে
- সেই অনুযায়ী reminder set করবে

### Priority system

সব document সমান গুরুত্বপূর্ণ না, তাই priority থাকবে:

| Priority | কাদের জন্য | Reminder behaviour |
| --- | --- | --- |
| High | Passport, NID, Driving License-এর মতো critical document | আগে থেকে বারবার reminder, Email + In-app + SMS |
| Medium | Important কিন্তু critical না এমন document | Email + In-app reminder |
| Low | কম গুরুত্বের document | In-app reminder |

- কতটুকু গুরুত্ব আর কতটুকু গুরুত্ব নাই — এই priority অনুযায়ীই ঠিক হবে কতদিন আগে, কতবার আর কোন channel-এ reminder যাবে।

## Notification system — Email, In-app, Desktop আর SMS

Reminder শুধু একভাবে না, কয়েকভাবে দেওয়া হবে:

### 1. Email notification

- Reminder দেওয়ার জন্য email use করা হবে
- Document expire হওয়ার আগে user-এর email-এ message যাবে

### 2. In-app notification

- App-এর ভিতরে notification দেখা যাবে
- Dashboard-এও expiring document গুলো highlight হয়ে থাকবে

### 3. Desktop notification

- Electron desktop app থেকে directly desktop notification আসবে
- User app-এর ভিতরে না থাকলেও notification দেখতে পাবে

### 4. SMS / Mobile notification — Sir-এর suggested feature

এটা Sir নিজে থেকে add করতে বলেছেন:

- High priority document-এর জন্য mobile number-এ message / SMS যাবে
- শুধু email না — high priority হলে **email-ও করবে, আবার number-এ SMS-ও করবে**
- Message-এ clearly বলা থাকবে কোন document-টা expire হইতেছে আর কবে expire হবে

এতে user email check না করলেও phone-এর SMS দেখে action নিতে পারবে।

## Expired document — expire হয়ে গেলে কী হবে

- Document expire হয়ে গেলে dashboard-এ সেটা **Expired** হিসেবে দেখাবে
- System user-কে বলবে document-টা expire হয়ে গেছে
- তারপরে user-কে **action নিতে বলবে** — যেমন renewal করা, নতুন document upload করা
- Renew করার পর user নতুন expiry date দিয়ে document-টা update করতে পারবে, তখন আবার সেটা Valid হয়ে যাবে

## Expiry dashboard — এক নজরে সব document-এর অবস্থা

Dashboard হবে DocuAlert-এর home screen। এখানে user দেখতে পাবে:

- মোট কয়টা document store করা আছে
- কয়টা document **Expired**
- কয়টা document **Expiring Soon**
- কয়টা document **Valid**
- সবচেয়ে তাড়াতাড়ি কোন document-টা expire হবে — সেটা সবার আগে
- High priority document গুলোর আলাদা list

Dashboard থেকে সরাসরি যেকোনো document open করা, reminder edit করা বা নতুন document add করা যাবে।

## Technology stack — শুধুমাত্র এই technology গুলোই use করা যাবে

এই project-এর জন্য technology fixed করে দেওয়া হয়েছে। এর বাইরে অন্য technology use করা যাবে না।

| Part | Technology |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js |
| Desktop App | Electron JS |
| Encryption | AES-256 |
| Image Storage | Cloudflare R2 |
| Web Version | HTML, CSS, JavaScript + Node.js |
| Desktop Version | Electron JS + HTML, CSS, JavaScript + Node.js |

- **Frontend** — HTML, CSS আর JavaScript দিয়ে user interface বানানো হবে
- **Backend** — Node.js দিয়ে server-side logic, reminder system আর notification handle করা হবে
- **Desktop version** — Electron JS দিয়ে একই web technology ব্যবহার করেই desktop app বানানো হবে
- **Web version** — Web version করার জন্যও এইগুলাই use করা হবে — HTML, CSS, JavaScript আর Node.js
- **Image Storage** — Document-এর image / file Cloudflare R2-তে store করা হবে। Node.js backend S3-compatible API দিয়ে R2-তে connect করবে। Upload-এর আগে AES-256 দিয়ে encrypt করা হবে, তাই R2-তে শুধু encrypted file-ই থাকবে।

মানে একটাই stack দিয়ে web + desktop, দুই version-ই তৈরি হবে।

## Project structure — একটাই root folder, সবকিছু একটার মধ্যে

সবকিছু **একটাই root folder**-এর মধ্যে থাকবে — frontend, backend, Electron — আলাদা repo বা আলাদা folder-এ ভাগ করা হবে না।

একটাই GitHub repo, একটাই root folder: `docualert/` — তার ভিতরেই backend content-ও বানানো হবে।

```
docualert/                  # Root folder — এটাই পুরো project
├── package.json            # একটাই package.json, root-এ
├── server.js               # Node.js backend — entry point
├── .env                    # Secret keys — GitHub-এ যাবে না
├── .env.example            # কী কী key লাগবে, তার list
├── .gitignore
├── public/                 # Frontend — HTML, CSS, JavaScript
│   ├── index.html          # Dashboard
│   ├── upload.html
│   ├── style.css
│   ├── app.js
│   └── config.js           # Backend API URL
├── backend/                # Backend content — root folder-এর ভিতরে
│   ├── routes/             # API routes — documents, reminders
│   ├── utils/
│   │   ├── encryption.js   # AES-256 encrypt / decrypt
│   │   └── r2.js           # Cloudflare R2 upload / download
│   ├── services/
│   │   ├── reminder.js     # Reminder check করা
│   │   └── notification.js # Email, SMS পাঠানো
│   └── data/               # Document-এর metadata — JSON / database file
├── electron/               # Desktop version — Electron JS
│   └── main.js
└── README.md
```

**Instruction:**

- নতুন folder বানাতে হলে root folder `docualert/`-এর ভিতরেই বানাতে হবে, বাইরে না
- Backend-এর সব code `server.js` + `backend/` folder-এর ভিতরে থাকবে
- Frontend-এর সব file `public/` folder-এর ভিতরে থাকবে
- R2 আর encryption-এর code `backend/utils/`-এর ভিতরে থাকবে
- Root-এ একবার `npm install` করলেই পুরো project-এর dependency install হবে
- Run করার command-ও একটাই, root থেকে: `npm start`

এভাবে একটাই root folder-এ সব থাকলে Sir-কে দেখানো, GitHub-এ push করা আর live deploy করা — সবই সহজ হবে।

## System modules

1. **User Module** — user-এর profile, email আর mobile number manage করা, যাতে notification পাঠানো যায়

2. **Document Module** — document add, view, edit, delete করা; category, type, sensitive / non-sensitive set করা

3. **Gallery / Storage Module** — AES-256 encryption দিয়ে document image / file securely store করা আর দরকারের সময় decrypt করে দেখানো। Storage-এর জন্য **Cloudflare R2** use করা হবে — encrypted file R2 bucket-এ upload করা হবে, আর দেখার সময় R2 থেকে এনে decrypt করে দেখানো হবে।

4. **Reminder Module** — document type আর category বুঝে reminder set করা, priority অনুযায়ী schedule করা

5. **Notification Module** — Email, in-app, desktop notification আর high priority-র জন্য SMS পাঠানো

6. **Dashboard Module** — Expired, Expiring Soon আর Valid document-এর summary দেখানো

## একটা document-এর জন্য যেসব data রাখা হবে

| Field | Description |
| --- | --- |
| Document Name | Document-এর নাম |
| Document Type | NID / Passport / License / Certificate / Other |
| Category | Identity / Travel / Driving / Education / ইত্যাদি |
| Sensitive? | Sensitive নাকি Non-sensitive |
| Issue Date | কবে issue হয়েছে |
| Expiry Date | কবে expire হবে |
| Reminder Needed? | Reminder লাগবে কিনা — Yes / No |
| Priority | High / Medium / Low |
| Image / File | AES-256 encrypted অবস্থায় **Cloudflare R2**-তে stored — R2 bucket-এ file-এর key / path save থাকবে |
| Connection / Note | Document-এর সাথে related connection বা note |
| Status | Valid / Expiring Soon / Expired — system automatically হিসাব করবে |

## User flow — user কীভাবে ব্যবহার করবে

1. User app / website open করবে

2. নতুন document add করতে **Upload**-এ যাবে — ছবি বা file select করবে

3. Upload-এর সময় form-এ জানিয়ে দিবে — reminder লাগবে কিনা, document type কী, sensitive নাকি non-sensitive, কোন category, expiry date কবে

4. System document-টাকে **AES-256 encryption** দিয়ে encrypt করে **Cloudflare R2**-তে store করবে

5. Reminder লাগলে **Add Reminder** থেকে reminder set করবে — system category আর document type বুঝে priority অনুযায়ী reminder schedule করবে

6. Dashboard-এ user সব document-এর status দেখবে — Valid, Expiring Soon, Expired

7. Expiry কাছে আসলে user **Email, in-app আর desktop notification** পাবে — high priority হলে **mobile number-এ SMS**-ও পাবে

8. Expire হয়ে গেলে dashboard-এ Expired দেখাবে আর action নিতে বলবে — user renew করে নতুন date দিয়ে document update করবে

## Security summary

- **AES-256 encryption is mandatory** — এটা ছাড়া document store করা হবে না
- Gallery-র সব document data / image encrypted অবস্থায় থাকবে
- Image / file store করা হবে **Cloudflare R2**-তে — R2 bucket private থাকবে, raw image public link দিয়ে খোলা যাবে না
- R2-তে শুধু encrypted file-ই যাবে — original image কখনো R2-তে upload হবে না
- Sensitive document আলাদাভাবে mark করা থাকবে
- শুধু owner user নিজেই তার document decrypt করে দেখতে পারবে
- Email আর mobile number শুধু notification পাঠানোর কাজে use হবে
- R2-এর Access Key / Secret Key কখনো GitHub-এ push করা যাবে না — শুধু `.env`-এ থাকবে

## Project scope

**এই project-এ যা যা থাকবে:**

- Document upload, categorization আর tracking
- AES-256 encrypted gallery storage — image / file **Cloudflare R2**-তে store করা হবে
- Smart expiry reminder with priority
- Email, in-app, desktop notification আর high priority-র জন্য SMS
- Expiry dashboard — Expired / Expiring Soon / Valid
- Web version + Electron desktop version

**এই project-এ যা থাকবে না:**

- Government website থেকে automatically document renew করা — system শুধু reminder দিবে আর action নিতে বলবে, renewal user নিজে করবে
- Fixed stack-এর বাইরের কোনো technology

## Future scope

ভবিষ্যতে চাইলে এই project-এ আরও add করা যেতে পারে:

- একই family-র একাধিক member-এর document একসাথে manage করা
- Reminder-এর সময় user নিজে customize করা — কতদিন আগে reminder চায়
- Document search আর filter আরও advanced করা

এগুলো future idea — বর্তমান project-এর main feature না।

## Conclusion

DocuAlert একটা simple কিন্তু খুব দরকারি problem solve করে — important document expire হয়ে যাওয়া।

Document গুলোকে AES-256 encryption দিয়ে securely store করে — encrypted image / file **Cloudflare R2**-তে রেখে — category আর priority অনুযায়ী সাজিয়ে, আর expire হওয়ার আগেই Email, in-app, desktop — এমনকি high priority হলে SMS দিয়ে reminder পাঠিয়ে DocuAlert নিশ্চিত করবে যাতে কোনো important document user-এর অজান্তে expire না হয়ে যায়।

একটাই stack — HTML, CSS, JavaScript, Node.js আর Electron JS — দিয়ে web আর desktop দুই version-ই তৈরি করা যাবে, আর সব code একটাই root folder `docualert/`-এর মধ্যে থাকবে, যা এই varsity project-টাকে practical আর presentable করে তুলবে।
