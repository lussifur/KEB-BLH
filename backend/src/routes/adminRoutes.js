import { Router } from 'express';
import { pool, query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  ADMIN_ROLES,
  AppError,
  asyncHandler,
  escapeLike,
  isEmail,
  isUuid,
  optionalText,
  requiredDate,
  requiredText,
  sendData,
  str,
  toPublicUser,
  USER_COLUMNS,
} from '../utils/helpers.js';
import {
  OFFLINE_PAYMENT_METHODS,
  conflictError,
  findConflicts,
  loadBooking,
  loadBookings,
  lockFacilities,
  newStayQrToken,
  recordBookingPayment,
} from '../utils/bookings.js';
import { checkDues, duesMessage } from '../utils/dues.js';
import { audit, getSettings, setSetting, toPublicSettings } from '../utils/settings.js';
import { cachedPublic } from '../utils/publicCache.js';
import { removeStored, saveImage, sendStoredImage, uploadSingle } from '../utils/upload.js';
import { maskAadhaar, maskPan, parseAadhaar, parsePan, protect } from '../utils/identity.js';
import { nullable, parseMobile, parseOptionalDate, parsePhone } from '../utils/profile.js';
import { FEE_COLUMN_BY_CODE, completeMembership, loadFeeSchedule, nextMemberNo } from '../utils/membership.js';
import { syncApprovedMember } from '../utils/registerSync.js';

const router = Router();
router.use(requireAuth, requireRole(...ADMIN_ROLES));

/** Rupees (number or numeric string) -> integer paise, with sanity limits. */
export function toPaise(value, label) {
  const n = typeof value === 'number' ? value : Number(str(String(value ?? '')));
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) {
    throw new AppError(400, `${label} must be a valid amount in rupees.`, 'VALIDATION');
  }
  return Math.round(n * 100);
}

const MEMBER_NO_RE = /^[A-Z0-9][A-Z0-9/-]{0,29}$/;
const requireUuid = (id, label = 'Record') => {
  if (!isUuid(id)) throw new AppError(404, `${label} not found.`, 'NOT_FOUND');
  return id;
};

// ---------------------------------------------------------------- overview
router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const { rows } = await query(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE role='member' AND account_status='pending' AND deleted_at IS NULL) AS pending_members,
         (SELECT COUNT(*) FROM users WHERE role='member' AND account_status='review' AND deleted_at IS NULL) AS review_members,
         (SELECT COUNT(*) FROM membership_applications WHERE status='submitted') AS pending_applications,
         (SELECT COUNT(*) FROM membership_applications WHERE status='approved') AS awaiting_payment,
         (SELECT COUNT(*) FROM membership_applications WHERE status='paid') AS awaiting_verification,
         (SELECT COUNT(*) FROM bookings WHERE status='pending') AS pending_bookings,
         (SELECT COUNT(*) FROM bookings b
           WHERE b.status='confirmed'
             AND b.total_amount_paise > COALESCE((SELECT SUM(p.amount_paise) FROM booking_payments p WHERE p.booking_id = b.id), 0)) AS unpaid_bookings,
         (SELECT COUNT(*) FROM bookings WHERE status='confirmed' AND checked_out_at IS NULL AND ends_at > now()) AS upcoming_bookings,
         (SELECT COUNT(*) FROM contact_inquiries WHERE status='open') AS open_inquiries,
         (SELECT COUNT(*) FROM member_register WHERE is_active) AS register_size`
    );
    const r = rows[0];
    sendData(res, {
      pendingMembers: r.pending_members,
      reviewMembers: r.review_members,
      pendingApplications: r.pending_applications,
      awaitingPayment: r.awaiting_payment,
      awaitingVerification: r.awaiting_verification,
      pendingBookings: r.pending_bookings,
      unpaidBookings: r.unpaid_bookings,
      upcomingBookings: r.upcoming_bookings,
      openInquiries: r.open_inquiries,
      registerSize: r.register_size,
      settings: toPublicSettings(await getSettings()),
    });
  })
);

// ------------------------------------------ payment gateway ON/OFF (admin + master)
router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    sendData(res, {
      ...toPublicSettings(settings),
      upiPayeeVpa: settings.upi_payee_vpa,
      upiPayeeName: settings.upi_payee_name,
    });
  })
);

router.patch(
  '/settings/payment-gateway',
  asyncHandler(async (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') {
      throw new AppError(400, 'enabled must be true or false.', 'VALIDATION');
    }
    const enabled = req.body.enabled;
    await withTransaction(async (client) => {
      const before = (await getSettings(client)).payment_gateway_enabled;
      await setSetting(client, 'payment_gateway_enabled', enabled, req.user.id);
      await audit(client, req.user, 'payment_gateway.toggle', 'setting', 'payment_gateway_enabled', { from: before, to: enabled });
    });
    sendData(res, {
      ...toPublicSettings(await getSettings()),
      message: enabled ? 'Online payment gateway is now ON.' : 'Online payment gateway is now OFF.',
    });
  })
);

// ------------------------------------------------------------------ members
const MEMBER_STATUSES = ['pending', 'review', 'active', 'rejected', 'disabled'];

const toMemberRow = (r) => ({
  id: r.id,
  memberNo: r.member_no,
  fullName: r.full_name,
  email: r.email,
  phone: r.phone,
  designation: r.designation,
  workplace: r.workplace,
  accountStatus: r.account_status,
  statusReason: r.status_reason,
  hasPhoto: r.has_photo,
  createdAt: r.created_at,
  register: r.register_name === null && r.dues_status === null
    ? { found: false }
    : { found: true, name: r.register_name, duesStatus: r.dues_status },
});

const MEMBER_SELECT = `
  SELECT u.id, u.member_no, u.full_name, u.email, u.phone, u.designation, u.workplace, u.account_status,
         u.status_reason, u.created_at, (u.photo_path IS NOT NULL) AS has_photo,
         r.full_name AS register_name, r.dues_status
    FROM users u
    LEFT JOIN member_register r ON UPPER(r.member_no) = UPPER(u.member_no) AND r.is_active`;

router.get(
  '/members',
  asyncHandler(async (req, res) => {
    const status = str(req.query.status);
    const q = str(req.query.q);
    if (status && !MEMBER_STATUSES.includes(status)) {
      throw new AppError(400, `status must be one of: ${MEMBER_STATUSES.join(', ')}.`, 'VALIDATION');
    }
    const params = [];
    // Applicants (no L.M. number yet, or fee still to pay) are handled on the Applications page, not here.
    const where = ["u.role = 'member'", 'u.deleted_at IS NULL', 'u.member_no IS NOT NULL', "u.account_status NOT IN ('applicant', 'payment_due')"];
    if (status) {
      params.push(status);
      where.push(`u.account_status = $${params.length}`);
    }
    if (q) {
      params.push(`%${escapeLike(q.slice(0, 100))}%`);
      const p = `$${params.length}`;
      where.push(`(u.full_name ILIKE ${p} OR u.email ILIKE ${p} OR u.member_no ILIKE ${p})`);
    }
    const { rows } = await query(
      `${MEMBER_SELECT} WHERE ${where.join(' AND ')}
        ORDER BY CASE u.account_status WHEN 'review' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, u.created_at DESC
        LIMIT 300`,
      params
    );
    sendData(res, rows.map(toMemberRow));
  })
);

router.get(
  '/members/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Member');
    const { rows } = await query(
      `SELECT ${USER_COLUMNS.split(',').map((c) => `u.${c.trim()}`).join(', ')},
              r.full_name AS register_name, r.designation AS register_designation, r.workplace AS register_workplace,
              r.dues_status, r.dues_amount_paise, r.dues_note
         FROM users u
         LEFT JOIN member_register r ON UPPER(r.member_no) = UPPER(u.member_no) AND r.is_active
        WHERE u.id = $1 AND u.role = 'member' AND u.deleted_at IS NULL`,
      [req.params.id]
    );
    const r = rows[0];
    if (!r) throw new AppError(404, 'Member not found.', 'NOT_FOUND');
    sendData(res, {
      user: toPublicUser(r),
      register: r.register_name === null && r.dues_status === null
        ? { found: false }
        : {
            found: true,
            name: r.register_name,
            designation: r.register_designation,
            workplace: r.register_workplace,
            duesStatus: r.dues_status,
            duesAmountPaise: r.dues_amount_paise,
            duesNote: r.dues_note,
          },
    });
  })
);

router.get(
  '/members/:id/photo',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Member');
    const { rows } = await query("SELECT photo_path FROM users WHERE id = $1 AND role = 'member'", [req.params.id]);
    await sendStoredImage(res, rows[0]?.photo_path);
  })
);

const MEMBER_ACTIONS = {
  approve: { to: 'active', from: ['pending', 'review', 'rejected'] },
  reject: { to: 'rejected', from: ['pending', 'review', 'active'], needsReason: true },
  review: { to: 'review', from: ['pending', 'active', 'rejected'], needsReason: true },
  disable: { to: 'disabled', from: ['pending', 'review', 'active', 'rejected'], needsReason: true },
  enable: { to: 'active', from: ['disabled'] },
};

router.patch(
  '/members/:id/status',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Member');
    const action = str(req.body?.action);
    const rule = MEMBER_ACTIONS[action];
    if (!rule) throw new AppError(400, `action must be one of: ${Object.keys(MEMBER_ACTIONS).join(', ')}.`, 'VALIDATION');
    const reason = rule.needsReason
      ? requiredText(req.body?.reason, 'Reason', 3, 300)
      : optionalText(req.body?.reason, 'Note', 300);

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, account_status, member_no, full_name, designation, workplace, date_of_birth,
                residential_address, phone, email, official_phone, official_email, photo_path
           FROM users WHERE id = $1 AND role = 'member' AND member_no IS NOT NULL AND deleted_at IS NULL FOR UPDATE`,
        [req.params.id]
      );
      const m = rows[0];
      if (!m) throw new AppError(404, 'Member not found.', 'NOT_FOUND');
      if (!rule.from.includes(m.account_status)) {
        throw new AppError(409, `Cannot ${action} an account that is currently "${m.account_status}".`, 'BAD_STATE');
      }
      await client.query(
        `UPDATE users SET account_status = $2, status_reason = $3, verified_by = $4, verified_at = now(), updated_at = now()
          WHERE id = $1`,
        [m.id, rule.to, rule.to === 'active' ? '' : reason, req.user.id]
      );
      if (action === 'approve') {
        await syncApprovedMember(client, m, req.user.id);
      }
      if (rule.to === 'disabled') {
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [m.id]);
      }
      await audit(client, req.user, `member.${action}`, 'user', m.id, { memberNo: m.member_no, from: m.account_status, to: rule.to, reason });
      const { rows: out } = await client.query(`${MEMBER_SELECT} WHERE u.id = $1`, [m.id]);
      return out[0];
    });
    sendData(res, toMemberRow(updated));
  })
);

