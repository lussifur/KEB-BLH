import crypto from 'node:crypto';
import { pool } from '../config/db.js';
import { AppError, generateCode, isUuid, safeEqual, sha256 } from './helpers.js';

const HOUR = 3_600_000;
export const MIN_STAY_HOURS = 24;
export const MAX_STAY_HOURS = 7 * 24;

/**
 * A stay must be 24 hours to 7 days inclusive. Returns { start, end, days } where
 * `days` is the number of 24-hour periods charged (rounded up).
 */
export function validateStay(startsAt, endsAt) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new AppError(400, 'Enter valid check-in and check-out date/time.', 'VALIDATION');
  }
  if (start.getTime() <= Date.now()) {
    throw new AppError(400, 'Check-in must be in the future.', 'VALIDATION');
  }
  const ms = end.getTime() - start.getTime();
  if (ms < MIN_STAY_HOURS * HOUR) {
    throw new AppError(400, 'A booking must be at least 24 hours.', 'STAY_TOO_SHORT');
  }
  if (ms > MAX_STAY_HOURS * HOUR) {
    throw new AppError(400, 'A booking can be at most 7 days.', 'STAY_TOO_LONG');
  }
  return { start, end, days: Math.ceil(ms / (24 * HOUR)) };
}

/**
 * Resolve the facilities a booking covers.
 *   room              - 1 to 5 specific rooms (roomIds)
 *   hall              - the convention hall
 *   hall_with_dining  - convention hall AND dining hall (both are reserved)
 *   dining            - dining hall alone (only if the office has allowed it)
 */
export async function resolveFacilities(client, { bookingType, roomIds }, settings) {
  const pick = async (kind) => {
    const { rows } = await client.query(
      'SELECT * FROM facilities WHERE kind = $1 AND is_active ORDER BY sort_order, code LIMIT 1',
      [kind]
    );
    if (!rows[0]) throw new AppError(409, 'This facility is not available for booking right now.', 'FACILITY_MISSING');
    return rows[0];
  };

  if (bookingType === 'room') {
    const ids = Array.isArray(roomIds) ? [...new Set(roomIds)] : [];
    if (ids.length < 1 || ids.length > 5 || !ids.every(isUuid)) {
      throw new AppError(400, 'Select between 1 and 5 rooms.', 'VALIDATION');
    }
    const { rows } = await client.query(
      "SELECT * FROM facilities WHERE id = ANY($1::uuid[]) AND kind = 'room' AND is_active",
      [ids]
    );
    if (rows.length !== ids.length) throw new AppError(404, 'One or more selected rooms were not found.', 'NOT_FOUND');
    return rows;
  }
  if (bookingType === 'hall') return [await pick('convention_hall')];
  if (bookingType === 'hall_with_dining') return [await pick('convention_hall'), await pick('dining_hall')];
  if (bookingType === 'dining') {
    if (!settings.dining_standalone_allowed) {
      throw new AppError(
        400,
        'The dining hall can currently be booked only together with the convention hall.',
        'DINING_NOT_ALONE'
      );
    }
    return [await pick('dining_hall')];
  }
  throw new AppError(400, 'Choose a booking type: room, hall, hall_with_dining or dining.', 'VALIDATION');
}

