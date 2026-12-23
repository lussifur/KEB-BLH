import { Router } from 'express';
import { pool, query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  ADMIN_ROLES,
  AppError,
  asyncHandler,
  isEmail,
  isPhone,
  isUuid,
  normalizeEmail,
  optionalText,
  requiredDate,
  requiredText,
  sendData,
  str,
  todayISO,
} from '../utils/helpers.js';
import { audit } from '../utils/settings.js';
import { cachedPublic } from '../utils/publicCache.js';
import { removeStored, saveImage, uploadSingle } from '../utils/upload.js';

const router = Router();
router.use(requireAuth, requireRole(...ADMIN_ROLES));

const asBool = (v, fallback = true) => (v === undefined ? fallback : v === true || v === 'true' || v === '1' || v === 'on');
const requireUuid = (id, label) => {
  if (!isUuid(id)) throw new AppError(404, `${label} not found.`, 'NOT_FOUND');
  return id;
};

// ------------------------------------------------------------------ gallery
async function resolveGalleryAlbum(client, category) {
  let album = (await client.query('SELECT id FROM gallery_albums WHERE category = $1 ORDER BY created_at LIMIT 1', [category])).rows[0];
  if (!album) {
    album = (await client.query('INSERT INTO gallery_albums (title, category) VALUES ($1, $1) RETURNING id', [category])).rows[0];
  }
  return album.id;
}

router.get(
  '/gallery',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('admin:gallery', async () => {
      const { rows } = await query(
        `SELECT m.id, m.image_url, m.caption, m.taken_on, a.category
           FROM gallery_media m JOIN gallery_albums a ON a.id = m.album_id
          ORDER BY m.taken_on DESC NULLS LAST, m.created_at DESC LIMIT 500`
      );
      return rows.map((r) => ({ id: r.id, imageUrl: r.image_url, caption: r.caption, takenOn: r.taken_on, category: r.category }));
    });
    sendData(res, data);
  })
);

router.post(
  '/gallery/photos',
  uploadSingle('image'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Choose a photo to upload.', 'VALIDATION');
    const caption = optionalText(req.body?.caption, 'Caption', 200);
    const category = requiredText(req.body?.category || 'Events', 'Category', 2, 60);
    const takenOn = str(req.body?.takenOn) ? requiredDate(req.body.takenOn, 'Photo date') : null;
    if (takenOn && takenOn > todayISO()) throw new AppError(400, 'Photo date cannot be in the future.', 'VALIDATION');

    const img = await saveImage(req.file, 'public');
    try {
      const row = await withTransaction(async (client) => {
        const albumId = await resolveGalleryAlbum(client, category);
        const { rows } = await client.query(
          'INSERT INTO gallery_media (album_id, image_url, caption, taken_on) VALUES ($1,$2,$3,$4) RETURNING id',
          [albumId, img.url, caption, takenOn]
        );
        await audit(client, req.user, 'gallery.upload', 'gallery_media', rows[0].id, { category });
        return rows[0];
      });
      sendData(res, { id: row.id, imageUrl: img.url, caption, takenOn, category }, 201);
    } catch (err) {
      await removeStored(img.url);
      throw err;
    }
  })
);

