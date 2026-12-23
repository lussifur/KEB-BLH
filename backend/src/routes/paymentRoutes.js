import crypto from 'node:crypto';
import { Router } from 'express';
import { pool, query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { guestPaymentLimiter } from '../middleware/rateLimiters.js';
import { AppError, asyncHandler, formatReceiptNo, isUuid, safeEqual, sendData, str } from '../utils/helpers.js';
import { bookingBalance, loadBooking, loadGuestBooking, recordBookingPayment } from '../utils/bookings.js';
import { audit, getSettings } from '../utils/settings.js';
import { roomUpiUri } from '../utils/upi.js';
import { computePaymentSignature, sandboxPaymentId } from '../utils/tokens.js';

const router = Router();

const PAYMENT_METHODS = ['UPI', 'Card', 'NetBanking'];

const toPayment = (p) => ({
  id: p.id,
  receiptNo: p.receipt_no,
  referenceType: p.reference_type,
  referenceId: p.reference_id,
  referenceTitle: p.reference_title,
  amountPaise: p.amount_paise,
  currency: p.currency,
  paymentMethod: p.payment_method,
  gatewayOrderId: p.gateway_order_id,
  status: p.status,
  createdAt: p.created_at,
  paidAt: p.paid_at,
});

const buildOrderResponse = (p) => ({
  paymentId: p.id,
  gatewayOrderId: p.gateway_order_id,
  amountPaise: p.amount_paise,
  currency: p.currency,
  referenceTitle: p.reference_title,
  // Sandbox only: there is no live gateway yet, so the server supplies the checkout result.
  ...(env.paymentSandbox
    ? {
        sandboxCheckout: (() => {
          const gatewayPaymentId = sandboxPaymentId(p.gateway_order_id);
          return { gatewayPaymentId, signature: computePaymentSignature(p.gateway_order_id, gatewayPaymentId) };
        })(),
      }
    : {}),
});

/** Insert a ledger row. `client` may be a pool or a transaction client. */
const logPaymentEvent = (client, paymentId, eventType, previousStatus, newStatus, payload = {}) =>
  client.query(
    `INSERT INTO payment_events (payment_id, event_type, previous_status, new_status, gateway_payload)
     VALUES ($1, $2, $3, $4, $5)`,
    [paymentId, eventType, previousStatus, newStatus, JSON.stringify(payload)]
  );

/** Master switch controlled by admin / master admin. */
async function assertGatewayOn() {
  const settings = await getSettings();
  if (!settings.payment_gateway_enabled) {
    throw new AppError(
      403,
      'Online payment is currently switched off. Please pay at the association office.',
      'GATEWAY_OFF'
    );
  }
}

// Public guests use the private link issued with their hall booking.
router.post(
  '/guest-order',
  guestPaymentLimiter,
  asyncHandler(async (req, res) => {
    await assertGatewayOn();
    const booking = await loadGuestBooking(str(req.body?.bookingId), str(req.body?.guestAccessToken));
    if (!booking) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    if (!['hall', 'hall_with_dining', 'dining'].includes(booking.bookingType)) {
      throw new AppError(403, 'Online guest payment is available for hall events.', 'NOT_PAYABLE');
    }
    if (booking.status !== 'confirmed') throw new AppError(409, 'The office must confirm the event before payment.', 'BOOKING_NOT_CONFIRMED');
    if (booking.balancePaise <= 0) throw new AppError(409, 'This booking is already fully paid.', 'ALREADY_PAID');
    const { rows: open } = await query(
      `SELECT * FROM payments WHERE user_id IS NULL AND reference_type = 'booking' AND reference_id = $1
        AND status IN ('created','authorized') AND amount_paise = $2 ORDER BY created_at DESC LIMIT 1`,
      [booking.id, booking.balancePaise]
    );
    if (open[0]) return sendData(res, buildOrderResponse(open[0]));
    const payment = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO payments (idempotency_key, user_id, reference_type, reference_id, reference_title,
          amount_paise, gateway_order_id, status)
          VALUES ($1,NULL,'booking',$2,$3,$4,$5,'created') RETURNING *`,
        [`guest:${crypto.randomUUID()}`, booking.id,
          `Event booking ${booking.reference} - ${booking.facilities.map((f) => f.name).join(', ')}`,
          booking.balancePaise, `order_keb_${crypto.randomBytes(12).toString('hex')}`]
      );
      await logPaymentEvent(client, rows[0].id, 'order.created', null, 'created', { bookingId: booking.id, amountPaise: booking.balancePaise });
      return rows[0];
    });
    sendData(res, buildOrderResponse(payment), 201);
  })
);

router.post(
  '/guest-verify',
  guestPaymentLimiter,
  asyncHandler(async (req, res) => {
    await assertGatewayOn();
    const gatewayOrderId = str(req.body?.gatewayOrderId);
    const gatewayPaymentId = str(req.body?.gatewayPaymentId);
    const signature = str(req.body?.signature);
    const paymentMethod = req.body?.paymentMethod === undefined ? 'UPI' : str(req.body.paymentMethod);
    const token = str(req.body?.guestAccessToken);
    if (!gatewayOrderId || !gatewayPaymentId || !signature ||
        gatewayOrderId.length > 100 || gatewayPaymentId.length > 100 || signature.length > 200 ||
        !PAYMENT_METHODS.includes(paymentMethod)) {
      throw new AppError(400, 'Payment details are invalid.', 'VALIDATION');
    }
    const { rows } = await query(
      "SELECT * FROM payments WHERE gateway_order_id = $1 AND user_id IS NULL AND reference_type = 'booking'", [gatewayOrderId]
    );
    const found = rows[0];
    const booking = found ? await loadGuestBooking(found.reference_id, token) : null;
    if (!booking || !['hall', 'hall_with_dining', 'dining'].includes(booking.bookingType)) {
      throw new AppError(404, 'Order not found.', 'NOT_FOUND');
    }
    if (!safeEqual(computePaymentSignature(gatewayOrderId, gatewayPaymentId), signature)) {
      await logPaymentEvent(pool, found.id, 'payment.signature_failed', found.status, found.status, { gatewayPaymentId });
      throw new AppError(400, 'Payment signature verification failed.', 'BAD_SIGNATURE');
    }
    const captured = await withTransaction(async (client) => {
      const { rows: locked } = await client.query(
        "SELECT * FROM payments WHERE id = $1 AND user_id IS NULL AND reference_type = 'booking' FOR UPDATE", [found.id]
      );
      const payment = locked[0];
      if (!payment) throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      if (payment.status === 'captured') return payment;
      if (!['created', 'authorized'].includes(payment.status)) throw new AppError(409, 'This order can no longer be paid.', 'ORDER_CLOSED');
      await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [payment.reference_id]);
      const current = await loadGuestBooking(payment.reference_id, token, client);
      if (!current || current.status !== 'confirmed') throw new AppError(409, 'This event is no longer open for payment.', 'BOOKING_NOT_CONFIRMED');
      const balance = await bookingBalance(client, payment.reference_id);
      if (payment.amount_paise > balance.balance) {
        throw new AppError(409, 'The event balance has changed. Please start a new payment.', 'OVERPAYMENT');
      }
      const { rows: seq } = await client.query("SELECT nextval('receipt_seq') AS seq");
      const receiptNo = formatReceiptNo(seq[0].seq);
      const { rows: updated } = await client.query(
        `UPDATE payments SET status = 'captured', receipt_no = $2, payment_method = $3,
          gateway_payment_id = $4, paid_at = now(), updated_at = now() WHERE id = $1 RETURNING *`,
        [payment.id, receiptNo, paymentMethod, gatewayPaymentId]
      );
      await logPaymentEvent(client, payment.id, 'payment.captured', payment.status, 'captured', {
        gatewayOrderId, gatewayPaymentId, paymentMethod, receiptNo, signatureVerified: true,
      });
      await recordBookingPayment(client, {
        bookingId: payment.reference_id, amountPaise: payment.amount_paise, method: 'online',
        referenceNo: gatewayPaymentId, note: `Online (${paymentMethod})`, paymentId: payment.id, receiptNo,
      });
      return updated[0];
    });
    res.set('Cache-Control', 'no-store');
    sendData(res, { payment: toPayment(captured), booking: await loadBooking(captured.reference_id) });
  })
);

router.use(requireAuth, requireRole('member'));

// A UPI QR prefills the live unpaid balance. It does not capture or verify a
// payment; the office records the receipt after checking its UPI statement.
router.get(
  '/room-qr/:bookingId',
  asyncHandler(async (req, res) => {
    const bookingId = req.params.bookingId;
    if (!isUuid(bookingId)) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    const booking = await loadBooking(bookingId);
    if (!booking || booking.userId !== req.user.id) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    if (booking.bookingType !== 'room' || !['pending', 'confirmed'].includes(booking.status)) {
      throw new AppError(409, 'Only an active or pending room booking has a payment QR.', 'NOT_PAYABLE');
    }
    if (booking.balancePaise <= 0) throw new AppError(409, 'This booking is already fully paid.', 'ALREADY_PAID');
    const settings = await getSettings();
    if (!settings.upi_payee_vpa || !settings.upi_payee_name) {
      throw new AppError(503, 'UPI QR payment has not been configured by the office.', 'UPI_NOT_CONFIGURED');
    }
    const upiUri = roomUpiUri({
      vpa: settings.upi_payee_vpa, payeeName: settings.upi_payee_name,
      reference: booking.reference, amountPaise: booking.balancePaise,
    });
    res.set('Cache-Control', 'private, no-store');
    sendData(res, {
      bookingId: booking.id,
      reference: booking.reference,
      amountPaise: booking.balancePaise,
      totalAmountPaise: booking.totalAmountPaise,
      paidPaise: booking.paidPaise,
      latestReceiptNo: booking.payments?.[booking.payments.length - 1]?.receiptNo || null,
      payeeName: settings.upi_payee_name,
      payeeVpa: settings.upi_payee_vpa,
      upiUri,
    });
  })
);

// ------------------------------------------------------------------ orders
router.post(
  '/orders',
  asyncHandler(async (req, res) => {
    await assertGatewayOn();

    const { bookingId } = req.body ?? {};
    if (!isUuid(bookingId)) throw new AppError(400, 'bookingId is invalid.', 'VALIDATION');

    const headerKey = str(req.get('Idempotency-Key'));
    if (headerKey.length > 200) throw new AppError(400, 'Idempotency-Key is too long.', 'VALIDATION');
    // Scoped per user so one user's key can never collide with (or replay) another's.
    const idempotencyKey = headerKey ? `${req.user.id}:${headerKey}` : `auto:${crypto.randomUUID()}`;

    const replay = async () => {
      const { rows } = await query('SELECT * FROM payments WHERE idempotency_key = $1', [idempotencyKey]);
      const existing = rows[0];
      if (!existing) return null;
      if (existing.reference_id !== bookingId.toLowerCase()) {
        throw new AppError(422, 'This Idempotency-Key was already used for a different request.', 'IDEMPOTENCY_MISMATCH');
      }
      return existing;
    };

    if (headerKey) {
      const existing = await replay();
      if (existing) return sendData(res, buildOrderResponse(existing), 200);
    }

    // ---- server-side amount: always the booking's remaining balance ----
    const booking = await loadBooking(bookingId);
    if (!booking || booking.userId !== req.user.id) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    if (booking.bookingType === 'room') throw new AppError(403, 'Room bookings use the UPI QR payment flow.', 'NOT_PAYABLE');
    if (booking.status !== 'confirmed') {
      throw new AppError(409, 'Only a confirmed booking can be paid for.', 'BOOKING_NOT_CONFIRMED');
    }
    if (booking.balancePaise <= 0) throw new AppError(409, 'This booking is already fully paid.', 'ALREADY_PAID');

    const title = `Booking ${booking.reference} - ${booking.facilities.map((f) => f.name).join(', ')}`;
    const gatewayOrderId = `order_keb_${crypto.randomBytes(12).toString('hex')}`;
    let payment;
    try {
      payment = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO payments
             (idempotency_key, user_id, reference_type, reference_id, reference_title,
              amount_paise, gateway_order_id, status)
           VALUES ($1, $2, 'booking', $3, $4, $5, $6, 'created')
           RETURNING *`,
          [idempotencyKey, req.user.id, bookingId, title, booking.balancePaise, gatewayOrderId]
        );
        await logPaymentEvent(client, rows[0].id, 'order.created', null, 'created', {
          bookingId,
          amountPaise: booking.balancePaise,
        });
        return rows[0];
      });
    } catch (err) {
      // Two concurrent requests with the same key: the loser replays the winner's order.
      if (err.code === '23505' && err.constraint === 'payments_idempotency_key_key') {
        const existing = await replay();
        if (existing) return sendData(res, buildOrderResponse(existing), 200);
      }
      throw err;
    }

    sendData(res, buildOrderResponse(payment), 201);
  })
);