// ----------------------------------------------- member register & dues ledger
const DUES_STATUSES = ['clear', 'overdue', 'unknown'];

const toRegister = (r) => ({
  id: r.id,
  memberNo: r.member_no,
  fullName: r.full_name,
  designation: r.designation,
  workplace: r.workplace,
  companyId: r.company_id ?? null,
  serviceStatus: r.service_status,
  voterSlNo: r.voter_sl_no ?? null,
  academicQualification: r.academic_qualification ?? '',
  dateOfBirth: r.date_of_birth ?? '',
  serviceJoiningDate: r.service_joining_date ?? '',
  aaoReportingDate: r.aao_reporting_date ?? '',
  officeAddress: r.office_address ?? '',
  officePhone: r.office_phone ?? '',
  officeMobile: r.office_mobile ?? '',
  officeEmail: r.office_email ?? '',
  residentialAddress: r.residential_address ?? '',
  residentialPhone: r.residential_phone ?? '',
  mobile: r.mobile ?? '',
  email: r.email ?? '',
  hasPhoto: Boolean(r.photo_path),
  // Aadhaar / PAN are never returned in full: only a masked form, or '' when not recorded yet.
  aadhaarMasked: maskAadhaar(r.aadhaar_last4),
  panMasked: maskPan(r.pan_last4),
  missingFields: r.missing_fields ?? [],
  duesStatus: r.dues_status,
  duesAmountPaise: r.dues_amount_paise,
  duesNote: r.dues_note,
  duesUpdatedAt: r.dues_updated_at,
  isActive: r.is_active,
});

const REGISTER_SELECT = `
  SELECT r.*, i.aadhaar_last4, i.pan_last4, g.missing_fields
    FROM member_register r
    LEFT JOIN member_identity i ON i.member_no = r.member_no
    LEFT JOIN member_profile_gaps g ON g.id = r.id`;

async function loadRegisterRow(client, id) {
  const { rows } = await client.query(`${REGISTER_SELECT} WHERE r.id = $1`, [id]);
  return rows[0];
}

router.get(
  '/companies',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('admin:companies', async () => {
      const { rows } = await query('SELECT id, code, name FROM companies WHERE is_active ORDER BY sort_order, name');
      return rows;
    });
    sendData(res, data);
  })
);