router.patch(
  '/gallery/photos/:id',
  uploadSingle('image'),
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Photo');
    const b = req.body ?? {};
    const hasCaption = b.caption !== undefined;
    const hasCategory = b.category !== undefined;
    const hasTakenOn = b.takenOn !== undefined;
    const hasImage = Boolean(req.file);
    if (!hasCaption && !hasCategory && !hasTakenOn && !hasImage) {
      throw new AppError(400, 'Nothing to update.', 'VALIDATION');
    }

    const caption = hasCaption ? optionalText(b.caption, 'Caption', 200) : undefined;
    const category = hasCategory ? requiredText(b.category, 'Category', 2, 60) : undefined;
    let takenOn;
    if (hasTakenOn) {
      takenOn = str(b.takenOn) ? requiredDate(b.takenOn, 'Photo date') : null;
      if (takenOn && takenOn > todayISO()) throw new AppError(400, 'Photo date cannot be in the future.', 'VALIDATION');
    }

    const img = req.file ? await saveImage(req.file, 'public') : null;
    try {
      const { oldImageUrl, photo } = await withTransaction(async (client) => {
        const current = (
          await client.query(
            `SELECT m.id, m.album_id, m.image_url, m.caption, m.taken_on, a.category
               FROM gallery_media m JOIN gallery_albums a ON a.id = m.album_id
              WHERE m.id = $1 FOR UPDATE OF m`,
            [req.params.id]
          )
        ).rows[0];
        if (!current) throw new AppError(404, 'Photo not found.', 'NOT_FOUND');

        const sets = [];
        const params = [req.params.id];
        const changed = [];
        const add = (col, val, name) => {
          params.push(val);
          sets.push(`${col} = $${params.length}`);
          changed.push(name);
        };

        let nextCategory = current.category;
        if (hasCategory) {
          if (category !== current.category) {
            const albumId = await resolveGalleryAlbum(client, category);
            add('album_id', albumId, 'category');
          }
          nextCategory = category;
        }
        if (hasCaption) add('caption', caption, 'caption');
        if (hasTakenOn) add('taken_on', takenOn, 'takenOn');
        if (img) add('image_url', img.url, 'image');

        let updated = current;
        if (sets.length) {
          const { rows } = await client.query(
            `UPDATE gallery_media SET ${sets.join(', ')} WHERE id = $1 RETURNING id, image_url, caption, taken_on`,
            params
          );
          updated = rows[0];
        }
        await audit(client, req.user, 'gallery.update', 'gallery_media', req.params.id, {
          changed,
          category: nextCategory,
        });
        return {
          oldImageUrl: current.image_url,
          photo: {
            id: updated.id,
            imageUrl: updated.image_url,
            caption: updated.caption,
            takenOn: updated.taken_on,
            category: nextCategory,
          },
        };
      });
      if (img && oldImageUrl && oldImageUrl !== img.url) await removeStored(oldImageUrl);
      sendData(res, photo);
    } catch (err) {
      if (img) await removeStored(img.url);
      throw err;
    }
  })
);

router.delete(
  '/gallery/photos/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Photo');
    const { rows } = await query('DELETE FROM gallery_media WHERE id = $1 RETURNING image_url', [req.params.id]);
    if (!rows[0]) throw new AppError(404, 'Photo not found.', 'NOT_FOUND');
    await removeStored(rows[0].image_url);
    await audit(pool, req.user, 'gallery.delete', 'gallery_media', req.params.id);
    sendData(res, { message: 'Photo deleted.' });
  })
);

// ------------------------------------- office bearers & power-sector officials
const PEOPLE = {
  'office-bearers': {
    table: 'office_bearers',
    label: 'Office bearer',
    categories: ['office_bearer', 'vice_president', 'organizing_secretary', 'leadership', 'general_manager', 'company_secretary', 'cec_member', 'circle_member', 'special_invitee'],
    extra: { term: ['term', 60], organization: ['organization', 300], officePhone: ['office_phone', 40] },
  },
  officials: {
    table: 'officials',
    label: 'Official',
    categories: ['chairperson', 'managing_director', 'other'],
    extra: { organization: ['organization', 150] },
  },
};

const personDto = (r) => ({
  id: r.id, fullName: r.full_name, designation: r.designation, category: r.category,
  term: r.term, organization: r.organization, officePhone: r.office_phone, phone: r.phone, email: r.email,
  photoUrl: r.photo_url, displayOrder: r.display_order, isActive: r.is_active,
});