/** Lock facility rows (stable order) so concurrent bookings of the same space are serialised. */
export async function lockFacilities(client, facilityIds) {
  await client.query('SELECT id FROM facilities WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [facilityIds]);
}

/** Active confirmed bookings that overlap [start, end) for any of the facilities. */
export async function findConflicts(client, facilityIds, start, end, excludeBookingId = null) {
  const { rows } = await client.query(
    `SELECT DISTINCT f.id, f.name
       FROM booking_facilities bf
       JOIN bookings b ON b.id = bf.booking_id
       JOIN facilities f ON f.id = bf.facility_id
      WHERE bf.facility_id = ANY($1::uuid[])
        AND b.status = 'confirmed'
        AND b.checked_out_at IS NULL
        AND b.starts_at < $3 AND b.ends_at > $2
        AND ($4::uuid IS NULL OR b.id <> $4::uuid)`,
    [facilityIds, start, end, excludeBookingId]
  );
  return rows;
}

export const conflictError = (conflicts) =>
  new AppError(
    409,
    `Not available for the selected dates: ${conflicts.map((c) => c.name).join(', ')}.`,
    'NOT_AVAILABLE'
  );

/** Price a stay. Members get the percentage discount; guests pay the full public rate. */
export function priceStay(facilities, days, discountPercent) {
  const base = facilities.reduce((sum, f) => sum + f.public_rate_paise * days, 0);
  const discount = Math.round((base * discountPercent) / 100);
  return { base, discount, total: base - discount };
}

export const newBookingReference = () => generateCode('BK');

export function newStayQrToken() {
  return `KEBSTAY-${crypto.randomBytes(16).toString('hex')}`;
}

/** Extract stay QR token from either a raw token or a scanner URL (?qr=...). */
export function extractStayQrToken(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return '';
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      const q = url.searchParams.get('qr') || '';
      if (q) return q.trim();
    } catch { /* fall through */ }
  }
  const match = /[?&]qr=([^&]+)/i.exec(input);
  if (match) {
    try { return decodeURIComponent(match[1]).trim(); } catch { return match[1].trim(); }
  }
  return input;
}

export function newGuestAccessToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

/** A private link lets a guest see and pay only their own booking. */
export async function loadGuestBooking(id, token, client = pool) {
  if (!isUuid(id) || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { rows } = await client.query(
    "SELECT guest_access_token_hash FROM bookings WHERE id = $1 AND applicant_type = 'guest'", [id]
  );
  if (!rows[0]?.guest_access_token_hash || !safeEqual(rows[0].guest_access_token_hash, sha256(token))) return null;
  return loadBooking(id, { client });
}

const BOOKING_BASE_SELECT = `
  SELECT b.*, u.full_name AS user_name, u.member_no AS user_member_no, u.phone AS user_phone,
         u.email AS user_email
    FROM bookings b
    LEFT JOIN users u ON u.id = b.user_id`;

/** Eager-load facilities and payments for a batch of booking rows in 2 parallel queries (no N+1). */
async function hydrateBookings(rows, client = pool) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [{ rows: facRows }, { rows: payRows }] = await Promise.all([
    client.query(
      `SELECT bf.booking_id, f.id, f.name, f.kind
         FROM booking_facilities bf
         JOIN facilities f ON f.id = bf.facility_id
        WHERE bf.booking_id = ANY($1::uuid[])
        ORDER BY f.sort_order, f.name`,
      [ids]
    ),
    client.query(
      `SELECT id, booking_id, amount_paise, kind, method, reference_no, note, receipt_no, payment_id, paid_at
         FROM booking_payments
        WHERE booking_id = ANY($1::uuid[])
        ORDER BY paid_at, created_at`,
      [ids]
    ),
  ]);

  const facilitiesByBooking = new Map();
  for (const f of facRows) {
    let list = facilitiesByBooking.get(f.booking_id);
    if (!list) {
      list = [];
      facilitiesByBooking.set(f.booking_id, list);
    }
    list.push({ id: f.id, name: f.name, kind: f.kind });
  }

  const paymentsByBooking = new Map();
  const paidByBooking = new Map();
  for (const p of payRows) {
    let list = paymentsByBooking.get(p.booking_id);
    if (!list) {
      list = [];
      paymentsByBooking.set(p.booking_id, list);
    }
    list.push(toBookingPayment(p));
    paidByBooking.set(p.booking_id, (paidByBooking.get(p.booking_id) || 0) + Number(p.amount_paise));
  }

  return rows.map((r) =>
    toBooking(
      { ...r, facilities: facilitiesByBooking.get(r.id) || [], paid_paise: paidByBooking.get(r.id) || 0 },
      paymentsByBooking.get(r.id) || []
    )
  );
}

