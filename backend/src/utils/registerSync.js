// Keep the office register in step with an approved existing-member account.
// Fields absent from registration stay as they were in the register.
const mobileNumber = (value) => {
  let digits = String(value ?? '').trim().replace(/[\s()-]/g, '');
  digits = digits.replace(/^\+?91(?=[0-9]{10}$)/, '').replace(/^0(?=[0-9]{10}$)/, '');
  return /^[0-9]{10}$/.test(digits) ? digits : null;
};

export async function syncApprovedMember(client, member, updatedBy = null) {
  const personalMobile = mobileNumber(member.phone);
  const officeMobile = mobileNumber(member.official_phone);
  const rawOfficePhone = member.official_phone?.trim() || '';
  const officePhone = !officeMobile && /^[0-9+()\-\s/]{6,30}$/.test(rawOfficePhone) ? rawOfficePhone : null;
  const values = [
    member.member_no, member.full_name, member.designation, member.workplace,
    member.date_of_birth, member.residential_address, personalMobile, member.email,
    member.photo_path, officeMobile, officePhone, member.official_email || null, updatedBy,
  ];
  const { rows } = await client.query(
    'SELECT id FROM member_register WHERE UPPER(member_no) = UPPER($1) FOR UPDATE',
    [member.member_no]
  );
  if (rows[0]) {
    await client.query(
      `UPDATE member_register SET
         full_name = $2, designation = $3, workplace = $4, date_of_birth = $5,
         residential_address = $6, mobile = COALESCE($7, mobile), email = $8,
         photo_path = COALESCE($9, photo_path),
         office_mobile = COALESCE($10, office_mobile), office_phone = COALESCE($11, office_phone),
         office_email = COALESCE($12, office_email),
         profile_updated_by = $13, profile_updated_at = now(), is_active = true
       WHERE id = $14 AND UPPER(member_no) = UPPER($1)`,
      [...values, rows[0].id]
    );
    return rows[0].id;
  }
  const { rows: inserted } = await client.query(
    `INSERT INTO member_register
       (member_no, full_name, designation, workplace, date_of_birth, residential_address,
        mobile, email, photo_path, office_mobile, office_phone, office_email,
        profile_updated_by, profile_updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now()) RETURNING id`,
    values
  );
  return inserted[0].id;
}