function parsePerson(b, cfg, partial) {
  const out = {};
  const has = (k) => !partial || b[k] !== undefined;
  if (has('fullName')) out.full_name = requiredText(b.fullName, 'Name', 2, 100);
  if (has('designation')) out.designation = requiredText(b.designation, 'Designation', 2, 120);
  if (has('category')) {
    out.category = str(b.category);
    if (!cfg.categories.includes(out.category)) {
      throw new AppError(400, `Category must be one of: ${cfg.categories.join(', ')}.`, 'VALIDATION');
    }
  }
  for (const [field, [col, max]] of Object.entries(cfg.extra)) {
    if (has(field)) out[col] = optionalText(b[field], field, max);
  }
  if (has('phone')) {
    out.phone = str(b.phone);
    if (!isPhone(out.phone)) throw new AppError(400, 'Enter a valid phone number.', 'VALIDATION');
  }
  if (has('email')) {
    out.email = normalizeEmail(b.email);
    if (out.email && !isEmail(out.email)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');
  }
  if (has('displayOrder')) {
    const n = Number(str(String(b.displayOrder ?? '0')) || 0);
    if (!Number.isInteger(n) || n < 0 || n > 9999) throw new AppError(400, 'Display order must be a whole number (0 to 9999).', 'VALIDATION');
    out.display_order = n;
  }
  if (b.isActive !== undefined) out.is_active = asBool(b.isActive);
  return out;
}

for (const [slug, cfg] of Object.entries(PEOPLE)) {
  router.get(
    `/${slug}`,
    asyncHandler(async (_req, res) => {
      const data = await cachedPublic(`admin:${slug}`, async () => {
        const { rows } = await query(`SELECT * FROM ${cfg.table} ORDER BY category, display_order, full_name`);
        return rows.map(personDto);
      });
      sendData(res, data);
    })
  );

  router.post(
    `/${slug}`,
    uploadSingle('photo'),
    asyncHandler(async (req, res) => {
      const f = parsePerson(req.body ?? {}, cfg, false);
      const photo = req.file ? await saveImage(req.file, 'public') : null;
      const cols = Object.keys(f);
      const vals = Object.values(f);
      if (photo) { cols.push('photo_url'); vals.push(photo.url); }
      try {
        const { rows } = await query(
          `INSERT INTO ${cfg.table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
          vals
        );
        await audit(pool, req.user, `${cfg.table}.create`, cfg.table, rows[0].id, { name: f.full_name });
        sendData(res, personDto(rows[0]), 201);
      } catch (err) {
        if (photo) await removeStored(photo.url);
        throw err;
      }
    })
  );

  router.patch(
    `/${slug}/:id`,
    uploadSingle('photo'),
    asyncHandler(async (req, res) => {
      requireUuid(req.params.id, cfg.label);
      const f = parsePerson(req.body ?? {}, cfg, true);
      const photo = req.file ? await saveImage(req.file, 'public') : null;
      if (photo) f.photo_url = photo.url;
      const cols = Object.keys(f);
      if (!cols.length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');
      try {
        const old = (await query(`SELECT photo_url FROM ${cfg.table} WHERE id = $1`, [req.params.id])).rows[0];
        if (!old) throw new AppError(404, `${cfg.label} not found.`, 'NOT_FOUND');
        const { rows } = await query(
          `UPDATE ${cfg.table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
          [req.params.id, ...Object.values(f)]
        );
        if (photo && old.photo_url) await removeStored(old.photo_url);
        await audit(pool, req.user, `${cfg.table}.update`, cfg.table, req.params.id, { changed: cols });
        sendData(res, personDto(rows[0]));
      } catch (err) {
        if (photo) await removeStored(photo.url);
        throw err;
      }
    })
  );

  router.delete(
    `/${slug}/:id`,
    asyncHandler(async (req, res) => {
      requireUuid(req.params.id, cfg.label);
      const { rows } = await query(`DELETE FROM ${cfg.table} WHERE id = $1 RETURNING photo_url, full_name`, [req.params.id]);
      if (!rows[0]) throw new AppError(404, `${cfg.label} not found.`, 'NOT_FOUND');
      await removeStored(rows[0].photo_url);
      await audit(pool, req.user, `${cfg.table}.delete`, cfg.table, req.params.id, { name: rows[0].full_name });
      sendData(res, { message: `${cfg.label} removed.` });
    })
  );
}

// -------------------------------------------------------------- site content
const TEXT_KEYS = {
  hero_slide_1_title: 100,
  hero_slide_1_detail: 160,
  hero_slide_2_title: 100,
  hero_slide_2_detail: 160,
  hero_slide_3_title: 100,
  hero_slide_3_detail: 160,
  hero_slide_4_title: 100,
  hero_slide_4_detail: 160,
  slogan: 150,
  slogan_kn: 150,
  manager_name: 100,
  manager_name_kn: 100,
  manager_title: 100,
  manager_title_kn: 100,
  manager_phone: 40,
  manager_email: 120,
  office_address: 300,
  office_address_kn: 300,
  office_phone: 40,
};
const IMAGE_KEYS = [
  'hero_image_url', 'hero_image_2_url', 'hero_image_3_url', 'hero_image_4_url',
  'president_image_url', 'founder_president_image_url',
];

router.get(
  '/site',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('admin:site', async () => {
      const { rows } = await query("SELECT key, value FROM site_content WHERE key NOT IN ('history_text', 'history_text_kn')");
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    });
    sendData(res, data);
  })
);

