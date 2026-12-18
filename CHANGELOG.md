# Changelog

All notable changes are recorded here. Versions follow semantic versioning (see README section 14).

## 2.19.0 — 2026-12-17

### Changed
- **Disconnected from Neon.** The backend no longer loads `.env.local` (where the Neon connection strings were), so the project cannot reach the Neon database. Nothing was deleted on the Neon side. The API was stopped; it needs a PostgreSQL connection string in `backend/.env` to run again.

## 2.18.0 — 2026-12-17

### Changed
- **Header design confirmed** (design 59 of the 120: quiet grey, compact, round highlight). The three-dots menu and the other 119 header designs are deleted. Header logos are slightly smaller (62 to 68 px) to fit the compact bar.
- Anything saved in a browser by the earlier colour, design and header menus is deleted on the next visit.

## 2.17.0 — 2026-12-17

### Added
- **Header-design menu (three dots, next to Login): 120 designs** from 6 backgrounds (soft light, paper, quiet grey, light with graphite line, graphite, blue), 5 layouts (logos left with menu in the middle or right, logos centred with menu below, menu left with logos centred, compact) and 4 menu styles (underlined word, line under, round highlight, filled box). Pick each part, or step with Previous, Next and Surprise me. The choice is kept in the browser.
- On the dark backgrounds the three logos sit on a light plate so they stay readable. The Kannada seal stays in every design.

## 2.16.0 — 2026-12-17

