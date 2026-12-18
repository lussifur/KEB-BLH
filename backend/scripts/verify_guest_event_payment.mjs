// Integration check against configured DB. The synthetic event and payment are rolled back.
import crypto from 'node:crypto';
import { pool } from '../src/config/db.js';
import { insertBooking, loadGuestBooking, newGuestAccessToken, priceStay,
  recordBookingPayment, resolveFacilities } from '../src/utils/bookings.js';

const client = await pool.connect();
let began = false;
try {
  await client.query('BEGIN');
  began = true;
  const facilities = await resolveFacilities(client, { bookingType: 'hall_with_dining' }, { dining_standalone_allowed: false });
  if (facilities.length !== 2) throw new Error('Hall event did not reserve both spaces.');
  const price = priceStay(facilities, 1, 0);
  if (price.total !== facilities.reduce((sum, f) => sum + f.public_rate_paise, 0)) {
    throw new Error('Guest event price does not match both facility rates.');
  }
  const access = newGuestAccessToken();
  const start = new Date(Date.now() + 30 * 86400000);
  const end = new Date(start.getTime() + 86400000);
  const id = await insertBooking(client, {
    applicantType: 'guest', guestName: 'Guest event test', guestPhone: '9000000000',
    bookingType: 'hall_with_dining', purpose: 'Test', start, end, price,
    discountPercent: 0, facilities, guestTokenHash: access.hash, status: 'confirmed',
  });
  const booking = await loadGuestBooking(id, access.token, client);
  if (!booking || booking.facilities.length !== 2 || booking.balancePaise !== price.total) {
    throw new Error('Private guest booking lookup failed.');
  }
  if (await loadGuestBooking(id, newGuestAccessToken().token, client)) {
    throw new Error('Invalid guest token was accepted.');
  }
  const suffix = crypto.randomBytes(5).toString('hex');
  const payment = (await client.query(
    `INSERT INTO payments (idempotency_key, user_id, reference_type, reference_id,
      reference_title, amount_paise, gateway_order_id, status)
      VALUES ($1,NULL,'booking',$2,'Guest event test',$3,$4,'created') RETURNING id`,
    [`guest-test:${suffix}`, id, price.total, `order_test_${suffix}`]
  )).rows[0];
  await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [id]);
  await client.query(
    "UPDATE payments SET status = 'captured', receipt_no = $2, paid_at = now() WHERE id = $1",
    [payment.id, `TEST-${suffix}`]
  );
  await recordBookingPayment(client, {
    bookingId: id, amountPaise: price.total, method: 'online',
    paymentId: payment.id, receiptNo: `TEST-${suffix}`,
  });
  const paid = await loadGuestBooking(id, access.token, client);
  if (paid.balancePaise !== 0 || paid.payments.length !== 1) throw new Error('Guest event payment was not linked to the booking.');
  console.log('Guest hall-with-dining price, private access and linked payment verified; transaction rolled back.');
} finally {
  if (began) await client.query('ROLLBACK');
  client.release();
  await pool.end();
}
