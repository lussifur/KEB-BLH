import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { pool, query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  AppError,
  asyncHandler,
  isEmail,
  isUuid,
  normalizeEmail,
  optionalText,
  requiredText,
  sendData,
  str,
} from '../utils/helpers.js';
import { audit, getSettings, setSettings, toPublicSettings } from '../utils/settings.js';
import { removeStored } from '../utils/upload.js';
import { loadMemberPurgeTarget, purgeMember } from '../utils/memberPurge.js';
import { extractStayQrToken, loadBooking } from '../utils/bookings.js';
import {
  BOOKING_EXPORT_SCOPES,
  exportBookingsWorkbook,
  loadBookingScopeSnapshot,
  purgeExportedBookings,
} from '../utils/bookingPurge.js';

const router = Router();
router.use(requireAuth, requireRole('master_admin'));

const BCRYPT_ROUNDS = 12;
const MEMBER_NO_RE = /^[A-Z0-9][A-Z0-9/-]{0,29}$/;
const memberNoFrom = (value) => {
  const memberNo = str(value).toUpperCase();
  if (!MEMBER_NO_RE.test(memberNo)) throw new AppError(400, 'Enter a valid Life Membership ID.', 'VALIDATION');
  return memberNo;
};
const toAdmin = (u) => ({
  id: u.id, fullName: u.full_name, email: u.email, phone: u.phone, role: u.role,
  accountStatus: u.account_status, createdAt: u.created_at,
});

const validatePassword = (pw) => {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 72) {
    throw new AppError(400, 'Password must be 8 to 72 characters.', 'VALIDATION');
  }
};

// ----------------------------------------------------------- admin accounts
router.get(
  '/admins',
  asyncHandler(async (_req, res) => {
    const { rows } = await query(
      `SELECT id, full_name, email, phone, role, account_status, created_at FROM users
        WHERE role IN ('admin','master_admin') AND deleted_at IS NULL ORDER BY role DESC, created_at`
    );
    sendData(res, rows.map(toAdmin));
  })
);

router.post(
  '/admins',
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const fullName = requiredText(b.fullName, 'Full name', 2, 100);
    const email = normalizeEmail(b.email);
    const phone = optionalText(b.phone, 'Phone', 20);
    if (!isEmail(email)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');
    validatePassword(b.password);
    const hash = await bcrypt.hash(b.password, BCRYPT_ROUNDS);
    try {
      const { rows } = await query(
        `INSERT INTO users (full_name, email, phone, password_hash, role, account_status)
         VALUES ($1,$2,$3,$4,'admin','active')
         RETURNING id, full_name, email, phone, role, account_status, created_at`,
        [fullName, email, phone, hash]
      );
      await audit(pool, req.user, 'admin.create', 'user', rows[0].id, { email });
      sendData(res, toAdmin(rows[0]), 201);
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'An account with this email already exists.', 'CONFLICT');
      throw err;
    }
  })
);

router.patch(
  '/admins/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new AppError(404, 'Admin not found.', 'NOT_FOUND');
    const action = str(req.body?.action);
    if (!['disable', 'enable', 'reset_password'].includes(action)) {
      throw new AppError(400, "action must be 'disable', 'enable' or 'reset_password'.", 'VALIDATION');
    }
    if (action === 'reset_password') validatePassword(req.body?.password);
    const newHash = action === 'reset_password' ? await bcrypt.hash(req.body.password, BCRYPT_ROUNDS) : null;

    const out = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT id, role, email FROM users WHERE id = $1 AND role IN ('admin','master_admin') AND deleted_at IS NULL FOR UPDATE",
        [req.params.id]
      );
      const target = rows[0];
      if (!target) throw new AppError(404, 'Admin not found.', 'NOT_FOUND');
      // Master admin accounts (including your own) cannot be disabled or reset here.
      if (target.role !== 'admin') throw new AppError(403, 'Master admin accounts cannot be changed here.', 'FORBIDDEN');

      if (action === 'reset_password') {
        await client.query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [target.id, newHash]);
      } else {
        await client.query('UPDATE users SET account_status = $2, updated_at = now() WHERE id = $1', [
          target.id, action === 'disable' ? 'disabled' : 'active',
        ]);
      }
      if (action !== 'enable') {
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [target.id]);
      }
      await audit(client, req.user, `admin.${action}`, 'user', target.id, { email: target.email });
      const { rows: u } = await client.query(
        'SELECT id, full_name, email, phone, role, account_status, created_at FROM users WHERE id = $1', [target.id]
      );
      return u[0];
    });
    sendData(res, toAdmin(out));
  })
);

