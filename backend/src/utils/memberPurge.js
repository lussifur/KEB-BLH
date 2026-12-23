import { AppError } from './helpers.js';

// The ID is shared by the member register and, when present, the login account.
// Some approved applications already have an ID before the account is activated.
export async function loadMemberPurgeTarget(client, memberNo, lock = false) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const { rows: registerRows } = await client.query(
    `SELECT id, member_no, full_name, photo_path FROM member_register
      WHERE UPPER(member_no) = $1${suffix}`,
    [memberNo]
  );
  const { rows: userRows } = await client.query(
    `SELECT id, member_no, full_name, account_status, photo_path FROM users
      WHERE role = 'member' AND (
        UPPER(member_no) = $1 OR id IN (
          SELECT user_id FROM membership_applications WHERE UPPER(assigned_member_no) = $1
        )
      )${suffix}`,
    [memberNo]
  );
  if (registerRows.length > 1 || userRows.length > 1) {
    throw new AppError(409, 'More than one record matches this ID. Contact database support.', 'AMBIGUOUS_MEMBER');
  }
  const register = registerRows[0] || null;
  const user = userRows[0] || null;
  if (user?.member_no && user.member_no.toUpperCase() !== memberNo) {
    throw new AppError(409, 'The application is linked to a different member ID. Contact database support.', 'AMBIGUOUS_MEMBER');
  }
  const { rows: applications } = await client.query(
    `SELECT id, photo_path FROM membership_applications
      WHERE UPPER(assigned_member_no) = $1 OR user_id = $2${suffix}`,
    [memberNo, user?.id ?? null]
  );
  if (!register && !user && !applications.length) {
    throw new AppError(404, 'Member not found.', 'NOT_FOUND');
  }
  const { rows: bookings } = await client.query(
    `SELECT id, payment_proof_path FROM bookings WHERE user_id = $1${suffix}`,
    [user?.id ?? null]
  );
  const { rows: payments } = await client.query(
    `SELECT id FROM payments WHERE user_id = $1${suffix}`,
    [user?.id ?? null]
  );
  const applicationIds = applications.map((r) => r.id);
  const bookingIds = bookings.map((r) => r.id);
  const paymentIds = payments.map((r) => r.id);
  const { rows: feeCounts } = await client.query(
    'SELECT COUNT(*)::int AS n FROM membership_fee_payments WHERE application_id = ANY($1::uuid[]) OR payment_id = ANY($2::uuid[])',
    [applicationIds, paymentIds]
  );
  const { rows: bookingCounts } = await client.query(
    'SELECT COUNT(*)::int AS n FROM booking_payments WHERE booking_id = ANY($1::uuid[]) OR payment_id = ANY($2::uuid[])',
    [bookingIds, paymentIds]
  );
  const { rows: eventCounts } = await client.query(
    'SELECT COUNT(*)::int AS n FROM payment_events WHERE payment_id = ANY($1::uuid[])', [paymentIds]
  );
  return {
    register, user, applications, applicationIds, bookingIds, paymentIds,
    photoPaths: [...new Set([register?.photo_path, user?.photo_path, ...applications.map((a) => a.photo_path), ...bookings.map((b) => b.payment_proof_path)].filter(Boolean))],
    preview: {
      memberNo, fullName: register?.full_name || user?.full_name || '',
      accountStatus: user?.account_status || null,
      counts: {
        register: register ? 1 : 0,
        accounts: user ? 1 : 0,
        applications: applicationIds.length,
        bookings: bookingIds.length,
        payments: paymentIds.length,
        membershipFeePayments: feeCounts[0].n,
        bookingPayments: bookingCounts[0].n,
        paymentEvents: eventCounts[0].n,
      },
      recordIds: { registerId: register?.id ?? null, userId: user?.id ?? null },
    },
  };
}

/** Permanently remove one member's linked records. Caller must run this in a transaction. */
export async function purgeMember(client, memberNo, actor, expected) {
  const target = await loadMemberPurgeTarget(client, memberNo, true);
  const stale = !expected ||
    Object.entries(target.preview.counts).some(([key, value]) => expected.counts?.[key] !== value) ||
    Object.entries(target.preview.recordIds).some(([key, value]) => expected.recordIds?.[key] !== value);
  if (stale) {
    throw new AppError(409, 'This member record changed. Search again before deleting.', 'STALE_PREVIEW');
  }
  const { register, user, applicationIds, bookingIds, paymentIds } = target;
  // The immutable event trigger accepts deletes only inside this scoped purge transaction.
  await client.query("SET LOCAL app.master_member_purge = 'on'");
  await client.query(
    'DELETE FROM membership_fee_payments WHERE application_id = ANY($1::uuid[]) OR payment_id = ANY($2::uuid[])',
    [applicationIds, paymentIds]
  );
  await client.query(
    'DELETE FROM booking_payments WHERE booking_id = ANY($1::uuid[]) OR payment_id = ANY($2::uuid[])',
    [bookingIds, paymentIds]
  );
  await client.query('DELETE FROM payments WHERE id = ANY($1::uuid[])', [paymentIds]);
  await client.query('DELETE FROM bookings WHERE id = ANY($1::uuid[])', [bookingIds]);
  await client.query('DELETE FROM membership_applications WHERE id = ANY($1::uuid[])', [applicationIds]);
  if (register) await client.query('DELETE FROM member_register WHERE id = $1', [register.id]);
  if (user) {
    // Member accounts cannot edit bye-laws, but clear any stray historical reference.
    await client.query('UPDATE bylaw_pages SET updated_by = NULL WHERE updated_by = $1', [user.id]);
    await client.query('DELETE FROM users WHERE id = $1', [user.id]);
  }
  const targetIds = [memberNo, register?.id, user?.id, ...applicationIds, ...bookingIds, ...paymentIds].filter(Boolean);
  await client.query(
    `DELETE FROM audit_log WHERE target_id = ANY($1::text[]) OR actor_id = $2
      OR details->>'memberNo' = $3`,
    [targetIds, user?.id ?? null, memberNo]
  );
  // Record that a purge occurred without retaining the removed member's identity.
  await client.query(
    `INSERT INTO audit_log (actor_id, actor_name, actor_role, action, target_type, details)
      VALUES ($1,$2,$3,'member.purge','member',$4::jsonb)`,
    [actor.id, actor.full_name ?? '', actor.role, JSON.stringify(target.preview.counts)]
  );
  return target;
}
