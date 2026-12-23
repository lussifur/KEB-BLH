import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { authLimiter, loginLimiter, sensitiveAuthLimiter } from '../middleware/rateLimiters.js';
import {
  AppError,
  USER_COLUMNS,
  asyncHandler,
  isEmail,
  isPhone,
  normalizeEmail,
  optionalText,
  requiredDate,
  requiredText,
  safeEqual,
  sendData,
  sha256,
  str,
  todayISO,
  toPublicUser,
} from '../utils/helpers.js';
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  createRefreshToken,
  setRefreshCookie,
  signAccessToken,
  verifyRefreshToken,
} from '../utils/tokens.js';
import { removeStored, saveImage, sendStoredImage, uploadSingle } from '../utils/upload.js';

const router = Router();
router.use(authLimiter);

const BCRYPT_ROUNDS = 12;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72; // bcrypt only uses the first 72 bytes
// The legacy register includes one- and two-digit L.M. numbers.
const MEMBER_NO_RE = /^[A-Z0-9][A-Z0-9/-]{0,29}$/;
const LEGACY_MEMBER_NO_RE = /^(?:L\.?\s*M\.?\s*(?:NO\.?|NUMBER)?\s*[-:/#]?\s*)?0*(\d{1,30})$/;
const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;
const REFRESH_GRACE_MS = 10_000; // tolerate concurrent / retried refresh calls with the same cookie

// Compared against when the account does not exist, so response time doesn't reveal it.
const DUMMY_HASH = bcrypt.hashSync('keb-timing-equaliser', BCRYPT_ROUNDS);

// The imported register stores older L.M. numbers as digits (for example 123),
// while people often enter them as LM-123 or L.M. No. 123. Prefer an exact ID
// first so a newer, genuinely prefixed ID never resolves to a different member.
const memberNoCandidates = (value) => {
  const raw = str(value).toUpperCase();
  const legacy = LEGACY_MEMBER_NO_RE.exec(raw);
  const number = legacy?.[1];
  const normalized = number ? String(BigInt(number)) : null;
  return normalized && normalized !== raw ? [raw, normalized] : [raw];
};

const validMemberNoInput = (value) => MEMBER_NO_RE.test(value) || LEGACY_MEMBER_NO_RE.test(value);
const registerDuesState = (member) => !member ? 'not_found'
  : member.dues_status === 'overdue' ? 'overdue'
    : member.dues_status === 'clear' ? 'clear' : 'unavailable';

const findRegisterMember = async (value) => {
  const candidates = memberNoCandidates(value);
  const { rows } = await query(
    `SELECT member_no, full_name, designation, workplace, dues_status, date_of_birth::text AS date_of_birth,
            residential_address, office_phone, office_mobile, email, mobile
       FROM member_register
      WHERE is_active AND UPPER(member_no) = ANY($1::text[])
      ORDER BY array_position($1::text[], UPPER(member_no)) LIMIT 1`,
    [candidates]
  );
  return rows[0] || null;
};

const validatePassword = (pw) => {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) {
    throw new AppError(400, `Password must be at least ${PASSWORD_MIN} characters.`, 'VALIDATION');
  }
  if (pw.length > PASSWORD_MAX) {
    throw new AppError(400, `Password must be at most ${PASSWORD_MAX} characters.`, 'VALIDATION');
  }
};

const validatePhone = (phone, label = 'Phone number') => {
  if (!isPhone(phone)) throw new AppError(400, `Enter a valid ${label.toLowerCase()}.`, 'VALIDATION');
};

/** Find a live account by email or Life Membership ID (both case-insensitive). */
const findUserByIdentifier = async (identifier) => {
  const candidates = memberNoCandidates(identifier);
  const { rows } = await query(
    `SELECT * FROM users
      WHERE deleted_at IS NULL
        AND (LOWER(email) = LOWER($1) OR UPPER(member_no) = ANY($2::text[]))
      ORDER BY CASE WHEN LOWER(email) = LOWER($1) THEN 0 ELSE array_position($2::text[], UPPER(member_no)) END
      LIMIT 1`,
    [identifier, candidates]
  );
  return rows[0] || null;
};

/** Create + persist a refresh token, set the cookie, return a fresh access token. */
async function startSession(res, userId, role) {
  const refresh = createRefreshToken(userId);
  await query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
    userId,
    refresh.hash,
    refresh.expiresAt,
  ]);
  setRefreshCookie(res, refresh.token);
  return signAccessToken({ id: userId, role });
}

const DUES_CHECK_MESSAGES = {
  clear: 'Life Membership ID found. Your dues are clear.',
  overdue:
    'Life Membership ID found, but your dues are overdue. Bookings will be rejected until the dues are cleared at the office.',
  unavailable:
    'L.M. number found. You can register and set a password; the office will review your account because dues are not recorded yet.',
  not_found:
    'This Life Membership ID is not in the member register. You can still register; the office will review it.',
};

