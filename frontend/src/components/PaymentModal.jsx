import { useState } from 'react';
import { apiRequest, formatINR, formatDateTime } from '../services/api';
import { ConfirmationReceipt } from './ConfirmationReceipt';
import { Modal, Notice } from './ui';

const METHODS = [
  { id: 'UPI', label: 'UPI (GPay / PhonePe / BHIM)' },
  { id: 'Card', label: 'Debit / Credit Card' },
  { id: 'NetBanking', label: 'Net Banking' },
];

/**
 * Pay online (only reachable when the gateway is ON). Give either
 *   booking    : a confirmed booking: pays its remaining balance, or
 *   membership : { reference, totalPaise }: pays the membership fee the office approved.
 * The amount is always decided by the server; what is shown here is only for the user to read.
 */
export default function PaymentModal({ booking, membership, guestAccessToken, onClose, onSuccess }) {
  const [step, setStep] = useState('review');
  const [method, setMethod] = useState('UPI');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const isMembership = Boolean(membership);
  const isGuestEvent = Boolean(guestAccessToken);
  const amount = isMembership ? membership.totalPaise : booking.balancePaise;

  const pay = async () => {
    setError('');
    setStep('processing');
    try {
      const order = isMembership
        ? await apiRequest('/payments/membership-order', { method: 'POST' })
        : isGuestEvent
          ? await apiRequest('/payments/guest-order', {
              method: 'POST', body: JSON.stringify({ bookingId: booking.id, guestAccessToken }),
            })
        : await apiRequest('/payments/orders', {
            method: 'POST',
            headers: { 'Idempotency-Key': `idem_${booking.id}_${Date.now()}` },
            body: JSON.stringify({ bookingId: booking.id }),
          });
      if (!order.sandboxCheckout) throw new Error('Live checkout is not configured yet. Please pay at the office.');
      const verified = await apiRequest(isGuestEvent ? '/payments/guest-verify' : '/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          gatewayOrderId: order.gatewayOrderId,
          gatewayPaymentId: order.sandboxCheckout.gatewayPaymentId,
          signature: order.sandboxCheckout.signature,
          paymentMethod: method,
          ...(isGuestEvent ? { guestAccessToken } : {}),
        }),
      });
      setReceipt(verified);
      setStep('receipt');
      onSuccess?.(verified);
    } catch (err) {
      setError(err.message);
      setStep('review');
    }
  };

  return (
    <Modal title={step === 'receipt' ? (isMembership ? 'Payment Receipt' : 'Booking Confirmation Receipt') : isMembership ? 'Pay membership fee' : 'Pay Online'} onClose={onClose} wide={step === 'receipt' && !isMembership}>
      <Notice tone="error">{error}</Notice>
      {step === 'review' && (
        <>
          <Notice tone="warn">Demo checkout: no real money is collected. This records a test payment and receipt.</Notice>
          <div className="price-box" style={{ marginBottom: 16 }}>
            <div className="row"><span>{isMembership ? 'Application' : 'Booking'}</span><strong>{isMembership ? membership.reference : booking.reference}</strong></div>
            <div className="row total"><span>Amount payable now</span><span>{formatINR(amount)}</span></div>
          </div>
          <div className="form-stack" style={{ marginBottom: 18 }}>
            {METHODS.map(({ id, label }) => (
              <button key={id} type="button" className="btn-outline" onClick={() => setMethod(id)}
                style={{ justifyContent: 'flex-start', borderColor: method === id ? 'var(--color-primary)' : undefined, background: method === id ? 'var(--surface-sunk)' : 'var(--surface-card)' }}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-primary-solid" onClick={pay}>Pay {formatINR(amount)}</button>
        </>
      )}
      {step === 'processing' && <p style={{ textAlign: 'center', padding: '28px 0', fontWeight: 700 }}>Verifying payment…</p>}
      {step === 'receipt' && receipt && (
        <div>
          {isMembership ? (
            <>
              <div style={{ textAlign: 'center', marginBottom: 14 }}>
                <h4 style={{ color: 'var(--color-primary)' }}>Payment received</h4>
                <p style={{ margin: '6px 0 0' }}>The office will now verify your payment. You become a member as soon as it is verified; you will see it on your dashboard.</p>
              </div>
              <div className="kv" style={{ gridTemplateColumns: '1fr' }}>
                <div>Receipt no: <strong data-i18n-skip>{receipt.payment.receiptNo}</strong></div>
                <div>For: <strong data-i18n-skip>{receipt.payment.referenceTitle}</strong></div>
                <div>Amount: <strong data-i18n-skip>{formatINR(receipt.payment.amountPaise)}</strong></div>
                <div>Paid on: <span data-i18n-skip>{formatDateTime(receipt.payment.paidAt)}</span></div>
              </div>
            </>
          ) : (
            <ConfirmationReceipt
              booking={receipt.booking}
              initialPaymentId={receipt.booking?.payments?.find((p) => p.receiptNo === receipt.payment.receiptNo)?.id}
            />
          )}
          <div className="btn-row no-print" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button type="button" className="btn-outline" onClick={() => window.print()}>Print / Save PDF</button>
            <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} onClick={onClose}>Done</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