router.get(
  '/register',
  asyncHandler(async (req, res) => {
    const q = str(req.query.q);
    const status = str(req.query.duesStatus);
    const incomplete = req.query.incomplete === '1';
    const pageSize = 50;
    const page = Math.max(1, Number.parseInt(str(req.query.page), 10) || 1);
    const params = [];
    const where = [];
    if (status) {
      if (!DUES_STATUSES.includes(status)) throw new AppError(400, 'Invalid duesStatus.', 'VALIDATION');
      params.push(status);
      where.push(`r.dues_status = $${params.length}`);
    }
    if (q) {
      params.push(`%${escapeLike(q.slice(0, 100))}%`);
      where.push(`(r.full_name ILIKE $${params.length} OR r.member_no ILIKE $${params.length})`);
    }
    if (incomplete) where.push('g.missing_count > 0');
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const listParams = [...params, pageSize, (page - 1) * pageSize];
    // The three reads are independent, so run them together (each is a round trip to the database).
    const [{ rows: items }, { rows: counted }, { rows: sum }] = await Promise.all([
      query(
        `${REGISTER_SELECT} ${whereSql}
          ORDER BY (CASE WHEN r.member_no ~ '^[0-9]{1,15}$' THEN r.member_no::bigint END) NULLS LAST, r.member_no
          LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      ),
      query(
        `SELECT COUNT(*)::int AS total FROM member_register r LEFT JOIN member_profile_gaps g ON g.id = r.id ${whereSql}`,
        params
      ),
      query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE g.missing_count = 0)::int AS complete,
                COUNT(*) FILTER (WHERE r.dues_status = 'clear')::int AS clear,
                COUNT(*) FILTER (WHERE r.dues_status = 'overdue')::int AS overdue,
                COUNT(*) FILTER (WHERE r.dues_status = 'unknown')::int AS unknown
           FROM member_register r LEFT JOIN member_profile_gaps g ON g.id = r.id WHERE r.is_active`
      ),
    ]);
    sendData(res, { items: items.map(toRegister), total: counted[0].total, page, pageSize, summary: sum[0] });
  })
);

const SERVICE_STATUSES = ['working', 'retired'];

function parseRegisterFields(b, { partial = false } = {}) {
  const out = {};
  if (!partial || b.memberNo !== undefined) {
    out.memberNo = str(b.memberNo).toUpperCase();
    if (!MEMBER_NO_RE.test(out.memberNo)) throw new AppError(400, 'Enter a valid Life Membership ID.', 'VALIDATION');
  }
  if (!partial || b.fullName !== undefined) out.fullName = requiredText(b.fullName, 'Full name', 2, 100);
  if (!partial || b.designation !== undefined) out.designation = optionalText(b.designation, 'Designation', 100);
  if (!partial || b.workplace !== undefined) out.workplace = optionalText(b.workplace, 'Place of work', 150);
  if (!partial || b.duesStatus !== undefined) {
    out.duesStatus = str(b.duesStatus) || 'unknown';
    if (!DUES_STATUSES.includes(out.duesStatus)) throw new AppError(400, 'Dues status must be clear, overdue or unknown.', 'VALIDATION');
  }
  if (!partial || b.duesAmount !== undefined) out.duesAmountPaise = b.duesAmount === undefined || b.duesAmount === '' ? 0 : toPaise(b.duesAmount, 'Dues amount');
  if (!partial || b.duesNote !== undefined) out.duesNote = optionalText(b.duesNote, 'Note', 300);
  if (b.isActive !== undefined) out.isActive = Boolean(b.isActive);

  // ---- profile (all optional; a blank value stores NULL) ----
  if (b.serviceStatus !== undefined) {
    out.serviceStatus = str(b.serviceStatus);
    if (!SERVICE_STATUSES.includes(out.serviceStatus)) throw new AppError(400, 'Service status must be working or retired.', 'VALIDATION');
  }
  if (b.companyId !== undefined) {
    const raw = str(String(b.companyId ?? ''));
    out.companyId = raw === '' ? null : Number(raw);
    if (out.companyId !== null && (!Number.isInteger(out.companyId) || out.companyId < 1 || out.companyId > 32767)) {
      throw new AppError(400, 'Choose a company from the list.', 'VALIDATION');
    }
  }
  if (b.academicQualification !== undefined) out.academicQualification = nullable(optionalText(b.academicQualification, 'Academic qualification', 150));
  if (b.dateOfBirth !== undefined) out.dateOfBirth = parseOptionalDate(b.dateOfBirth, 'Date of birth');
  if (b.serviceJoiningDate !== undefined) out.serviceJoiningDate = parseOptionalDate(b.serviceJoiningDate, 'Date of entry into service');
  if (b.aaoReportingDate !== undefined) out.aaoReportingDate = parseOptionalDate(b.aaoReportingDate, 'Date of report as Assistant Accounts Officer');
  if (b.officeAddress !== undefined) out.officeAddress = nullable(optionalText(b.officeAddress, 'Office address', 400));
  if (b.officePhone !== undefined) out.officePhone = parsePhone(b.officePhone, 'Office phone');
  if (b.officeMobile !== undefined) out.officeMobile = parseMobile(b.officeMobile, 'Office mobile');
  if (b.officeEmail !== undefined) {
    const e = str(b.officeEmail).toLowerCase();
    if (e !== '' && !isEmail(e)) throw new AppError(400, 'Enter a valid office email address.', 'VALIDATION');
    out.officeEmail = nullable(e);
  }
  if (b.residentialAddress !== undefined) out.residentialAddress = nullable(optionalText(b.residentialAddress, 'Residential address', 400));
  if (b.residentialPhone !== undefined) out.residentialPhone = parsePhone(b.residentialPhone, 'Residential phone');
  if (b.mobile !== undefined) out.mobile = parseMobile(b.mobile, 'Mobile number');
  if (b.email !== undefined) {
    const e = str(b.email).toLowerCase();
    if (e !== '' && !isEmail(e)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');
    out.email = nullable(e);
  }
  // Aadhaar / PAN: blank means "leave as it is". Only a real number changes the stored value.
  if (str(String(b.aadhaar ?? '')) !== '') out.aadhaar = parseAadhaar(b.aadhaar);
  if (str(String(b.pan ?? '')) !== '') out.pan = parsePan(b.pan);
  return out;
}

const PROFILE_COLUMNS = {
  memberNo: 'member_no', fullName: 'full_name', designation: 'designation', workplace: 'workplace',
  duesStatus: 'dues_status', duesAmountPaise: 'dues_amount_paise', duesNote: 'dues_note', isActive: 'is_active',
  serviceStatus: 'service_status', companyId: 'company_id', academicQualification: 'academic_qualification',
  dateOfBirth: 'date_of_birth', serviceJoiningDate: 'service_joining_date', aaoReportingDate: 'aao_reporting_date',
  officeAddress: 'office_address', officePhone: 'office_phone', officeMobile: 'office_mobile',
  officeEmail: 'office_email',
  residentialAddress: 'residential_address', residentialPhone: 'residential_phone', mobile: 'mobile', email: 'email',
};
const PROFILE_KEYS = Object.keys(PROFILE_COLUMNS).filter((k) => !k.startsWith('dues') && !['memberNo', 'isActive'].includes(k));

/** Turn a database constraint failure into a message an office clerk can act on. */
function registerDbError(err) {
  const c = err.constraint || '';
  if (err.code === '23505') {
    if (c.includes('aadhaar')) return new AppError(409, 'This Aadhaar number is already recorded for another member.', 'CONFLICT');
    if (c.includes('pan')) return new AppError(409, 'This PAN is already recorded for another member.', 'CONFLICT');
    return new AppError(409, 'That Life Membership ID is already in the register.', 'CONFLICT');
  }
  if (err.code === '23514') {
    if (c.includes('dob')) return new AppError(400, 'Date of birth must be between 1920 and 2010.', 'VALIDATION');
    if (c.includes('join_after_birth')) return new AppError(400, 'Date of entry into service must be after the date of birth.', 'VALIDATION');
    if (c.includes('aao_after_join')) return new AppError(400, 'The AAO reporting date cannot be before the date of entry into service.', 'VALIDATION');
    if (c.includes('service_dates')) return new AppError(400, 'Date of entry into service is outside the allowed range.', 'VALIDATION');
    return new AppError(400, 'One of the values is not allowed. Please check the details.', 'VALIDATION');
  }
  if (err.code === '23503') return new AppError(400, 'Choose a company from the list.', 'VALIDATION');
  return err;
}

/** Aadhaar / PAN upsert for one member (member_no must already be in the register). */
async function saveIdentity(client, memberNo, f, userId) {
  const cols = [];
  if (f.aadhaar) cols.push(['aadhaar', protect('aadhaar', f.aadhaar)]);
  if (f.pan) cols.push(['pan', protect('pan', f.pan)]);
  if (!cols.length) return;
  const names = ['member_no', 'updated_by'];
  const values = [memberNo, userId];
  const sets = ['updated_by = EXCLUDED.updated_by'];
  for (const [kind, p] of cols) {
    for (const [suffix, val] of [['enc', p.enc], ['last4', p.last4], ['hash', p.hash]]) {
      names.push(`${kind}_${suffix}`);
      values.push(val);
      sets.push(`${kind}_${suffix} = EXCLUDED.${kind}_${suffix}`);
    }
  }
  const ph = values.map((_, i) => `$${i + 1}`).join(', ');
  await client.query(
    `INSERT INTO member_identity (${names.join(', ')}) VALUES (${ph})
     ON CONFLICT (member_no) DO UPDATE SET ${sets.join(', ')}`,
    values
  );
}

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const f = parseRegisterFields(req.body ?? {});
    try {
      const row = await withTransaction(async (client) => {
        const names = [];
        const values = [];
        const add = (col, val) => { names.push(col); values.push(val); };
        for (const [k, col] of Object.entries(PROFILE_COLUMNS)) if (f[k] !== undefined && k !== 'isActive') add(col, f[k]);
        add('dues_updated_at', new Date());
        if (PROFILE_KEYS.some((k) => f[k] !== undefined) || f.aadhaar || f.pan) {
          add('profile_updated_by', req.user.id);
          add('profile_updated_at', new Date());
        }
        const ph = values.map((_, i) => `$${i + 1}`).join(', ');
        const { rows } = await client.query(`INSERT INTO member_register (${names.join(', ')}) VALUES (${ph}) RETURNING id, member_no`, values);
        await saveIdentity(client, rows[0].member_no, f, req.user.id);
        await audit(client, req.user, 'register.create', 'member_register', rows[0].id, { memberNo: f.memberNo });
        return loadRegisterRow(client, rows[0].id);
      });
      sendData(res, toRegister(row), 201);
    } catch (err) {
      throw registerDbError(err);
    }
  })
);

