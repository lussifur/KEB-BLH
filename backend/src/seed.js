/**
 * Idempotent database seeder. Safe to run repeatedly: existing rows are left untouched.
 *
 *   npm run seed
 *
 * Always seeds: rooms & halls (17 rooms / 34 beds + convention hall + dining hall), default settings, site text.
 * Demo accounts (master admin, admin, demo members + register) are seeded outside production only.
 * In production, create the master admin by setting SEED_MASTER_EMAIL and SEED_MASTER_PASSWORD.
 */
import { loadBylawsIfEmpty } from './loadBylaws.js';
import { OFFICE_BEARERS_2023 } from './data/officeBearers2023.js';
import bcrypt from 'bcryptjs';
import { env } from './config/env.js';
import { pool, withTransaction } from './config/db.js';
import { SETTING_DEFAULTS } from './utils/settings.js';

const DEMO_PASSWORD = 'Password@123';

// ---- rooms & halls. Rates are TEMPORARY (range of Rs. 999 to Rs. 4,999) until the office supplies approved prices. ----
const ROOM_TYPES = [
  { type: 'ac_4bed', code: 'AC4', label: 'AC Four-bed Room', count: 1, beds: 4, ac: true, ratePaise: 349900 },
  { type: 'ac_2bed', code: 'AC2', label: 'AC Two-bed Room', count: 4, beds: 2, ac: true, ratePaise: 249900 },
  { type: 'nonac_2bed', code: 'NAC2', label: 'Non-AC Two-bed Room', count: 10, beds: 2, ac: false, ratePaise: 149900 },
  { type: 'nonac_1bed', code: 'NAC1', label: 'Non-AC One-bed Room', count: 2, beds: 1, ac: false, ratePaise: 99900 },
];

const FACILITIES = [];
let sort = 1;
for (const t of ROOM_TYPES) {
  for (let n = 1; n <= t.count; n += 1) {
    FACILITIES.push({
      code: `${t.code}-${n}`,
      name: `${t.label} ${n}`,
      kind: 'room',
      roomType: t.type,
      isAc: t.ac,
      beds: t.beds,
      capacity: t.beds,
      ratePaise: t.ratePaise,
      sortOrder: sort++,
    });
  }
}
FACILITIES.push(
  { code: 'CONV-HALL', name: 'Convention Hall', kind: 'convention_hall', roomType: null, isAc: false, beds: 0, capacity: 250, ratePaise: 399900, sortOrder: 100 },
  // Dining hall seats roughly 175 to 200 people at a time.
  { code: 'DINING-HALL', name: 'Dining Hall', kind: 'dining_hall', roomType: null, isAc: false, beds: 0, capacity: 200, ratePaise: 99900, sortOrder: 101 }
);

const SITE_CONTENT = {
  slogan: 'Service is Our Motto',
  slogan_kn: 'ಸೇವೆಯೇ ನಮ್ಮ ಧ್ಯೇಯ',
  hero_image_url: '',
  manager_name: '',
  manager_title: 'Manager',
  manager_title_kn: 'ವ್ಯವಸ್ಥಾಪಕರು',
  manager_phone: '',
  manager_email: '',
  office_address: "Silver Jubilee Building, No. 28, Race Course Cross Road, Ananda Rao Circle, Bangalore - 560009",
  office_address_kn: 'ರಜತ ಮಹೋತ್ಸವ ಭವನ, ನಂ. ೨೮, ರೇಸ್ ಕೋರ್ಸ್ ಕ್ರಾಸ್ ರಸ್ತೆ, ಆನಂದ ರಾವ್ ವೃತ್ತ, ಬೆಂಗಳೂರು - ೫೬೦೦೦೯',
  office_phone: '22372321',
};

const DEMO_REGISTER = [
  { memberNo: 'KEB-2026-001', fullName: 'Arjun Rao', designation: 'Accounts Officer', workplace: 'KPTCL, Bengaluru', duesStatus: 'clear', duesPaise: 0 },
];

async function insertUser(client, u, hash) {
  const { rowCount } = await client.query(
    `INSERT INTO users (member_no, full_name, email, phone, designation, workplace, password_hash, role, account_status)
     SELECT $1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, 'active'
      WHERE NOT EXISTS (
        SELECT 1 FROM users WHERE deleted_at IS NULL
           AND (LOWER(email) = LOWER($3::text) OR ($1::text IS NOT NULL AND member_no = $1::text)))`,
    [u.memberNo ?? null, u.fullName, u.email, u.phone ?? '', u.designation ?? '', u.workplace ?? '', hash, u.role]
  );
  return rowCount;
}