### Changed
- **Header:** a soft light bar with a blue line under it, and three large logos on the left (the Kannada KEB seal, the English KEB Accounts Officers' Association seal, and the AOA 50 logo). The small text name and the strip above the header are gone because the logos carry the name.
- **Home opening:** the words are now on the left and the three tilted snapshots on the right.
- New transparent-background logos `keb-seal-en.png` and `aoa-50.png` in `public/branding/`, with larger copies in `docs/reference/logos/`. They are enlarged, cleaned copies of the supplied pictures; no new detail could be added to them.

## 2.15.0 — 2026-12-17

### Removed
- **The three-dots design menu** and the 24 trial designs. The site keeps the Journey design only.
- **The scanned Bye-Laws PDF** (`docs/reference/bye-laws-2014.pdf`), at the office's request. The Bye-Laws now exist only as text (the `bylaw_pages` table, starting text in `backend/src/data/byLaws2014.js`), word for word as printed, including the old "KPTCL Accounts Officers' Association" name. Page 10's first line, cut off in the scan, must be filled in from the printed book.

## 2.14.0 — 2026-12-17

### Added
- **"Journey" design, now the default** (25 designs in the menu), modelled on a Wix travel template: a see-through header, a soft grey blurred backdrop made from the association's own photos, a very large serif headline, tilted snapshots with tape and blue stamp marks (Est. 1976, 50 years, Reg. 20/1998), numbered action links, a statement with four big numbers, three-column gallery with captions, and a calm band above the footer. Inner pages get a large centred serif page title.
- Self-hosted serif font Instrument Serif in `public/fonts/` (no outside requests).
- Every design's home page now has the statement and the four big numbers in place of the small facts table.

## 2.13.0 — 2026-12-17

### Changed
- **One colour scheme: graphite and blue.** The 29 colour themes and their menu are removed. Colours are fixed (graphite #33404D, blue #2B6697, warm grey paper #F0F0EE).
- **The three-dots menu now lists 24 page designs** in those colours: different type, corners, header, home opening, cards, headings, menu style and spacing. The first one, "Editorial Bold", follows the Wix reference: light header, a very large headline, a wide photo under it and round buttons. The choice is kept in the browser.
- Until a building photo is uploaded in Admin, the first gallery photo is shown on the home page.

### Removed
- `src/data/palettes.js`, `PaletteMenu.jsx`, `scripts/check-palettes.mjs` and the `check:palettes` script. Old colour settings saved in a browser are cleared on the next visit.

## 2.12.0 — 2026-12-17

### Changed
- **Colours matched to the Karnataka government power-sector sites** (Energy Department, KPTCL, BESCOM, HESCOM, CESC, KERC). Their sites use a deep royal blue (#072577 family), government red (#d82221 family), dark slate (#1e293b, #121f29) and cool light grey panels. The new default theme "Karnataka Government" uses royal blue #0A2A7A as the main colour, red #C0262B as the accent and cool grey neutrals, still arranged 60-30-10 (measured 63 / 27 / 9.5).
- Four more government-style themes added: KPTCL Indigo, Energy Department Plum, ESCOM Blue, Government Slate. The menu now lists 29 themes; all pass the contrast checks. Civic Navy is kept as an earlier default.

## 2.11.0 — 2026-12-17

### Changed
- **Colours arranged by the 60-30-10 rule.** Neutral (page, panels, text) about 60%, the main colour about 30% (solid header bar, page title bands, group heading bars, table heads, home hero, footer), the accent about 10% (all main buttons, the strip under the header, a new call-to-action band above the footer, thin rules on panels). Measured on 12 public pages: 63 / 27 / 9.5 (before: 83 / 16.5 / 0.2). The result is the same in the three other themes measured.
- Main buttons, including Login, now use the accent colour instead of the main colour.
- The home page's own "Join the association" band is replaced by the shared band shown on every public page except the admin, dashboard and booking screens.

## 2.10.0 — 2026-12-17

### Added
- **Colour themes**: a three-dots button in the header opens a list of 24 themes. A click changes the whole website and the choice is remembered in that browser. Every theme was checked against the WCAG contrast rules (`npm run check:palettes`) and rendered text was measured in a real browser on six pages in three themes.

### Changed
- The stylesheets use colour variables everywhere instead of fixed colour codes, so a theme reaches every page, including the admin pages.

## 2.9.0 — 2026-12-17

### Removed
- **Finance Diary** page, its menu entry, its admin fields (image and year), its backend keys and its two settings rows in Neon.
- Icon library (`lucide-react`), Google Fonts, the default Vite favicon, the floating Book a Room / quick-links dock and scroll-to-top button.

### Changed
- **Plain visual design**: paper-coloured background instead of pure white, one deep blue and one ochre accent instead of purple, black, lavender and pastel tints; no gradients, shadows, glass blur, animation, rounded pills, bento tiles, orbs, dot patterns, uppercase labels or emoji. Georgia headings, system text font. Corners are 3 px everywhere. Status badges are outlined text.
- Home page rebuilt in the same plain style (facts as a table, rooms as a list, gallery as an equal grid).
- No em dashes, en dashes, arrows or middle dots in the site's text.
- Loading shows flat grey placeholder bars.
- Favicon is the association emblem.

### Added
- **Privacy Policy** (`/privacy`) and **Terms of Use** (`/terms`), linked from the footer and the menu. They describe what the site actually does; the office bearers should read and approve the wording.

### Fixed
- Home page no longer shows a broken image when the uploaded building photo file is missing; it shows the plain placeholder instead.

## 2.8.0 — 2026-12-17

### Changed
- **The Bye-Laws are read on the History & Bye-Laws page itself** (Previous / Next, page list, arrow keys), so the website menu stays on screen. From the application form and How to join they open in a window on top with a Close button; a half-filled application is never lost. `/bye-laws` now redirects to the History page.
- **Bye-Laws are now text, not a PDF.** The 2014 book (cover and pages 1–12) was typed out word for word and is read page by page. The scanned PDF is no longer on the website; it is kept in `docs/reference/` as the source.

### Added
- **Admin → Bye-Laws** (`/admin/bylaws`): change the text of any page, add a page anywhere, delete a page, with a live preview. Saving changes what every visitor sees at once. Every change is written to the audit log.
- API: `GET /bylaws` (public); `GET, POST /admin/bylaws`, `PATCH, DELETE /admin/bylaws/:id`.
- Schema v6: table `bylaw_pages`. `npm run bylaws:load` (backend) loads the typed book only when the table is empty, so it never overwrites edits.

### Fixed
- `schema.sql` could not be applied again once a person had re-applied after a rejection (an index from v4 that v5 replaces was still being created first). Found while testing; removed.

### Notes
- The typed text follows the printed book exactly, including the name it uses ("KPTCL Accounts Officers' Association", "KPTCLAOA").
- Page 10: the first line is cut off in the scan. The page carries a clearly marked note; the missing words must be filled in from the printed book in Admin → Bye-Laws.
- An independent word-by-word proofread against the scan, 26 API checks and 20 browser checks on a scratch database passed.
- Neon is on schema v6 with the 13 Bye-Laws pages loaded.

## 2.7.0 — 2026-12-16

### Changed
- **Life Membership IDs are automatic** (`LM-1656`, `LM-1657`, …). Staff no longer type an ID when accepting an application.
- **Payment verification step**: an online payment now only marks the application `paid`. An admin or master admin verifies it, and only then does the person become a member. A payment recorded by the office still completes at once.
- **Rejection**: a rejected applicant is a normal user again (no ID) and can apply again.
- **Logo**: clear transparent PNGs (`emblem-seal.png`, `emblem.png`) replace the cropped, blurry JPEG; the header logo is larger and no longer cut into a circle.

### Added
- Normal-user accounts: `POST /auth/signup`, a `/signup` page, a dashboard that explains the next step, and `POST /membership/apply` so a signed-in normal user applies without retyping an email or password.
- Admin: *Verify payment* tab and `POST /admin/applications/:id/verify-payment`.
- Schema v5: `member_no_seq`, application status `paid`, a unique index that allows a new application after a rejection.

### Notes
- Neon is on schema v5; still only admin, master admin and the one sample member.
- No e-mail/SMS is sent yet; notices appear on the applicant's dashboard.
- 45 new automated checks on a scratch database passed; the earlier journey test was replaced by this one.

## 2.6.0 — 2026-12-16

### Fixed
- The organisation name is **KEB Accounts Officers Association** again everywhere (it had been changed to "KPTCL" by mistake in the page title, header, home page, README and seed text). KPTCL remains only where it means the power company.

### Added
- **Membership journey**: apply → office approves and assigns the Life Membership ID → the applicant logs in and pays the fee (online, or recorded by the office) → becomes an active member with a receipt. Applicants get a login at the time of applying (status `applicant`, then `payment_due`).
- Applicant dashboard: "being reviewed", fee breakdown with **Pay online**, rejection reason, receipt.
- Admin **Applications** page rewritten with tabs (To review / Awaiting payment / Members / Rejected), per-applicant fee adjustment, masked Aadhaar/PAN, and "record payment received".
- Admin **Membership fees** page: change amounts, compulsory/optional, switch off, add a fee, with a change history.
- `GET /membership-fees`, `GET /membership/mine`, `POST /payments/membership-order`, `POST /admin/applications/:id/payment`, `GET/POST/PATCH /admin/fees`.
- Schema v4: applicant/payment_due statuses, `completed` application status, `membership_applications.user_id`, `membership_fee_payments`.

### Changed
- The application form now requires Aadhaar, PAN, office and residential phone and mobile, and a password.
- Neon now holds the fee schedule (₹6,650 default total) and the company list, because the flow needs them (`database/reference-data.sql`).

### Data
- Neon cleaned to: admin, master admin and ONE sample member (`member@keb.org`). No applications, payments or bookings remain. Kept: rooms and halls, the 10 gallery photos, office bearers, site texts, settings.

### Verification
- 74 automated end-to-end checks on a scratch database plus a browser run of the whole journey.

## 2.5.0 — 2026-12-16

### Added
- Admin **Members** page (formerly "Member register & dues"): edit every member detail — personal and professional, office contact, residential contact, passport photo, Aadhaar and PAN — with a "Complete" button and a "missing details" count per member, a filter for members with missing details, summary tiles, and paging (50 per page).
- Aadhaar and PAN are validated (Aadhaar 12 digits with its check digit; PAN format), encrypted (AES-256-GCM) and shown only masked. Duplicates across members are refused. Audit entries record which fields changed, never the numbers.
- `GET /admin/companies`, `GET/POST /admin/register/:id/photo`; new env vars `IDENTITY_ENC_KEY`, `IDENTITY_HMAC_SECRET`.

### Changed
- Dues wording in plain language everywhere: **Paid up**, **Owes money**, **Not checked** (were "Dues clear / overdue / unknown"), with a built-in explanation of what each does to a booking.
- New members default to "Not checked" instead of "clear".

### Data
- All member and test data removed from Neon (members, member logins, test applications and bookings, sessions). Kept: admin logins, rooms and halls, site texts and settings, gallery and home-page photos.

## 2.4.0 — 2026-12-16

### Added (database only; no application code changed yet)
- Member master data on `member_register`: voter serial, company, retired/working, academic qualification, date of birth, joining and AAO dates, office and residential contacts, mobile, email, photo, import bookkeeping. All nullable until completed; the L.M. number (`member_no`) is the key.
- `member_identity` (Aadhaar and PAN, encrypted, with keyed hashes for uniqueness and last-four display), a foreign key to `member_register.member_no`.
- `companies` lookup, `fee_components` (editable fee schedule, paise) and `fee_component_history` (filled by a trigger).
- `member_profile_gaps` view: lists the details still missing per member.
- New columns on `membership_applications` for company, office mobile, Aadhaar, PAN and a fee snapshot.
- `database/reference-data.sql`: companies and the default fees (total Rs 6,650). Not applied to Neon.

### Notes
- `schema.sql` applied to Neon (structure only): 23 tables and 1 view. No rows were added.
- The new-applicant "all fields required" CHECK on `membership_applications` is deferred until the API collects the new fields (see the comment in `schema.sql`).

## 2.3.0 — 2026-12-16

### Changed
- Site redesigned with a modern look: soft gradient background, glass navigation bar, large headline, card-style action buttons, rounded "bento" cards, dark footer. New styles in `frontend/src/styles/modern.css`.
- Home page rebuilt: hero, three action cards, facts strip, rooms and halls tiles, gallery strip (from the uploaded gallery), power companies, join banner.
- Finance Diary page shows the uploaded page in a frame with an enlarge view.

### Added
- `PhotoFrame` component: shows any uploaded photo (portrait, landscape, square) uncut on a soft blurred copy of itself. Used for the home page photo, the Finance Diary page and the admin preview.
- Admin → Site content shows the current home and Finance Diary images as visitors see them; the crop dialog now offers "Original (no cropping)" first for these images.

## 2.2.0 — 2026-12-16

### Added
- Photo crop dialog (`frontend/src/components/ImageCropper.jsx`): move, zoom and rotate a photo inside a fixed frame before it is used. Applied to passport photos, gallery photos, people photos and site images.
- Gallery lightbox: select a photo to see it in full.
- Ten association photos published in the gallery (four albums).

### Changed
- Photos without a date appear in the order they were uploaded.

## 2.1.0 — 2026-12-16

### Added
- Database hosted on Neon (project `fragrant-frost-79041038`, branch `production`): `neon.ts`, `.env.local` loading, pooled connection for the API, direct connection for schema changes.
- `npm run db:schema` (`backend/src/migrate.js`) applies `database/schema.sql`.

### Changed
- Connection timeout raised to 15 s to cover a Neon compute waking from idle; TLS mode made explicit (`verify-full`).

## 2.0.0 — 2026-12-15

### Changed
- The portal is now the KEB Accounts Officers Association website (history, Bye-Laws, Finance Diary, office bearers, officials, rooms and halls, gallery, contact).
- Repository restructured into `frontend/`, `backend/`, `database/` and `docs/` under one root.
- Frontend styles moved to `src/styles/`; hooks moved to `src/hooks/`.
- Documentation merged into a single `README.md`.

### Added
- Admin and Master Admin pages: member verification, membership applications, bookings and payments, member register with CSV import, photo uploads, site content, inquiries, admin accounts, rates and audit log.
- Payment gateway ON/OFF switch for Admin and Master Admin (default OFF).
- Guest room application, member booking with dues checks, membership application form.
- Root scripts, `.gitignore`, `.gitattributes`, `.editorconfig`, `frontend/.env.example`.

### Removed
- Events, services and team pages; mock data engine; `read.md`, `SETUP.md`; unused template assets.

## 1.0.0

- Initial generic portal: frontend with mock data, first backend API and schema.