// ------------------------------------------------ membership fee (applicant)
// The amount is never taken from the browser: it is the fee the office fixed when it approved the application.
router.post(
  '/membership-order',
  asyncHandler(async (req, res) => {
    await assertGatewayOn();
    const { rows } = await query(
      'SELECT id, reference, status, total_fee_paise FROM membership_applications WHERE user_id = $1 AND status <> \'rejected\' ORDER BY created_at DESC LIMIT 1',
      [req.user.id]
    );
    const app = rows[0];
    if (!app || app.status !== 'approved' || req.user.account_status !== 'payment_due') {
      throw new AppError(409, 'There is no membership fee waiting to be paid on your account.', 'NOT_PAYABLE');
    }
    const amount = Number(app.total_fee_paise);

    // Pressing Pay twice (or reloading) reuses the unpaid order instead of piling up new ones.
    const { rows: open } = await query(
      `SELECT * FROM payments
        WHERE user_id = $1 AND reference_type = 'membership' AND reference_id = $2
          AND status IN ('created', 'authorized') AND amount_paise = $3
        ORDER BY created_at DESC LIMIT 1`,
      [req.user.id, app.id, amount]
    );
    if (open[0]) return sendData(res, buildOrderResponse(open[0]), 200);

    const gatewayOrderId = `order_keb_${crypto.randomBytes(12).toString('hex')}`;
    const payment = await withTransaction(async (client) => {
      const { rows: created } = await client.query(
        `INSERT INTO payments (idempotency_key, user_id, reference_type, reference_id, reference_title, amount_paise, gateway_order_id, status)
         VALUES ($1, $2, 'membership', $3, $4, $5, $6, 'created') RETURNING *`,
        [`auto:${crypto.randomUUID()}`, req.user.id, app.id, `Membership fee - ${app.reference}`, amount, gatewayOrderId]
      );
      await logPaymentEvent(client, created[0].id, 'order.created', null, 'created', { applicationId: app.id, amountPaise: amount });
      return created[0];
    });
    sendData(res, buildOrderResponse(payment), 201);
  })
);

