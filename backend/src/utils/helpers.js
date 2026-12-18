import crypto from 'node:crypto';

/** Error with an HTTP status that the error handler turns into { error: { message, code } }. */
export class AppError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Wrap an async route handler so rejections reach the error middleware. */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

/** Success envelope: the frontend reads `json.data`. */
export const sendData = (res, data, status = 200) => res.status(status).json({ data });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v);

const PHONE_RE = /^[0-9+()\-\s]{0,20}$/;
export const isPhone = (v) => typeof v === 'string' && PHONE_RE.test(v);

/** Trimmed string, or '' for anything that is not a string. */
export const str = (v) => (typeof v === 'string' ? v.trim() : '');

export const normalizeEmail = (v) => str(v).toLowerCase();

/** Validate a required text field's length and return it trimmed. */
export function requiredText(value, label, min, max) {
  const v = str(value);
  if (v.length < min || v.length > max) {
    throw new AppError(
      400,
      min <= 1 ? `${label} is required (max ${max} characters).` : `${label} must be ${min} to ${max} characters.`,
      'VALIDATION'
    );
  }
  return v;
}

/** Optional text field: '' allowed, otherwise max length enforced. */
export function optionalText(value, label, max) {
  const v = str(value);
  if (v.length > max) throw new AppError(400, `${label} must be ${max} characters or fewer.`, 'VALIDATION');
  return v;
}

/** Parse a YYYY-MM-DD string into a real calendar date; returns the same string or throws. */
export function requiredDate(value, label) {
  const v = str(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw new AppError(400, `${label} must be a valid date (YYYY-MM-DD).`, 'VALIDATION');
  }
  return v;
}

export const todayISO = () => new Date().toISOString().slice(0, 10);

/** Constant-time string comparison. */
export function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

/** Escape LIKE/ILIKE wildcards in user-supplied search text. */
export const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// Unambiguous alphabet (no 0/O/1/I) for human-readable reference codes.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateCode(prefix, length = 8) {
  let code = '';
  for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return `${prefix}-${code}`;
}

/** KEB-YYYY-XXXXXX from a sequence number. */
export const formatReceiptNo = (seq, date = new Date()) =>
  `KEB-${date.getFullYear()}-${String(seq).padStart(6, '0')}`;

export const ADMIN_ROLES = ['admin', 'master_admin'];
export const isAdminRole = (role) => ADMIN_ROLES.includes(role);

/** Columns selected whenever a user is loaded for the API. */
export const USER_COLUMNS = `id, member_no, full_name, email, phone, official_email, official_phone,
  designation, workplace, date_of_birth, residential_address, photo_path, role, account_status,
  status_reason, created_at`;

/** Camel-cased, password-free user object: the only user shape the API returns. */
export const toPublicUser = (row) => ({
  id: row.id,
  memberNo: row.member_no,
  fullName: row.full_name,
  email: row.email,
  phone: row.phone || '',
  officialEmail: row.official_email || '',
  officialPhone: row.official_phone || '',
  designation: row.designation || '',
  workplace: row.workplace || '',
  dateOfBirth: row.date_of_birth || null,
  residentialAddress: row.residential_address || '',
  role: row.role,
  accountStatus: row.account_status,
  statusReason: row.status_reason || '',
  hasPhoto: Boolean(row.photo_path),
  createdAt: row.created_at,
});