// -------------------------------------------------- permanent member removal
router.get(
  '/members/purge-preview',
  asyncHandler(async (req, res) => {
    const memberNo = memberNoFrom(req.query.memberNo);
    const target = await loadMemberPurgeTarget(pool, memberNo);
    res.set('Cache-Control', 'no-store');
    sendData(res, target.preview);
  })
);

router.delete(
  '/members',
  asyncHandler(async (req, res) => {
    const memberNo = memberNoFrom(req.body?.memberNo);
    if (memberNoFrom(req.body?.confirmMemberNo) !== memberNo) {
      throw new AppError(400, 'Type the matching Life Membership ID to confirm permanent deletion.', 'VALIDATION');
    }
    const target = await withTransaction((client) => purgeMember(client, memberNo, req.user, req.body?.expected));
    for (const photoPath of target.photoPaths) await removeStored(photoPath);
    sendData(res, { deleted: true, counts: target.preview.counts });
  })
);

// ---------------------------- booking Excel export & export-gated purge
const bookingScopeFrom = (value) => {
  const scope = str(value || 'room').toLowerCase();
  if (!BOOKING_EXPORT_SCOPES.includes(scope)) throw new AppError(400, "scope must be 'room' or 'all'.", 'VALIDATION');
  return scope;
};

router.get(
  '/bookings/summary',
  asyncHandler(async (req, res) => {
    const scope = bookingScopeFrom(req.query.scope);
    const snapshot = await loadBookingScopeSnapshot(pool, scope, false);
    res.set('Cache-Control', 'no-store');
    sendData(res, snapshot.summary);
  })
);

router.get(
  '/bookings/export',
  asyncHandler(async (req, res) => {
    const scope = bookingScopeFrom(req.query.scope);
    const out = await exportBookingsWorkbook(req.user, scope);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${out.filename}"`,
      'Cache-Control': 'no-store',
      'X-Export-Token': out.exportToken,
      'X-Export-Checksum': out.checksum,
      'X-Export-Count': String(out.summary.bookingsCount),
      'X-Export-Scope': scope,
    });
    res.send(out.buffer);
  })
);

router.delete(
  '/bookings',
  asyncHandler(async (req, res) => {
    const scope = bookingScopeFrom(req.body?.scope);
    const expectedConfirm = scope === 'room' ? 'DELETE ALL ROOM BOOKINGS' : 'DELETE ALL BOOKINGS';
    if (str(req.body?.confirmText).toUpperCase() !== expectedConfirm) {
      throw new AppError(400, `Type "${expectedConfirm}" to confirm permanent deletion.`, 'VALIDATION');
    }
    const result = await withTransaction((client) =>
      purgeExportedBookings(client, req.user, { scope, exportToken: req.body?.exportToken })
    );
    for (const p of result.proofPaths || []) await removeStored(p);
    sendData(res, {
      deleted: true,
      scope: result.scope,
      deletedBookings: result.deletedBookings,
      deletedBookingPayments: result.deletedBookingPayments,
      deletedGatewayPayments: result.deletedGatewayPayments,
    });
  })
);