router.patch(
  '/register/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Register entry');
    const f = parseRegisterFields(req.body ?? {}, { partial: true });
    const sets = [];
    const params = [req.params.id];
    for (const [k, col] of Object.entries(PROFILE_COLUMNS)) {
      if (f[k] !== undefined) {
        params.push(f[k]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    const touchesIdentity = Boolean(f.aadhaar || f.pan);
    if (!sets.length && !touchesIdentity) throw new AppError(400, 'Nothing to update.', 'VALIDATION');
    if (f.duesStatus !== undefined || f.duesAmountPaise !== undefined || f.duesNote !== undefined) sets.push('dues_updated_at = now()');
    if (PROFILE_KEYS.some((k) => f[k] !== undefined) || touchesIdentity) {
      params.push(req.user.id);
      sets.push(`profile_updated_by = $${params.length}`, 'profile_updated_at = now()');
    }
    sets.push('updated_at = now()');
    try {
      const row = await withTransaction(async (client) => {
        const { rows } = await client.query(`UPDATE member_register SET ${sets.join(', ')} WHERE id = $1 RETURNING id, member_no`, params);
        if (!rows[0]) throw new AppError(404, 'Register entry not found.', 'NOT_FOUND');
        await saveIdentity(client, rows[0].member_no, f, req.user.id);
        // The audit trail records WHICH fields changed, never the Aadhaar/PAN values themselves.
        const changed = Object.keys(f).filter((k) => k !== 'aadhaar' && k !== 'pan');
        if (f.aadhaar) changed.push('aadhaar');
        if (f.pan) changed.push('pan');
        await audit(client, req.user, 'register.update', 'member_register', rows[0].id, { memberNo: rows[0].member_no, changed });
        return loadRegisterRow(client, rows[0].id);
      });
      sendData(res, toRegister(row));
    } catch (err) {
      throw registerDbError(err);
    }
  })
);

// Member photo (private file; shown only to admins through this authenticated route).
router.get(
  '/register/:id/photo',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Register entry');
    const { rows } = await query('SELECT photo_path FROM member_register WHERE id = $1', [req.params.id]);
    await sendStoredImage(res, rows[0]?.photo_path);
  })
);

router.post(
  '/register/:id/photo',
  uploadSingle('photo'),
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Register entry');
    if (!req.file) throw new AppError(400, 'Choose a photo to upload.', 'VALIDATION');
    const { rows: cur } = await query('SELECT photo_path FROM member_register WHERE id = $1', [req.params.id]);
    if (!cur[0]) throw new AppError(404, 'Register entry not found.', 'NOT_FOUND');
    const saved = await saveImage(req.file, 'private');
    try {
      await query(
        'UPDATE member_register SET photo_path = $2, profile_updated_by = $3, profile_updated_at = now() WHERE id = $1',
        [req.params.id, saved.rel, req.user.id]
      );
    } catch (err) {
      await removeStored(saved.rel);
      throw err;
    }
    if (cur[0].photo_path) {
      const { rows: references } = await query(
        `SELECT EXISTS (
           SELECT 1 FROM users WHERE photo_path = $1
           UNION ALL SELECT 1 FROM membership_applications WHERE photo_path = $1
           UNION ALL SELECT 1 FROM member_register WHERE photo_path = $1
         ) AS in_use`,
        [cur[0].photo_path]
      );
      if (!references[0].in_use) await removeStored(cur[0].photo_path);
    }
    await audit(pool, req.user, 'register.photo', 'member_register', req.params.id, {});
    sendData(res, toRegister(await loadRegisterRow(pool, req.params.id)));
  })
);

