# KEB Accounts Officers Association — Website & Booking Portal

Version 2.19.0 · React + Vite frontend · Node.js + Express API · PostgreSQL

This is the single source of documentation for the project. It explains what the system does, how it is designed, where every file lives, which libraries are used, and how to set it up and change it safely.

Mobile app concept: open [the public and member HTML wireframe](docs/wireframes/member-public-app.html) in a browser. Its sample forms, bookings and checkout do not connect to the API.

The website has an English/ಕನ್ನಡ switch in the header and mobile menu. The selection is saved in browser storage and applies across routes. Fixed interface translations are in `frontend/src/i18n/translations.js`. The admin Site content page has separate Kannada fields for the slogan, manager name/title, office address, and history text. Published names, gallery captions, and the original Bye-Laws PDF remain as supplied by the office.

---

## Contents

1. [What the system does](#1-what-the-system-does)
2. [System design](#2-system-design)
3. [Technology stack and libraries](#3-technology-stack-and-libraries)
4. [Project structure (every path)](#4-project-structure-every-path)
5. [Setup](#5-setup)
6. [Configuration](#6-configuration)
7. [Users, roles and logins](#7-users-roles-and-logins)
8. [Frontend design](#8-frontend-design)
9. [Backend design](#9-backend-design)
10. [API reference](#10-api-reference)
11. [Database design](#11-database-design)
12. [Business rules](#12-business-rules)
13. [Security design](#13-security-design)
14. [Software configuration management](#14-software-configuration-management)
15. [Verification](#15-verification)
16. [Known limitations and open questions](#16-known-limitations-and-open-questions)

---

## 1. What the system does

The website serves the KEB Accounts Officers Association (Est. 1976, Silver Jubilee Building, Bengaluru). It has three audiences.

| Audience | What they can do |
|---|---|
| **Public visitors and guests** | Read the history and Bye-Laws, read the Privacy Policy and Terms of Use, see office bearers, power-sector officials and the gallery, check rooms and rates, send an inquiry, apply for membership, and apply for a guest room or hall without logging in. |
| **Life members** | Register with their Life Membership ID, log in, see their profile and status, book available rooms immediately, request halls, and pay room totals through an amount-filled UPI QR. |
| **Office staff (Admin, Master Admin)** | Verify members, decide membership applications, confirm bookings, record payments, upload photos, edit site content, and switch the online payment gateway ON or OFF. The Master Admin also manages admin accounts, rates and the audit log. |

Facilities managed: 17 guest rooms with 34 beds (1 AC four-bed, 4 AC two-bed, 10 non-AC two-bed, 2 non-AC one-bed), a 250-seat convention hall and a dining hall.

---

## 2. System design

### 2.1 Context

```text
 Visitor / Guest ─┐
 Life member ─────┼──►  Browser (React SPA)  ──HTTPS/JSON──►  Express API  ──SQL──►  PostgreSQL
 Admin / Master ──┘        frontend/                           backend/               database/schema.sql
                                                                  └──►  File store  backend/uploads/
                                                                        public/  (gallery, people, site images)
                                                                        private/ (member and applicant photos)
```

### 2.2 Architecture decisions

| Decision | Reason |
|---|---|
| **Three tiers** (SPA, REST API, relational DB) in one repository | Each tier can be built, tested and deployed on its own, while one repository keeps them versioned together. |
| **The API is the only authority** | The browser never supplies prices, discounts, dues status or receipt numbers. The server computes them from the database. |
| **Stateless access token + rotating refresh cookie** | Short-lived JWT (15 min) kept in memory; 7-day HttpOnly refresh cookie stored only as a SHA-256 hash and rotated on every use. |
| **Relational database with constraints** | Booking length, role values and payment-ledger immutability are enforced in PostgreSQL, not only in code. |
| **Private files never served statically** | Personal photos are returned only through authenticated endpoints. |
| **Payment options** | The gateway switch controls the demo checkout. Room UPI QR payments use the configured payee and the saved booking balance; staff verify and record the receipt. |
| **Everything staff-configurable is data** | Rates, discount, slogan, history text, contacts and images live in the database and are edited from the admin pages. |

### 2.3 Request flow

```text
React page ─► services/api.js (adds Bearer token, retries once after refresh)
          ─► Express: helmet ─► CORS ─► JSON/cookies ─► rate limiter ─► route
          ─► requireAuth (loads live user) ─► requireRole ─► validation ─► transaction ─► audit log
          ─► { data: ... }  or  { error: { message, code } }
```

---

## 3. Technology stack and libraries

Runtime: **Node.js 22 or newer** (developed on 24). Database: **PostgreSQL, UTF8 encoding** — hosted on **Neon** (PostgreSQL 18, project `fragrant-frost-79041038`, branch `production`); any PostgreSQL 14+ server also works.

### 3.1 Frontend (`frontend/package.json`)

| Library | Version | Used for |
|---|---|---|
| `react`, `react-dom` | ^19.3 | UI components and rendering |
| `react-router-dom` | ^7.18 | Client-side routes and role guards |
| `vite` | ^8.4 | Dev server and production build |
| `@vitejs/plugin-react` | ^6.3 | JSX and fast refresh |
| `oxlint` | ^1.94 | Linting |
| System fonts | none | Georgia for headings, Segoe UI / Arial for text. Nothing is loaded from another company's server |

Styling is plain CSS with custom properties (design tokens). No CSS framework and no state library: state lives in React hooks and one auth context.

### 3.2 Backend (`backend/package.json`)

| Library | Version | Used for |
|---|---|---|
| `express` | ^5.3 | HTTP server and routing |
| `pg` | ^8.23 | PostgreSQL connection pool, parameterized SQL |
| `bcryptjs` | ^3.0 | Password hashing (12 rounds) |
| `jsonwebtoken` | ^9.0 | Access and refresh tokens |
| `helmet` | ^9.0 | Security headers |
| `cors` | ^2.8 | Credentialed CORS limited to `CLIENT_URL` |
| `cookie-parser` | ^1.4 | Reads the refresh cookie |
| `express-rate-limit` | ^8.7 | Abuse protection on auth and public forms |
| `multer` | ^2.5 | Photo uploads (memory storage, 4 MB limit) |
| `dotenv` | ^18.0 | Loads `.env.local` and `backend/.env` |

### 3.3 Repository root (`package.json`)

| Library | Used for |
|---|---|
| `neon` CLI (global install) | `neon deploy`, `neon env pull`, branches |

---

## 4. Project structure (every path)

```text
KEB Project/                         Repository root
├── README.md                        This document
├── CHANGELOG.md                     Version history
├── package.json                     Root convenience scripts (setup, dev:api, dev:web, build, lint, seed)
├── .gitignore                       Ignores node_modules, dist, .env, backend/uploads, logs
├── .gitattributes                   LF line endings; binary file types
├── .editorconfig                    UTF-8, 2 spaces, LF
├── neon.ts                          Neon project configuration (services and branch policy)
├── .env.local                       Neon connection strings, written by the Neon CLI (not in Git)
├── .neon                            Link to the Neon project and branch (not in Git)
├── frontend/                        React single-page application
│   ├── index.html                   HTML entry, page title, font links
│   ├── package.json                 Frontend dependencies and scripts (dev, build, lint, preview)
│   ├── vite.config.js               Vite configuration
│   ├── .oxlintrc.json               Lint rules
│   ├── .env.example                 VITE_API_URL sample
│   ├── public/
│   │   └── branding/
│   │       ├── emblem-seal.png                   Round seal, transparent (header, footer, home, login)
│   │       ├── emblem.png                        Full emblem, transparent
│   │       ├── emblem.jpeg                       Original scan of the emblem
│   │       ├── jubilee-50.png                    50-year logo, transparent (watermark)
│   │       └── membership-application-form.jpeg  Paper form for reference
│   └── src/
│       ├── main.jsx                 Mounts React, router, AuthProvider, styles
│       ├── App.jsx                  Route table with role guards
│       ├── styles/
│       │   ├── base.css             Design tokens (paper, ink, deep blue, ochre; 3 px corners), reset
│       │   ├── layout.css           Header, navigation, footer, cards, modals, breakpoints
│       │   ├── portal.css           Forms, tables, badges, home hero, admin shell, on/off switch
│       │   └── theme.css, designs.css   Site theme and the Journey design, loaded last
│       ├── services/
│       │   └── api.js               API client: token, refresh, errors, uploads, INR/date formatting
│       ├── context/
│       │   └── AuthContext.jsx      Session state: login, register, logout, reloadUser
│       ├── hooks/
│       │   └── index.js             useApi(path) data loader; useSite() cached site content
│       ├── data/
│       │   └── companies.js         Six power companies with Kannada names and links
│       ├── components/
│       │   ├── Layout.jsx           Header, navigation, mobile drawer, footer with Privacy and Terms links
│       │   ├── ui.jsx               Loading, Empty, Notice, Modal, Field, Badge, StatusBadge,
│       │   │                        AuthImage (protected photos), RequireRole (route guard)
│       │   ├── BookingForm.jsx      Shared booking form: dates, availability, rooms, price preview
│       │   ├── BookingCard.jsx      One booking with amounts, payments and action buttons
│       │   ├── PaymentModal.jsx     Online payment of a booking balance, receipt
│       │   ├── GatewaySwitch.jsx    Payment gateway ON/OFF switch (Admin and Master Admin)
│       │   ├── PhotoInput.jsx       Photo picker with preview and crop presets (passport, gallery, person, hero)
│       │   ├── PhotoFrame.jsx       Shows any photo uncut on a blurred copy of itself
│       │   ├── ImageCropper.jsx     Crop dialog: move, zoom and rotate a photo inside a frame
│       │   ├── ByeLawsReader.jsx    Bye-Laws as text, one page at a time (Previous / Next); never changes the address
│       │   ├── ByeLawsLink.jsx      A word in a sentence that opens the reader in a window (application form, How to join)
│       │   └── SmartBack.jsx        Back button with breadcrumbs
│       └── pages/
│           ├── Home.jsx             Emblem, building photo, slogan, three options, company links
│           ├── About.jsx            History, with the Bye-Laws reader on the same page
│           ├── ByeLaws.jsx          Old /bye-laws link: redirects to the Bye-Laws on the History page
│           ├── HowToJoin.jsx        Steps to become a member
│           ├── Privacy.jsx          Privacy Policy
│           ├── Terms.jsx            Terms of Use
│           ├── OfficeBearers.jsx    Directory grouped by role
│           ├── Officials.jsx        Power-sector officials and company links
│           ├── RoomsHalls.jsx       Capacity and rates
│           ├── Gallery.jsx          Albums with dates and captions; full-size viewer
│           ├── Contact.jsx          Manager contact and inquiry form
│           ├── GuestRoom.jsx        Public guest room / hall application
│           ├── ApplyMembership.jsx  New-officer membership application
│           ├── Login.jsx            Login and password reset
│           ├── RegisterMember.jsx   Existing life member registration with ID check
│           ├── Dashboard.jsx        Member profile, status and bookings
│           ├── BookRoom.jsx         Member booking
│           └── admin/
│               ├── AdminLayout.jsx  Sidebar with pending counts
│               ├── Overview.jsx     Counters and the payment gateway switch
│               ├── Members.jsx      Approve, reject, review, disable members
│               ├── Applications.jsx Decide membership applications (office-use fields)
│               ├── Bookings.jsx     Confirm, reject, cancel; record payments
│               ├── Register.jsx     Member register and dues; CSV import
│               ├── Inquiries.jsx    Contact messages
│               ├── GalleryAdmin.jsx Upload and delete gallery photos
│               ├── People.jsx       Office bearers and officials with photos
│               ├── SiteContent.jsx  Home photo, texts, manager contact
│               ├── ByeLawsAdmin.jsx Edit, add and delete Bye-Laws pages, with a live preview
│               └── Master.jsx       Master only: gateway, rates, discount, admins, audit log
├── backend/                         REST API
│   ├── package.json                 Backend dependencies and scripts (dev, start, seed)
│   ├── .env.example                 Sample configuration (copy to .env)
│   ├── .env                         Local secrets (not in Git)
│   ├── uploads/                     Uploaded photos (not in Git): public/ and private/
│   └── src/
│       ├── server.js                App bootstrap, middleware order, route mounting, shutdown
│       ├── migrate.js               Applies database/schema.sql over the direct connection
│       ├── seed.js                  Idempotent seed: facilities, settings, site content, demo users
│       ├── loadBylaws.js            Loads the Bye-Laws pages when the table is empty (npm run bylaws:load)
│       ├── data/
│       │   └── byLaws2014.js        The 2014 Bye-Laws book typed out, page by page (first load only)
│       ├── config/
│       │   ├── env.js               Loads and validates environment variables
│       │   └── db.js                Connection pool, query(), withTransaction()
│       ├── middleware/
│       │   ├── auth.js              requireAuth, requireRole
│       │   ├── errorHandler.js      404 and error envelope
│       │   └── rateLimiters.js      Limits for auth, login, contact, applications, guest bookings
│       ├── routes/
│       │   ├── authRoutes.js        Register, login, refresh, logout, reset, profile, own photo
│       │   ├── publicRoutes.js      Site content, directories, gallery, facilities, contact, applications
│       │   ├── bookingRoutes.js     Member and guest bookings
│       │   ├── paymentRoutes.js     Online orders and verification (gateway-gated)
│       │   ├── adminRoutes.js       Overview, gateway switch, members, register, applications,
│       │   │                        bookings, payments, inquiries, facilities
│       │   ├── adminContentRoutes.js Gallery, office bearers, officials, site content and images
│       │   └── masterRoutes.js      Admin accounts, settings, facility rates, audit log
│       └── utils/
│           ├── helpers.js           AppError, validators, user mapping, code generator
│           ├── tokens.js            JWT signing, refresh cookie, hashing
│           ├── upload.js            Multer setup, image type check, save/remove/send files
│           ├── settings.js          App settings, defaults, audit() writer
│           ├── dues.js              Dues lookup against the member register
│           └── bookings.js          Stay validation, facility locks, conflicts, pricing, payments
├── database/
│   ├── schema.sql                   All tables, constraints, triggers, sequence, view (safe to re-run)
│   └── reference-data.sql           Companies and the default fee schedule (no member data)
└── docs/
    └── reference/                   Source material supplied by the association
        ├── website-requirements.docx
        ├── membership-application-form.jpeg
        ├── logos/                   Larger copies of the two new header logos (English KEB seal, AOA 50), transparent background
        ├── association-emblem.jpeg
        ├── jubilee-50-years.jpeg
        └── gallery-photos/          The 10 source photos for the gallery (numbered, named by content).
                                     Uploaded copies live in backend/uploads/public (not in Git)
```

---

## 5. Setup

### 5.1 Prerequisites

- Node.js 22 or newer
- PostgreSQL 14 or newer

### 5.2 Database

The backend reads its database connection from `backend/.env` (or a real environment variable), not the repository's `.env.local`. This workspace currently uses Neon. Its compute can sleep while idle, so the first request after a pause may take several seconds. Public API responses are cached in the running server for five minutes and cleared after staff update the relevant content; the browser also reuses recently loaded public data.

**Option A — Neon.** The repository is linked to Neon project `fragrant-frost-79041038`, branch `production`. The schema and seed data are already applied there.

```bash
npm i -g neon@latest        # once per machine
neon login                  # once per machine
neon env pull               # writes DATABASE_URL and DATABASE_URL_UNPOOLED into .env.local
# Set those connection strings in backend/.env before running the API or migrations.
npm run db:schema           # applies database/schema.sql (safe to re-run)
```

- `DATABASE_URL` is the pooled connection (host contains `-pooler`); the API uses it for all normal traffic.
- `DATABASE_URL_UNPOOLED` is the direct connection; `npm run db:schema` uses it, because schema changes must not go through the pooler.
- `neon deploy` applies `neon.ts` to the branch and refreshes `.env.local`.
- The compute sleeps when idle; the first request after a pause takes a little longer.

**Option B — your own PostgreSQL server.** The database **must be UTF8**. On Windows the default is WIN1252, which cannot store ₹ or Kannada text; `schema.sql` stops with a clear error if the encoding is wrong.

```sql
CREATE DATABASE keb_portal WITH ENCODING 'UTF8' TEMPLATE template0;
```

Delete `.env.local`, set `DATABASE_URL` in `backend/.env`, then run `npm run db:schema`.

To rebuild a database created from version 1: `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` and apply the schema again.

### 5.3 Backend

```bash
cd backend
cp .env.example .env        # then edit .env: three random secrets (and DATABASE_URL if not using Neon)
npm install
npm run db:schema           # creates or upgrades the tables
npm run seed                # facilities, default settings, site content, demo logins (development only)
npm run dev                 # http://localhost:5050/api/v1
```

Generate each secret with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

### 5.4 Frontend

```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

The development server proxies `/api` and `/uploads/public` to `http://localhost:5050`. Set `DEV_API_TARGET` when the backend runs at another address. `VITE_API_URL` is used by production builds; an inherited value does not change development requests.

### 5.5 Shortcuts from the repository root

| Command | Does |
|---|---|
| `npm run setup` | Installs backend and frontend dependencies |
| `npm run db:schema` | Applies `database/schema.sql` |
| `npm run seed` | Seeds the database |
| `SKIP_DEMO_SEED=true npm run seed` | Seeds facilities and site defaults without demo accounts in development |
| `npm run dev:api` | Starts the API with auto-restart |
| `npm run dev:web` | Starts the frontend dev server |
| `npm run build` | Builds the frontend into `frontend/dist/` |
| `npm run lint` | Lints the frontend |
| `npm run start:api` | Starts the API for production |

### 5.6 Production notes

- Set `NODE_ENV=production`. Secrets shorter than 32 characters are refused.
- Demo accounts are not created. Set `SEED_MASTER_EMAIL` and `SEED_MASTER_PASSWORD` before `npm run seed` to create the Master Admin.
- Serve `frontend/dist/` from a web server and set `VITE_API_URL` at build time.
- Set `CLIENT_URL` to the site's address and `TRUST_PROXY=true` behind a reverse proxy.
- Back up the database and `backend/uploads/` together.

---

## 6. Configuration

### 6.1 Backend

Values are read in this order, first one found wins: real environment variables, then (no longer read: `.env.local` at the repository root, Neon) then `backend/.env`.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `DATABASE_URL` | yes | — | PostgreSQL connection string (pooled on Neon) |
| `DATABASE_URL_UNPOOLED` | no | `DATABASE_URL` | Direct connection used by `npm run db:schema` |
| `JWT_ACCESS_SECRET` | yes | — | Signs access tokens |
| `JWT_REFRESH_SECRET` | yes | — | Signs refresh tokens; must differ from the access secret |
| `PAYMENT_HMAC_SECRET` | yes | — | Verifies payment signatures |
| `IDENTITY_ENC_KEY` | to save Aadhaar/PAN | — | 32 random bytes, base64. Encrypts Aadhaar and PAN. **Back it up:** without it stored numbers cannot be read again |
| `IDENTITY_HMAC_SECRET` | to save Aadhaar/PAN | — | Random hex. Makes the "one Aadhaar / PAN per member" check possible without storing the number |
| `PORT` | no | `5050` | API port |
| `NODE_ENV` | no | `development` | `production` enables strict checks |
| `CLIENT_URL` | no | `http://localhost:5173` | Allowed browser origins, comma-separated |
| `PAYMENT_SANDBOX` | no | `true` | Server issues the checkout signature (no real gateway) |
| `TRUST_PROXY` | no | `false` | Set `true` behind a proxy |
| `UPLOAD_DIR` | no | `backend/uploads` | Where photos are stored |
| `SEED_MASTER_EMAIL`, `SEED_MASTER_PASSWORD` | production seed | — | Creates the Master Admin |
| `ALLOW_DEMO_SEED` | no | `false` | Allows demo accounts in production (not recommended) |

### 6.2 Frontend — `frontend/.env`

| Variable | Default | Meaning |
|---|---|---|
| `VITE_API_URL` | `http://localhost:5050/api/v1` | API URL embedded in production builds |
| `DEV_API_TARGET` | `http://localhost:5050` | Backend target for the frontend development proxy |

### 6.3 Settings stored in the database (changed from the admin pages)

| Setting | Default | Who can change it |
|---|---|---|
| `payment_gateway_enabled` | `false` | Admin and Master Admin |
| `member_discount_percent` | `20` | Master Admin |
| `dining_standalone_allowed` | `false` | Master Admin |
| `rates_confirmed` | `false` | Master Admin |

---

## 7. Users, roles and logins

| Role | Created by | Lands on | Access |
|---|---|---|---|
| `member` | Applying for membership (new officers) or self-registration (existing life members), then verified by staff | `/dashboard` | Own profile and bookings |
| `admin` | Master Admin | `/admin` | All admin pages except Master controls |
| `master_admin` | Seed | `/admin` | Everything, including `/admin/master` |

Guests have no account.

**Normal users and members.** Anyone can create a free account (`/signup`): a *normal user* (`account_status = applicant`). A normal user cannot book or pay. A person who applies for membership *without* an account gets a temporary normal-user login created together with the application. A rejected applicant is simply a normal user again and may apply once more.

**How a normal user becomes a member**

1. **Apply** — from `/apply-membership` (signed in: no email or password to type; not signed in: a login is created). Personal, professional, office and residential details, Aadhaar, PAN and photo.
2. **Review** — an admin or master admin opens admin → Applications and **accepts** or **rejects** it. Accepting generates the Life Membership ID automatically (`LM-1656`, `LM-1657`, … from `member_no_seq`; nobody types it) and fixes the fee (default ₹6,650, adjustable per person). The login becomes `payment_due`.
3. **Pay** — the applicant's dashboard shows the acceptance, the ID and the fee breakdown with **Pay online** (when the gateway switch is ON). Online payment records the money and moves the application to `paid`; it does **not** make the member yet.
4. **Verify** — an admin or master admin checks the payment (admin → Applications → *Verify payment*) and presses **Verify payment & make member**. One transaction then issues the member-register row (dues clear), the identity record, the fee record and makes the login `active`. If the applicant pays at the office instead, the admin records it (*Record payment received*) and that completes the membership at once.

There is no e-mail or SMS service yet: the "please pay" and "you are a member" messages appear on the applicant's dashboard (use *Refresh status*).

Account status: `applicant` (normal user) → `payment_due` → `active`. Application status: `submitted` → `approved` → `paid` → `completed` (or `rejected`). For existing life members registering with their ID: `pending`/`review` → `active`.

Demo logins created by the seed outside production (password `Password@123`):

| Login | Role | Note |
|---|---|---|
| `master@keb.org` | Master Admin | |
| `admin@keb.org` | Admin | |
| `member@keb.org` (ID `KEB-2026-001`) | Member | Dues clear (the one sample member) |

---

## 8. Frontend design

### 8.1 Layers

```text
pages/  ──use──►  components/  ──use──►  hooks/ and context/  ──use──►  services/api.js  ──►  API
```

A page never calls `fetch` directly. All network access goes through `services/api.js`, which adds the token, refreshes the session once on a 401, and turns error envelopes into `Error` objects with `status` and `code`.

### 8.2 Routes (`src/App.jsx`)

| Path | Page | Access |
|---|---|---|
| `/` | Home | Public |
| `/about` | History | Public |
| `/about` (`#bye-laws`) | History, and the Bye-Laws as text, page by page, on the same page. `/bye-laws` redirects here. On the application form and How to join, the Bye-Laws open in a window on top, so nothing typed is lost | Public |
| `/how-to-join` | How to become a member | Public |
| `/privacy`, `/terms` | Privacy Policy, Terms of Use | Public |
| `/office-bearers` | Office bearers | Public |
| `/officials` | Power-sector officials | Public |
| `/rooms` | Rooms and halls | Public |
| `/gallery` | Gallery | Public |
| `/contact` | Contact | Public |
| `/guest-room` | Guest room application | Public |
| `/apply-membership` | Membership application | Public |
| `/login`, `/register` | Login, member registration | Public |
| `/dashboard` | Member dashboard | Logged in |
| `/book` | Member booking | Member |
| `/admin` | Overview and gateway switch | Admin, Master |
| `/admin/members`, `/applications`, `/bookings`, `/register`, `/inquiries`, `/gallery`, `/people`, `/site`, `/fees`, `/bylaws` | Admin pages | Admin, Master |
| `/admin/master` | Master controls | Master |

`RequireRole` (in `components/ui.jsx`) redirects visitors to `/login?redirect=...` and sends the wrong role to `/`. This is for convenience only; the API enforces every permission again.

### 8.3 Visual design

- **Colours are fixed: graphite and blue.** Page `#F0F0EE`, panels `#FAFAF9`, quiet areas `#E2E2DF`, ink `#23262A`, graphite `#33404D` (header, footer, table heads, dark openings), blue `#2B6697` (action buttons, the call-to-action band, rules). The tokens are in `styles/base.css`. The earlier 29 colour themes were removed on request.
- **Page design.** The site uses the "Journey" design only (chosen by the office from 25 trial designs; the three-dots menu has been removed). It is fixed by the `data-*` attributes on `<html>` in `index.html`, and `styles/designs.css` draws it through CSS variables that `styles/theme.css` reads. Do not hard-code colours or corner radii in new pages: use `var(--radius)`, `var(--btn-r)` and the colour tokens. The serif font, Instrument Serif (SIL Open Font License), is kept in `public/fonts/` and loaded from this site, never from another host; the other text is system sans.
- **Header (final).** Quiet grey bar, compact layout, round highlight on the current page, with three logos on the left (Kannada KEB seal, English KEB seal, AOA 50). It is fixed by `data-hbg="sunk" data-hlayout="compact" data-hnav="pill"` on `<html>` in `index.html` and drawn at the end of `styles/designs.css`. There are no menus for choosing colours or designs any more, and `index.html` deletes anything an earlier menu saved in a browser.
- Keep new pages on the tokens: use the CSS variables, never a hard-coded colour, and never a hard-coded corner radius (`var(--radius)` and `var(--btn-r)`), so every design draws them correctly. No icon library, no emoji, no em dashes.
- The 50-year logo is a faint watermark on the home page.
- Responsive breakpoints at 1180 px (navigation collapses to a drawer), 1024 px and 720 px.

---

## 9. Backend design

### 9.1 Layers

```text
server.js  ─►  middleware/  ─►  routes/  ─►  utils/  ─►  config/db.js  ─►  PostgreSQL
```

- **routes/** validate input, check permissions and shape the response.
- **utils/** hold rules shared by several routes (pricing, dues, conflicts, payments, settings, uploads).
- **config/** owns the environment and the connection pool.

### 9.2 Conventions

- Base path `/api/v1`. JSON fields are camelCase. Money is integer **paise**.
- Success: `{ "data": ... }`. Failure: `{ "error": { "message": "...", "code": "..." } }`.
- Every state-changing admin action writes a row to `audit_log`.
- Multi-step changes run inside `withTransaction()`; rows that must not change concurrently are locked with `FOR UPDATE`.

### 9.3 Rate limits

| Scope | Limit |
|---|---|
| All auth routes | 300 per 15 min |
| Register, ID check, password reset | 20 per 15 min |
| Login | 20 failed attempts per 15 min |
| Contact form, membership application, guest booking | 10 per hour each |

---

## 10. API reference

All paths are under `/api/v1`. "Admin" means `admin` or `master_admin`.

### Authentication — `/auth`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/auth/check-member-id` | Public | Checks a Life Membership ID and date of birth; returns saved profile fields only when they match |
| POST | `/auth/register` | Public | Existing-member registration (multipart, photo required) |
| POST | `/auth/login` | Public | Login with ID or email |
| POST | `/auth/refresh` | Cookie | New access token; rotates the refresh cookie |
| POST | `/auth/logout` | Cookie | Ends the session |
| POST | `/auth/password-reset/request` | Public | Creates a 6-digit code (15 min) |
| POST | `/auth/password-reset/confirm` | Public | Sets a new password |
| GET, PATCH | `/auth/me` | Logged in | Read or update own profile |
| GET | `/auth/me/photo` | Logged in | Own photo |

### Public

| Method | Path | Purpose |
|---|---|---|
| GET | `/site` | Site texts, images, public settings, office hours |
| GET | `/office-bearers`, `/officials` | Directories |
| GET | `/gallery/albums` | Albums with photos |
| GET | `/facilities` | Rooms, halls and rates |
| GET | `/facilities/availability?from=&to=` | Which spaces are free |
| POST | `/contact` | Inquiry |
| GET | `/membership-fees` | Current compulsory fees and total |
| GET | `/bylaws` | Bye-Laws pages in order `{ pages: [{ id, pageNo, title, body }], updatedAt }` |
| POST | `/auth/signup` | Free normal-user account `{ fullName, email, phone, password }` |
| POST | `/membership-applications` | Apply without an account (multipart); creates the temporary normal-user login |
| GET | `/membership/mine` | (logged in) my latest application: status, ID, fee lines, receipt |
| POST | `/membership/apply` | (logged in normal user) apply from the account (multipart) |

### Bookings — `/bookings`

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/bookings` | Member | Request a booking |
| POST | `/bookings/guest` | Public | Guest application |
| POST | `/bookings/guest/:id/access` | Private guest link token | See status, balance and receipts for a guest booking |
| GET | `/bookings/mine` | Member | Own bookings |
| GET | `/bookings/:id` | Member | One booking with payments |
| POST | `/bookings/:id/cancel` | Member | Cancel a pending request |

Body: `{ bookingType: "room" | "hall" | "hall_with_dining" | "dining", roomIds?, startsAt, endsAt, purpose }`.

### Online payments — `/payments` (returns 403 `GATEWAY_OFF` when the switch is off)

| Method | Path | Purpose |
|---|---|---|
| POST | `/payments/orders` | Creates an order for a booking's balance (`Idempotency-Key` header supported) |
| POST | `/payments/verify` | Verifies the signature, records the payment, issues the receipt |
| POST | `/payments/guest-order` | Private-link guest order for a confirmed hall event |
| POST | `/payments/guest-verify` | Verifies a guest event payment and records its receipt against the booking |
| GET | `/payments/my-history` | Own payments |

### Admin — `/admin`

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/overview` | Pending counts |
| GET | `/admin/settings` | Current settings |
| PATCH | `/admin/settings/payment-gateway` | **Gateway ON/OFF** `{ enabled }` |
| GET | `/admin/members`, `/admin/members/:id`, `/admin/members/:id/photo` | Members |
| PATCH | `/admin/members/:id/status` | `approve`, `reject`, `review`, `disable`, `enable` |
| GET | `/admin/register` | Members, 50 per page: `?q=&duesStatus=&incomplete=1&page=`. Returns `{items, total, page, pageSize, summary}`; each item lists `missingFields` and a masked Aadhaar/PAN (never the full numbers) |
| POST | `/admin/register` | Add a member (any profile fields; `aadhaar` and `pan` are validated, then encrypted) |
| PATCH | `/admin/register/:id` | Edit any profile field, dues, or replace Aadhaar/PAN (blank Aadhaar/PAN = unchanged) |
| GET, POST | `/admin/register/:id/photo` | Member photograph (private; admins only) |
| GET | `/admin/companies` | Company list for the member form |
| POST | `/admin/register/import` | CSV import `{ csv }` |
| GET | `/admin/applications`, `/:id`, `/:id/photo` | Membership applications |
| PATCH | `/admin/applications/:id/decision` | Accept `{ action: "approve", fees?: {code: rupees}, note }` (the ID is generated; login becomes `payment_due`) or reject `{ action: "reject", note }` (back to normal user) |
| POST | `/admin/applications/:id/verify-payment` | Verify an online payment (`paid`) and make the member |
| POST | `/admin/applications/:id/payment` | Record a fee paid at the office `{ method, referenceNo, note }`; completes the membership |
| GET, POST, PATCH | `/admin/fees`, `/admin/fees/:id` | Fee schedule, change history, add or edit a fee |
| GET | `/admin/bookings`, `/admin/bookings/:id` | Bookings |
| PATCH | `/admin/bookings/:id/decision` | `confirm`, `reject`, `cancel` |
| POST | `/admin/bookings/:id/payments` | Record cash, UPI, cheque or bank transfer |
| GET, PATCH | `/admin/inquiries`, `/admin/inquiries/:id` | Inquiries |
| GET | `/admin/facilities` | All rooms and halls |
| GET, POST, DELETE | `/admin/gallery`, `/admin/gallery/photos`, `/admin/gallery/photos/:id` | Gallery photos |
| GET, POST, PATCH, DELETE | `/admin/office-bearers`, `/admin/officials` | People with photos |
| GET, PATCH | `/admin/site` | Site texts |
| GET, POST | `/admin/bylaws` | Bye-Laws pages; add a page `{ title, body, afterPage? }` (later pages move down) |
| PATCH, DELETE | `/admin/bylaws/:id` | Change a page `{ title?, body? }`; delete a page (the rest are renumbered; the last page cannot be deleted) |
| POST, DELETE | `/admin/site/image`, `/admin/site/image/:key` | Home page photo |

### Master — `/master` (Master Admin only)

| Method | Path | Purpose |
|---|---|---|
| GET, POST | `/master/admins` | List and create admins |
| PATCH | `/master/admins/:id` | `disable`, `enable`, `reset_password` |
| GET | `/master/members/purge-preview?memberNo=...` | Preview all records linked to an exact Life Membership ID |
| DELETE | `/master/members` | Permanently remove a member and linked records after typed ID and preview confirmation |
| PATCH | `/master/settings` | Discount, dining alone, rates confirmed |
| PATCH | `/master/rates/:group` | Set the daily price for a room type or hall; existing booking totals stay fixed |
| PATCH | `/master/facilities/:id` | Name, rate, active |
| GET | `/master/audit-log` | Audit trail |

---

## 11. Database design

`database/schema.sql` creates 23 tables, 1 view (`member_profile_gaps`) and the `receipt_seq` sequence. `database/reference-data.sql` holds the lookup values and default fee schedule (applied separately; it contains no member data).

| Group | Tables | Purpose |
|---|---|---|
| Accounts | `users`, `refresh_tokens`, `password_resets` | Logins, roles, status, sessions |
| Membership | `member_register`, `member_identity`, `membership_applications`, `companies` | Master member record (key = L.M. number), Aadhaar/PAN kept encrypted and apart, new-officer applications, employer lookup |
| Fees | `fee_components`, `fee_component_history` | The editable membership fee schedule and an automatic change history |
| Facilities | `facilities` | Rooms and halls with rates |
| Bookings | `bookings`, `booking_facilities`, `booking_payments` | Requests, the spaces they cover, money received |
| Online payments | `payments`, `payment_events` | Gateway orders and an append-only ledger |
| Configuration | `app_settings`, `site_content` | Switches and editable texts/images |
| Bye-Laws | `bylaw_pages` | The Bye-Laws as text, one row per page, in page order (v6) |
| Content | `office_bearers`, `officials`, `gallery_albums`, `gallery_media` | Public directories and gallery |
| Operations | `contact_inquiries`, `audit_log` | Inquiries; who did what and when |

Key relationships:

```text
users 1──* bookings *──* facilities          (through booking_facilities)
bookings 1──* booking_payments *──0..1 payments 1──* payment_events
users.member_no  ~  member_register.member_no   (matched, case-insensitive)
membership_applications ──approve──► member_register
member_register.member_no (L.M. no) 1──0..1 member_identity    (foreign key, cascades on rename/delete)
member_register *──0..1 companies                              (company_id)
member_register ──► member_profile_gaps (view: which details are still missing)
fee_components 1──* fee_component_history                      (written by a trigger)
```

### Member master data (v3)

`member_register` is the master record. Its `member_no` holds the **L.M. number** from the association's list and is the foreign key other tables use. The KPTCL workbook import copies only name, valid date of birth, designation and L.M. number. Other profile fields remain empty until someone fills them in. The admin screen for completing members reads the `member_profile_gaps` view, which lists the missing fields per member, until every member shows zero gaps. A retired member is not asked for the three office-contact fields.

To re-run this import: `cd backend && npm run members:import-kptcl -- /path/to/kptcl.xlsx` (requires Python 3 and `openpyxl`). Existing register rows are not overwritten. Invalid or missing dates remain empty and the command reports their workbook row numbers. The import does not create login passwords: a member registers at `/register`, sets a password, and can then log in with their L.M. number and that password. The office verifies the account before bookings are enabled.

The existing-member lookup accepts a bare numeric L.M. number, `LM-123`, or `L.M. No. 123`. It fills saved details only after the entered date of birth matches the register. The workbook import contains only the number, name, designation and any valid date of birth; members must enter contact and address details themselves. If the register has no date of birth, the form can still be completed manually and sent for office review.

| Profile group | Columns on `member_register` |
|---|---|
| Personal and professional | `full_name`, `designation`, `workplace`, `company_id`, `academic_qualification`, `date_of_birth`, `service_joining_date`, `aao_reporting_date`, `photo_path`, `service_status` (`working`/`retired`), `voter_sl_no` |
| Office contact | `office_address`, `office_phone` (with STD code), `office_mobile` |
| Residential contact | `residential_address`, `residential_phone` (with STD code), `mobile`, `email` |
| Bookkeeping | `record_source` (`legacy_import`/`application`/`admin`), `import_notes`, `profile_updated_by`, `profile_updated_at` |

`member_identity` holds Aadhaar and PAN: AES-256-GCM ciphertext (`*_enc`), a keyed HMAC-SHA256 (`*_hash`, makes duplicates impossible without storing the number) and the last four characters (`*_last4`, the only part ever displayed). The keys (`IDENTITY_ENC_KEY`, `IDENTITY_HMAC_SECRET`) belong in the API environment, never the database; the API validates the number formats before encrypting.

`fee_components` stores the fee schedule in paise. `is_mandatory` components make up the form total; the default total is Rs 6,650 (admission 50 + life membership 1,000 + annual subscription 600 + building fund 5,000). Benevolent Fund (500) and Welfare Fund Advance (400) are "marked" on the paper form, are not in its total, and so start as optional. Every change to an amount or flag is recorded in `fee_component_history` by a trigger.

Constraints: dates of birth between 1920 and 2010; joining date after birth; AAO date not before joining; mobile numbers are exactly 10 digits; email shape; one Aadhaar and one PAN per member; one voter serial per member.

Integrity enforced by the database: a booking must last 24 hours to 7 days; `payment_events` rows cannot be updated or deleted (trigger); receipt numbers come from one sequence; emails and member numbers are unique.

---

## 12. Business rules

| Rule | Where enforced |
|---|---|
| A stay is 24 hours to 7 days, starting in the future | `utils/bookings.js` and a table constraint |
| Confirmed bookings of the same space cannot overlap; pending requests may | `findConflicts` with row locks, re-checked at confirmation |
| Price = public rate × days (rounded up); members get the discount, guests pay full | `priceStay` |
| Hall with dining reserves both halls; dining alone only if allowed | `resolveFacilities` |
| Dues are checked when the ID is entered, at booking and again at confirmation | `utils/dues.js` |
| Overdue dues reject the booking automatically with an explanation | `bookingRoutes.js`, `adminRoutes.js` |
| Missing ID or unavailable dues goes to office review | `authRoutes.js`, `bookingRoutes.js` |
| Payments only against confirmed bookings; never more than the balance | `recordBookingPayment` |
| Demo checkout only while the gateway is ON; room UPI QR is separate | `paymentRoutes.js` |
| The Life Membership ID is generated by the system, never typed | `utils/membership.js` (`nextMemberNo`) |
| Accepting an application needs a fee total above ₹0 | `adminRoutes.js` |
| An online payment only marks the application `paid`; an admin must verify it before the person is a member | `paymentRoutes.js`, `adminRoutes.js` |
| A rejected person is a normal user again and may re-apply (one live application per person) | `adminRoutes.js`, `membershipRoutes.js`, unique index |
| An applicant cannot book or pay anything until the membership fee is paid | `bookingRoutes.js` (account status) |
| Paying the fee is one transaction: receipt, register row, identity, completed application, active login; repeating it never charges twice | `utils/membership.js`, `paymentRoutes.js` |
| A Life Membership ID already in the register is detected before any receipt number is used | `paymentRoutes.js` |
| Staff review hours 8:00 AM – 6:00 PM | Displayed only (not enforced) |
| The Bye-Laws are text in the database; what an admin saves is what every visitor reads at once. Page numbers always run 1, 2, 3… with no gap | `adminContentRoutes.js`, `bylaw_pages` |

**Bye-Laws text format** (used in Admin → Bye-Laws): one line is one paragraph; two spaces at the start of a line move it one step to the right; a line that starts with a marker such as `1]`, `a]`, `ii]` or `b)` keeps the marker in the margin; `**words**` are bold; a line starting with `= ` is centred; an empty line leaves a gap.

---

## 13. Security design

- Passwords hashed with bcrypt (12 rounds); 8–72 characters.
- Access token in memory only; refresh token in an HttpOnly cookie scoped to `/api/v1/auth`, stored hashed, rotated on each use; reuse of an old token revokes all sessions.
- Every protected request reloads the user, so a disabled account loses access immediately.
- Role checks on the server for every admin and master route.
- All SQL is parameterized.
- Uploads: 4 MB limit; file content checked to be JPEG, PNG or WebP; random file names.
- Member and applicant photos are never publicly reachable.
- Login and reset responses do not reveal whether an account exists.
- Secrets live only in `backend/.env` and `.env.local`, which Git ignores.
- Database connections use TLS with full certificate verification.

---

## 14. Software configuration management

### 14.1 Configuration items

| Item | Location | Under version control |
|---|---|---|
| Source code | `frontend/src`, `backend/src` | Yes |
| Database definition | `database/schema.sql` | Yes |
| Dependency manifests and lock files | `package.json`, `package-lock.json` | Yes |
| Configuration templates | `backend/.env.example`, `frontend/.env.example` | Yes |
| Documentation and reference material | `README.md`, `CHANGELOG.md`, `docs/` | Yes |
| Neon configuration | `neon.ts` | Yes |
| Secrets | `backend/.env`, `.env.local`, `.neon` | **No** |
| Uploaded photos and database contents | `backend/uploads/`, PostgreSQL | **No** — covered by backups |
| Build output and dependencies | `dist/`, `node_modules/` | **No** — reproducible |

### 14.2 Versioning

Semantic versioning, `MAJOR.MINOR.PATCH`, recorded in the root `package.json` and `CHANGELOG.md`:

- **MAJOR** — incompatible change to the API or database.
- **MINOR** — new feature, backwards compatible.
- **PATCH** — fix only.

A release is a Git tag, for example `v2.0.0`. A tagged commit is a baseline: it is never changed, only superseded.

### 14.3 Branching

| Branch | Purpose |
|---|---|
| `main` | Always releasable; every release tag is on it |
| `feature/<short-name>` | One change, merged to `main` after review and checks |
| `fix/<short-name>` | One defect |

### 14.4 Commit messages

`<type>(<area>): <summary>` — types `feat`, `fix`, `docs`, `refactor`, `test`, `chore`; areas `frontend`, `backend`, `database`.

Example: `feat(backend): record cheque payments against bookings`

### 14.5 Change control

1. Describe the change and the reason (issue or note).
2. Create a branch from `main`.
3. Make the change; update `schema.sql`, `.env.example` and this README if they are affected.
4. Run the checks in section 15.
5. Add a line to `CHANGELOG.md`.
6. Review, merge, and tag if it is a release.

### 14.6 Database changes

`schema.sql` is written to be re-runnable (`IF NOT EXISTS`). Add new tables and columns in the same style so that running the script upgrades an existing database. Back up before applying to production.

### 14.7 Getting started with Git

The repository is initialised on branch `main` with nothing committed yet. To record the first baseline:

```bash
git add .
git commit -m "chore: baseline v2.0.0"
git tag v2.0.0
```

---

## 15. Verification

| Check | Command | State at 2.0.0 |
|---|---|---|
| Frontend build | `npm run build` | Passes |
| Frontend lint | `npm run lint` | No errors; style warnings remain |
| API end-to-end suite (186 checks against PostgreSQL) | Run during development; not yet stored in the repository | Passed before the folder restructure |
| Browser testing of the pages | Manual | Not yet done |

---

## 16. Known limitations and open questions

**Limitations**

- The demo logins exist in the Neon `production` database with a published password. Change or disable them before the API is reachable from the internet.
- The demo checkout is a sandbox; no real gateway is connected. A room UPI QR can initiate a real transfer to the configured payee, but the site cannot detect that transfer. Staff must verify it with the bank and record the payment before the balance changes.
- Password-reset codes are shown on screen in development; no email or SMS delivery exists for production.
- No automated tests are stored in the repository yet.
- Staff hours are displayed but not enforced.

**Waiting for the association**

- Approved room and hall rates (current ₹999–₹4,999 are temporary) and the member discount (20% is a placeholder).
- Whether the dining hall may be booked alone; advance amount and due date; invoice format.
- Who approves membership (any admin can today).
- The real member register and dues ledger (import under Admin → Member register → Import CSV).
- Office bearers, officials, gallery photos, the Silver Jubilee Building photo, the manager's contact and the final history text.
