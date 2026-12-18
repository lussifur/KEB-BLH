// Integration check against the configured database. All synthetic rows are rolled back.
import crypto from 'node:crypto';
import { pool } from '../src/config/db.js';
import { loadMemberPurgeTarget, purgeMember } from '../src/utils/memberPurge.js';

const client = await pool.connect();
const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
const memberNo = `PURGE-TEST-${suffix}`;
let began = false;
try {
  await client.query('BEGIN');
  began = true;
  const user = (await client.query(
    `INSERT INTO users (member_no, full_name, email, password_hash, role, account_status)
      VALUES ($1,'Purge Test Member',$2,'test','member','active') RETURNING id`,
    [memberNo, `purge-${suffix.toLowerCase()}@example.invalid`]
  )).rows[0];
  await client.query('INSERT INTO member_register (member_no, full_name) VALUES ($1,$2)', [memberNo, 'Purge Test Member']);
  await client.query(
    `INSERT INTO member_identity (member_no, aadhaar_enc, aadhaar_last4, aadhaar_hash)
      VALUES ($1,'test','1234',$2)`, [memberNo, crypto.createHash('sha256').update(suffix).digest('hex')]
  );
  const application = (await client.query(
    `INSERT INTO membership_applications
      (reference, full_name, designation, workplace, qualification, date_of_birth,
       service_joining_date, aao_reporting_date, email, residential_address, mobile,
       declaration_accepted, declaration_place, declaration_date, signature_name,
       user_id, assigned_member_no, office_mobile, aadhaar_enc, aadhaar_last4, aadhaar_hash,
       pan_enc, pan_last4, pan_hash, status)
      VALUES ($1,'Purge Test Member','AO','Test office','B.Com','1980-01-01',
       '2000-01-01','2001-01-01',$2,'Test address','9000000000',
       true,'Bengaluru','2026-12-18','Purge Test Member',
       $3,$4,'9000000000','test','1234',$5,'test','123A',$6,'completed') RETURNING id`,
    [`PT-A-${suffix}`, `purge-${suffix.toLowerCase()}@example.invalid`, user.id, memberNo,
      crypto.createHash('sha256').update(`aadhaar-${suffix}`).digest('hex'),
      crypto.createHash('sha256').update(`pan-${suffix}`).digest('hex')]
  )).rows[0];
  await client.query(
    `INSERT INTO membership_fee_payments (application_id, amount_paise, method, receipt_no)
      VALUES ($1,100,'cash',$2)`, [application.id, `PT-M-${suffix}`]
  );
  const booking = (await client.query(
    `INSERT INTO bookings (reference, applicant_type, user_id, booking_type, starts_at, ends_at,
      base_amount_paise, total_amount_paise)
      VALUES ($1,'member',$2,'room','2027-01-01','2027-01-02',100,100) RETURNING id`,
    [`PT-${suffix}`, user.id]
  )).rows[0];
  await client.query(
    `INSERT INTO booking_payments (booking_id, amount_paise, kind, method, receipt_no)
      VALUES ($1,100,'full','cash',$2)`, [booking.id, `PT-R-${suffix}`]
  );
  const payment = (await client.query(
    `INSERT INTO payments (idempotency_key, user_id, reference_type, reference_id, reference_title,
      amount_paise, gateway_order_id)
      VALUES ($1,$2,'booking',$3,'Purge test booking',100,$4) RETURNING id`,
    [`PT-K-${suffix}`, user.id, booking.id, `PT-O-${suffix}`]
  )).rows[0];
  await client.query(
    "INSERT INTO payment_events (payment_id, event_type) VALUES ($1,'order.created')", [payment.id]
  );

  const preview = (await loadMemberPurgeTarget(client, memberNo)).preview;
  if (preview.counts.register !== 1 || preview.counts.accounts !== 1 ||
      preview.counts.applications !== 1 || preview.counts.membershipFeePayments !== 1 ||
      preview.counts.bookings !== 1 || preview.counts.payments !== 1 ||
      preview.counts.bookingPayments !== 1 || preview.counts.paymentEvents !== 1) {
    throw new Error('Purge preview counts are incorrect.');
  }
  let blockedStale = false;
  try {
    await purgeMember(client, memberNo, { id: crypto.randomUUID(), full_name: 'Test Master', role: 'master_admin' }, {});
  } catch (error) {
    blockedStale = error.code === 'STALE_PREVIEW';
  }
  if (!blockedStale) throw new Error('Stale preview was accepted.');

  await purgeMember(client, memberNo, { id: crypto.randomUUID(), full_name: 'Test Master', role: 'master_admin' },
    { counts: preview.counts, recordIds: preview.recordIds });
  const { rows } = await client.query(
    `SELECT
      (SELECT COUNT(*) FROM users WHERE id = $1)::int AS users,
      (SELECT COUNT(*) FROM member_register WHERE member_no = $2)::int AS register,
      (SELECT COUNT(*) FROM member_identity WHERE member_no = $2)::int AS identity,
      (SELECT COUNT(*) FROM membership_applications WHERE id = $5)::int AS applications,
      (SELECT COUNT(*) FROM membership_fee_payments WHERE application_id = $5)::int AS membership_fee_payments,
      (SELECT COUNT(*) FROM bookings WHERE id = $3)::int AS bookings,
      (SELECT COUNT(*) FROM booking_payments WHERE booking_id = $3)::int AS booking_payments,
      (SELECT COUNT(*) FROM payments WHERE id = $4)::int AS payments,
      (SELECT COUNT(*) FROM payment_events WHERE payment_id = $4)::int AS payment_events`,
    [user.id, memberNo, booking.id, payment.id, application.id]
  );
  if (Object.values(rows[0]).some(Boolean)) throw new Error('Purge left a linked record behind.');
  const registerOnlyNo = `REGISTER-TEST-${suffix}`;
  await client.query('INSERT INTO member_register (member_no, full_name) VALUES ($1,$2)', [registerOnlyNo, 'Register Only Test']);
  const registerOnlyPreview = (await loadMemberPurgeTarget(client, registerOnlyNo)).preview;
  await purgeMember(client, registerOnlyNo,
    { id: crypto.randomUUID(), full_name: 'Test Master', role: 'master_admin' },
    { counts: registerOnlyPreview.counts, recordIds: registerOnlyPreview.recordIds });
  const registerOnlyCheck = await client.query('SELECT 1 FROM member_register WHERE member_no = $1', [registerOnlyNo]);
  if (registerOnlyCheck.rowCount) throw new Error('Register-only member remained after purge.');
  console.log('Member purge verified with account, register, identity, application, booking and payment rows; transaction rolled back.');
} finally {
  if (began) await client.query('ROLLBACK');
  client.release();
  await pool.end();
}