// ---------------------------- Master-Admin-only room check-in / check-out QR
router.post(
  '/bookings/qr-inspect',
  asyncHandler(async (req, res) => {
    const token = extractStayQrToken(req.body?.qrToken);
    if (!token || token.length > 200) throw new AppError(400, 'Invalid QR token.', 'VALIDATION');
    const { rows } = await query('SELECT id, booking_type, status, stay_qr_active, checked_in_at, checked_out_at FROM bookings WHERE stay_qr_token = $1', [token]);
    const row = rows[0];
    if (!row) throw new AppError(404, 'QR code not recognized.', 'QR_NOT_FOUND');
    const booking = await loadBooking(row.id);
    let qrStatus = 'ready_checkin';
    if (row.booking_type !== 'room' || row.status !== 'confirmed') qrStatus = 'not_confirmed';
    else if (row.checked_out_at || !row.stay_qr_active) qrStatus = 'deactivated';
    else if (row.checked_in_at) qrStatus = 'ready_checkout';
    res.set('Cache-Control', 'no-store');
    sendData(res, { qrStatus, booking });
  })
);

router.post(
  '/bookings/qr-scan',
  asyncHandler(async (req, res) => {
    const token = extractStayQrToken(req.body?.qrToken);
    if (!token || token.length > 200) throw new AppError(400, 'Invalid QR token.', 'VALIDATION');

    const outcome = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, reference, booking_type, status, stay_qr_active, checked_in_at, checked_out_at FROM bookings WHERE stay_qr_token = $1 FOR UPDATE',
        [token]
      );
      const b = rows[0];
      if (!b) throw new AppError(404, 'QR code not recognized.', 'QR_NOT_FOUND');
      if (b.booking_type !== 'room' || b.status !== 'confirmed') {
        throw new AppError(409, 'Only confirmed room bookings can use this check-in / check-out QR.', 'BAD_STATE');
      }
      if (!b.stay_qr_active || b.checked_out_at) {
        throw new AppError(409, 'This QR code has already completed check-out and is deactivated.', 'QR_DEACTIVATED');
      }

      if (!b.checked_in_at) {
        await client.query(
          'UPDATE bookings SET checked_in_at = now(), checked_in_by = $2 WHERE id = $1',
          [b.id, req.user.id]
        );
        await audit(client, req.user, 'booking.qr_checkin', 'booking', b.id, { reference: b.reference });
        return {
          id: b.id,
          phase: 'checked_in',
          message: `Checked in ${b.reference}. The same QR remains active for check-out.`,
        };
      }

      await client.query(
        'UPDATE bookings SET checked_out_at = now(), checked_out_by = $2, stay_qr_active = FALSE WHERE id = $1',
        [b.id, req.user.id]
      );
      await audit(client, req.user, 'booking.qr_checkout', 'booking', b.id, { reference: b.reference });
      return {
        id: b.id,
        phase: 'checked_out',
        message: `Checked out ${b.reference}. This QR code is now deactivated.`,
      };
    });

    const booking = await loadBooking(outcome.id);
    sendData(res, { phase: outcome.phase, message: outcome.message, booking });
  })
);