router.patch(
  '/site',
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const entries = Object.entries(b);
    if (!entries.length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');
    for (const [k, v] of entries) {
      if (!(k in TEXT_KEYS)) throw new AppError(400, `Unknown content field: ${k}.`, 'VALIDATION');
      if (typeof v !== 'string' || v.length > TEXT_KEYS[k]) {
        throw new AppError(400, `${k} must be text of at most ${TEXT_KEYS[k]} characters.`, 'VALIDATION');
      }
    }
    if (b.manager_email && !isEmail(b.manager_email.trim())) {
      throw new AppError(400, 'Enter a valid manager email.', 'VALIDATION');
    }
    await withTransaction(async (client) => {
      const keys = entries.map(([k]) => k);
      const values = entries.map(([, v]) => v.trim());
      await client.query(
        `INSERT INTO site_content (key, value, updated_by, updated_at)
         SELECT k, v, $3, now()
           FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [keys, values, req.user.id]
      );
      await audit(client, req.user, 'site.update', 'site_content', '', { keys });
    });
    const { rows } = await query("SELECT key, value FROM site_content WHERE key NOT IN ('history_text', 'history_text_kn')");
    sendData(res, Object.fromEntries(rows.map((r) => [r.key, r.value])));
  })
);

// Upload home-page photos.
router.post(
  '/site/image',
  uploadSingle('image'),
  asyncHandler(async (req, res) => {
    const key = str(req.body?.key);
    if (!IMAGE_KEYS.includes(key)) throw new AppError(400, `key must be one of: ${IMAGE_KEYS.join(', ')}.`, 'VALIDATION');
    if (!req.file) throw new AppError(400, 'Choose an image to upload.', 'VALIDATION');

    const img = await saveImage(req.file, 'public');
    try {
      const old = (await query('SELECT value FROM site_content WHERE key = $1', [key])).rows[0];
      await query(
        `INSERT INTO site_content (key, value, updated_by, updated_at) VALUES ($1,$2,$3, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [key, img.url, req.user.id]
      );
      if (old?.value) await removeStored(old.value);
      await audit(pool, req.user, 'site.image', 'site_content', key);
      sendData(res, { key, url: img.url }, 201);
    } catch (err) {
      await removeStored(img.url);
      throw err;
    }
  })
);

router.delete(
  '/site/image/:key',
  asyncHandler(async (req, res) => {
    if (!IMAGE_KEYS.includes(req.params.key)) throw new AppError(404, 'Unknown image.', 'NOT_FOUND');
    const old = (await query('SELECT value FROM site_content WHERE key = $1', [req.params.key])).rows[0];
    await query(`INSERT INTO site_content (key, value, updated_by, updated_at) VALUES ($1, '', $2, now())
      ON CONFLICT (key) DO UPDATE SET value = '', updated_by = EXCLUDED.updated_by, updated_at = now()`, [
      req.params.key,
      req.user.id,
    ]);
    if (old?.value) await removeStored(old.value);
    await audit(pool, req.user, 'site.image_remove', 'site_content', req.params.key);
    sendData(res, { key: req.params.key, url: '' });
  })
);

// ------------------------------------------------------------------ bye-laws
// The Bye-Laws are stored as text, one row per page. Whatever is saved here is what every visitor reads.
const BYLAW_BODY_MAX = 20000;
const toBylawPage = (r) => ({ id: r.id, pageNo: r.page_no, title: r.title, body: r.body, updatedAt: r.updated_at, updatedBy: r.updated_by_name || '' });
const BYLAW_SELECT = `SELECT p.*, u.full_name AS updated_by_name FROM bylaw_pages p LEFT JOIN users u ON u.id = p.updated_by`;

// Keeps the text exactly as typed (indent and blank lines matter); only line endings and trailing spaces are tidied.
function bylawBody(value) {
  if (typeof value !== 'string') throw new AppError(400, 'Page text is required.', 'VALIDATION');
  const body = value.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
  if (!body.trim()) throw new AppError(400, 'Page text cannot be empty.', 'VALIDATION');
  if (body.length > BYLAW_BODY_MAX) throw new AppError(400, `Page text is too long (maximum ${BYLAW_BODY_MAX} characters). Split it into two pages.`, 'VALIDATION');
  return body;
}

router.get(
  '/bylaws',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('admin:bylaws', async () => {
      const { rows } = await query(`${BYLAW_SELECT} ORDER BY p.page_no`);
      return rows.map(toBylawPage);
    });
    sendData(res, data);
  })
);

