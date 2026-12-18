import { formatDateTime, formatINR } from '../services/api';
import { StatusBadge } from './ui';

const METHOD = { cash: 'Cash', upi: 'UPI', cheque: 'Cheque', bank_transfer: 'Bank transfer', online: 'Online' };

/** One booking with its money summary. `actions` is rendered at the bottom. */
export default function BookingCard({ booking: b, actions, showApplicant = false }) {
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
          <StatusBadge status={b.status} />
        </div>
      </div>
      {showApplicant && (
        <div style={{ fontSize: 13, marginBottom: 6 }}>
          <strong>{b.applicantName}</strong> ({b.applicantType === 'member' ? `Member ${b.memberNo || ''}` : 'Guest'}), {b.applicantPhone}
          {b.organization ? `, ${b.organization}` : ''}
        </div>
      )}
      {b.purpose && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Purpose: {b.purpose}</div>}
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
      {b.payments?.length > 0 && (
        <table className="mini-table">
          <thead><tr><th>Receipt</th><th>Kind</th><th>Method</th><th>Amount</th></tr></thead>
          <tbody>
            {b.payments.map((p) => (
              <tr key={p.id}><td>{p.receiptNo}</td><td>{p.kind}</td><td>{METHOD[p.method] || p.method}</td><td>{formatINR(p.amountPaise)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {actions && <div className="btn-row" style={{ marginTop: 10 }}>{actions}</div>}
    </div>
  );
}
