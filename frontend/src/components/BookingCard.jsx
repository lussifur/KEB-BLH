import { useState } from 'react';
import { formatDateTime, formatINR } from '../services/api';
import ConfirmationReceiptModal from './ConfirmationReceipt';
import { StatusBadge } from './ui';

const METHOD = { cash: 'Cash', upi: 'UPI', cheque: 'Cheque', bank_transfer: 'Bank transfer', online: 'Online' };

/** One booking with its money summary. `actions` is rendered at the bottom. */
export default function BookingCard({ booking: b, actions, showApplicant = false }) {
  const [receiptPaymentId, setReceiptPaymentId] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const hasPayments = Boolean(b.payments?.length);
  const canShowReceipt = hasPayments || (b.bookingType === 'room' && b.status === 'confirmed');
  const paidInFull = b.status === 'confirmed' && b.balancePaise === 0 && b.paidPaise > 0;

  const openReceipt = (paymentId = null) => {
    setReceiptPaymentId(paymentId);
    setReceiptOpen(true);
  };

  return (
    <div className="booking-card">
      <div className="booking-head">
        <div>
          <h4>{b.facilities.map((f) => f.name).join(', ')}</h4>
          <small style={{ color: 'var(--text-muted)' }}>
            {b.reference}, {formatDateTime(b.startsAt)} to {formatDateTime(b.endsAt)}
          </small>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {b.needsDuesReview && b.status === 'pending' && <span className="badge badge-amber">Dues need checking</span>}
          {b.bookingType === 'room' && b.status === 'pending' && (
            b.hasPaymentProof
              ? <span className="badge badge-blue">Screenshot uploaded · Awaiting approval</span>
              : <span className="badge badge-amber">Pay &amp; upload screenshot</span>
          )}
          {b.bookingType === 'room' && b.status === 'confirmed' && (
            b.checkedOutAt
              ? <span className="badge badge-gray">Checked out</span>
              : b.checkedInAt
                ? <span className="badge badge-green">Checked in</span>
                : b.stayQrActive && <span className="badge badge-blue">Check-in QR ready</span>
          )}
          {paidInFull && <span className="badge badge-green">Paid in full</span>}
          <StatusBadge status={b.status} />
        </div>
      </div>
      {showApplicant && (
        <div style={{ fontSize: 13, marginBottom: 6 }}>
          <strong>{b.applicantName}</strong> ({b.applicantType === 'member' ? `Member ${b.memberNo || ''}` : 'Guest'}), {b.applicantPhone}
          {b.organization ? `, ${b.organization}` : ''}
        </div>
      )}
      {b.applicantType === 'member' && b.bookingFor === 'others' && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Booking for others · full rate</div>}
      {b.purpose && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Purpose: {b.purpose}</div>}
      {b.hasPaymentProof && (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
          Payment screenshot submitted{b.paymentProofSubmittedAt ? ` on ${formatDateTime(b.paymentProofSubmittedAt)}` : ''}
          {b.paymentProofRef ? ` · Ref: ${b.paymentProofRef}` : ''}
        </div>
      )}
      {b.statusReason && <div style={{ fontSize: 13, marginTop: 4 }}>Note: {b.statusReason}</div>}
      <div className="price-box" style={{ marginTop: 10 }}>
        <div className="row"><span>Amount{b.discountPercent ? ` (after ${b.discountPercent}% member discount)` : ''}</span><span>{formatINR(b.totalAmountPaise)}</span></div>
        {b.status === 'confirmed' && (
          <>
            <div className="row"><span>Paid</span><span>{formatINR(b.paidPaise)}</span></div>
            <div className="row total"><span>Balance</span><span>{formatINR(b.balancePaise)}</span></div>
          </>
        )}
      </div>
      {hasPayments && (
        <table className="mini-table">
          <thead><tr><th>Receipt</th><th>Date</th><th>Kind</th><th>Method</th><th>Amount</th></tr></thead>
          <tbody>
            {b.payments.map((p) => (
              <tr key={p.id}>
                <td>
                  <button type="button" className="receipt-link-btn" onClick={() => openReceipt(p.id)} data-i18n-skip>
                    {p.receiptNo}
                  </button>
                </td>
                <td data-i18n-skip>{formatDateTime(p.paidAt)}</td>
                <td>{p.kind}</td>
                <td>{METHOD[p.method] || p.method}</td>
                <td data-i18n-skip>{formatINR(p.amountPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(actions || canShowReceipt) && (
        <div className="btn-row" style={{ marginTop: 10 }}>
          {actions}
          {canShowReceipt && (
            <button type="button" className="btn-outline btn-sm" onClick={() => openReceipt(hasPayments ? b.payments[b.payments.length - 1].id : null)}>
              {b.bookingType === 'room' && b.status === 'confirmed' ? 'Receipt & Check-in QR' : 'Confirmation receipt'}
            </button>
          )}
        </div>
      )}
      {receiptOpen && (
        <ConfirmationReceiptModal
          booking={b}
          initialPaymentId={receiptPaymentId}
          onClose={() => setReceiptOpen(false)}
        />
      )}
    </div>
  );
}