// ------------------------------------------------- check a Life Membership ID
router.post(
  '/check-member-id',
  sensitiveAuthLimiter,
  asyncHandler(async (req, res) => {
    const enteredMemberNo = str(req.body?.lifeMembershipId).toUpperCase();
    if (!validMemberNoInput(enteredMemberNo)) {
      throw new AppError(400, 'Enter a valid Life Membership ID.', 'VALIDATION');
    }
    res.set('Cache-Control', 'no-store');
    const dateOfBirth = requiredDate(req.body?.dateOfBirth, 'Date of birth');
    const member = await findRegisterMember(enteredMemberNo);
    const duesState = registerDuesState(member);
    // A member number alone is easy to guess. Return personal details only after a DOB match.
    if (!member || !member.date_of_birth || member.date_of_birth !== dateOfBirth) {
      const detail = member && !member.date_of_birth
        ? 'Saved details cannot be loaded because this record has no date of birth. Please complete the form manually.'
        : 'Saved details could not be verified. Check the Life Membership ID and date of birth, or complete the form manually.';
      return sendData(res, { state: duesState, message: `${DUES_CHECK_MESSAGES[duesState]} ${detail}`, profile: null });
    }
    const profile = {
      fullName: member.full_name || '',
      designation: member.designation || '',
      workplace: member.workplace || '',
      residentialAddress: member.residential_address || '',
      officialPhone: member.office_phone || member.office_mobile || '',
      email: member.email || '',
      phone: member.mobile || '',
    };
    const limitedRecord = !profile.workplace && !profile.residentialAddress && !profile.email && !profile.phone;
    sendData(res, {
      state: duesState,
      message: `${DUES_CHECK_MESSAGES[duesState]} ${limitedRecord
        ? 'The imported record contains only the name and designation. Those have been filled below; please enter your remaining details.'
        : 'Available saved details have been filled below. Please review them and complete any blanks.'}`,
      memberNo: member.member_no,
      profile,
    });
  })
);

// ---------------------------------------------- register an existing member
router.post(
  '/register',
  sensitiveAuthLimiter,
  uploadSingle('photo'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const fullName = requiredText(body.fullName, 'Full name', 2, 100);
    const designation = requiredText(body.designation, 'Designation', 2, 100);
    const workplace = requiredText(body.workplace, 'Place of work', 2, 150);
    const dateOfBirth = requiredDate(body.dateOfBirth, 'Date of birth');
    const residentialAddress = requiredText(body.residentialAddress, 'Residential address', 5, 300);
    const enteredMemberNo = str(body.lifeMembershipId).toUpperCase();
    const email = normalizeEmail(body.email);
    const phone = str(body.phone);
    const officialEmail = normalizeEmail(body.officialEmail);
    const officialPhone = str(body.officialPhone);
    const password = body.password;

    const minBirth = new Date(`${todayISO()}T00:00:00Z`);
    minBirth.setUTCFullYear(minBirth.getUTCFullYear() - 18);
    if (dateOfBirth > minBirth.toISOString().slice(0, 10) || dateOfBirth < '1900-01-01') {
      throw new AppError(400, 'Enter a valid date of birth (members must be adults).', 'VALIDATION');
    }
    if (!validMemberNoInput(enteredMemberNo)) throw new AppError(400, 'Enter a valid Life Membership ID.', 'VALIDATION');
    if (!isEmail(email)) throw new AppError(400, 'Enter a valid personal email address.', 'VALIDATION');
    if (officialEmail && !isEmail(officialEmail)) throw new AppError(400, 'Enter a valid official email.', 'VALIDATION');
    if (!phone) throw new AppError(400, 'Personal mobile number is required.', 'VALIDATION');
    validatePhone(phone, 'personal phone number');
    validatePhone(officialPhone, 'official phone number');
    validatePassword(password);
    if (!req.file) throw new AppError(400, 'A passport-size photo is required.', 'VALIDATION');

    // ---- match against the member register + dues ledger ----
    const registerRow = await findRegisterMember(enteredMemberNo);
    const memberNo = registerRow?.member_no || enteredMemberNo;
    const duesState = registerDuesState(registerRow);
    let accountStatus = 'pending'; // waits for an authorized official to verify
    let statusReason = '';
    if (duesState === 'not_found') {
      accountStatus = 'review';
      statusReason = 'Life Membership ID not found in the member register.';
    } else if (duesState === 'unavailable') {
      accountStatus = 'review';
      statusReason = 'Dues record unavailable.';
    }
    if (registerRow?.date_of_birth && registerRow.date_of_birth !== dateOfBirth) {
      accountStatus = 'review';
      statusReason = 'Date of birth does not match the member register.';
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const photo = await saveImage(req.file, 'private');

    let user;
    try {
      const { rows } = await query(
        `INSERT INTO users
           (member_no, full_name, email, phone, official_email, official_phone, designation, workplace,
            date_of_birth, residential_address, photo_path, password_hash, role, account_status, status_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'member',$13,$14)
         RETURNING ${USER_COLUMNS}`,
        [memberNo, fullName, email, phone, officialEmail, officialPhone, designation, workplace,
         dateOfBirth, residentialAddress, photo.rel, passwordHash, accountStatus, statusReason]
      );
      user = rows[0];
    } catch (err) {
      await removeStored(photo.rel);
      if (err.code === '23505') {
        throw new AppError(409, 'An account with this email or Life Membership ID already exists.', 'CONFLICT');
      }
      throw err;
    }

    let message =
      accountStatus === 'review'
        ? 'Registration received. Your Life Membership ID could not be fully matched in the member register, so it has been sent to the office for review. You can log in to follow the status.'
        : 'Registration received. An authorized KEB official will verify your account before you can make bookings. You can log in to follow the status.';
    if (duesState === 'overdue') {
      message += ' Note: your dues are currently overdue; bookings will be rejected until they are cleared at the office.';
    }
    sendData(res, { user: toPublicUser(user), message }, 201);
  })
);

