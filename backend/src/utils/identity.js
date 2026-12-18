import crypto from 'node:crypto';
import { AppError } from './helpers.js';

/**
 * Aadhaar and PAN handling.
 *
 * The numbers are never stored in the clear:
 *   enc   AES-256-GCM ciphertext  (IDENTITY_ENC_KEY)      -> "iv.tag.cipher", base64url parts
 *   hash  HMAC-SHA256 hex          (IDENTITY_HMAC_SECRET)  -> lets the database refuse duplicates
 *   last4 the only part ever shown to an admin
 * The API never sends a stored number back to the browser.
 */

function keys() {
  const enc = Buffer.from(process.env.IDENTITY_ENC_KEY || '', 'base64');
  const mac = process.env.IDENTITY_HMAC_SECRET || '';
  if (enc.length !== 32 || mac.length < 32) {
    throw new AppError(503, 'Aadhaar/PAN storage is not configured on the server (IDENTITY_ENC_KEY, IDENTITY_HMAC_SECRET).', 'NOT_CONFIGURED');
  }
  return { enc, mac };
}

// ---- Verhoeff checksum (the check digit built into every Aadhaar number) ----
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
export function verhoeffValid(digits) {
  let c = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i += 1) c = D[c][P[i % 8][Number(rev[i])]];
  return c === 0;
}

/** Returns the 12-digit Aadhaar number (spaces/dashes allowed in the input) or throws. */
export function parseAadhaar(input) {
  const v = String(input ?? '').replace(/[\s-]/g, '');
  if (!/^[0-9]{12}$/.test(v)) throw new AppError(400, 'Aadhaar must contain exactly 12 digits.', 'VALIDATION');
  if (!/^[2-9]/.test(v)) throw new AppError(400, 'Aadhaar must start with a digit from 2 to 9. Check the first digit.', 'VALIDATION');
  if (!verhoeffValid(v)) throw new AppError(400, 'Aadhaar check digit does not match. Recheck the number on the card.', 'VALIDATION');
  return v;
}

/** Returns the PAN in capitals (format AAAAA9999A) or throws. */
export function parsePan(input) {
  const v = String(input ?? '').replace(/\s/g, '').toUpperCase();
  // 4th letter is the holder type: P person, C company, H HUF, F firm, A AOP, T trust, B BOI, L local authority, J juridical, G government
  if (!/^[A-Z]{3}[PCHFATBLJG][A-Z][0-9]{4}[A-Z]$/.test(v)) {
    throw new AppError(400, 'Enter a valid 10-character PAN, for example ABCPD1234F.', 'VALIDATION');
  }
  return v;
}

const b64 = (buf) => buf.toString('base64url');

export function encryptValue(plain) {
  const { enc } = keys();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', enc, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${b64(iv)}.${b64(cipher.getAuthTag())}.${b64(body)}`;
}

/** Not used by any route yet: there is deliberately no way to read a number back through the API. */
export function decryptValue(token) {
  const { enc } = keys();
  const [iv, tag, body] = String(token).split('.').map((p) => Buffer.from(p, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', enc, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

/** Keyed hash, namespaced per kind so an Aadhaar can never collide with a PAN. */
export function hashValue(kind, plain) {
  const { mac } = keys();
  return crypto.createHmac('sha256', mac).update(`${kind}:${plain}`).digest('hex');
}

/** The three stored columns for one number. */
export function protect(kind, plain) {
  return { enc: encryptValue(plain), hash: hashValue(kind, plain), last4: plain.slice(-4) };
}

export const maskAadhaar = (last4) => (last4 ? `XXXX XXXX ${last4}` : '');
export const maskPan = (last4) => (last4 ? `XXXXXX${last4}` : '');
