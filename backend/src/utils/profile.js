import { AppError, requiredDate, str } from './helpers.js';

/** Blank -> null, so "not filled in yet" stays a real NULL in the database. */
export const nullable = (v) => (v === '' ? null : v);

/** 10 bare digits for a mobile number; tolerates +91, a leading 0, spaces and dashes. Blank -> null. */
export function parseMobile(value, label) {
  let d = str(String(value ?? '')).replace(/[\s()-]/g, '');
  if (d === '') return null;
  d = d.replace(/^\+?91(?=[0-9]{10}$)/, '').replace(/^0(?=[0-9]{10}$)/, '');
  if (!/^[0-9]{10}$/.test(d)) throw new AppError(400, `${label} must be a 10-digit mobile number.`, 'VALIDATION');
  return d;
}

/** Landline with STD code, 6-30 characters. Blank -> null. */
export function parsePhone(value, label) {
  const v = str(String(value ?? ''));
  if (v === '') return null;
  if (!/^[0-9+()\-\s/]{6,30}$/.test(v)) {
    throw new AppError(400, `${label} may contain digits, spaces and dashes only (6 to 30 characters), with the STD code.`, 'VALIDATION');
  }
  return v;
}

/** YYYY-MM-DD or blank (-> null). */
export function parseOptionalDate(value, label) {
  const v = str(String(value ?? ''));
  return v === '' ? null : requiredDate(v, label);
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // bcrypt only uses the first 72 bytes

export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) {
    throw new AppError(400, `Password must be at least ${PASSWORD_MIN} characters.`, 'VALIDATION');
  }
  if (pw.length > PASSWORD_MAX) {
    throw new AppError(400, `Password must be at most ${PASSWORD_MAX} characters.`, 'VALIDATION');
  }
}
