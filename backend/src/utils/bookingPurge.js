import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../config/db.js';
import { loadBookings } from './bookings.js';
import { AppError, sha256 } from './helpers.js';
import { audit } from './settings.js';
import { buildWorkbook } from './xlsx.js';

export const BOOKING_EXPORT_SCOPES = ['room', 'all'];
const EXPORT_TOKEN_TTL_SECONDS = 30 * 60; // 30 minutes

const scopeWhere = (scope) => (scope === 'room' ? "b.booking_type = 'room'" : '');

const fmtIso = (v) => (v ? new Date(v).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '');
const rupeesNum = (paise) => Math.round(Number(paise || 0)) / 100;

/** Load summary counts and snapshot hash for the given booking scope (`room` | `all`). */
export async function loadBookingScopeSnapshot(client, scope, lock = false) {
  if (!BOOKING_EXPORT_SCOPES.includes(scope)) {
    throw new AppError(400, "scope must be 'room' or 'all'.", 'VALIDATION');
  }
  const where = scope === 'room' ? "WHERE booking_type = 'room'" : '';
  const suffix = lock ? ' FOR UPDATE' : '';
  const { rows } = await client.query(
    `SELECT id, status, total_amount_paise, updated_at
       FROM (
         SELECT id, status, total_amount_paise, created_at AS updated_at
           FROM bookings ${where}
          ORDER BY id
         ${suffix}
       ) t`,
  ).catch(async () => {
    // Fallback query without subquery alias for FOR UPDATE
    const q = `SELECT id, status, total_amount_paise, created_at FROM bookings ${where} ORDER BY id${suffix}`;
    return client.query(q);
  });

  const bookingIds = rows.map((r) => r.id);
  let paymentsCount = 0;
  let paidPaise = 0;
  let paymentIds = [];
  if (bookingIds.length) {
    const { rows: bpRows } = await client.query(
      `SELECT id, amount_paise, payment_id
         FROM booking_payments
        WHERE booking_id = ANY($1::uuid[])
        ORDER BY id`,
      [bookingIds]
    );
    paymentsCount = bpRows.length;
    paidPaise = bpRows.reduce((s, r) => s + Number(r.amount_paise), 0);
    paymentIds = bpRows.map((r) => r.id);
  }

  const totalAmountPaise = rows.reduce((s, r) => s + Number(r.total_amount_paise), 0);
  const confirmedCount = rows.filter((r) => r.status === 'confirmed').length;
  const pendingCount = rows.filter((r) => r.status === 'pending').length;
  const snapshotHash = sha256(JSON.stringify({ scope, bookingIds, paymentIds }));

  return {
    scope,
    bookingIds,
    snapshotHash,
    summary: {
      scope,
      bookingsCount: rows.length,
      confirmedCount,
      pendingCount,
      paymentsCount,
      totalAmountPaise,
      paidPaise,
      snapshotHash,
    },
  };
}

/** Build the Excel workbook (.xlsx) + signed export token for room or all bookings. */
export async function exportBookingsWorkbook(actor, scope = 'room') {
  if (!BOOKING_EXPORT_SCOPES.includes(scope)) {
    throw new AppError(400, "scope must be 'room' or 'all'.", 'VALIDATION');
  }

  const [bookings, snapshot] = await Promise.all([
    loadBookings(scopeWhere(scope), [], { client: pool, order: 'b.created_at DESC', limit: 10000 }),
    loadBookingScopeSnapshot(pool, scope, false),
  ]);

  const bookingColumns = [
    'Reference',
    'Booking Type',
    'Status',
    'Applicant Type',
    'Member No.',
    'Applicant Name',
    'Phone',
    'Email',
    'Organization',
    'Booking For',
    'Spaces / Rooms',
    'Check-in (UTC)',
    'Check-out (UTC)',
    'Base Amount (INR)',
    'Discount (%)',
    'Discount (INR)',
    'Total Amount (INR)',
    'Paid (INR)',
    'Balance Due (INR)',
    'Dues Review?',
    'Auto Rejected?',
    'Purpose',
    'Status Reason',
    'Created At (UTC)',
    'Decided At (UTC)',
  ];

  const bookingRows = bookings.map((b) => [
    b.reference,
    b.bookingType,
    b.status,
    b.applicantType,
    b.memberNo || '',
    b.applicantName || '',
    b.applicantPhone || '',
    b.applicantEmail || '',
    b.organization || '',
    b.bookingFor || '',
    (b.facilities || []).map((f) => f.name).join(', '),
    fmtIso(b.startsAt),
    fmtIso(b.endsAt),
    rupeesNum(b.baseAmountPaise),
    Number(b.discountPercent || 0),
    rupeesNum(b.discountPaise),
    rupeesNum(b.totalAmountPaise),
    rupeesNum(b.paidPaise),
    rupeesNum(b.balancePaise),
    b.needsDuesReview ? 'Yes' : 'No',
    b.autoRejected ? 'Yes' : 'No',
    b.purpose || '',
    b.statusReason || '',
    fmtIso(b.createdAt),
    fmtIso(b.decidedAt),
  ]);

  const paymentColumns = [
    'Booking Reference',
    'Receipt No.',
    'Amount (INR)',
    'Kind',
    'Method',
    'Online?',
    'Reference No.',
    'Note',
    'Paid At (UTC)',
  ];

  const paymentRows = [];
  for (const b of bookings) {
    for (const p of b.payments || []) {
      paymentRows.push([
        b.reference,
        p.receiptNo || '',
        rupeesNum(p.amountPaise),
        p.kind || '',
        p.method || '',
        p.online ? 'Yes' : 'No',
        p.referenceNo || '',
        p.note || '',
        fmtIso(p.paidAt),
      ]);
    }
  }

  const buffer = buildWorkbook([
    { name: scope === 'room' ? 'Room Bookings' : 'All Bookings', columns: bookingColumns, rows: bookingRows },
    { name: 'Payments', columns: paymentColumns, rows: paymentRows },
  ]);

  const exportToken = jwt.sign(
    {
      purpose: 'master_booking_export',
      actorId: actor.id,
      scope,
      count: snapshot.summary.bookingsCount,
      snapshotHash: snapshot.snapshotHash,
    },
    env.jwtAccessSecret,
    { algorithm: 'HS256', expiresIn: EXPORT_TOKEN_TTL_SECONDS }
  );

  await audit(pool, actor, 'bookings.export_excel', 'booking', scope, {
    scope,
    bookingsCount: snapshot.summary.bookingsCount,
    paymentsCount: snapshot.summary.paymentsCount,
    checksum: snapshot.snapshotHash.slice(0, 16),
  });

  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = scope === 'room' ? `keb-room-bookings-${dateStr}.xlsx` : `keb-all-bookings-${dateStr}.xlsx`;

  return {
    buffer,
    filename,
    exportToken,
    checksum: snapshot.snapshotHash,
    summary: snapshot.summary,
  };
}

