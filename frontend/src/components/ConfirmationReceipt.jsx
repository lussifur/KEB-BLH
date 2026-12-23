import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { formatDateTime, formatINR } from '../services/api';
import BrandLogo from './BrandLogo';
import { Modal } from './ui';

const METHOD_LABEL = {
  cash: 'Cash',
  upi: 'UPI',
  cheque: 'Cheque',
  bank_transfer: 'Bank transfer',
  online: 'Online',
};

const KIND_LABEL = {
  full: 'Full payment',
  advance: 'Advance',
  balance: 'Balance',
};

export function ConfirmationReceipt({ booking, initialPaymentId = null }) {
  const payments = booking?.payments || [];
  const defaultPayment = (initialPaymentId && payments.find((p) => p.id === initialPaymentId)) || payments[payments.length - 1] || null;
  const [selectedId, setSelectedId] = useState(defaultPayment?.id || null);
  const [stayQrImage, setStayQrImage] = useState('');

  const isRoom = booking?.bookingType === 'room';
  const showStayQr = Boolean(isRoom && booking?.status === 'confirmed');
  const stayQrActive = Boolean(showStayQr && booking?.stayQrActive && booking?.stayQrToken && !booking?.checkedOutAt);

  useEffect(() => {
    if (!stayQrActive || !booking?.stayQrToken) return undefined;
    let cancelled = false;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const payload = `${origin}/admin/master?tab=qr_scanner&qr=${encodeURIComponent(booking.stayQrToken)}`;
    QRCode.toDataURL(payload, { width: 240, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => { if (!cancelled) setStayQrImage(url); })
      .catch(() => { if (!cancelled) setStayQrImage(''); });
    return () => { cancelled = true; };
  }, [stayQrActive, booking?.stayQrToken]);

  if (!booking) return null;

  const activePayment = (selectedId && payments.find((p) => p.id === selectedId)) || defaultPayment;
  const paidInFull = booking.balancePaise === 0 && booking.paidPaise > 0;
  const stayMs = new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime();
  const stayDays = Number.isFinite(stayMs) && stayMs > 0 ? Math.max(1, Math.ceil(stayMs / 86_400_000)) : 1;

  return (
    <div className="receipt-sheet">
      <div className="receipt-org">
        <BrandLogo className="receipt-logo" width={52} height={52} />
        <div>
          <strong>KEB Accounts Officers Association</strong>
          <small>Silver Jubilee Building, No. 28, Race Course Cross Road, Ananda Rao Circle, Bangalore - 560009</small>
          <small>Established 1976 · Trade Union Reg. No. 20/1997-98</small>
        </div>
      </div>

      <div className="receipt-title-bar">
        <div>
          <h4>{isRoom ? 'Room Booking Confirmation Receipt' : 'Booking Confirmation Receipt'}</h4>
          <small>Official confirmation of booking{payments.length > 0 ? ' and recorded payment' : ''}</small>
        </div>
        <span className={`badge ${paidInFull ? 'badge-green' : booking.status === 'confirmed' ? 'badge-blue' : 'badge-amber'}`}>
          {paidInFull ? 'Confirmed & Paid' : payments.length > 0 ? 'Payment Recorded' : 'Confirmed'}
        </span>
      </div>

      {payments.length > 1 && (
        <div className="receipt-switcher no-print">
          <span>Receipt:</span>
          {payments.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`crop-chip ${activePayment?.id === p.id ? 'active' : ''}`}
              onClick={() => setSelectedId(p.id)}
              data-i18n-skip
            >
              {p.receiptNo}
            </button>
          ))}
        </div>
      )}

      <div className="receipt-grid">
        <div className="receipt-cell">
          <span>Receipt no.</span>
          <strong data-i18n-skip>{activePayment?.receiptNo || 'Pending payment'}</strong>
        </div>
        <div className="receipt-cell">
          <span>Payment date</span>
          <strong data-i18n-skip>{activePayment?.paidAt ? formatDateTime(activePayment.paidAt) : '-'}</strong>
        </div>
        <div className="receipt-cell">
          <span>Booking reference</span>
          <strong data-i18n-skip>{booking.reference}</strong>
        </div>
        <div className="receipt-cell">
          <span>Confirmed on</span>
          <strong data-i18n-skip>{formatDateTime(booking.decidedAt || booking.createdAt)}</strong>
        </div>
      </div>

      <div className="receipt-section">
        <h5>Guest &amp; stay details</h5>
        <div className="receipt-kv">
          <div><span>Booked by</span><strong data-i18n-skip>{booking.applicantName || '-'}{booking.memberNo ? ` (${booking.memberNo})` : ''}</strong></div>
          <div><span>Contact</span><strong data-i18n-skip>{booking.applicantPhone || '-'}{booking.applicantEmail ? ` · ${booking.applicantEmail}` : ''}</strong></div>
          {booking.organization && <div><span>Organization</span><strong data-i18n-skip>{booking.organization}</strong></div>}
          {booking.applicantType === 'member' && (
            <div><span>Booking for</span><strong>{booking.bookingFor === 'others' ? 'Others (full rate)' : 'Member (member rate)'}</strong></div>
          )}
          <div><span>{isRoom ? 'Room(s)' : 'Facility'}</span><strong data-i18n-skip>{booking.facilities.map((f) => f.name).join(', ')}</strong></div>
          <div><span>Duration</span><strong>{stayDays} {stayDays === 1 ? 'day' : 'days'}</strong></div>
          <div><span>Check-in</span><strong data-i18n-skip>{formatDateTime(booking.startsAt)}</strong></div>
          <div><span>Check-out</span><strong data-i18n-skip>{formatDateTime(booking.endsAt)}</strong></div>
          {booking.purpose && <div className="receipt-kv-full"><span>Purpose</span><strong data-i18n-skip>{booking.purpose}</strong></div>}
        </div>
      </div>

      {showStayQr && (
        <div className="receipt-section">
          <h5>Room Check-in &amp; Check-out QR (Master Admin Only)</h5>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', padding: '12px 14px', borderRadius: 8, background: 'var(--surface-sunk)', border: '1px solid var(--border-card)' }}>
            {stayQrActive && stayQrImage ? (
              <img
                src={stayQrImage}
                alt="Room Check-in and Check-out QR"
                width="160"
                height="160"
                style={{ width: 160, height: 160, background: '#fff', padding: 6, borderRadius: 6, border: '1px solid var(--border-card)', flexShrink: 0 }}
              />
            ) : (
              <div
                style={{
                  width: 160, height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center',
                  background: '#f1f5f9', color: '#64748b', borderRadius: 6, border: '1px dashed #94a3b8', padding: 12, fontSize: 12.5, fontWeight: 700, flexShrink: 0,
                }}
              >
                {booking.checkedOutAt || !booking.stayQrActive ? 'QR DEACTIVATED AFTER CHECK-OUT' : 'Preparing QR…'}
              </div>
            )}
            <div style={{ flex: 1, minWidth: 210, display: 'grid', gap: 6, fontSize: 13 }}>
              <div>
                {booking.checkedOutAt || !booking.stayQrActive ? (
                  <span className="badge badge-gray">Checked Out · QR Deactivated</span>
                ) : booking.checkedInAt ? (
                  <span className="badge badge-green">Checked In · Scan Same QR to Check-Out</span>
                ) : (
                  <span className="badge badge-blue">Active · Ready for Check-In</span>
                )}
              </div>
              {booking.checkedInAt && (
                <div><strong>Checked in:</strong> <span data-i18n-skip>{formatDateTime(booking.checkedInAt)}</span></div>
              )}
              {booking.checkedOutAt && (
                <div><strong>Checked out:</strong> <span data-i18n-skip>{formatDateTime(booking.checkedOutAt)}</span></div>
              )}
              <p style={{ margin: 0, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {booking.checkedOutAt || !booking.stayQrActive
                  ? 'Check-out is complete. This QR code has been permanently deactivated.'
                  : booking.checkedInAt
                    ? 'Present this same QR code to the Master Admin at check-out. After check-out, this QR will deactivate.'
                    : 'Present this QR code to the Master Admin at check-in, and present the same QR again at check-out. Only the Master Admin can scan it.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="receipt-section">
        <h5>Charges &amp; payment summary</h5>
        <div className="price-box">
          <div className="row"><span>Base tariff</span><span data-i18n-skip>{formatINR(booking.baseAmountPaise)}</span></div>
          {booking.discountPaise > 0 && (
            <div className="row"><span>Member discount ({booking.discountPercent}%)</span><span data-i18n-skip>-{formatINR(booking.discountPaise)}</span></div>
          )}
          <div className="row"><span>Booking total</span><strong data-i18n-skip>{formatINR(booking.totalAmountPaise)}</strong></div>
          <div className="row"><span>Total paid</span><strong data-i18n-skip>{formatINR(booking.paidPaise)}</strong></div>
          <div className="row total"><span>Balance due</span><span data-i18n-skip>{formatINR(booking.balancePaise)}</span></div>
        </div>

        {payments.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="mini-table receipt-table" style={{ marginTop: 0 }}>
              <thead>
                <tr>
                  <th>Receipt no.</th>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th className="right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={activePayment?.id === p.id ? 'receipt-row-active' : undefined}>
                    <td data-i18n-skip><strong>{p.receiptNo}</strong></td>
                    <td data-i18n-skip>{formatDateTime(p.paidAt)}</td>
                    <td>{KIND_LABEL[p.kind] || p.kind}</td>
                    <td>{METHOD_LABEL[p.method] || p.method}</td>
                    <td data-i18n-skip>{p.referenceNo || p.note || '-'}</td>
                    <td className="right" data-i18n-skip><strong>{formatINR(p.amountPaise)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {activePayment?.note && (
          <p className="receipt-note" data-i18n-skip>Note ({activePayment.receiptNo}): {activePayment.note}</p>
        )}
      </div>

      <p className="receipt-footer-note">
        This confirmation receipt verifies that the booking is confirmed{payments.length > 0 ? ' and the payment recorded above has been received' : ''} by KEB Accounts Officers Association.
      </p>
    </div>
  );
}

export default function ConfirmationReceiptModal({ booking, initialPaymentId = null, onClose }) {
  if (!booking) return null;
  const title = booking.bookingType === 'room' ? 'Room Confirmation Receipt' : 'Booking Confirmation Receipt';
  return (
    <Modal title={title} onClose={onClose} wide>
      <ConfirmationReceipt booking={booking} initialPaymentId={initialPaymentId} />
      <div className="btn-row no-print" style={{ marginTop: 18, justifyContent: 'flex-end' }}>
        <button type="button" className="btn-outline" onClick={() => window.print()}>Print / Save PDF</button>
        <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
