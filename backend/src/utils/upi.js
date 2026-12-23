/** Amount and reference come only from the saved booking, never the browser. */
export function roomUpiUri({ vpa, payeeName, reference, amountPaise }) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error('UPI amount must be positive paise.');
  const fields = {
    pa: vpa,
    pn: payeeName,
    tr: reference,
    tn: `Room booking ${reference}`,
    am: (amountPaise / 100).toFixed(2),
    cu: 'INR',
  };
  return `upi://pay?${Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
}