// ------------------------------------------------------------------ verify
router.post(
  '/verify',
  asyncHandler(async (req, res) => {
    await assertGatewayOn();

    const body = req.body ?? {};
    const gatewayOrderId = str(body.gatewayOrderId);
    const gatewayPaymentId = str(body.gatewayPaymentId);
    const signature = str(body.signature);
    const paymentMethod = body.paymentMethod === undefined ? 'UPI' : str(body.paymentMethod);

    if (!gatewayOrderId || !gatewayPaymentId || !signature) {
      throw new AppError(400, 'gatewayOrderId, gatewayPaymentId and signature are required.', 'VALIDATION');
    }
    if (gatewayOrderId.length > 100 || gatewayPaymentId.length > 100 || signature.length > 200) {
      throw new AppError(400, 'Payment details are malformed.', 'VALIDATION');
    }
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      throw new AppError(400, `paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}.`, 'VALIDATION');
    }

    // Only the owner of an order may verify it.
    const { rows: found } = await query(
      'SELECT id, status FROM payments WHERE gateway_order_id = $1 AND user_id = $2',
      [gatewayOrderId, req.user.id]
    );
    if (!found[0]) throw new AppError(404, 'Order not found.', 'NOT_FOUND');

    // ---- cryptographic check (constant time) ----
    const expected = computePaymentSignature(gatewayOrderId, gatewayPaymentId);
    if (!safeEqual(expected, signature)) {
      try {
        await logPaymentEvent(pool, found[0].id, 'payment.signature_failed', found[0].status, found[0].status, {
          gatewayPaymentId,
        });
      } catch (logErr) {
        console.error('[payments] Could not log signature failure:', logErr.message);
      }
      throw new AppError(400, 'Payment signature verification failed.', 'BAD_SIGNATURE');
    }

    // ---- ACID finalisation ----
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM payments WHERE id = $1 AND user_id = $2 FOR UPDATE', [
        found[0].id,
        req.user.id,
      ]);
      const payment = rows[0];

      // Already captured (retry / double click): return the same receipt, never issue a second one.
      if (payment.status === 'captured') return { payment };
      if (payment.status !== 'created' && payment.status !== 'authorized') {
        throw new AppError(409, 'This order can no longer be paid.', 'ORDER_CLOSED');
      }

      // Validate BEFORE taking a receipt number so a refused capture never leaves a gap in the sequence.
      if (payment.reference_type === 'membership') {
        const { rows: apps } = await client.query(
          'SELECT status, total_fee_paise, assigned_member_no FROM membership_applications WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [payment.reference_id, req.user.id]
        );
        if (!apps[0] || apps[0].status !== 'approved') {
          throw new AppError(409, 'There is no membership fee waiting to be paid on your account.', 'NOT_PAYABLE');
        }
        const taken = await client.query('SELECT 1 FROM member_register WHERE UPPER(member_no) = UPPER($1)', [apps[0].assigned_member_no]);
        if (taken.rows[0]) {
          throw new AppError(409, 'Your Life Membership ID is already in use. Please contact the office; you have not been charged.', 'CONFLICT');
        }
        if (Number(apps[0].total_fee_paise) !== Number(payment.amount_paise)) {
          throw new AppError(409, 'The membership fee has changed since this order was created. Please start a new payment.', 'FEE_CHANGED');
        }
      } else {
        // Lock the booking so its balance cannot change while we capture.
        await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [payment.reference_id]);
        const bal = await bookingBalance(client, payment.reference_id);
        if (bal.status !== 'confirmed') {
          throw new AppError(409, 'This booking is no longer open for payment.', 'BOOKING_NOT_CONFIRMED');
        }
        if (payment.amount_paise > bal.balance) {
          throw new AppError(409, 'The booking balance has changed since this order was created. Please start a new payment.', 'OVERPAYMENT');
        }
      }

      const { rows: seq } = await client.query("SELECT nextval('receipt_seq') AS seq");
      const receiptNo = formatReceiptNo(seq[0].seq);

      const { rows: updated } = await client.query(
        `UPDATE payments
            SET status = 'captured', receipt_no = $2, payment_method = $3,
                gateway_payment_id = $4, paid_at = now(), updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [payment.id, receiptNo, paymentMethod, gatewayPaymentId]
      );

      await logPaymentEvent(client, payment.id, 'payment.captured', payment.status, 'captured', {
        gatewayOrderId,
        gatewayPaymentId,
        paymentMethod,
        receiptNo,
        signatureVerified: true,
      });

      if (payment.reference_type === 'membership') {
        // The money is received, but the person only becomes a member when an admin verifies the payment.
        await client.query("UPDATE membership_applications SET status = 'paid' WHERE id = $1 AND status = 'approved'", [payment.reference_id]);
        await audit(client, req.user, 'membership.payment_received', 'membership_application', payment.reference_id, { receiptNo, amountPaise: payment.amount_paise });
        return { payment: updated[0], membership: { status: 'paid', receiptNo, awaitingVerification: true } };
      }

      // Throws (and rolls the capture back) if the balance changed or the booking is no longer payable.
      await recordBookingPayment(client, {
        bookingId: payment.reference_id,
        amountPaise: payment.amount_paise,
        method: 'online',
        referenceNo: gatewayPaymentId,
        note: `Online (${paymentMethod})`,
        paymentId: payment.id,
        receiptNo,
      });
      return { payment: updated[0] };
    });

    if (result.payment.reference_type === 'membership') {
      return sendData(res, { payment: toPayment(result.payment), membership: result.membership ?? null });
    }
    const booking = await loadBooking(result.payment.reference_id);
    sendData(res, { payment: toPayment(result.payment), booking });
  })
);

// ----------------------------------------------------------------- history
router.get(
  '/my-history',
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    sendData(res, rows.map(toPayment));
  })
);

export default router;
