import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { guestBookingLimiter, guestPaymentLimiter } from '../middleware/rateLimiters.js';
import {
  AppError,
  asyncHandler,
  isEmail,
  isPhone,
  isUuid,
  normalizeEmail,
  optionalText,
  requiredText,
  sendData,
  str,
} from '../utils/helpers.js';
import {
  conflictError,
  findConflicts,
  insertBooking,
  loadBooking,
  loadGuestBooking,
  loadBookings,
  lockFacilities,
  newGuestAccessToken,
  priceStay,
  resolveFacilities,
  validateStay,
} from '../utils/bookings.js';
import { checkDues, duesMessage } from '../utils/dues.js';
import { getSettings } from '../utils/settings.js';

const router = Router();

const NOT_ACTIVE_MESSAGES = {
  pending: 'Your account is waiting to be verified by an authorized official. You can book once it is verified.',
  review: 'Your registration is under office review. You can book once it is verified.',
  rejected: 'Your registration was not approved, so bookings are not available. Please contact the office.',
  applicant: 'Only members can book rooms and halls. Apply for membership from your dashboard; you can book once it is approved, paid and verified by the office.',
  payment_due: 'Your application is approved. Please pay the membership fee from your dashboard; you can book once the office has verified your payment.',
};

// ------------------------------------------------ member booking (needs login)
router.post(
  '/',
  requireAuth,
  requireRole('member'),
  asyncHandler(async (req, res) => {
    const user = req.user;
    if (user.account_status !== 'active') {
      const reason = user.status_reason ? ` (${user.status_reason})` : '';
      throw new AppError(403, `${NOT_ACTIVE_MESSAGES[user.account_status] || 'Your account cannot book.'}${reason}`, 'ACCOUNT_NOT_ACTIVE');
    }

    const body = req.body ?? {};
    const { start, end, days } = validateStay(body.startsAt, body.endsAt);
    const purpose = optionalText(body.purpose, 'Purpose', 300);
    const settings = await getSettings();

    const result = await withTransaction(async (client) => {
      const facilities = await resolveFacilities(client, body, settings);
      const price = priceStay(facilities, days, settings.member_discount_percent);
      const common = {
        applicantType: 'member', userId: user.id, bookingType: body.bookingType, purpose,
        start, end, price, discountPercent: settings.member_discount_percent, facilities,
      };

      // Dues check at booking time. A confirmed overdue balance rejects the booking automatically.
      const dues = await checkDues(user.member_no, client);
      if (dues.state === 'overdue') {
        const reason = duesMessage(dues);
        const id = await insertBooking(client, { ...common, status: 'rejected', statusReason: reason, autoRejected: true });
        return { id, autoRejected: true, message: reason };
      }

      await lockFacilities(client, facilities.map((f) => f.id));
      const conflicts = await findConflicts(client, facilities.map((f) => f.id), start, end);
      if (conflicts.length) throw conflictError(conflicts);

      const needsReview = dues.state !== 'clear'; // ID missing or dues record unavailable
      const id = await insertBooking(client, { ...common, needsDuesReview: needsReview });
      return {
        id,
        autoRejected: false,
        message: needsReview
          ? duesMessage(dues)
          : 'Your booking request has been submitted. The office will review availability and confirm it.',
      };
    });

    const booking = await loadBooking(result.id);
    sendData(res, { booking, autoRejected: result.autoRejected, message: result.message }, 201);
  })
);

// ---------------------------------- public guest room application (no login)
router.post(
  '/guest',
  guestBookingLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const guestName = requiredText(body.name, 'Name', 2, 100);
    const guestPhone = str(body.phone);
    const guestEmail = normalizeEmail(body.email);
    const guestOrganization = optionalText(body.organization, 'Organization', 150);
    const purpose = optionalText(body.purpose, 'Purpose', 300);
    if (!guestPhone || !isPhone(guestPhone)) throw new AppError(400, 'Enter a valid phone number.', 'VALIDATION');
    if (guestEmail && !isEmail(guestEmail)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');

    const { start, end, days } = validateStay(body.startsAt, body.endsAt);
    const settings = await getSettings();
    const guestAccess = newGuestAccessToken();

    const id = await withTransaction(async (client) => {
      const facilities = await resolveFacilities(client, body, settings);
      await lockFacilities(client, facilities.map((f) => f.id));
      const conflicts = await findConflicts(client, facilities.map((f) => f.id), start, end);
      if (conflicts.length) throw conflictError(conflicts);

      // Public guests always pay the full public rate (no discount).
      const price = priceStay(facilities, days, 0);
      return insertBooking(client, {
        applicantType: 'guest', guestName, guestPhone, guestEmail, guestOrganization,
        bookingType: body.bookingType, purpose, start, end, price, discountPercent: 0, facilities,
        guestTokenHash: guestAccess.hash,
      });
    });

    const booking = await loadBooking(id);
    sendData(
      res,
      {
        booking,
        guestAccessToken: guestAccess.token,
        message: `Application received. Your reference is ${booking.reference}. The office will check availability (8:00 AM to 6:00 PM) and contact you on ${guestPhone}.`,
      },
      201
    );
  })
);

// The token is shown only once after a guest applies; it is kept in their private link.
router.post(
  '/guest/:id/access',
  guestPaymentLimiter,
  asyncHandler(async (req, res) => {
    const booking = await loadGuestBooking(req.params.id, str(req.body?.guestAccessToken));
    if (!booking) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    res.set('Cache-Control', 'no-store');
    sendData(res, booking);
  })
);

// -------------------------------------------------------------- my bookings
router.get(
  '/mine',
  requireAuth,
  requireRole('member'),
  asyncHandler(async (req, res) => {
    sendData(res, await loadBookings('b.user_id = $1', [req.user.id]));
  })
);

router.get(
  '/:id',
  requireAuth,
  requireRole('member'),
  asyncHandler(async (req, res) => {
    const booking = isUuid(req.params.id) ? await loadBooking(req.params.id) : null;
    if (!booking || booking.userId !== req.user.id) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    sendData(res, booking);
  })
);

router.post(
  '/:id/cancel',
  requireAuth,
  requireRole('member'),
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new AppError(404, 'Booking not found.', 'NOT_FOUND');
    const { rowCount } = await query(
      `UPDATE bookings SET status = 'cancelled', status_reason = 'Cancelled by the member', decided_at = now()
        WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
      [req.params.id, req.user.id]
    );
    if (!rowCount) {
      throw new AppError(409, 'Only a pending request can be cancelled here. Please contact the office.', 'NOT_CANCELLABLE');
    }
    sendData(res, await loadBooking(req.params.id));
  })
);

export default router;