export const toBooking = (r, payments) => {
  const resolvedPayments = payments ?? r.payments;
  return {
    id: r.id,
    reference: r.reference,
    applicantType: r.applicant_type,
    bookingFor: r.booking_for,
    applicantName: r.applicant_type === 'member' ? r.user_name : r.guest_name,
    applicantPhone: r.applicant_type === 'member' ? r.user_phone : r.guest_phone,
    applicantEmail: r.applicant_type === 'member' ? r.user_email : r.guest_email,
    memberNo: r.user_member_no || null,
    organization: r.guest_organization,
    userId: r.user_id,
    bookingType: r.booking_type,
    purpose: r.purpose,
    facilities: r.facilities,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    baseAmountPaise: r.base_amount_paise,
    discountPercent: r.discount_percent,
    discountPaise: r.discount_paise,
    totalAmountPaise: r.total_amount_paise,
    paidPaise: r.paid_paise,
    balancePaise: r.total_amount_paise - r.paid_paise,
    status: r.status,
    statusReason: r.status_reason,
    autoRejected: r.auto_rejected,
    needsDuesReview: r.needs_dues_review,
    hasPaymentProof: Boolean(r.payment_proof_path),
    paymentProofRef: r.payment_proof_ref || '',
    paymentProofNote: r.payment_proof_note || '',
    paymentProofSubmittedAt: r.payment_proof_submitted_at || null,
    stayQrActive: Boolean(r.booking_type === 'room' && r.status === 'confirmed' && r.stay_qr_active && !r.checked_out_at),
    stayQrToken:
      r.booking_type === 'room' && r.status === 'confirmed' && r.stay_qr_active && !r.checked_out_at
        ? r.stay_qr_token
        : null,
    checkedInAt: r.checked_in_at || null,
    checkedOutAt: r.checked_out_at || null,
    decidedAt: r.decided_at,
    createdAt: r.created_at,
    ...(resolvedPayments ? { payments: resolvedPayments } : {}),
  };
};

export const toBookingPayment = (p) => ({
  id: p.id,
  amountPaise: p.amount_paise,
  kind: p.kind,
  method: p.method,
  referenceNo: p.reference_no,
  note: p.note,
  receiptNo: p.receipt_no,
  online: Boolean(p.payment_id),
  paidAt: p.paid_at,
});

/** Load bookings (optionally filtered). `where` is a SQL fragment using $1.. params. */
export async function loadBookings(where = '', params = [], { client = pool, order = 'b.created_at DESC', limit = 200 } = {}) {
  const { rows } = await client.query(
    `${BOOKING_BASE_SELECT} ${where ? `WHERE ${where}` : ''} ORDER BY ${order} LIMIT ${Number(limit)}`,
    params
  );
  return hydrateBookings(rows, client);
}

/** One booking with its payment history, or null. */
export async function loadBooking(id, { client = pool, lock = false } = {}) {
  if (lock) await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [id]);
  const { rows } = await client.query(`${BOOKING_BASE_SELECT} WHERE b.id = $1`, [id]);
  if (!rows[0]) return null;
  const [booking] = await hydrateBookings(rows, client);
  return booking;
}

