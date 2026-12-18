import { pool } from '../config/db.js';

/**
 * Look a life membership ID up in the member register / dues ledger.
 *   clear        - found, no dues
 *   overdue      - found, confirmed overdue balance  -> bookings are rejected automatically
 *   unavailable  - found but the dues record is unavailable -> send to office review
 *   not_found    - ID is not in the register         -> send to office review
 */
export async function checkDues(memberNo, client = pool) {
  const { rows } = await client.query(
    `SELECT member_no, full_name, dues_status, dues_amount_paise, dues_note
       FROM member_register
      WHERE UPPER(member_no) = UPPER($1) AND is_active`,
    [memberNo || '']
  );
  const r = rows[0];
  if (!r) return { state: 'not_found' };
  if (r.dues_status === 'overdue') {
    return { state: 'overdue', amountPaise: r.dues_amount_paise, note: r.dues_note, registerName: r.full_name };
  }
  if (r.dues_status === 'clear') return { state: 'clear', registerName: r.full_name };
  return { state: 'unavailable', registerName: r.full_name };
}

const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN')}`;

/** Plain-language explanation shown to the member. */
export function duesMessage(dues) {
  switch (dues.state) {
    case 'overdue':
      return `Your booking could not be accepted because your association dues are overdue${
        dues.amountPaise ? ` (${rupees(dues.amountPaise)} outstanding)` : ''
      }. Please clear the dues at the office and apply again.`;
    case 'unavailable':
      return 'Your dues record is currently unavailable, so your request has been sent to the office for review.';
    case 'not_found':
      return 'Your Life Membership ID could not be found in the member register, so your request has been sent to the office for review.';
    default:
      return '';
  }
}