/**
 * Permanently delete booking data ONLY after verifying a valid, un-expired Excel export token
 * whose snapshot hash matches the current database records in that scope.
 */
export async function purgeExportedBookings(client, actor, { scope = 'room', exportToken }) {
  if (!BOOKING_EXPORT_SCOPES.includes(scope)) {
    throw new AppError(400, "scope must be 'room' or 'all'.", 'VALIDATION');
  }
  if (!exportToken || typeof exportToken !== 'string') {
    throw new AppError(403, 'Export the booking data to Excel (.xlsx) before deleting.', 'EXPORT_REQUIRED');
  }

  let claims;
  try {
    claims = jwt.verify(exportToken, env.jwtAccessSecret, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(403, 'Your Excel export verification expired or is invalid. Download a fresh Excel export first.', 'EXPORT_INVALID');
  }

  if (claims?.purpose !== 'master_booking_export' || claims.actorId !== actor.id || claims.scope !== scope) {
    throw new AppError(403, 'Export token does not match this admin or booking scope. Download a fresh Excel export first.', 'EXPORT_MISMATCH');
  }

  const snapshot = await loadBookingScopeSnapshot(client, scope, true);
  if (!snapshot.bookingIds.length) {
    throw new AppError(409, 'There are no bookings in this scope to delete.', 'EMPTY_SCOPE');
  }
  if (snapshot.snapshotHash !== claims.snapshotHash) {
    throw new AppError(
      409,
      'Booking data changed since your last Excel export. Please download a fresh Excel export before deleting.',
      'STALE_EXPORT'
    );
  }

  const bookingIds = snapshot.bookingIds;
  const { rows: proofRows } = await client.query(
    'SELECT payment_proof_path FROM bookings WHERE id = ANY($1::uuid[]) AND payment_proof_path IS NOT NULL',
    [bookingIds]
  );
  const { rows: payRows } = await client.query(
    `SELECT id FROM payments WHERE reference_type = 'booking' AND reference_id = ANY($1::uuid[])
     UNION
     SELECT payment_id AS id FROM booking_payments WHERE booking_id = ANY($1::uuid[]) AND payment_id IS NOT NULL`,
    [bookingIds]
  );
  const paymentIds = payRows.map((r) => r.id);

  // Allow deleting payment_events linked to the purged bookings inside this master transaction.
  await client.query("SET LOCAL app.master_member_purge = 'on'");
  const bpRes = await client.query('DELETE FROM booking_payments WHERE booking_id = ANY($1::uuid[])', [bookingIds]);
  if (paymentIds.length) {
    await client.query('DELETE FROM payments WHERE id = ANY($1::uuid[])', [paymentIds]);
  }
  const bRes = await client.query('DELETE FROM bookings WHERE id = ANY($1::uuid[])', [bookingIds]);

  await audit(client, actor, 'bookings.purge_after_export', 'booking', scope, {
    scope,
    deletedBookings: bRes.rowCount,
    deletedBookingPayments: bpRes.rowCount,
    deletedGatewayPayments: paymentIds.length,
    exportChecksum: snapshot.snapshotHash.slice(0, 16),
  });

  return {
    scope,
    deletedBookings: bRes.rowCount,
    deletedBookingPayments: bpRes.rowCount,
    deletedGatewayPayments: paymentIds.length,
    proofPaths: proofRows.map((r) => r.payment_proof_path),
  };
}