// ----------------------------------------------- sign up as a normal user
// Anyone can create a free account. It is a normal (external) user: it cannot book or pay anything until
// the person applies for membership from the dashboard and is approved.
router.post(
  '/signup',
  sensitiveAuthLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const fullName = requiredText(body.fullName, 'Full name', 2, 100);
    const email = normalizeEmail(body.email);
    const phone = str(body.phone);
    const password = body.password;
    if (!isEmail(email)) throw new AppError(400, 'Enter a valid email address.', 'VALIDATION');
    if (!phone) throw new AppError(400, 'Mobile number is required.', 'VALIDATION');
    validatePhone(phone, 'mobile number');
    validatePassword(password);

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    let user;
    try {
      const { rows } = await query(
        `INSERT INTO users (full_name, email, phone, password_hash, role, account_status)
         VALUES ($1,$2,$3,$4,'member','applicant') RETURNING ${USER_COLUMNS}`,
        [fullName, email, phone, passwordHash]
      );
      user = rows[0];
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'An account with this email already exists. Please log in.', 'CONFLICT');
      throw err;
    }
    sendData(res, { user: toPublicUser(user), message: 'Account created. You can log in now. To become a member, apply for membership from your dashboard.' }, 201);
  })
);

// ------------------------------------------------------------------- login
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const identifier = str(body.identifier);
    const password = body.password;

    if (!identifier || typeof password !== 'string' || !password || password.length > 200) {
      throw new AppError(400, 'Life Membership ID / Email and password are required.', 'VALIDATION');
    }

    const user = await findUserByIdentifier(identifier);
    const passwordOk = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !passwordOk) {
      throw new AppError(401, 'Invalid Life Membership ID/Email or password.', 'INVALID_CREDENTIALS');
    }
    if (user.account_status === 'disabled') {
      throw new AppError(403, 'This account has been disabled. Please contact the office.', 'ACCOUNT_DISABLED');
    }

    const accessToken = await startSession(res, user.id, user.role);
    sendData(res, { accessToken, user: toPublicUser(user) });
  })
);

