import { AppError, normalizeEmail, isEmail, requiredDate, requiredText, todayISO } from './helpers.js';
import { parseAadhaar, parsePan, protect } from './identity.js';
import { parseMobile, parsePhone } from './profile.js';

// These bounds match the member register's table constraints, so an approved application can always be filed.
const DOB_MIN = '1920-01-01';
const DOB_MAX = '2010-12-31';

/**
 * Validate the membership application form (shared by "apply without an account" and "apply from my account").
 * Returns clean values; throws a 400 AppError naming the first problem.
 * `emailFrom` is given when the email comes from an existing account instead of the form.
 */
export function readApplicationForm(b, file, { emailFrom = null } = {}) {
  const today = todayISO();
  const f = {
    fullName: requiredText(b.fullName, 'Name of the officer', 2, 100).toUpperCase(), // block letters
    designation: requiredText(b.designation, 'Designation', 2, 100),
    workplace: requiredText(b.workplace, 'Place of working', 2, 150),
    qualification: requiredText(b.qualification, 'Academic qualification', 2, 150),
    dateOfBirth: requiredDate(b.dateOfBirth, 'Date of birth'),
    serviceJoiningDate: requiredDate(b.serviceJoiningDate, 'Date of entry into service'),
    aaoReportingDate: requiredDate(b.aaoReportingDate, 'Date of reporting as Assistant Accounts Officer'),
    email: emailFrom ?? normalizeEmail(b.email),
    officeAddress: requiredText(b.officeAddress, 'Office address', 3, 400),
    officePhone: parsePhone(b.officePhone, 'Office phone'),
    officeMobile: parseMobile(b.officeMobile, 'Office mobile'),
    residentialAddress: requiredText(b.residentialAddress, 'Residential address', 5, 400),
    residentialPhone: parsePhone(b.residentialPhone, 'Residence phone'),
    mobile: parseMobile(b.mobile, 'Mobile number'),
    declarationPlace: requiredText(b.declarationPlace, 'Place', 2, 100),
    declarationDate: requiredDate(b.declarationDate, 'Date of declaration'),
    signatureName: requiredText(b.signatureName, 'Signature (type your full name)', 2, 100),
    aadhaar: parseAadhaar(b.aadhaar),
    pan: parsePan(b.pan),
  };
  const bad = (m) => { throw new AppError(400, m, 'VALIDATION'); };
  if (!isEmail(f.email)) bad('Enter a valid email address.');
  if (!f.officePhone) bad('Office phone number (with STD code) is required.');
  if (!f.officeMobile) bad('Office mobile number is required.');
  if (!f.residentialPhone) bad('Residential phone number (with STD code) is required.');
  if (!f.mobile) bad('Mobile number is required.');
  if (String(b.declarationAccepted) !== 'true') bad('You must accept the declaration to apply.');
  if (f.dateOfBirth < DOB_MIN || f.dateOfBirth > DOB_MAX || f.dateOfBirth >= today) bad('Enter a valid date of birth.');
  if (f.serviceJoiningDate <= f.dateOfBirth || f.serviceJoiningDate > today || f.serviceJoiningDate < '1940-01-01') {
    bad('Date of entry into service is not valid.');
  }
  if (f.aaoReportingDate < f.serviceJoiningDate || f.aaoReportingDate > today) {
    bad('Date of reporting as Assistant Accounts Officer is not valid.');
  }
  if (f.declarationDate > today) bad('Declaration date cannot be in the future.');
  if (!file) bad('A passport-size photo is required.');
  f.aadhaarP = protect('aadhaar', f.aadhaar);
  f.panP = protect('pan', f.pan);
  return f;
}

export const DUPLICATE_MESSAGE =
  'An account or application with this email, Aadhaar or PAN already exists. If it is yours, please log in instead.';

/** Is this Aadhaar/PAN already in a live application or on the register? (A rejected application does not count.) */
export async function identityInUse(client, aadhaarHash, panHash, ignoreUserId = null) {
  const { rows } = await client.query(
    `SELECT 1 FROM membership_applications
      WHERE status IN ('submitted', 'approved', 'paid', 'completed') AND (aadhaar_hash = $1 OR pan_hash = $2)
        AND ($3::uuid IS NULL OR user_id IS DISTINCT FROM $3::uuid)
     UNION ALL SELECT 1 FROM member_identity WHERE aadhaar_hash = $1 OR pan_hash = $2`,
    [aadhaarHash, panHash, ignoreUserId]
  );
  return Boolean(rows[0]);
}

export async function insertApplication(client, { reference, userId, f, photoRel }) {
  await client.query(
    `INSERT INTO membership_applications
       (reference, user_id, full_name, designation, workplace, qualification, date_of_birth, service_joining_date,
        aao_reporting_date, email, office_address, office_phone, office_mobile, residential_address, residential_phone,
        mobile, photo_path, declaration_accepted, declaration_place, declaration_date, signature_name,
        aadhaar_enc, aadhaar_last4, aadhaar_hash, pan_enc, pan_last4, pan_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
    [reference, userId, f.fullName, f.designation, f.workplace, f.qualification, f.dateOfBirth, f.serviceJoiningDate,
     f.aaoReportingDate, f.email, f.officeAddress, f.officePhone, f.officeMobile, f.residentialAddress, f.residentialPhone,
     f.mobile, photoRel, f.declarationPlace, f.declarationDate, f.signatureName,
     f.aadhaarP.enc, f.aadhaarP.last4, f.aadhaarP.hash, f.panP.enc, f.panP.last4, f.panP.hash]
  );
}