/** Minimal CSV parser (quoted fields, escaped quotes, CRLF). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

// Bulk import / update of the member register + dues ledger from CSV text.
router.post(
  '/register/import',
  asyncHandler(async (req, res) => {
    const text = typeof req.body?.csv === 'string' ? req.body.csv : '';
    if (!text.trim()) throw new AppError(400, 'Paste the CSV content to import.', 'VALIDATION');
    const table = parseCsv(text);
    const header = table[0].map((h) => h.trim().toLowerCase());
    const need = ['member_no', 'full_name'];
    if (!need.every((h) => header.includes(h))) {
      throw new AppError(400, 'CSV must have a header row with at least: member_no, full_name (optional: designation, workplace, dues_status, dues_amount, dues_note).', 'VALIDATION');
    }
    const body = table.slice(1);
    if (body.length === 0) throw new AppError(400, 'The CSV has no data rows.', 'VALIDATION');
    if (body.length > 2000) throw new AppError(400, 'Import at most 2000 rows at a time.', 'VALIDATION');

    const errors = [];
    const parsed = [];
    const seen = new Set();
    body.forEach((cells, idx) => {
      const get = (h) => (cells[header.indexOf(h)] ?? '').trim();
      try {
        const f = parseRegisterFields({
          memberNo: get('member_no'), fullName: get('full_name'), designation: get('designation'),
          workplace: get('workplace'), duesStatus: get('dues_status'), duesAmount: get('dues_amount'),
          duesNote: get('dues_note'),
        });
        if (seen.has(f.memberNo)) throw new AppError(400, `Duplicate Life Membership ID ${f.memberNo} in the file.`, 'VALIDATION');
        seen.add(f.memberNo);
        parsed.push(f);
      } catch (err) {
        errors.push({ line: idx + 2, message: err.message });
      }
    });
    if (errors.length) {
      return res.status(400).json({ error: { message: `${errors.length} row(s) have problems. Nothing was imported.`, code: 'IMPORT_ERRORS', errors: errors.slice(0, 50) } });
    }

    const counts = await withTransaction(async (client) => {
      const payload = parsed.map((f) => ({
        member_no: f.memberNo,
        full_name: f.fullName,
        designation: f.designation,
        workplace: f.workplace,
        dues_status: f.duesStatus,
        dues_amount_paise: f.duesAmountPaise,
        dues_note: f.duesNote,
      }));
      const { rows } = await client.query(
        `INSERT INTO member_register (member_no, full_name, designation, workplace, dues_status, dues_amount_paise, dues_note, dues_updated_at)
         SELECT member_no, full_name, designation, workplace, dues_status, dues_amount_paise, dues_note, now()
           FROM json_to_recordset($1::json) AS x(
             member_no text, full_name text, designation text, workplace text,
             dues_status text, dues_amount_paise bigint, dues_note text
           )
         ON CONFLICT (member_no) DO UPDATE SET
           full_name = EXCLUDED.full_name, designation = EXCLUDED.designation, workplace = EXCLUDED.workplace,
           dues_status = EXCLUDED.dues_status, dues_amount_paise = EXCLUDED.dues_amount_paise,
           dues_note = EXCLUDED.dues_note, dues_updated_at = now(), updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        [JSON.stringify(payload)]
      );
      const created = rows.filter((r) => r.inserted).length;
      const updated = rows.length - created;
      await audit(client, req.user, 'register.import', 'member_register', '', { created, updated });
      return { created, updated };
    });
    sendData(res, { ...counts, message: `Import complete: ${counts.created} added, ${counts.updated} updated.` });
  })
);

// ------------------------------------------------- membership applications
// Journey: submitted -> (office approves: L.M. number generated + fee fixed) approved -> (applicant pays online) paid
//          -> (admin verifies the payment) completed.   An office-recorded payment goes approved -> completed directly.
const APPLICATION_STATUSES = ['submitted', 'approved', 'paid', 'completed', 'rejected'];

const APPLICATION_SELECT = `
  SELECT a.*, p.method AS pay_method, p.paid_at AS pay_paid_at, p.reference_no AS pay_reference_no,
         op.receipt_no AS online_receipt_no, op.paid_at AS online_paid_at, op.payment_method AS online_method
    FROM membership_applications a
    LEFT JOIN membership_fee_payments p ON p.application_id = a.id
    LEFT JOIN LATERAL (
      SELECT receipt_no, paid_at, payment_method FROM payments
       WHERE reference_type = 'membership' AND reference_id = a.id AND status = 'captured'
       ORDER BY paid_at DESC LIMIT 1
    ) op ON TRUE`;

const toApplication = (a) => ({
  id: a.id,
  reference: a.reference,
  userId: a.user_id,
  fullName: a.full_name,
  designation: a.designation,
  workplace: a.workplace,
  qualification: a.qualification,
  dateOfBirth: a.date_of_birth,
  serviceJoiningDate: a.service_joining_date,
  aaoReportingDate: a.aao_reporting_date,
  email: a.email,
  officeAddress: a.office_address,
  officePhone: a.office_phone,
  officeMobile: a.office_mobile ?? '',
  residentialAddress: a.residential_address,
  residentialPhone: a.residential_phone,
  mobile: a.mobile,
  aadhaarMasked: maskAadhaar(a.aadhaar_last4),
  panMasked: maskPan(a.pan_last4),
  hasPhoto: Boolean(a.photo_path),
  declaration: { place: a.declaration_place, date: a.declaration_date, signatureName: a.signature_name },
  status: a.status,
  office: {
    feeLines: a.fee_snapshot ?? [],
    totalFeePaise: a.total_fee_paise,
    receiptNo: a.receipt_no,
    receiptDate: a.receipt_date,
    approvalDate: a.approval_date,
    assignedMemberNo: a.assigned_member_no,
    decisionNote: a.decision_note,
    decidedAt: a.decided_at,
    paidAt: a.pay_paid_at ?? null,
    paymentMethod: a.pay_method ?? null,
    paymentReference: a.pay_reference_no ?? '',
    onlinePayment: a.online_receipt_no ? { receiptNo: a.online_receipt_no, paidAt: a.online_paid_at, method: a.online_method } : null,
  },
  createdAt: a.created_at,
});

async function loadApplication(client, id) {
  const { rows } = await client.query(`${APPLICATION_SELECT} WHERE a.id = $1`, [id]);
  return rows[0];
}

router.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const status = str(req.query.status);
    if (status && !APPLICATION_STATUSES.includes(status)) throw new AppError(400, 'Invalid status.', 'VALIDATION');
    const { rows } = await query(
      `${APPLICATION_SELECT} ${status ? 'WHERE a.status = $1' : ''} ORDER BY a.created_at DESC LIMIT 300`,
      status ? [status] : []
    );
    sendData(res, rows.map(toApplication));
  })
);

router.get(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Application');
    const row = await loadApplication(pool, req.params.id);
    if (!row) throw new AppError(404, 'Application not found.', 'NOT_FOUND');
    sendData(res, toApplication(row));
  })
);

router.get(
  '/applications/:id/photo',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Application');
    const { rows } = await query('SELECT photo_path FROM membership_applications WHERE id = $1', [req.params.id]);
    await sendStoredImage(res, rows[0]?.photo_path);
  })
);

/**
 * Approve or reject.
 *  approve: generates the Life Membership ID automatically and fixes the fee (defaults come from the fee schedule; the
 *           office may change an amount for this applicant). The applicant's account becomes `payment_due`;
 *           they join the register only when the fee is paid.
 *  reject:  the applicant goes back to being a normal user and sees the reason; they may apply again.
 */