async function seed() {
  const created = { facilities: 0, settings: 0, siteContent: 0, officeBearers: 0, register: 0, users: 0 };
  const demoAllowed = process.env.SKIP_DEMO_SEED !== 'true' && (!env.isProduction || process.env.ALLOW_DEMO_SEED === 'true');

  await withTransaction(async (client) => {
    const facilityRes = await client.query(
      `INSERT INTO facilities (code, name, kind, room_type, is_ac, beds, capacity, public_rate_paise, sort_order)
       SELECT code, name, kind, room_type, is_ac, beds, capacity, public_rate_paise, sort_order
         FROM json_to_recordset($1::json) AS x(
           code text, name text, kind text, room_type text, is_ac boolean,
           beds integer, capacity integer, public_rate_paise bigint, sort_order integer
         )
       ON CONFLICT (code) DO NOTHING`,
      [JSON.stringify(FACILITIES.map((f) => ({
        code: f.code, name: f.name, kind: f.kind, room_type: f.roomType, is_ac: f.isAc,
        beds: f.beds, capacity: f.capacity, public_rate_paise: f.ratePaise, sort_order: f.sortOrder,
      })))]
    );
    created.facilities += facilityRes.rowCount;

    const settingEntries = Object.entries(SETTING_DEFAULTS);
    const settingsRes = await client.query(
      `INSERT INTO app_settings (key, value)
       SELECT k, v::jsonb FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
       ON CONFLICT (key) DO NOTHING`,
      [settingEntries.map(([k]) => k), settingEntries.map(([, v]) => JSON.stringify(v))]
    );
    created.settings += settingsRes.rowCount;

    const contentEntries = Object.entries(SITE_CONTENT);
    const contentRes = await client.query(
      `INSERT INTO site_content (key, value)
       SELECT k, v FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
       ON CONFLICT (key) DO NOTHING`,
      [contentEntries.map(([k]) => k), contentEntries.map(([, v]) => v)]
    );
    created.siteContent += contentRes.rowCount;

    // Source keys keep imports idempotent and leave later admin edits untouched.
    const bearersRes = await client.query(
      `INSERT INTO office_bearers
        (source_key, full_name, designation, category, term, organization, office_phone, phone, email, display_order)
       SELECT source_key, full_name, designation, category, term, organization, office_phone, phone, email, display_order
         FROM json_to_recordset($1::json) AS x(
           source_key text, full_name text, designation text, category text, term text,
           organization text, office_phone text, phone text, email text, display_order integer
         )
       ON CONFLICT (source_key) DO NOTHING`,
      [JSON.stringify(OFFICE_BEARERS_2023.map((p) => ({
        source_key: p.sourceKey, full_name: p.fullName, designation: p.designation, category: p.category,
        term: p.term, organization: p.organization, office_phone: p.officePhone, phone: p.phone,
        email: p.email, display_order: p.displayOrder,
      })))]
    );
    created.officeBearers += bearersRes.rowCount;

    // ---- Bye-Laws text (only when the table is empty) ----
    created.bylawPages = await loadBylawsIfEmpty(client);

    // ---- master admin ----
    const masterEmail = process.env.SEED_MASTER_EMAIL || (demoAllowed ? 'master@keb.org' : '');
    const masterPassword = process.env.SEED_MASTER_PASSWORD || (demoAllowed ? DEMO_PASSWORD : '');
    if (masterEmail && masterPassword) {
      created.users += await insertUser(
        client,
        { fullName: 'Master Administrator', email: masterEmail.toLowerCase(), role: 'master_admin' },
        await bcrypt.hash(masterPassword, 12)
      );
    } else {
      console.warn('[seed] No master admin created: set SEED_MASTER_EMAIL and SEED_MASTER_PASSWORD.');
    }

    // ---- demo admin, members and register (development only) ----
    if (demoAllowed) {
      const hash = await bcrypt.hash(DEMO_PASSWORD, 12);
      created.users += await insertUser(client, { fullName: 'Office Admin', email: 'admin@keb.org', role: 'admin' }, hash);
      created.users += await insertUser(
        client,
        { memberNo: 'KEB-2026-001', fullName: 'Arjun Rao', email: 'member@keb.org', phone: '+91 98765 43210', designation: 'Accounts Officer', workplace: 'KPTCL, Bengaluru', role: 'member' },
        hash
      );
      const regRes = await client.query(
        `INSERT INTO member_register (member_no, full_name, designation, workplace, dues_status, dues_amount_paise, dues_updated_at)
         SELECT member_no, full_name, designation, workplace, dues_status, dues_amount_paise, now()
           FROM json_to_recordset($1::json) AS x(
             member_no text, full_name text, designation text, workplace text, dues_status text, dues_amount_paise bigint
           )
         ON CONFLICT (member_no) DO NOTHING`,
        [JSON.stringify(DEMO_REGISTER.map((r) => ({
          member_no: r.memberNo, full_name: r.fullName, designation: r.designation,
          workplace: r.workplace, dues_status: r.duesStatus, dues_amount_paise: r.duesPaise,
        })))]
      );
      created.register += regRes.rowCount;
    } else {
      console.log('[seed] Production: demo accounts skipped (set ALLOW_DEMO_SEED=true to include them).');
    }
  });

  console.log('[seed] Inserted this run:', created);
  if (demoAllowed) {
    console.log(`[seed] Demo logins (password "${DEMO_PASSWORD}"): master@keb.org, admin@keb.org, member@keb.org (KEB-2026-001)`);
    console.log('[seed] Change these passwords before going live.');
  }
}

seed()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    if (err.code === '42P01') console.error('[seed] Tables are missing: apply database/schema.sql first.');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