// ----------------------------------------------------------------- refresh
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE];
    if (!raw || !verifyRefreshToken(raw)) {
      if (raw) clearRefreshCookie(res);
      throw new AppError(401, 'No active session.', 'NO_SESSION');
    }
    const hash = sha256(raw);

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE', [hash]);
      const row = rows[0];
      if (!row || new Date(row.expires_at) <= new Date()) return { ok: false };

      if (row.revoked_at) {
        const withinGrace =
          row.replaced_by && Date.now() - new Date(row.revoked_at).getTime() <= REFRESH_GRACE_MS;
        if (!withinGrace) {
          // A rotated token being replayed later => possible theft. Kill every session for the user.
          if (row.replaced_by) {
            await client.query(
              'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
              [row.user_id]
            );
          }
          return { ok: false };
        }
      }

      const { rows: users } = await client.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL AND account_status <> 'disabled'`,
        [row.user_id]
      );
      if (!users[0]) return { ok: false };

      const next = createRefreshToken(row.user_id);
      const { rows: inserted } = await client.query(
        'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3) RETURNING id',
        [row.user_id, next.hash, next.expiresAt]
      );
      if (!row.revoked_at) {
        await client.query('UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1', [
          row.id,
          inserted[0].id,
        ]);
      }
      return { ok: true, user: users[0], token: next.token };
    });

    if (!result.ok) {
      clearRefreshCookie(res);
      throw new AppError(401, 'Session expired. Please log in again.', 'NO_SESSION');
    }

    setRefreshCookie(res, result.token);
    sendData(res, { accessToken: signAccessToken(result.user), user: toPublicUser(result.user) });
  })
);

// ------------------------------------------------------------------ logout
router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE];
    if (raw) {
      await query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
        sha256(raw),
      ]);
    }
    clearRefreshCookie(res);
    sendData(res, { message: 'Logged out.' });
  })
);

// ---------------------------------------------------------- password reset
router.post(
  '/password-reset/request',
  sensitiveAuthLimiter,
  asyncHandler(async (req, res) => {
    const identifier = str(req.body?.identifier);
    if (!identifier) throw new AppError(400, 'Enter your Life Membership ID or email.', 'VALIDATION');

    const user = await findUserByIdentifier(identifier);
    let devResetCode;

    if (user && user.account_status !== 'disabled') {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      await withTransaction(async (client) => {
        await client.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [
          user.id,
        ]);
        await client.query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
          user.id,
          sha256(`${user.id}:${code}`),
          new Date(Date.now() + RESET_CODE_TTL_MS),
        ]);
      });

      if (env.isProduction) {
        // No email/SMS provider is configured yet: plug delivery in here. Never log the code.
        console.warn(`[auth] Password reset code created for user ${user.id}, but no delivery channel is configured.`);
      } else {
        devResetCode = code; // sandbox convenience: the frontend displays it
      }
    }

    // Same response whether or not the account exists (no account enumeration).
    sendData(res, {
      message: 'If an account matches, a 6-digit reset code has been generated. It expires in 15 minutes.',
      ...(devResetCode ? { devResetCode } : {}),
    });
  })
);

router.post(
  '/password-reset/confirm',
  sensitiveAuthLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const identifier = str(body.identifier);
    const resetCode = str(body.resetCode);
    const newPassword = body.newPassword;

    if (!identifier) throw new AppError(400, 'Enter your Life Membership ID or email.', 'VALIDATION');
    validatePassword(newPassword);
    const invalid = new AppError(400, 'Invalid or expired reset code.', 'INVALID_RESET_CODE');
    if (!/^\d{6}$/.test(resetCode)) throw invalid;

    const user = await findUserByIdentifier(identifier);
    if (!user) throw invalid;

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const submittedHash = sha256(`${user.id}:${resetCode}`);

    const ok = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT * FROM password_resets
          WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1
          FOR UPDATE`,
        [user.id]
      );
      const row = rows[0];
      if (!row || row.attempts >= RESET_MAX_ATTEMPTS) return false;

      if (!safeEqual(row.token_hash, submittedHash)) {
        await client.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [row.id]);
        return false; // commit the attempt counter
      }

      await client.query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [user.id, newHash]);
      await client.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [row.id]);
      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
        user.id,
      ]);
      return true;
    });

    if (!ok) throw invalid;
    sendData(res, { message: 'Password updated! You can now log in.' });
  })
);

// ----------------------------------------------------------------- profile
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    sendData(res, { user: toPublicUser(req.user) });
  })
);

router.get(
  '/me/photo',
  requireAuth,
  asyncHandler(async (req, res) => {
    await sendStoredImage(res, req.user.photo_path);
  })
);

router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const u = req.user;
    const fullName = requiredText(body.fullName, 'Full name', 2, 100);
    const phone = body.phone === undefined ? u.phone : optionalText(body.phone, 'Phone', 20);
    const officialPhone =
      body.officialPhone === undefined ? u.official_phone : optionalText(body.officialPhone, 'Official phone', 20);
    const officialEmail =
      body.officialEmail === undefined ? u.official_email : normalizeEmail(body.officialEmail);
    const designation =
      body.designation === undefined ? u.designation : optionalText(body.designation, 'Designation', 100);
    const workplace = body.workplace === undefined ? u.workplace : optionalText(body.workplace, 'Place of work', 150);
    const residentialAddress =
      body.residentialAddress === undefined
        ? u.residential_address
        : optionalText(body.residentialAddress, 'Residential address', 300);

    validatePhone(phone);
    validatePhone(officialPhone, 'official phone number');
    if (officialEmail && !isEmail(officialEmail)) throw new AppError(400, 'Enter a valid official email.', 'VALIDATION');

    const { rows } = await query(
      `UPDATE users
          SET full_name = $2, phone = $3, official_phone = $4, official_email = $5, designation = $6,
              workplace = $7, residential_address = $8, updated_at = now()
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING ${USER_COLUMNS}`,
      [u.id, fullName, phone, officialPhone, officialEmail, designation, workplace, residentialAddress]
    );
    sendData(res, { user: toPublicUser(rows[0]), message: 'Profile details updated successfully!' });
  })
);

export default router;
