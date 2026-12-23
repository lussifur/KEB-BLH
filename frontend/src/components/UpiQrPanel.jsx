import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { apiRequest, formatDateTime, formatINR, toFormData } from '../services/api';
import ConfirmationReceiptModal from './ConfirmationReceipt';
import { AuthImage, Field, Loading, Notice } from './ui';

export default function UpiQrPanel({ bookingId, initialBooking = null, onPaid, onProofSubmitted }) {
  const [state, setState] = useState({ loading: true, data: null, paidBooking: null, error: '' });
  const [tick, setTick] = useState(0);
  const [image, setImage] = useState('');
  const [imageError, setImageError] = useState('');
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [booking, setBooking] = useState(initialBooking);
  const [screenshot, setScreenshot] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [referenceNo, setReferenceNo] = useState(initialBooking?.paymentProofRef || '');
  const [note, setNote] = useState(initialBooking?.paymentProofNote || '');
  const [uploading, setUploading] = useState(false);
  const [proofError, setProofError] = useState('');
  const [proofSuccess, setProofSuccess] = useState('');

  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  useEffect(() => {
    setBooking(initialBooking);
  }, [initialBooking]);

  useEffect(() => {
    if (!screenshot) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(screenshot);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [screenshot]);

  useEffect(() => {
    let cancelled = false;
    apiRequest(`/payments/room-qr/${bookingId}`)
      .then((data) => {
        if (!cancelled) setState({ loading: false, data, paidBooking: null, error: '' });
      })
      .catch(async (err) => {
        if (cancelled) return;
        if (err.code === 'ALREADY_PAID') {
          try {
            const loaded = await apiRequest(`/bookings/${bookingId}`);
            if (!cancelled) {
              setState({ loading: false, data: null, paidBooking: loaded, error: '' });
              onPaidRef.current?.(loaded);
            }
            return;
          } catch (bookingErr) {
            if (!cancelled) setState({ loading: false, data: null, paidBooking: null, error: bookingErr.message });
            return;
          }
        }
        setState({ loading: false, data: null, paidBooking: null, error: err.message });
      });
    return () => { cancelled = true; };
  }, [bookingId, tick]);

  const upiUri = state.data?.upiUri;
  useEffect(() => {
    if (!upiUri) return undefined;
    let cancelled = false;
    QRCode.toDataURL(upiUri, { width: 300, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => { if (!cancelled) { setImage(url); setImageError(''); } })
      .catch(() => { if (!cancelled) setImageError('Could not generate the payment QR. Please try again.'); });
    return () => { cancelled = true; };
  }, [upiUri]);

  const reload = () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    setTick((n) => n + 1);
  };

  const submitProof = async (e) => {
    e.preventDefault();
    setProofError('');
    setProofSuccess('');
    if (!screenshot) {
      setProofError('Please choose your payment screenshot image first.');
      return;
    }
    setUploading(true);
    try {
      const res = await apiRequest(`/bookings/${bookingId}/payment-proof`, {
        method: 'POST',
        body: toFormData({ screenshot, referenceNo, note }),
      });
      setBooking(res.booking);
      setScreenshot(null);
      setProofSuccess(res.message);
      onProofSubmitted?.(res.booking);
    } catch (err) {
      setProofError(err.message);
    } finally {
      setUploading(false);
    }
  };

  if (state.loading) return <Loading text="Loading payment QR…" />;

  if (state.paidBooking) {
    const b = state.paidBooking;
    const latestReceiptNo = b.payments?.[b.payments.length - 1]?.receiptNo;
    return (
      <div className="upi-qr-panel">
        <Notice tone="success">
          Room payment received{latestReceiptNo ? ` (receipt ${latestReceiptNo})` : ''}. Your booking <strong data-i18n-skip>{b.reference}</strong> is confirmed and paid in full.
        </Notice>
        {b.payments?.length > 0 && (
          <div className="btn-row">
            <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => setReceiptOpen(true)}>
              View confirmation receipt
            </button>
          </div>
        )}
        {receiptOpen && <ConfirmationReceiptModal booking={b} onClose={() => setReceiptOpen(false)} />}
      </div>
    );
  }

  const data = state.data;
  const isPending = (booking?.status || 'pending') === 'pending';

  return (
    <div className="upi-qr-panel">
      {data ? (
        <>
          <h3>1. Scan to pay for your room</h3>
          <div className="price-box">
            {data.paidPaise > 0 && (
              <>
                <div className="row"><span>Booking total</span><span data-i18n-skip>{formatINR(data.totalAmountPaise)}</span></div>
                <div className="row"><span>Already paid{data.latestReceiptNo ? ` (${data.latestReceiptNo})` : ''}</span><span data-i18n-skip>{formatINR(data.paidPaise)}</span></div>
              </>
            )}
            <div className="row total"><span>Total to pay</span><strong data-i18n-skip>{formatINR(data.amountPaise)}</strong></div>
          </div>
          <Notice tone="error">{imageError}</Notice>
          {image && <img src={image} alt="UPI payment QR" className="upi-qr-image" width="300" height="300" decoding="async" />}
          <p><strong>Payee:</strong> <span data-i18n-skip>{data.payeeName}</span></p>
          <p><strong>UPI ID:</strong> <span data-i18n-skip>{data.payeeVpa}</span></p>
          <p><strong>Booking reference:</strong> <span data-i18n-skip>{data.reference}</span></p>
          <div className="btn-row">
            <a className="btn-primary-solid" href={data.upiUri} style={{ width: 'auto' }}>Open UPI app</a>
            <button className="btn-outline" type="button" onClick={reload}>Check payment status</button>
          </div>
        </>
      ) : (
        <Notice tone="warn">{state.error || 'UPI QR payment is not configured yet. You can still upload your payment screenshot if you paid the office.'}</Notice>
      )}

      {isPending && (
        <form onSubmit={submitProof} className="white-panel form-stack" style={{ marginTop: 10, padding: 16 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>2. Share payment screenshot for approval</h3>
          <p className="field-hint" style={{ margin: 0 }}>
            After paying, upload your payment screenshot. The office admin will verify it, approve the room, and issue your confirmation receipt &amp; Check-in QR.
          </p>
          <Notice tone="error">{proofError}</Notice>
          <Notice tone="success">{proofSuccess}</Notice>

          {booking?.hasPaymentProof && !previewUrl && (
            <div style={{ display: 'grid', gap: 6 }}>
              <small style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                Submitted screenshot{booking.paymentProofSubmittedAt ? ` (${formatDateTime(booking.paymentProofSubmittedAt)})` : ''}:
              </small>
              <AuthImage
                path={`/bookings/${bookingId}/payment-proof`}
                alt="Submitted payment screenshot"
                width={180}
                height={220}
                className="avatar"
              />
            </div>
          )}

          {previewUrl && (
            <img
              src={previewUrl}
              alt="Selected screenshot preview"
              style={{ width: 180, maxHeight: 240, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border-card)' }}
            />
          )}

          <Field label={booking?.hasPaymentProof ? 'Replace payment screenshot (JPG, PNG, WebP)' : 'Payment screenshot (JPG, PNG, WebP)'} required>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
            />
          </Field>

          <div className="form-grid">
            <Field label="UPI reference / UTR no. (optional)">
              <input
                className="text-input"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                maxLength={80}
                placeholder="e.g. 432198765432"
              />
            </Field>
            <Field label="Note for office (optional)">
              <input
                className="text-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
              />
            </Field>
          </div>

          <button type="submit" className="btn-primary-solid" style={{ width: 'auto' }} disabled={uploading || !screenshot}>
            {uploading ? 'Uploading screenshot…' : booking?.hasPaymentProof ? 'Update payment screenshot' : 'Submit payment screenshot'}
          </button>
        </form>
      )}
    </div>
  );
}