router.patch(
  '/applications/:id/decision',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Application');
    const b = req.body ?? {};
    const action = str(b.action);
    if (!['approve', 'reject'].includes(action)) throw new AppError(400, "action must be 'approve' or 'reject'.", 'VALIDATION');

    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM membership_applications WHERE id = $1 FOR UPDATE', [req.params.id]);
      const app = rows[0];
      if (!app) throw new AppError(404, 'Application not found.', 'NOT_FOUND');
      if (app.status !== 'submitted') throw new AppError(409, `This application is already ${app.status}.`, 'BAD_STATE');
      if (!app.user_id) throw new AppError(409, 'This application has no applicant account, so it cannot be processed.', 'BAD_STATE');

      if (action === 'reject') {
        const note = requiredText(b.note, 'Reason for rejection', 3, 300);
        await client.query(
          `UPDATE membership_applications SET status = 'rejected', decision_note = $2, decided_by = $3, decided_at = now() WHERE id = $1`,
          [app.id, note, req.user.id]
        );
        await client.query(
          `UPDATE users SET account_status = 'applicant', member_no = NULL, status_reason = $2, verified_by = $3, verified_at = now(), updated_at = now() WHERE id = $1`,
          [app.user_id, note, req.user.id]
        );
        await audit(client, req.user, 'application.reject', 'membership_application', app.id, { reference: app.reference, note });
        return loadApplication(client, app.id);
      }

      // ---- approve ----
      const note = optionalText(b.note, 'Note', 300);

      const schedule = await loadFeeSchedule(client);
      if (!schedule.length) throw new AppError(409, 'No membership fees are set up yet. Add them under Fees first.', 'NO_FEES');
      const given = b.fees && typeof b.fees === 'object' && !Array.isArray(b.fees) ? b.fees : {};
      for (const code of Object.keys(given)) {
        if (!schedule.some((f) => f.code === code)) throw new AppError(400, `Unknown fee "${code}".`, 'VALIDATION');
      }
      const lines = [];
      const columns = {};
      let total = 0;
      for (const f of schedule) {
        const paise = given[f.code] === undefined || given[f.code] === '' ? (f.isMandatory ? f.amountPaise : 0) : toPaise(given[f.code], f.label);
        if (FEE_COLUMN_BY_CODE[f.code]) columns[FEE_COLUMN_BY_CODE[f.code]] = paise;
        if (paise > 0) lines.push({ code: f.code, label: f.label, amountPaise: paise });
        total += paise;
      }
      if (total <= 0) throw new AppError(400, 'The total fee must be more than ₹0.', 'VALIDATION');

      const idClash = await client.query('SELECT 1 FROM member_identity WHERE aadhaar_hash = $1 OR pan_hash = $2', [app.aadhaar_hash, app.pan_hash]);
      if (idClash.rows[0]) throw new AppError(409, 'This Aadhaar or PAN is already recorded for an existing member.', 'CONFLICT');

      const memberNo = await nextMemberNo(client); // generated by the system, never typed
      await client.query(
        `UPDATE membership_applications SET
            status = 'approved', fee_snapshot = $2::jsonb, total_fee_paise = $3,
            admission_fee_paise = $4, life_membership_fee_paise = $5, benevolent_fund_paise = $6,
            annual_subscription_paise = $7, building_fund_paise = $8, welfare_fund_paise = $9,
            approval_date = CURRENT_DATE, assigned_member_no = $10, decision_note = $11, decided_by = $12, decided_at = now()
          WHERE id = $1`,
        [app.id, JSON.stringify(lines), total,
         columns.admission_fee_paise ?? 0, columns.life_membership_fee_paise ?? 0, columns.benevolent_fund_paise ?? 0,
         columns.annual_subscription_paise ?? 0, columns.building_fund_paise ?? 0, columns.welfare_fund_paise ?? 0,
         memberNo, note, req.user.id]
      );
      await client.query(
        `UPDATE users SET member_no = $2, account_status = 'payment_due', status_reason = '', verified_by = $3, verified_at = now(), updated_at = now()
          WHERE id = $1`,
        [app.user_id, memberNo, req.user.id]
      );
      await audit(client, req.user, 'application.approve', 'membership_application', app.id, { reference: app.reference, memberNo, totalFeePaise: total });
      return loadApplication(client, app.id);
    });
    sendData(res, toApplication(updated));
  })
);

// An online payment was received: an admin (or the master admin) checks it and makes the applicant a member.
router.post(
  '/applications/:id/verify-payment',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Application');
    const out = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT id, status FROM membership_applications WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw new AppError(404, 'Application not found.', 'NOT_FOUND');
      if (rows[0].status !== 'paid') throw new AppError(409, 'There is no online payment waiting to be verified on this application.', 'BAD_STATE');
      const { rows: pays } = await client.query(
        `SELECT id, receipt_no, gateway_payment_id, payment_method FROM payments
          WHERE reference_type = 'membership' AND reference_id = $1 AND status = 'captured' ORDER BY paid_at DESC LIMIT 1`,
        [req.params.id]
      );
      if (!pays[0]) throw new AppError(409, 'No captured online payment was found for this application.', 'BAD_STATE');
      const done = await completeMembership(client, {
        applicationId: req.params.id, method: 'online', referenceNo: pays[0].gateway_payment_id || '',
        note: `Online (${pays[0].payment_method}), verified by ${req.user.full_name}`,
        paymentId: pays[0].id, receiptNo: pays[0].receipt_no, recordedBy: req.user.id, actor: req.user,
      });
      return { done, application: await loadApplication(client, req.params.id) };
    });
    sendData(res, { ...toApplication(out.application), receiptNo: out.done.receiptNo });
  })
);

// The office received the fee in person / by cheque / bank transfer / UPI: record it. This is the same
// completion step an online payment performs, so the applicant becomes an active member either way.
router.post(
  '/applications/:id/payment',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Application');
    const b = req.body ?? {};
    const method = str(b.method);
    if (!OFFLINE_PAYMENT_METHODS.includes(method)) {
      throw new AppError(400, `Payment method must be one of: ${OFFLINE_PAYMENT_METHODS.join(', ')}.`, 'VALIDATION');
    }
    const referenceNo = optionalText(b.referenceNo, 'Reference number', 100);
    const note = optionalText(b.note, 'Note', 300);
    const out = await withTransaction(async (client) => {
      const done = await completeMembership(client, {
        applicationId: req.params.id, method, referenceNo, note, recordedBy: req.user.id, actor: req.user,
      });
      return { done, application: await loadApplication(client, req.params.id) };
    });
    sendData(res, { ...toApplication(out.application), receiptNo: out.done.receiptNo });
  })
);

