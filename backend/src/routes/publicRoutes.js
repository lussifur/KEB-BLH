import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { applicationLimiter, contactLimiter } from '../middleware/rateLimiters.js';
import { AppError, asyncHandler, generateCode, isEmail, isPhone, isUuid, normalizeEmail, optionalText, requiredText, sendData, str } from '../utils/helpers.js';
import { getSettings, SETTING_DEFAULTS, toPublicSettings } from '../utils/settings.js';
import { DUPLICATE_MESSAGE, identityInUse, insertApplication, readApplicationForm } from '../utils/applicationForm.js';
import { defaultTotalPaise, loadFeeSchedule } from '../utils/membership.js';
import { checkPassword } from '../utils/profile.js';
import { removeStored, saveImage, uploadSingle } from '../utils/upload.js';
import { cachedPublic, clearPublicCache } from '../utils/publicCache.js';

const router = Router();

export const OFFICE_HOURS = '8:00 AM to 6:00 PM';

// -------------------------------------------------------------- site content
router.get(
  '/site',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('site', async () => {
      const { rows: [row] } = await query(`
        SELECT COALESCE((SELECT jsonb_object_agg(key, value) FROM site_content WHERE key NOT IN ('history_text', 'history_text_kn')), '{}'::jsonb) AS content,
               COALESCE((SELECT jsonb_object_agg(key, value) FROM app_settings), '{}'::jsonb) AS settings
      `);
      return {
        content: row.content,
        settings: toPublicSettings({ ...SETTING_DEFAULTS, ...row.settings }),
        officeHours: OFFICE_HOURS,
      };
    });
    sendData(res, data);
  })
);

// ------------------------------------------------------------- directories
const toPerson = (r) => ({
  id: r.id,
  fullName: r.full_name,
  designation: r.designation,
  category: r.category,
  organization: r.organization ?? undefined,
  officePhone: r.office_phone ?? undefined,
  term: r.term ?? undefined,
  phone: r.phone,
  email: r.email,
  photoUrl: r.photo_url,
  displayOrder: r.display_order,
});

router.get(
  '/office-bearers',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('office-bearers', async () => {
      const { rows } = await query('SELECT * FROM office_bearers WHERE is_active ORDER BY display_order, full_name');
      return rows.map(toPerson);
    });
    sendData(res, data);
  })
);

router.get(
  '/officials',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('officials', async () => {
      const { rows } = await query('SELECT * FROM officials WHERE is_active ORDER BY display_order, full_name');
      return rows.map(toPerson);
    });
    sendData(res, data);
  })
);

// ----------------------------------------------------------------- gallery
router.get(
  '/gallery/albums',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('gallery/albums', async () => {
      const { rows } = await query(
        `SELECT a.id, a.title, a.category,
              COALESCE(
                json_agg(
                  json_build_object('id', m.id, 'imageUrl', m.image_url, 'caption', m.caption, 'takenOn', m.taken_on, 'likesCount', m.likes_count)
                  ORDER BY m.taken_on DESC NULLS LAST, m.created_at ASC
                ) FILTER (WHERE m.id IS NOT NULL),
                '[]'::json
              ) AS photos
         FROM gallery_albums a
         LEFT JOIN gallery_media m ON m.album_id = a.id
        WHERE a.is_published
        GROUP BY a.id
        ORDER BY a.created_at ASC, a.title ASC`
      );
      return rows;
    });
    sendData(res, data);
  })
);

router.post(
  '/gallery/photos/:id/like',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new AppError(404, 'Photo not found.', 'NOT_FOUND');
    const action = req.body?.action === 'unlike' ? 'unlike' : 'like';
    const delta = action === 'unlike' ? -1 : 1;
    const { rows } = await query(
      `UPDATE gallery_media
          SET likes_count = GREATEST(0, likes_count + $2)
        WHERE id = $1
        RETURNING id, likes_count`,
      [req.params.id, delta]
    );
    if (!rows[0]) throw new AppError(404, 'Photo not found.', 'NOT_FOUND');
    clearPublicCache('gallery/albums');
    clearPublicCache('admin:gallery');
    sendData(res, { id: rows[0].id, likesCount: rows[0].likes_count });
  })
);

// -------------------------------------------------------- rooms and halls
const toFacility = (f) => ({
  id: f.id,
  code: f.code,
  name: f.name,
  kind: f.kind,
  roomType: f.room_type,
  isAc: f.is_ac,
  beds: f.beds,
  capacity: f.capacity,
  publicRatePaise: f.public_rate_paise,
  isActive: f.is_active,
});