// Add a page. `afterPage` = 0 puts it first; left out, it goes at the end. Later pages move down by one.
router.post(
  '/bylaws',
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const title = optionalText(b.title, 'Page name', 80);
    const body = bylawBody(b.body);
    const page = await withTransaction(async (client) => {
      await client.query('LOCK TABLE bylaw_pages IN EXCLUSIVE MODE');
      const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM bylaw_pages');
      const count = c[0].n;
      if (count >= 300) throw new AppError(400, 'There are too many pages.', 'VALIDATION');
      let after = count;
      if (b.afterPage !== undefined && b.afterPage !== null && b.afterPage !== '') {
        after = Number(b.afterPage);
        if (!Number.isInteger(after) || after < 0 || after > count) throw new AppError(400, 'Choose where to put the new page.', 'VALIDATION');
      }
      await client.query('UPDATE bylaw_pages SET page_no = page_no + 1 WHERE page_no > $1', [after]);
      const { rows } = await client.query(
        'INSERT INTO bylaw_pages (page_no, title, body, updated_by) VALUES ($1, $2, $3, $4) RETURNING id',
        [after + 1, title ?? '', body, req.user.id]
      );
      await audit(client, req.user, 'bylaws.page_add', 'bylaw_page', rows[0].id, { pageNo: after + 1, title });
      const { rows: out } = await client.query(`${BYLAW_SELECT} WHERE p.id = $1`, [rows[0].id]);
      return out[0];
    });
    sendData(res, toBylawPage(page), 201);
  })
);

router.patch(
  '/bylaws/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Page');
    const b = req.body ?? {};
    const sets = [];
    const params = [req.params.id];
    if (b.title !== undefined) { params.push(optionalText(b.title, 'Page name', 80)); sets.push(`title = COALESCE($${params.length}, '')`); }
    if (b.body !== undefined) { params.push(bylawBody(b.body)); sets.push(`body = $${params.length}`); }
    if (!sets.length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');
    params.push(req.user.id);
    const { rows } = await query(
      `UPDATE bylaw_pages SET ${sets.join(', ')}, updated_by = $${params.length}, updated_at = now() WHERE id = $1 RETURNING id, page_no`,
      params
    );
    if (!rows[0]) throw new AppError(404, 'Page not found.', 'NOT_FOUND');
    await audit(pool, req.user, 'bylaws.page_edit', 'bylaw_page', rows[0].id, { pageNo: rows[0].page_no, changed: Object.keys(b).filter((k) => ['title', 'body'].includes(k)) });
    const { rows: out } = await query(`${BYLAW_SELECT} WHERE p.id = $1`, [rows[0].id]);
    sendData(res, toBylawPage(out[0]));
  })
);

// Remove a page; later pages move up by one. The last remaining page cannot be removed.
router.delete(
  '/bylaws/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Page');
    await withTransaction(async (client) => {
      await client.query('LOCK TABLE bylaw_pages IN EXCLUSIVE MODE');
      const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM bylaw_pages');
      if (c[0].n <= 1) throw new AppError(409, 'The Bye-Laws must keep at least one page.', 'BAD_STATE');
      const { rows } = await client.query('DELETE FROM bylaw_pages WHERE id = $1 RETURNING page_no, title', [req.params.id]);
      if (!rows[0]) throw new AppError(404, 'Page not found.', 'NOT_FOUND');
      await client.query('UPDATE bylaw_pages SET page_no = page_no - 1 WHERE page_no > $1', [rows[0].page_no]);
      await audit(client, req.user, 'bylaws.page_delete', 'bylaw_page', req.params.id, { pageNo: rows[0].page_no, title: rows[0].title });
    });
    sendData(res, { deleted: true });
  })
);

export default router;