// ------------------------------------------------------------ membership fees
// Admins and the master admin can change the amounts. Every change is recorded by a database trigger.
const toFee = (f) => ({
  id: f.id, code: f.code, label: f.label, amountPaise: Number(f.amount_paise), isMandatory: f.is_mandatory,
  isActive: f.is_active, note: f.note, updatedAt: f.updated_at,
});

router.get(
  '/fees',
  asyncHandler(async (_req, res) => {
    const [{ rows: fees }, { rows: history }] = await Promise.all([
      query('SELECT * FROM fee_components ORDER BY sort_order, id'),
      query(
        `SELECT h.*, f.label, u.full_name AS changed_by_name
           FROM fee_component_history h
           JOIN fee_components f ON f.id = h.component_id
           LEFT JOIN users u ON u.id = h.changed_by
          ORDER BY h.changed_at DESC LIMIT 40`
      ),
    ]);
    const items = fees.map(toFee);
    sendData(res, {
      fees: items,
      totalPaise: items.filter((f) => f.isActive && f.isMandatory).reduce((s, f) => s + f.amountPaise, 0),
      history: history.map((h) => ({
        id: h.id, label: h.label, changedAt: h.changed_at, changedBy: h.changed_by_name || '',
        oldAmountPaise: Number(h.old_amount_paise), newAmountPaise: Number(h.new_amount_paise),
        oldIsMandatory: h.old_is_mandatory, newIsMandatory: h.new_is_mandatory,
        oldIsActive: h.old_is_active, newIsActive: h.new_is_active, note: h.note,
      })),
    });
  })
);

const requireFeeId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 32767) throw new AppError(404, 'Fee not found.', 'NOT_FOUND');
  return n;
};

