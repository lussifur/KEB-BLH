import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { applicationLimiter } from '../middleware/rateLimiters.js';
import { AppError, asyncHandler, generateCode, sendData } from '../utils/helpers.js';
import { DUPLICATE_MESSAGE, identityInUse, insertApplication, readApplicationForm } from '../utils/applicationForm.js';
import { getSettings } from '../utils/settings.js';
import { removeStored, saveImage, uploadSingle } from '../utils/upload.js';

const router = Router();
router.use(requireAuth, requireRole('member'));

/**
 * The logged-in person's latest membership application: where it stands and what is owed.
 * Returns null for a normal user who has not applied yet.
 *
 *   submitted  waiting for the office
 *   approved   accepted: the Life Membership ID is issued and the fee is due
 *   paid       online payment received: waiting for an admin to verify it
 *   completed  a member
 *   rejected   not accepted: the person is a normal user again and may apply once more
 */
router.get(
  '/mine',
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `SELECT a.reference, a.status, a.assigned_member_no, a.fee_snapshot, a.total_fee_paise, a.decision_note,
              a.approval_date, a.receipt_no, a.created_at, p.paid_at, p.method,
              op.receipt_no AS online_receipt_no, op.paid_at AS online_paid_at
         FROM membership_applications a
         LEFT JOIN membership_fee_payments p ON p.application_id = a.id
         LEFT JOIN LATERAL (
           SELECT receipt_no, paid_at FROM payments
            WHERE reference_type = 'membership' AND reference_id = a.id AND status = 'captured'
            ORDER BY paid_at DESC LIMIT 1
         ) op ON TRUE
        WHERE a.user_id = $1
        ORDER BY a.created_at DESC LIMIT 1`,
      [req.user.id]
    );
    const a = rows[0];
    if (!a) return sendData(res, null);
    const settings = await getSettings();
    sendData(res, {
      reference: a.reference,
      status: a.status,
      appliedAt: a.created_at,
      memberNo: a.status === 'rejected' ? null : a.assigned_member_no,
      feeLines: a.fee_snapshot ?? [],
      totalFeePaise: a.total_fee_paise === null ? null : Number(a.total_fee_paise),
      approvalDate: a.approval_date,
      decisionNote: a.decision_note,
      receiptNo: a.receipt_no || a.online_receipt_no || null,
      paidAt: a.paid_at || a.online_paid_at || null,
      paymentMethod: a.method || (a.online_receipt_no ? 'online' : null),
      onlinePaymentOn: Boolean(settings.payment_gateway_enabled),
    });
  })
);

// A normal user (signed up, or a rejected applicant) applies for membership from their own account.
router.post(
  '/apply',
  applicationLimiter,
  uploadSingle('photo'),
  asyncHandler(async (req, res) => {
    if (req.user.account_status !== 'applicant') {
      throw new AppError(409, 'Your account is not a normal user account, so it cannot apply for membership.', 'BAD_STATE');
    }
    const f = readApplicationForm(req.body ?? {}, req.file, { emailFrom: req.user.email });
    if (await identityInUse({ query }, f.aadhaarP.hash, f.panP.hash, req.user.id)) {
      throw new AppError(409, DUPLICATE_MESSAGE, 'CONFLICT');
    }
    const photo = await saveImage(req.file, 'private');
    const reference = generateCode('MA');
    try {
      await withTransaction(async (client) => {
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
        const open = await client.query("SELECT 1 FROM membership_applications WHERE user_id = $1 AND status <> 'rejected'", [req.user.id]);
        if (open.rows[0]) throw new AppError(409, 'You already have a membership application in progress.', 'CONFLICT');
        await insertApplication(client, { reference, userId: req.user.id, f, photoRel: photo.rel });
        await client.query(
          `UPDATE users SET status_reason = '', phone = $2, official_phone = $3, designation = $4, workplace = $5,
                  date_of_birth = $6, residential_address = $7, photo_path = $8, updated_at = now() WHERE id = $1`,
          [req.user.id, f.mobile, f.officeMobile, f.designation, f.workplace, f.dateOfBirth, f.residentialAddress, photo.rel]
        );
      });
    } catch (err) {
      await removeStored(photo.rel);
      if (err.code === '23505') throw new AppError(409, DUPLICATE_MESSAGE, 'CONFLICT');
      throw err;
    }
    sendData(res, { reference, message: 'Application received. The office will review it; you will see the result on your dashboard.' }, 201);
  })
);

export default router;