/** Insert a booking and its facility links. Caller holds the facility locks. */
export async function insertBooking(client, data) {
  const shouldGenerateStayQr = data.bookingType === 'room' && (data.status ?? 'pending') === 'confirmed';
  const stayQrToken = shouldGenerateStayQr ? newStayQrToken() : null;
  const { rows } = await client.query(
    `INSERT INTO bookings
       (reference, applicant_type, booking_for, user_id, guest_name, guest_phone, guest_email, guest_organization, guest_access_token_hash,
        booking_type, purpose, starts_at, ends_at, base_amount_paise, discount_percent, discount_paise,
        total_amount_paise, status, status_reason, auto_rejected, needs_dues_review, stay_qr_token, stay_qr_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     RETURNING id`,
    [
      newBookingReference(), data.applicantType, data.bookingFor ?? (data.applicantType === 'guest' ? 'others' : 'member'),
      data.userId ?? null, data.guestName ?? '', data.guestPhone ?? '',
      data.guestEmail ?? '', data.guestOrganization ?? '', data.guestTokenHash ?? null, data.bookingType, data.purpose ?? '',
      data.start, data.end, data.price.base, data.discountPercent, data.price.discount, data.price.total,
      data.status ?? 'pending', data.statusReason ?? '', data.autoRejected ?? false, data.needsDuesReview ?? false,
      stayQrToken, shouldGenerateStayQr,
    ]
  );
  const id = rows[0].id;
  if (data.facilities.length) {
    await client.query(
      'INSERT INTO booking_facilities (booking_id, facility_id) SELECT $1, UNNEST($2::uuid[])',
      [id, data.facilities.map((f) => f.id)]
    );
  }
  return id;
}

const PAYMENT_METHODS = ['cash', 'upi', 'cheque', 'bank_transfer', 'online'];
export const OFFLINE_PAYMENT_METHODS = PAYMENT_METHODS.filter((m) => m !== 'online');

/**
 * Record a payment against a booking and return its row. The caller MUST hold the booking row lock
 * (SELECT ... FOR UPDATE) so the balance cannot change underneath it. Never lets a booking be overpaid.
 * Receipt numbers come from the shared receipt_seq unless the caller already has one (online capture).
 */
export async function recordBookingPayment(client, { bookingId, amountPaise, method, referenceNo = '', note = '', recordedBy = null, paymentId = null, receiptNo = null }) {
  if (!PAYMENT_METHODS.includes(method)) throw new AppError(400, 'Unknown payment method.', 'VALIDATION');
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError(400, 'Payment amount must be greater than zero.', 'VALIDATION');
  }
  const { rows: b } = await client.query('SELECT total_amount_paise, status FROM bookings WHERE id = $1', [bookingId]);
  if (!b[0]) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
  if (b[0].status !== 'confirmed') {
    throw new AppError(409, 'Payments can only be recorded against a confirmed booking.', 'BOOKING_NOT_CONFIRMED');
  }
  const { rows: s } = await client.query(
    'SELECT COALESCE(SUM(amount_paise), 0)::bigint AS paid FROM booking_payments WHERE booking_id = $1',
    [bookingId]
  );
  const paid = s[0].paid;
  const balance = b[0].total_amount_paise - paid;
  if (amountPaise > balance) {
    throw new AppError(409, `Amount exceeds the remaining balance (₹${(balance / 100).toLocaleString('en-IN')}).`, 'OVERPAYMENT');
  }
  const kind = paid === 0 && amountPaise === b[0].total_amount_paise ? 'full' : paid === 0 ? 'advance' : 'balance';

  let receipt = receiptNo;
  if (!receipt) {
    const { rows: seq } = await client.query("SELECT nextval('receipt_seq') AS seq");
    receipt = `KEB-${new Date().getFullYear()}-${String(seq[0].seq).padStart(6, '0')}`;
  }
  const { rows } = await client.query(
    `INSERT INTO booking_payments
       (booking_id, amount_paise, kind, method, reference_no, note, receipt_no, payment_id, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [bookingId, amountPaise, kind, method, referenceNo, note, receipt, paymentId, recordedBy]
  );
  return rows[0];
}

/** Current status/total/paid/balance of a booking (call after locking the booking row). */
export async function bookingBalance(client, bookingId) {
  const { rows } = await client.query(
    `SELECT b.status, b.total_amount_paise AS total,
            COALESCE((SELECT SUM(p.amount_paise) FROM booking_payments p WHERE p.booking_id = b.id), 0)::bigint AS paid
       FROM bookings b WHERE b.id = $1`,
    [bookingId]
  );
  if (!rows[0]) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
  return { status: rows[0].status, total: rows[0].total, paid: rows[0].paid, balance: rows[0].total - rows[0].paid };
}