router.patch(
  '/fees/:id',
  asyncHandler(async (req, res) => {
    const id = requireFeeId(req.params.id);
    const b = req.body ?? {};
    const sets = [];
    const params = [id];
    const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
    if (b.label !== undefined) add('label', requiredText(b.label, 'Name', 2, 80));
    if (b.amount !== undefined) add('amount_paise', toPaise(b.amount, 'Amount'));
    if (b.isMandatory !== undefined) add('is_mandatory', Boolean(b.isMandatory));
    if (b.isActive !== undefined) add('is_active', Boolean(b.isActive));
    if (b.note !== undefined) add('note', optionalText(b.note, 'Note', 200));
    if (!sets.length) throw new AppError(400, 'Nothing to update.', 'VALIDATION');
    add('last_change_note', optionalText(b.reason, 'Reason', 200));
    add('updated_by', req.user.id);
    const { rows } = await query(`UPDATE fee_components SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    if (!rows[0]) throw new AppError(404, 'Fee not found.', 'NOT_FOUND');
    await audit(pool, req.user, 'fee.update', 'fee_component', id, { code: rows[0].code, changed: Object.keys(b).filter((k) => k !== 'reason') });
    sendData(res, toFee(rows[0]));
  })
);

router.post(
  '/fees',
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const label = requiredText(b.label, 'Name', 2, 80);
    const code = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!/^[a-z][a-z0-9_]*$/.test(code)) throw new AppError(400, 'The name must start with a letter.', 'VALIDATION');
    const paise = toPaise(b.amount, 'Amount');
    try {
      const { rows } = await query(
        `INSERT INTO fee_components (code, label, amount_paise, is_mandatory, sort_order, updated_by)
         VALUES ($1, $2, $3, $4, COALESCE((SELECT MAX(sort_order) FROM fee_components), 0) + 1, $5) RETURNING *`,
        [code, label, paise, b.isMandatory === undefined ? true : Boolean(b.isMandatory), req.user.id]
      );
      await audit(pool, req.user, 'fee.create', 'fee_component', rows[0].id, { code });
      sendData(res, toFee(rows[0]), 201);
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'A fee with that name already exists.', 'CONFLICT');
      throw err;
    }
  })
);

// ----------------------------------------------------------------- bookings
const BOOKING_STATUSES = ['pending', 'confirmed', 'rejected', 'cancelled'];

router.get(
  '/bookings',
  asyncHandler(async (req, res) => {
    const status = str(req.query.status);
    const type = str(req.query.applicantType);
    const params = [];
    const where = [];
    if (status) {
      if (!BOOKING_STATUSES.includes(status)) throw new AppError(400, 'Invalid status.', 'VALIDATION');
      params.push(status);
      where.push(`b.status = $${params.length}`);
    }
    if (type) {
      if (!['member', 'guest'].includes(type)) throw new AppError(400, 'Invalid applicantType.', 'VALIDATION');
      params.push(type);
      where.push(`b.applicant_type = $${params.length}`);
    }
    if (req.query.unpaid === 'true') {
      where.push(
        'b.total_amount_paise > COALESCE((SELECT SUM(p.amount_paise) FROM booking_payments p WHERE p.booking_id = b.id), 0)'
      );
    }
    sendData(res, await loadBookings(where.join(' AND '), params, { order: 'b.starts_at ASC, b.created_at DESC' }));
  })
);

router.get(
  '/bookings/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Booking');
    const booking = await loadBooking(req.params.id);
    if (!booking) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    sendData(res, booking);
  })
);

router.get(
  '/bookings/:id/payment-proof',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Booking');
    const { rows } = await query('SELECT payment_proof_path FROM bookings WHERE id = $1', [req.params.id]);
    await sendStoredImage(res, rows[0]?.payment_proof_path);
  })
);

router.patch(
  '/bookings/:id/decision',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Booking');
    const action = str(req.body?.action);
    if (!['confirm', 'reject', 'cancel'].includes(action)) {
      throw new AppError(400, "action must be 'confirm', 'reject' or 'cancel'.", 'VALIDATION');
    }
    const reason = action === 'confirm'
      ? optionalText(req.body?.reason, 'Note', 300)
      : requiredText(req.body?.reason, 'Reason', 3, 300);

    const outcome = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [req.params.id]);
      const b = rows[0];
      if (!b) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');

      if (action === 'reject') {
        if (b.status !== 'pending') throw new AppError(409, `Only a pending request can be rejected (this one is ${b.status}).`, 'BAD_STATE');
        await client.query(
          "UPDATE bookings SET status='rejected', status_reason=$2, decided_by=$3, decided_at=now() WHERE id=$1",
          [b.id, reason, req.user.id]
        );
        await audit(client, req.user, 'booking.reject', 'booking', b.id, { reference: b.reference, reason });
        return { done: true };
      }

      if (action === 'cancel') {
        if (!['pending', 'confirmed'].includes(b.status)) throw new AppError(409, `A ${b.status} booking cannot be cancelled.`, 'BAD_STATE');
        const { rows: paid } = await client.query('SELECT COUNT(*) AS n FROM booking_payments WHERE booking_id = $1', [b.id]);
        if (paid[0].n > 0) {
          throw new AppError(409, 'Payments are already recorded for this booking, so it cannot be cancelled here (refunds are handled by the office).', 'HAS_PAYMENTS');
        }
        await client.query(
          "UPDATE bookings SET status='cancelled', stay_qr_active=FALSE, status_reason=$2, decided_by=$3, decided_at=now() WHERE id=$1",
          [b.id, reason, req.user.id]
        );
        await audit(client, req.user, 'booking.cancel', 'booking', b.id, { reference: b.reference, reason });
        return { done: true };
      }

      // ---- confirm ----
      if (b.status !== 'pending') throw new AppError(409, `Only a pending request can be confirmed (this one is ${b.status}).`, 'BAD_STATE');
      let duesState = null;
      if (b.applicant_type === 'member') {
        const { rows: u } = await client.query('SELECT member_no, account_status FROM users WHERE id = $1', [b.user_id]);
        if (!u[0] || u[0].account_status !== 'active') {
          throw new AppError(409, 'This member account is not verified/active, so the booking cannot be confirmed.', 'ACCOUNT_NOT_ACTIVE');
        }
        const dues = await checkDues(u[0].member_no, client);
        duesState = dues.state;
        if (dues.state === 'overdue') {
          // The dues check is repeated at confirmation: a confirmed overdue balance rejects the booking.
          const why = duesMessage(dues);
          await client.query(
            "UPDATE bookings SET status='rejected', status_reason=$2, auto_rejected=TRUE, decided_by=$3, decided_at=now() WHERE id=$1",
            [b.id, why, req.user.id]
          );
          await audit(client, req.user, 'booking.auto_reject', 'booking', b.id, { reference: b.reference, dues: 'overdue' });
          return { done: true, autoRejected: true, message: why };
        }
      }

      const { rows: fac } = await client.query('SELECT facility_id FROM booking_facilities WHERE booking_id = $1', [b.id]);
      const facilityIds = fac.map((f) => f.facility_id);
      await lockFacilities(client, facilityIds);
      const conflicts = await findConflicts(client, facilityIds, b.starts_at, b.ends_at, b.id);
      if (conflicts.length) throw conflictError(conflicts);

      if (b.booking_type === 'room') {
        const stayToken = b.stay_qr_token || newStayQrToken();
        await client.query(
          "UPDATE bookings SET status='confirmed', status_reason=$2, needs_dues_review=FALSE, stay_qr_token=$4, stay_qr_active=TRUE, decided_by=$3, decided_at=now() WHERE id=$1",
          [b.id, reason, req.user.id, stayToken]
        );
        const rp = req.body?.recordPayment;
        if (rp && typeof rp === 'object') {
          const amountPaise = toPaise(rp.amount, 'Amount');
          const method = str(rp.method || 'upi');
          if (!OFFLINE_PAYMENT_METHODS.includes(method)) {
            throw new AppError(400, `Method must be one of: ${OFFLINE_PAYMENT_METHODS.join(', ')}.`, 'VALIDATION');
          }
          const referenceNo = optionalText(rp.referenceNo ?? b.payment_proof_ref ?? '', 'Reference number', 80);
          const note = optionalText(rp.note ?? b.payment_proof_note ?? '', 'Note', 300);
          const pay = await recordBookingPayment(client, {
            bookingId: b.id,
            amountPaise,
            method,
            referenceNo,
            note,
            recordedBy: req.user.id,
          });
          await audit(client, req.user, 'booking.payment', 'booking', b.id, {
            amountPaise,
            method,
            receiptNo: pay.receipt_no,
            kind: pay.kind,
            fromProof: Boolean(b.payment_proof_path),
          });
        }
      } else {
        await client.query(
          "UPDATE bookings SET status='confirmed', status_reason=$2, needs_dues_review=FALSE, decided_by=$3, decided_at=now() WHERE id=$1",
          [b.id, reason, req.user.id]
        );
      }
      await audit(client, req.user, 'booking.confirm', 'booking', b.id, { reference: b.reference, dues: duesState });
      return { done: true };
    });

    sendData(res, { booking: await loadBooking(req.params.id), ...(outcome.autoRejected ? { autoRejected: true, message: outcome.message } : {}) });
  })
);

// Staff records an advance or full payment (cash / UPI / cheque / bank transfer) and sees the balance.
router.post(
  '/bookings/:id/payments',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Booking');
    const b = req.body ?? {};
    const amountPaise = toPaise(b.amount, 'Amount');
    const method = str(b.method);
    if (!OFFLINE_PAYMENT_METHODS.includes(method)) {
      throw new AppError(400, `Method must be one of: ${OFFLINE_PAYMENT_METHODS.join(', ')}.`, 'VALIDATION');
    }
    const referenceNo = optionalText(b.referenceNo, 'Reference number', 80);
    const note = optionalText(b.note, 'Note', 300);

    await withTransaction(async (client) => {
      await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [req.params.id]);
      const pay = await recordBookingPayment(client, {
        bookingId: req.params.id, amountPaise, method, referenceNo, note, recordedBy: req.user.id,
      });
      await audit(client, req.user, 'booking.payment', 'booking', req.params.id, {
        amountPaise, method, receiptNo: pay.receipt_no, kind: pay.kind,
      });
    });
    sendData(res, await loadBooking(req.params.id), 201);
  })
);

// ---------------------------------------------------------------- inquiries
router.get(
  '/inquiries',
  asyncHandler(async (_req, res) => {
    const { rows } = await query('SELECT * FROM contact_inquiries ORDER BY created_at DESC LIMIT 300');
    sendData(res, rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, phone: r.phone, subject: r.subject,
      message: r.message, status: r.status, createdAt: r.created_at,
    })));
  })
);

router.patch(
  '/inquiries/:id',
  asyncHandler(async (req, res) => {
    requireUuid(req.params.id, 'Inquiry');
    const status = str(req.body?.status);
    if (!['open', 'in_progress', 'resolved'].includes(status)) throw new AppError(400, 'Invalid status.', 'VALIDATION');
    const { rowCount } = await query('UPDATE contact_inquiries SET status = $2 WHERE id = $1', [req.params.id, status]);
    if (!rowCount) throw new AppError(404, 'Inquiry not found.', 'NOT_FOUND');
    sendData(res, { id: req.params.id, status });
  })
);

// --------------------------------------------------- facilities (read-only here)
router.get(
  '/facilities',
  asyncHandler(async (_req, res) => {
    const data = await cachedPublic('admin:facilities', async () => {
      const { rows } = await query('SELECT * FROM facilities ORDER BY sort_order, name');
      return rows.map((f) => ({
        id: f.id, code: f.code, name: f.name, kind: f.kind, roomType: f.room_type, isAc: f.is_ac,
        beds: f.beds, capacity: f.capacity, publicRatePaise: f.public_rate_paise, isActive: f.is_active,
      }));
    });
    sendData(res, data);
  })
);

export default router;
