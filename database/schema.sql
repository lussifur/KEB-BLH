-- =====================================================================
-- KEB Accounts Officers Association (KEB AOA) Web Portal
-- PostgreSQL schema  (database: keb_portal)
--
--   psql -U postgres -d keb_portal -f schema.sql
--
-- Safe to re-run on a database created from THIS file. It replaces the
-- earlier events/services schema: if you created the database from that
-- older file, drop and recreate it first:
--   DROP SCHEMA public CASCADE; CREATE SCHEMA public;
-- =====================================================================

BEGIN;

-- The portal stores rupee symbols and Kannada names, so the database MUST be UTF8.
-- (On Windows, PostgreSQL often defaults to WIN1252, which cannot store them.)
DO $$
BEGIN
  IF (SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()) <> 'UTF8' THEN
    RAISE EXCEPTION 'Database % is not UTF8. Create it with: CREATE DATABASE keb_portal WITH ENCODING ''UTF8'' TEMPLATE template0;', current_database();
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Official receipt numbers (KEB-YYYY-XXXXXX); advanced only when a payment is recorded.
CREATE SEQUENCE IF NOT EXISTS receipt_seq START WITH 1 INCREMENT BY 1 MINVALUE 1;

-- ---------------------------------------------------------------------
-- Accounts & sessions
-- role: member (life member), admin (office staff), master_admin (full control)
-- account_status (members): pending  = waiting for an official to verify
--                           review   = ID not matched / dues unknown -> office review
--                           active   = verified, may book
--                           rejected / disabled = may not book / log in (disabled)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_no           TEXT UNIQUE,                    -- life membership ID (members only)
  full_name           TEXT NOT NULL,
  email               TEXT NOT NULL,                  -- login email (personal)
  phone               TEXT NOT NULL DEFAULT '',       -- personal phone
  official_email      TEXT NOT NULL DEFAULT '',
  official_phone      TEXT NOT NULL DEFAULT '',
  designation         TEXT NOT NULL DEFAULT '',
  workplace           TEXT NOT NULL DEFAULT '',
  date_of_birth       DATE,
  residential_address TEXT NOT NULL DEFAULT '',
  photo_path          TEXT,                           -- private file, never served statically
  password_hash       TEXT NOT NULL,
  role                TEXT NOT NULL DEFAULT 'member'
                      CHECK (role IN ('member', 'admin', 'master_admin')),
  account_status      TEXT NOT NULL DEFAULT 'active'
                      CHECK (account_status IN ('pending', 'review', 'active', 'rejected', 'disabled')),
  status_reason       TEXT NOT NULL DEFAULT '',
  verified_by         UUID,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at          TIMESTAMPTZ,
  CONSTRAINT users_member_requires_member_no CHECK (role <> 'member' OR member_no IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_live
  ON users (LOWER(email)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_role_status_idx ON users (role, account_status);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  replaced_by UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_revoked_idx ON refresh_tokens (user_id, revoked_at);

CREATE TABLE IF NOT EXISTS password_resets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id, created_at DESC);

-- ---------------------------------------------------------------------
-- Member register & dues ledger (maintained by the office), keyed by life membership ID
-- dues_status: clear | overdue | unknown (record unavailable -> office review)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS member_register (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_no        TEXT NOT NULL UNIQUE,
  full_name        TEXT NOT NULL,
  designation      TEXT NOT NULL DEFAULT '',
  workplace        TEXT NOT NULL DEFAULT '',
  dues_status      TEXT NOT NULL DEFAULT 'unknown' CHECK (dues_status IN ('clear', 'overdue', 'unknown')),
  dues_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (dues_amount_paise >= 0),
  dues_note        TEXT NOT NULL DEFAULT '',
  dues_updated_at  TIMESTAMPTZ,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- New officers applying for membership (paper form, digitised)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS membership_applications (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference             TEXT NOT NULL UNIQUE,
  full_name             TEXT NOT NULL,
  designation           TEXT NOT NULL,
  workplace             TEXT NOT NULL,
  qualification         TEXT NOT NULL,
  date_of_birth         DATE NOT NULL,
  service_joining_date  DATE NOT NULL,
  aao_reporting_date    DATE NOT NULL,
  email                 TEXT NOT NULL,
  office_address        TEXT NOT NULL DEFAULT '',
  office_phone          TEXT NOT NULL DEFAULT '',
  residential_address   TEXT NOT NULL,
  residential_phone     TEXT NOT NULL DEFAULT '',
  mobile                TEXT NOT NULL,
  photo_path            TEXT,
  declaration_accepted  BOOLEAN NOT NULL CHECK (declaration_accepted),
  declaration_place     TEXT NOT NULL,
  declaration_date      DATE NOT NULL,
  signature_name        TEXT NOT NULL,             -- typed signature of the officer
  status                TEXT NOT NULL DEFAULT 'submitted'
                        CHECK (status IN ('submitted', 'approved', 'rejected')),
  -- office-use fields
  admission_fee_paise       BIGINT CHECK (admission_fee_paise >= 0),
  life_membership_fee_paise BIGINT CHECK (life_membership_fee_paise >= 0),
  benevolent_fund_paise     BIGINT CHECK (benevolent_fund_paise >= 0),
  annual_subscription_paise BIGINT CHECK (annual_subscription_paise >= 0),
  building_fund_paise       BIGINT CHECK (building_fund_paise >= 0),
  welfare_fund_paise        BIGINT CHECK (welfare_fund_paise >= 0),
  total_fee_paise           BIGINT CHECK (total_fee_paise >= 0),
  receipt_no            TEXT,
  receipt_date          DATE,
  approval_date         DATE,
  assigned_member_no    TEXT,
  decided_by            UUID,
  decided_at            TIMESTAMPTZ,
  decision_note         TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS membership_applications_status_idx ON membership_applications (status, created_at DESC);

-- ---------------------------------------------------------------------
-- Rooms & halls: 17 rooms (34 beds), convention hall (250), dining hall (~175-200)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS facilities (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code              TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('room', 'convention_hall', 'dining_hall')),
  room_type         TEXT CHECK (room_type IN ('ac_4bed', 'ac_2bed', 'nonac_2bed', 'nonac_1bed')),
  is_ac             BOOLEAN NOT NULL DEFAULT FALSE,
  beds              INTEGER NOT NULL DEFAULT 0 CHECK (beds >= 0),
  capacity          INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  public_rate_paise BIGINT NOT NULL CHECK (public_rate_paise >= 0),   -- per 24 hours
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT facilities_room_has_type CHECK (kind <> 'room' OR room_type IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- Bookings (member bookings and public guest applications)
-- Duration must be 24 hours to 7 days inclusive (enforced here and in the API).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference             TEXT NOT NULL UNIQUE,
  applicant_type        TEXT NOT NULL CHECK (applicant_type IN ('member', 'guest')),
  booking_for           TEXT NOT NULL DEFAULT 'member' CHECK (booking_for IN ('member', 'others')),
  user_id               UUID REFERENCES users (id),
  guest_name            TEXT NOT NULL DEFAULT '',
  guest_phone           TEXT NOT NULL DEFAULT '',
  guest_email           TEXT NOT NULL DEFAULT '',
  guest_organization    TEXT NOT NULL DEFAULT '',
  guest_access_token_hash TEXT,
  booking_type          TEXT NOT NULL
                        CHECK (booking_type IN ('room', 'hall', 'hall_with_dining', 'dining')),
  purpose               TEXT NOT NULL DEFAULT '',
  starts_at             TIMESTAMPTZ NOT NULL,
  ends_at               TIMESTAMPTZ NOT NULL,
  base_amount_paise     BIGINT NOT NULL CHECK (base_amount_paise >= 0),
  discount_percent      INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  discount_paise        BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  total_amount_paise    BIGINT NOT NULL CHECK (total_amount_paise >= 0),
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled')),
  status_reason         TEXT NOT NULL DEFAULT '',
  auto_rejected         BOOLEAN NOT NULL DEFAULT FALSE,
  needs_dues_review     BOOLEAN NOT NULL DEFAULT FALSE,
  decided_by            UUID,
  decided_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT bookings_duration_24h_to_7d
    CHECK (ends_at - starts_at >= INTERVAL '24 hours' AND ends_at - starts_at <= INTERVAL '7 days'),
  CONSTRAINT bookings_member_has_user CHECK (applicant_type <> 'member' OR user_id IS NOT NULL),
  CONSTRAINT bookings_guest_has_contact
    CHECK (applicant_type <> 'guest' OR (guest_name <> '' AND guest_phone <> ''))
);
CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings (status, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_user_idx ON bookings (user_id, created_at DESC);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_access_token_hash TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS booking_for TEXT NOT NULL DEFAULT 'member';
UPDATE bookings SET booking_for = 'others' WHERE applicant_type = 'guest' AND booking_for <> 'others';

CREATE TABLE IF NOT EXISTS booking_facilities (
  booking_id  UUID NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  facility_id UUID NOT NULL REFERENCES facilities (id),
  PRIMARY KEY (booking_id, facility_id)
);
CREATE INDEX IF NOT EXISTS booking_facilities_facility_idx ON booking_facilities (facility_id);

-- ---------------------------------------------------------------------
-- Online gateway payments (only usable while the gateway switch is ON) + audit ledger
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no         TEXT UNIQUE,
  idempotency_key    TEXT NOT NULL UNIQUE,
  user_id            UUID REFERENCES users (id),
  reference_type     TEXT NOT NULL CHECK (reference_type IN ('booking')),
  reference_id       UUID NOT NULL,
  reference_title    TEXT NOT NULL,
  amount_paise       BIGINT NOT NULL CHECK (amount_paise > 0),
  currency           TEXT NOT NULL DEFAULT 'INR',
  payment_method     TEXT,
  gateway_order_id   TEXT NOT NULL UNIQUE,
  gateway_payment_id TEXT,
  status             TEXT NOT NULL DEFAULT 'created'
                     CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  paid_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payments_captured_has_receipt
    CHECK (status NOT IN ('captured', 'refunded') OR (receipt_no IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS payments_user_created_idx ON payments (user_id, created_at DESC);
ALTER TABLE payments ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_guest_booking_chk;
ALTER TABLE payments ADD CONSTRAINT payments_guest_booking_chk
  CHECK (user_id IS NOT NULL OR reference_type = 'booking');

CREATE TABLE IF NOT EXISTS payment_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id      UUID NOT NULL REFERENCES payments (id) ON DELETE CASCADE,
  event_type      TEXT NOT NULL,
  gateway_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_status TEXT,
  new_status      TEXT,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_events_payment_idx ON payment_events (payment_id, recorded_at);

CREATE OR REPLACE FUNCTION payment_events_immutable() RETURNS trigger AS $$
BEGIN
  -- A master-admin member purge removes the member's payment and its event history
  -- in one transaction. Ordinary updates and deletes remain blocked.
  IF TG_OP = 'DELETE' AND current_setting('app.master_member_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'payment_events is an append-only audit ledger (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS payment_events_no_update ON payment_events;
CREATE TRIGGER payment_events_no_update
  BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION payment_events_immutable();

-- Every payment against a booking (recorded by staff, or captured online)
CREATE TABLE IF NOT EXISTS booking_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id   UUID NOT NULL REFERENCES bookings (id),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  kind         TEXT NOT NULL CHECK (kind IN ('advance', 'balance', 'full')),
  method       TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'cheque', 'bank_transfer', 'online')),
  reference_no TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  receipt_no   TEXT NOT NULL UNIQUE,
  payment_id   UUID UNIQUE REFERENCES payments (id),   -- set for online payments
  recorded_by  UUID,                                    -- NULL for online
  paid_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_payments_booking_idx ON booking_payments (booking_id, paid_at);

-- ---------------------------------------------------------------------
-- Settings, site content & audit trail
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS site_content (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID,
  actor_name  TEXT NOT NULL DEFAULT '',
  actor_role  TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id   TEXT NOT NULL DEFAULT '',
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);

-- ---------------------------------------------------------------------
-- Public directories, gallery & contact
-- category (office_bearers): sections of the 2023-26 association list through special invitees
-- category (officials): chairperson | managing_director | other
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS office_bearers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT NOT NULL,
  designation   TEXT NOT NULL,
  category      TEXT NOT NULL
                CHECK (category IN ('office_bearer', 'vice_president', 'organizing_secretary', 'leadership', 'general_manager', 'company_secretary', 'cec_member', 'circle_member', 'special_invitee')),
  term          TEXT NOT NULL DEFAULT '',
  organization  TEXT NOT NULL DEFAULT '',
  office_phone  TEXT NOT NULL DEFAULT '',
  source_key    TEXT,
  phone         TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL DEFAULT '',
  photo_url     TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS office_bearers_cat_order_idx ON office_bearers (is_active, category, display_order);
ALTER TABLE office_bearers ADD COLUMN IF NOT EXISTS organization TEXT NOT NULL DEFAULT '';
ALTER TABLE office_bearers ADD COLUMN IF NOT EXISTS office_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE office_bearers ADD COLUMN IF NOT EXISTS source_key TEXT;
ALTER TABLE office_bearers DROP CONSTRAINT IF EXISTS office_bearers_category_check;
ALTER TABLE office_bearers ADD CONSTRAINT office_bearers_category_check
  CHECK (category IN ('office_bearer', 'vice_president', 'organizing_secretary', 'leadership', 'general_manager', 'company_secretary', 'cec_member', 'circle_member', 'special_invitee'));
CREATE UNIQUE INDEX IF NOT EXISTS office_bearers_source_key_idx ON office_bearers (source_key);

CREATE TABLE IF NOT EXISTS officials (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT NOT NULL,
  designation   TEXT NOT NULL,
  organization  TEXT NOT NULL DEFAULT '',
  category      TEXT NOT NULL DEFAULT 'other'
                CHECK (category IN ('chairperson', 'managing_director', 'other')),
  phone         TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL DEFAULT '',
  photo_url     TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS officials_cat_order_idx ON officials (is_active, category, display_order);

CREATE TABLE IF NOT EXISTS gallery_albums (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT NOT NULL,
  category     TEXT NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gallery_media (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id      UUID NOT NULL REFERENCES gallery_albums (id) ON DELETE CASCADE,
  image_url     TEXT NOT NULL,
  caption       TEXT NOT NULL DEFAULT '',
  taken_on      DATE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gallery_media_album_idx ON gallery_media (album_id, taken_on DESC);

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  phone      TEXT NOT NULL DEFAULT '',
  subject    TEXT NOT NULL DEFAULT '',
  message    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- v3  MEMBER MASTER DATA, IDENTITY (Aadhaar / PAN) AND FEE SCHEDULE
--
-- All statements below are additive and idempotent (ADD COLUMN IF NOT
-- EXISTS, CREATE ... IF NOT EXISTS), so they upgrade a live database in
-- place and are safe to run again. Nothing here inserts data: lookup
-- values and the default fee schedule live in database/reference-data.sql.
--
-- member_register is the MASTER member table. Its key, member_no, holds
-- the Life Member (L.M.) number from the association's list and is the
-- foreign key used by member_identity.
--
-- NULL means "not collected yet", never "not applicable" -- except the three
-- office-contact fields of a RETIRED member (see member_profile_gaps).
-- Legacy members imported from the 30.11.2026 list arrive with NULLs for the
-- fields the list does not carry; the admin "Complete member details" screen
-- is driven by member_profile_gaps until every row reports zero gaps.
-- New applicants must supply every field (enforced by the API and, once the
-- API is switched over, by the CHECK constraints named in the notes below).
-- =====================================================================

-- Touch updated_at on every UPDATE, whichever code path made it.
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Session-local helper: ADD CONSTRAINT only when it is not there yet.
CREATE OR REPLACE FUNCTION pg_temp.ensure_constraint(tbl regclass, cname TEXT, def TEXT) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = tbl AND conname = cname) THEN
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', tbl, cname, def);
  END IF;
END $$;

SELECT pg_temp.ensure_constraint('bookings', 'bookings_booking_for_chk',
  $c$CHECK (booking_for IN ('member', 'others'))$c$);

-- ---------------------------------------------------------------------
-- companies: the employer/entity a member belongs to (spelling variants in
-- the legacy list -- "C E S C", "C.E.S.C.", "kPTCL" -- all map to one row)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
  id         SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE CHECK (code = UPPER(BTRIM(code)) AND code <> ''),
  name       TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- member_register: the new profile columns
-- ---------------------------------------------------------------------
ALTER TABLE member_register
  ADD COLUMN IF NOT EXISTS voter_sl_no            INTEGER,      -- "Voter Sl.No." in the list
  ADD COLUMN IF NOT EXISTS company_id             SMALLINT REFERENCES companies (id),
  ADD COLUMN IF NOT EXISTS service_status         TEXT NOT NULL DEFAULT 'working',   -- list: W / R
  ADD COLUMN IF NOT EXISTS academic_qualification TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth          DATE,
  ADD COLUMN IF NOT EXISTS service_joining_date   DATE,         -- Date of Entry into Service
  ADD COLUMN IF NOT EXISTS aao_reporting_date     DATE,         -- Date of Report as Assistant Accounts Officer
  ADD COLUMN IF NOT EXISTS office_address         TEXT,
  ADD COLUMN IF NOT EXISTS office_phone           TEXT,         -- with STD code
  ADD COLUMN IF NOT EXISTS office_mobile          TEXT,
  ADD COLUMN IF NOT EXISTS office_email           TEXT,
  ADD COLUMN IF NOT EXISTS residential_address    TEXT,
  ADD COLUMN IF NOT EXISTS residential_phone      TEXT,         -- with STD code
  ADD COLUMN IF NOT EXISTS mobile                 TEXT,
  ADD COLUMN IF NOT EXISTS email                  TEXT,
  ADD COLUMN IF NOT EXISTS photo_path             TEXT,         -- private file, never served statically
  ADD COLUMN IF NOT EXISTS record_source          TEXT NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS import_notes           TEXT NOT NULL DEFAULT '',  -- raw values the importer could not parse
  ADD COLUMN IF NOT EXISTS profile_updated_by     UUID,
  ADD COLUMN IF NOT EXISTS profile_updated_at     TIMESTAMPTZ;

SELECT pg_temp.ensure_constraint('member_register', 'member_register_service_status_chk',
  $c$CHECK (service_status IN ('working', 'retired'))$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_record_source_chk',
  $c$CHECK (record_source IN ('legacy_import', 'application', 'admin'))$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_voter_sl_no_chk',
  $c$CHECK (voter_sl_no IS NULL OR voter_sl_no > 0)$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_dob_chk',
  $c$CHECK (date_of_birth IS NULL OR date_of_birth BETWEEN DATE '1920-01-01' AND DATE '2010-12-31')$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_service_dates_chk',
  $c$CHECK (service_joining_date IS NULL OR service_joining_date BETWEEN DATE '1940-01-01' AND DATE '2100-01-01')$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_join_after_birth_chk',
  $c$CHECK (date_of_birth IS NULL OR service_joining_date IS NULL OR service_joining_date > date_of_birth)$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_aao_after_join_chk',
  $c$CHECK (service_joining_date IS NULL OR aao_reporting_date IS NULL OR aao_reporting_date >= service_joining_date)$c$);
-- Mobile numbers are stored as 10 bare digits (the API strips +91, spaces and dashes).
SELECT pg_temp.ensure_constraint('member_register', 'member_register_mobile_chk',
  $c$CHECK (mobile IS NULL OR mobile ~ '^[0-9]{10}$')$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_office_mobile_chk',
  $c$CHECK (office_mobile IS NULL OR office_mobile ~ '^[0-9]{10}$')$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_email_chk',
  $c$CHECK (email IS NULL OR email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')$c$);
SELECT pg_temp.ensure_constraint('member_register', 'member_register_office_email_chk',
  $c$CHECK (office_email IS NULL OR office_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')$c$);
-- Landlines keep their STD code and any separators the member writes.
SELECT pg_temp.ensure_constraint('member_register', 'member_register_phones_chk',
  $c$CHECK ((office_phone IS NULL OR char_length(office_phone) BETWEEN 6 AND 30)
        AND (residential_phone IS NULL OR char_length(residential_phone) BETWEEN 6 AND 30))$c$);

CREATE UNIQUE INDEX IF NOT EXISTS member_register_voter_sl_no_uq ON member_register (voter_sl_no);
CREATE INDEX IF NOT EXISTS member_register_company_idx        ON member_register (company_id);
CREATE INDEX IF NOT EXISTS member_register_service_status_idx ON member_register (service_status, is_active);

DROP TRIGGER IF EXISTS member_register_touch ON member_register;
CREATE TRIGGER member_register_touch BEFORE UPDATE ON member_register
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ---------------------------------------------------------------------
-- member_identity: Aadhaar and PAN, kept apart from the profile so they are
-- never returned by SELECT * on the register.
--
--   *_enc   AES-256-GCM ciphertext (key = IDENTITY_ENC_KEY, held only by the API)
--   *_hash  HMAC-SHA256 hex of the number (key = IDENTITY_HMAC_SECRET): lets the
--           database enforce "one Aadhaar / one PAN per member" without ever
--           holding the number in the clear. A plain hash would be brute-forceable
--           (12 digits), hence the keyed HMAC.
--   *_last4 the only part shown on screen, e.g. "XXXX XXXX 1234", "XXXXX1234X".
--
-- Aadhaar (12 digits, Verhoeff check) and PAN (AAAAA9999A) are validated by the
-- API before encryption; the database cannot see the plaintext to check it.
-- A row exists once at least one of the two numbers is known; each number's
-- three columns are all present or all absent.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS member_identity (
  member_no     TEXT PRIMARY KEY REFERENCES member_register (member_no) ON UPDATE CASCADE ON DELETE CASCADE,
  aadhaar_enc   TEXT,
  aadhaar_last4 TEXT CHECK (aadhaar_last4 ~ '^[0-9]{4}$'),
  aadhaar_hash  TEXT UNIQUE CHECK (aadhaar_hash ~ '^[0-9a-f]{64}$'),
  pan_enc       TEXT,
  pan_last4     TEXT CHECK (pan_last4 ~ '^[0-9]{3}[A-Z]$'),
  pan_hash      TEXT UNIQUE CHECK (pan_hash ~ '^[0-9a-f]{64}$'),
  updated_by    UUID,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT member_identity_aadhaar_all_or_none
    CHECK ((aadhaar_enc IS NULL) = (aadhaar_last4 IS NULL) AND (aadhaar_enc IS NULL) = (aadhaar_hash IS NULL)),
  CONSTRAINT member_identity_pan_all_or_none
    CHECK ((pan_enc IS NULL) = (pan_last4 IS NULL) AND (pan_enc IS NULL) = (pan_hash IS NULL)),
  CONSTRAINT member_identity_has_a_number
    CHECK (aadhaar_enc IS NOT NULL OR pan_enc IS NOT NULL)
);

DROP TRIGGER IF EXISTS member_identity_touch ON member_identity;
CREATE TRIGGER member_identity_touch BEFORE UPDATE ON member_identity
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ---------------------------------------------------------------------
-- membership_applications: the extra fields new members must give.
-- Nullable here so the current API keeps working while it is switched over;
-- once it is, add (NOT VALID, so old rows are untouched):
--   CHECK (company_id IS NOT NULL AND office_mobile IS NOT NULL
--          AND aadhaar_enc IS NOT NULL AND pan_enc IS NOT NULL) NOT VALID
-- ---------------------------------------------------------------------
ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS company_id    SMALLINT REFERENCES companies (id),
  ADD COLUMN IF NOT EXISTS office_mobile TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_enc   TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_last4 TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_hash  TEXT,
  ADD COLUMN IF NOT EXISTS pan_enc       TEXT,
  ADD COLUMN IF NOT EXISTS pan_last4     TEXT,
  ADD COLUMN IF NOT EXISTS pan_hash      TEXT,
  ADD COLUMN IF NOT EXISTS fee_snapshot  JSONB;     -- the fee schedule as it stood when the form was filed

SELECT pg_temp.ensure_constraint('membership_applications', 'membership_applications_office_mobile_chk',
  $c$CHECK (office_mobile IS NULL OR office_mobile ~ '^[0-9]{10}$')$c$);
SELECT pg_temp.ensure_constraint('membership_applications', 'membership_applications_aadhaar_chk',
  $c$CHECK ((aadhaar_enc IS NULL) = (aadhaar_last4 IS NULL) AND (aadhaar_enc IS NULL) = (aadhaar_hash IS NULL)
        AND (aadhaar_last4 IS NULL OR aadhaar_last4 ~ '^[0-9]{4}$')
        AND (aadhaar_hash IS NULL OR aadhaar_hash ~ '^[0-9a-f]{64}$'))$c$);
SELECT pg_temp.ensure_constraint('membership_applications', 'membership_applications_pan_chk',
  $c$CHECK ((pan_enc IS NULL) = (pan_last4 IS NULL) AND (pan_enc IS NULL) = (pan_hash IS NULL)
        AND (pan_last4 IS NULL OR pan_last4 ~ '^[0-9]{3}[A-Z]$')
        AND (pan_hash IS NULL OR pan_hash ~ '^[0-9a-f]{64}$'))$c$);

CREATE INDEX IF NOT EXISTS membership_applications_aadhaar_idx ON membership_applications (aadhaar_hash) WHERE aadhaar_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS membership_applications_pan_idx     ON membership_applications (pan_hash)     WHERE pan_hash IS NOT NULL;

-- ---------------------------------------------------------------------
-- fee_components: the membership fee schedule, editable by admins.
-- Amounts are integer paise. is_mandatory = charged to every new member and
-- counted in the form total; optional components ("marked" on the paper form)
-- are offered but left out of the total unless the office adds them.
-- Components are deactivated, never deleted, so history stays intact.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fee_components (
  id               SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  label            TEXT NOT NULL CHECK (BTRIM(label) <> ''),
  amount_paise     BIGINT NOT NULL CHECK (amount_paise >= 0),
  is_mandatory     BOOLEAN NOT NULL DEFAULT TRUE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  note             TEXT NOT NULL DEFAULT '',
  last_change_note TEXT NOT NULL DEFAULT '',   -- reason given for the latest change; copied to the history row
  updated_by       UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fee_component_history (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  component_id       SMALLINT NOT NULL REFERENCES fee_components (id),
  old_amount_paise   BIGINT NOT NULL,
  new_amount_paise   BIGINT NOT NULL,
  old_is_mandatory   BOOLEAN NOT NULL,
  new_is_mandatory   BOOLEAN NOT NULL,
  old_is_active      BOOLEAN NOT NULL,
  new_is_active      BOOLEAN NOT NULL,
  note               TEXT NOT NULL DEFAULT '',
  changed_by         UUID,
  changed_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fee_component_history_idx ON fee_component_history (component_id, changed_at DESC);

-- Every change to an amount / mandatory / active flag is recorded by the
-- database itself, so no code path can change a fee without leaving a trace.
CREATE OR REPLACE FUNCTION fee_components_track() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.is_mandatory IS DISTINCT FROM OLD.is_mandatory
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    INSERT INTO fee_component_history
      (component_id, old_amount_paise, new_amount_paise, old_is_mandatory, new_is_mandatory,
       old_is_active, new_is_active, note, changed_by)
    VALUES
      (OLD.id, OLD.amount_paise, NEW.amount_paise, OLD.is_mandatory, NEW.is_mandatory,
       OLD.is_active, NEW.is_active, NEW.last_change_note, NEW.updated_by);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS fee_components_track_trg ON fee_components;
CREATE TRIGGER fee_components_track_trg BEFORE UPDATE ON fee_components
  FOR EACH ROW EXECUTE FUNCTION fee_components_track();

-- ---------------------------------------------------------------------
-- member_profile_gaps: one row per active member listing exactly which
-- required details are still missing. Text counts as missing when NULL or
-- blank. A RETIRED member is not asked for office address / phone / mobile.
-- The admin "Complete member details" screen reads this view; the goal state
-- is missing_count = 0 for every row.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW member_profile_gaps AS
SELECT
  r.id,
  r.member_no,
  r.full_name,
  r.service_status,
  g.missing_fields,
  COALESCE(array_length(g.missing_fields, 1), 0) AS missing_count,
  (COALESCE(array_length(g.missing_fields, 1), 0) = 0) AS is_complete
FROM member_register r
LEFT JOIN member_identity i ON i.member_no = r.member_no
CROSS JOIN LATERAL (
  SELECT ARRAY_REMOVE(ARRAY[
    CASE WHEN BTRIM(r.designation) = ''                                  THEN 'designation'::text END,
    CASE WHEN BTRIM(r.workplace) = ''                                    THEN 'workplace'::text END,
    CASE WHEN r.company_id IS NULL                                       THEN 'company'::text END,
    CASE WHEN BTRIM(COALESCE(r.academic_qualification, '')) = ''         THEN 'academic_qualification'::text END,
    CASE WHEN r.date_of_birth IS NULL                                    THEN 'date_of_birth'::text END,
    CASE WHEN i.aadhaar_enc IS NULL                                      THEN 'aadhaar'::text END,
    CASE WHEN i.pan_enc IS NULL                                          THEN 'pan'::text END,
    CASE WHEN r.service_joining_date IS NULL                             THEN 'service_joining_date'::text END,
    CASE WHEN r.aao_reporting_date IS NULL                               THEN 'aao_reporting_date'::text END,
    CASE WHEN COALESCE(BTRIM(r.photo_path), '') = ''                     THEN 'photo'::text END,
    CASE WHEN r.service_status = 'working' AND BTRIM(COALESCE(r.office_address, '')) = '' THEN 'office_address'::text END,
    CASE WHEN r.service_status = 'working' AND BTRIM(COALESCE(r.office_phone, '')) = ''   THEN 'office_phone'::text END,
    CASE WHEN r.service_status = 'working' AND r.office_mobile IS NULL                    THEN 'office_mobile'::text END,
    CASE WHEN BTRIM(COALESCE(r.residential_address, '')) = ''            THEN 'residential_address'::text END,
    CASE WHEN BTRIM(COALESCE(r.residential_phone, '')) = ''              THEN 'residential_phone'::text END,
    CASE WHEN r.mobile IS NULL                                           THEN 'mobile'::text END,
    CASE WHEN r.email IS NULL                                            THEN 'email'::text END
  ], NULL) AS missing_fields
) g
WHERE r.is_active;

-- =====================================================================
-- v4  MEMBERSHIP JOURNEY:  apply -> office approves -> applicant pays -> active member
--
--   applicant     account created when the form is filed; can log in and follow progress
--   payment_due   approved by the office; has an L.M. number and a fee to pay
--   active        fee received; the member is now in member_register and may book
--   rejected      not admitted (reason in users.status_reason)
--
-- membership_applications.status:  submitted -> approved -> completed   (or rejected)
-- All statements are additive/idempotent, like v3.
-- =====================================================================

-- Applicants are members-to-be: they have no L.M. number until the office approves them.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users ADD CONSTRAINT users_account_status_check
  CHECK (account_status IN ('pending', 'review', 'active', 'rejected', 'disabled', 'applicant', 'payment_due'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_member_requires_member_no;
ALTER TABLE users ADD CONSTRAINT users_member_requires_member_no
  CHECK (role <> 'member' OR member_no IS NOT NULL OR account_status IN ('applicant', 'rejected'));

ALTER TABLE membership_applications DROP CONSTRAINT IF EXISTS membership_applications_status_check;
ALTER TABLE membership_applications ADD CONSTRAINT membership_applications_status_check
  CHECK (status IN ('submitted', 'approved', 'completed', 'rejected'));

ALTER TABLE membership_applications
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users (id);
-- (The one-application-per-account index is created in v5 below, where a rejected
--  application no longer blocks a new one.)

-- Every application from now on carries the account, office mobile, Aadhaar and PAN.
-- NOT VALID: applies to new rows only, so nothing already stored is touched.
ALTER TABLE membership_applications DROP CONSTRAINT IF EXISTS membership_applications_required_chk;
ALTER TABLE membership_applications ADD CONSTRAINT membership_applications_required_chk
  CHECK (user_id IS NOT NULL AND office_mobile IS NOT NULL AND aadhaar_enc IS NOT NULL AND pan_enc IS NOT NULL) NOT VALID;

-- The same gateway order table now also carries membership fee orders.
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_reference_type_check;
ALTER TABLE payments ADD CONSTRAINT payments_reference_type_check CHECK (reference_type IN ('booking', 'membership'));

-- The membership fee, paid once and in full (online, or recorded by the office).
-- application_id is UNIQUE: an application can only ever be paid for once.
CREATE TABLE IF NOT EXISTS membership_fee_payments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL UNIQUE REFERENCES membership_applications (id),
  amount_paise   BIGINT NOT NULL CHECK (amount_paise > 0),
  method         TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'cheque', 'bank_transfer', 'online')),
  reference_no   TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  receipt_no     TEXT NOT NULL UNIQUE,
  payment_id     UUID UNIQUE REFERENCES payments (id),   -- set for online payments
  recorded_by    UUID,                                    -- NULL for online
  paid_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT membership_fee_payments_online_has_payment CHECK ((method = 'online') = (payment_id IS NOT NULL))
);

COMMIT;

-- =====================================================================
-- v5  AUTOMATIC MEMBER IDs + PAYMENT VERIFICATION
--
--   * The Life Membership ID is generated by the system (member_no_seq), never typed by staff.
--   * An online payment no longer makes the member by itself: the application moves to 'paid' and an
--     admin or master admin verifies the payment, which then completes the membership.
--   * A rejected applicant is simply a normal user again and may apply once more.
--
-- membership_applications.status:  submitted -> approved -> paid -> completed   (or rejected)
-- =====================================================================
BEGIN;

CREATE SEQUENCE IF NOT EXISTS member_no_seq START WITH 1656 INCREMENT BY 1 MINVALUE 1;

ALTER TABLE membership_applications DROP CONSTRAINT IF EXISTS membership_applications_status_check;
ALTER TABLE membership_applications ADD CONSTRAINT membership_applications_status_check
  CHECK (status IN ('submitted', 'approved', 'paid', 'completed', 'rejected'));

-- One live application per person; a rejected one no longer blocks a new application.
DROP INDEX IF EXISTS membership_applications_user_uq;
CREATE UNIQUE INDEX IF NOT EXISTS membership_applications_user_open_uq
  ON membership_applications (user_id) WHERE user_id IS NOT NULL AND status <> 'rejected';

COMMIT;

-- =====================================================================
-- v6  BYE-LAWS AS TEXT
--
-- The Bye-Laws book, one row per page, shown on the website page by page and edited from
-- Admin -> Bye-Laws. `page_no` is the reading order (1 = the cover). The starting text is loaded
-- by `npm run bylaws:load` (backend/src/data/byLaws2014.js) only when this table is empty.
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS bylaw_pages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_no    INTEGER NOT NULL CHECK (page_no >= 1),
  title      TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 80),
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  updated_by UUID REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- DEFERRABLE: pages are renumbered in one statement when a page is added or removed in the middle.
  CONSTRAINT bylaw_pages_page_no_uq UNIQUE (page_no) DEFERRABLE INITIALLY IMMEDIATE
);

COMMIT;

-- =====================================================================
-- v7  INDEXES FOR FILTER, SEARCH & SORT + GALLERY LIKES COUNTER
-- =====================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE gallery_media
  ADD COLUMN IF NOT EXISTS likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0);

-- users: role/status filters, member_no lookups, ILIKE search, photo ref checks
CREATE INDEX IF NOT EXISTS users_live_role_status_created_idx
  ON users (role, account_status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_upper_member_no_live_idx
  ON users (UPPER(member_no)) WHERE deleted_at IS NULL AND member_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_full_name_trgm_idx
  ON users USING gin (full_name gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_email_trgm_idx
  ON users USING gin (email gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_member_no_trgm_idx
  ON users USING gin (member_no gin_trgm_ops) WHERE deleted_at IS NULL AND member_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_photo_path_idx
  ON users (photo_path) WHERE photo_path IS NOT NULL;

-- member_register: case-insensitive member_no lookups, dues/active filters, ILIKE search, numeric sort
CREATE INDEX IF NOT EXISTS member_register_upper_member_no_idx
  ON member_register (UPPER(member_no));
CREATE INDEX IF NOT EXISTS member_register_active_dues_idx
  ON member_register (is_active, dues_status);
CREATE INDEX IF NOT EXISTS member_register_full_name_trgm_idx
  ON member_register USING gin (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS member_register_member_no_trgm_idx
  ON member_register USING gin (member_no gin_trgm_ops);
CREATE INDEX IF NOT EXISTS member_register_numeric_sort_idx
  ON member_register ((CASE WHEN member_no ~ '^[0-9]{1,15}$' THEN member_no::bigint END) NULLS LAST, member_no);
CREATE INDEX IF NOT EXISTS member_register_photo_path_idx
  ON member_register (photo_path) WHERE photo_path IS NOT NULL;

-- membership_applications: list sorting, user lookup, assigned member_no checks, photo ref checks
CREATE INDEX IF NOT EXISTS membership_applications_created_idx
  ON membership_applications (created_at DESC);
CREATE INDEX IF NOT EXISTS membership_applications_user_created_idx
  ON membership_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS membership_applications_upper_member_no_idx
  ON membership_applications (UPPER(assigned_member_no)) WHERE assigned_member_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS membership_applications_photo_path_idx
  ON membership_applications (photo_path) WHERE photo_path IS NOT NULL;

-- facilities: active listings, kind picks, room_type bulk rate updates
CREATE INDEX IF NOT EXISTS facilities_active_sort_idx
  ON facilities (is_active, sort_order, name);
CREATE INDEX IF NOT EXISTS facilities_kind_active_sort_idx
  ON facilities (kind, is_active, sort_order, code);
CREATE INDEX IF NOT EXISTS facilities_room_type_idx
  ON facilities (room_type) WHERE room_type IS NOT NULL;

-- bookings: date-overlap checks, upcoming count, admin filters & starts_at sorting
CREATE INDEX IF NOT EXISTS bookings_confirmed_window_idx
  ON bookings (starts_at, ends_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS bookings_confirmed_ends_idx
  ON bookings (ends_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS bookings_status_starts_created_idx
  ON bookings (status, starts_at ASC, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_applicant_type_starts_idx
  ON bookings (applicant_type, starts_at ASC, created_at DESC);

-- payments: reference lookups & latest captured payment ordering
CREATE INDEX IF NOT EXISTS payments_ref_status_paid_idx
  ON payments (reference_type, reference_id, status, paid_at DESC, created_at DESC);

-- office_bearers & officials: public active ordering and admin category ordering
CREATE INDEX IF NOT EXISTS office_bearers_active_order_idx
  ON office_bearers (is_active, display_order, full_name);
CREATE INDEX IF NOT EXISTS office_bearers_admin_sort_idx
  ON office_bearers (category, display_order, full_name);
CREATE INDEX IF NOT EXISTS officials_active_order_idx
  ON officials (is_active, display_order, full_name);
CREATE INDEX IF NOT EXISTS officials_admin_sort_idx
  ON officials (category, display_order, full_name);

-- gallery_albums & gallery_media: published album sort, category lookup, media sort
CREATE INDEX IF NOT EXISTS gallery_albums_published_sort_idx
  ON gallery_albums (is_published, created_at ASC, title ASC);
CREATE INDEX IF NOT EXISTS gallery_albums_category_created_idx
  ON gallery_albums (category, created_at ASC);
CREATE INDEX IF NOT EXISTS gallery_media_taken_created_idx
  ON gallery_media (taken_on DESC NULLS LAST, created_at DESC);

-- contact_inquiries: open count and newest-first listing
CREATE INDEX IF NOT EXISTS contact_inquiries_status_idx
  ON contact_inquiries (status);
CREATE INDEX IF NOT EXISTS contact_inquiries_created_idx
  ON contact_inquiries (created_at DESC);

-- companies & fee_components: active lists and display ordering
CREATE INDEX IF NOT EXISTS companies_active_sort_idx
  ON companies (is_active, sort_order, name);
CREATE INDEX IF NOT EXISTS fee_components_active_sort_idx
  ON fee_components (is_active, sort_order, id);
CREATE INDEX IF NOT EXISTS fee_components_sort_idx
  ON fee_components (sort_order, id);

-- audit_log: member purge lookups
CREATE INDEX IF NOT EXISTS audit_log_target_id_idx
  ON audit_log (target_id) WHERE target_id <> '';
CREATE INDEX IF NOT EXISTS audit_log_actor_id_idx
  ON audit_log (actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_log_member_no_idx
  ON audit_log ((details->>'memberNo')) WHERE details ? 'memberNo';

COMMIT;

-- =====================================================================
-- v8  ROOM CHECK-IN / CHECK-OUT QR (Master Admin only; deactivates after checkout)
-- =====================================================================
BEGIN;

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS stay_qr_token TEXT,
  ADD COLUMN IF NOT EXISTS stay_qr_active BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_in_by UUID,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_by UUID;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_stay_qr_token_uq
  ON bookings (stay_qr_token) WHERE stay_qr_token IS NOT NULL;

-- Backfill confirmed room bookings that have not checked out yet.
UPDATE bookings
   SET stay_qr_token = 'KEBSTAY-' || encode(gen_random_bytes(16), 'hex'),
       stay_qr_active = TRUE
 WHERE booking_type = 'room'
   AND status = 'confirmed'
   AND checked_out_at IS NULL
   AND stay_qr_token IS NULL;

COMMIT;

-- =====================================================================
-- v9  ROOM PAYMENT SCREENSHOT PROOF (member uploads -> admin approves -> receipt issued)
-- =====================================================================
BEGIN;

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS payment_proof_path TEXT,
  ADD COLUMN IF NOT EXISTS payment_proof_ref TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_proof_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_proof_submitted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS bookings_payment_proof_idx
  ON bookings (payment_proof_submitted_at DESC) WHERE payment_proof_path IS NOT NULL;

COMMIT;