router.get(
  '/facilities',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('facilities', async () => {
      const { rows: [row] } = await query(`
        SELECT COALESCE((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.sort_order, f.name)
                         FROM facilities f WHERE f.is_active), '[]'::jsonb) AS facilities,
               COALESCE((SELECT jsonb_object_agg(key, value) FROM app_settings), '{}'::jsonb) AS settings
      `);
      return {
        facilities: row.facilities.map(toFacility),
        settings: toPublicSettings({ ...SETTING_DEFAULTS, ...row.settings }),
        officeHours: OFFICE_HOURS,
      };
    });
    sendData(res, data);
  })
);

// Which rooms/halls are free (no active confirmed booking) for a date range.
router.get(
  '/facilities/availability',
  asyncHandler(async (req, res) => {
    const from = new Date(str(req.query.from));
    const to = new Date(str(req.query.to));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
      throw new AppError(400, 'Provide valid from and to date/times (to must be after from).', 'VALIDATION');
    }
    const { rows } = await query(
      `SELECT f.*,
              EXISTS (
                SELECT 1 FROM booking_facilities bf JOIN bookings b ON b.id = bf.booking_id
                 WHERE bf.facility_id = f.id AND b.status = 'confirmed'
                   AND b.checked_out_at IS NULL
                   AND b.starts_at < $2 AND b.ends_at > $1
              ) AS booked
         FROM facilities f WHERE f.is_active ORDER BY f.sort_order, f.name`,
      [from, to]
    );
    sendData(res, rows.map((f) => ({ ...toFacility(f), available: !f.booked })));
  })
);

// ----------------------------------------------------------------- contact
router.post(
  '/contact',
  contactLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const name = requiredText(body.name, 'Name', 2, 100);
    const email = normalizeEmail(body.email);
    const phone = str(body.phone);
    const subject = optionalText(body.subject, 'Subject', 150);
    const message = requiredText(body.message, 'Message', 1, 2000);
    if (!isEmail(email)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');
    if (!isPhone(phone)) throw new AppError(400, 'Enter a valid phone number.', 'VALIDATION');

    const { rows } = await query(
      `INSERT INTO contact_inquiries (name, email, phone, subject, message)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [name, email, phone, subject, message]
    );
    sendData(
      res,
      { inquiryId: rows[0].id, message: 'Thank you! Your inquiry has been received and logged.' },
      201
    );
  })
);

// --------------------------------------- the Bye-Laws, as text, page by page
router.get(
  '/bylaws',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('bylaws', async () => {
      const { rows } = await query('SELECT id, page_no, title, body, updated_at FROM bylaw_pages ORDER BY page_no');
      return {
        pages: rows.map((r) => ({ id: r.id, pageNo: r.page_no, title: r.title, body: r.body })),
        updatedAt: rows.reduce((latest, r) => (!latest || r.updated_at > latest ? r.updated_at : latest), null),
      };
    });
    sendData(res, data);
  })
);

// --------------------------------------- the fee schedule, shown before anyone applies
router.get(
  '/membership-fees',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('membership-fees', async () => {
      const schedule = await loadFeeSchedule({ query });
      return { fees: schedule, totalPaise: defaultTotalPaise(schedule) };
    });
    sendData(res, data);
  })
);

// --------------------------------------- an officer applies for membership WITHOUT an account
// A temporary (normal, external) user is created together with the application, so the applicant can log
// in to follow it. They become a member only after approval, payment and the office's verification.
router.post(
  '/membership-applications',
  applicationLimiter,
  uploadSingle('photo'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const f = readApplicationForm(b, req.file);
    checkPassword(b.password);

    const dup = await query('SELECT 1 FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL', [f.email]);
    if (dup.rows[0] || (await identityInUse({ query }, f.aadhaarP.hash, f.panP.hash))) {
      throw new AppError(409, DUPLICATE_MESSAGE, 'CONFLICT');
    }

    const passwordHash = await bcrypt.hash(b.password, 12);
    const photo = await saveImage(req.file, 'private');
    const reference = generateCode('MA');
    try {
      await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO users
             (full_name, email, phone, official_phone, designation, workplace, date_of_birth, residential_address,
              photo_path, password_hash, role, account_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'member','applicant')
           RETURNING id`,
          [f.fullName, f.email, f.mobile, f.officeMobile, f.designation, f.workplace, f.dateOfBirth, f.residentialAddress, photo.rel, passwordHash]
        );
        await insertApplication(client, { reference, userId: rows[0].id, f, photoRel: photo.rel });
      });
    } catch (err) {
      await removeStored(photo.rel);
      if (err.code === '23505') throw new AppError(409, DUPLICATE_MESSAGE, 'CONFLICT');
      throw err;
    }

    sendData(
      res,
      {
        reference,
        message:
          'Application received. Log in with your email and password to follow its progress. If the office approves it, you will be asked to pay the membership fee from your account, and you become a member once the office verifies the payment.',
      },
      201
    );
  })
);

export default router;