// ------------------------------------------- pricing, discount & booking rules
const RATE_GROUPS = ['ac_4bed', 'ac_2bed', 'nonac_2bed', 'nonac_1bed', 'convention_hall', 'dining_hall'];
router.patch(
  '/rates/:group',
  asyncHandler(async (req, res) => {
    const group = req.params.group;
    if (!RATE_GROUPS.includes(group)) throw new AppError(404, 'Rate group not found.', 'NOT_FOUND');
    const rate = Number(req.body?.publicRatePaise);
    if (!Number.isInteger(rate) || rate < 0 || rate > 100_000_000) {
      throw new AppError(400, 'Rate must be a whole number of paise.', 'VALIDATION');
    }
    const column = group.endsWith('_hall') ? 'kind' : 'room_type';
    const result = await withTransaction(async (client) => {
      const { rows: before } = await client.query(
        `SELECT DISTINCT public_rate_paise FROM facilities WHERE ${column} = $1`, [group]
      );
      if (!before.length) throw new AppError(404, 'No facilities found in this group.', 'NOT_FOUND');
      const { rowCount } = await client.query(
        `UPDATE facilities SET public_rate_paise = $2 WHERE ${column} = $1`, [group, rate]
      );
      await audit(client, req.user, 'facility.group_rate', 'facility', group, {
        previousRatesPaise: before.map((r) => r.public_rate_paise), publicRatePaise: rate, facilities: rowCount,
      });
      return { group, publicRatePaise: rate, facilities: rowCount };
    });
    sendData(res, result);
  })
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const changes = {};
    if (b.memberDiscountPercent !== undefined) {
      const n = Number(b.memberDiscountPercent);
      if (!Number.isInteger(n) || n < 0 || n > 100) throw new AppError(400, 'Discount must be a whole number from 0 to 100.', 'VALIDATION');
      changes.member_discount_percent = n;
    }
    for (const [field, key] of [['diningStandaloneAllowed', 'dining_standalone_allowed'], ['ratesConfirmed', 'rates_confirmed']]) {
      if (b[field] !== undefined) {
        if (typeof b[field] !== 'boolean') throw new AppError(400, `${field} must be true or false.`, 'VALIDATION');
        changes[key] = b[field];
      }
    }
    if (b.upiPayeeVpa !== undefined || b.upiPayeeName !== undefined) {
      const current = await getSettings();
      const vpa = b.upiPayeeVpa === undefined ? current.upi_payee_vpa : str(b.upiPayeeVpa);
      const name = b.upiPayeeName === undefined ? current.upi_payee_name : str(b.upiPayeeName);
      if ((vpa && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(vpa)) ||
          (name && (name.length < 2 || name.length > 100)) || Boolean(vpa) !== Boolean(name)) {
        throw new AppError(400, 'Enter a valid UPI ID and payee name together, or leave both empty.', 'VALIDATION');
      }
      changes.upi_payee_vpa = vpa;
      changes.upi_payee_name = name;
    }
    if (!Object.keys(changes).length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');

    await withTransaction(async (client) => {
      const before = await getSettings(client);
      await setSettings(client, Object.entries(changes), req.user.id);
      await audit(client, req.user, 'settings.update', 'setting', '', {
        changes: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { from: before[k], to: v }])),
      });
    });
    sendData(res, toPublicSettings(await getSettings()));
  })
);

router.patch(
  '/facilities/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new AppError(404, 'Facility not found.', 'NOT_FOUND');
    const b = req.body ?? {};
    const sets = [];
    const params = [req.params.id];
    const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };

    if (b.name !== undefined) add('name', requiredText(b.name, 'Name', 2, 100));
    if (b.publicRatePaise !== undefined) {
      const n = Number(b.publicRatePaise);
      if (!Number.isInteger(n) || n < 0 || n > 100_000_000) throw new AppError(400, 'Rate must be a whole number of paise.', 'VALIDATION');
      add('public_rate_paise', n);
    }
    if (b.isActive !== undefined) {
      if (typeof b.isActive !== 'boolean') throw new AppError(400, 'isActive must be true or false.', 'VALIDATION');
      add('is_active', b.isActive);
    }
    if (!sets.length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');

    const { rows } = await query(`UPDATE facilities SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    if (!rows[0]) throw new AppError(404, 'Facility not found.', 'NOT_FOUND');
    await audit(pool, req.user, 'facility.update', 'facility', rows[0].id, { name: rows[0].name, changed: Object.keys(b) });
    const f = rows[0];
    sendData(res, {
      id: f.id, code: f.code, name: f.name, kind: f.kind, roomType: f.room_type, isAc: f.is_ac,
      beds: f.beds, capacity: f.capacity, publicRatePaise: f.public_rate_paise, isActive: f.is_active,
    });
  })
);

// ---------------------------------------------------------------- audit log
router.get(
  '/audit-log',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(str(req.query.limit), 10) || 100, 1), 500);
    const { rows } = await query('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT $1', [limit]);
    sendData(res, rows.map((r) => ({
      id: r.id, actorName: r.actor_name, actorRole: r.actor_role, action: r.action,
      targetType: r.target_type, targetId: r.target_id, details: r.details, createdAt: r.created_at,
    })));
  })
);

export default router;
