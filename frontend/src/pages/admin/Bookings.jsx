import { useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { apiRequest, formatDateTime, formatINR } from '../../services/api';
import { useApi } from '../../hooks';
import { AuthImage, Empty, Field, Loading, Modal, Notice } from '../../components/ui';
import BookingCard from '../../components/BookingCard';
import ConfirmationReceiptModal from '../../components/ConfirmationReceipt';

const FILTERS = [
  ['pending', 'Pending'],
  ['unpaid', 'Awaiting payment'],
  ['confirmed', 'Confirmed'],
  ['rejected', 'Rejected'],
  ['cancelled', 'Cancelled'],
  ['', 'All'],
];
const VALID_TABS = new Set(FILTERS.map(([k]) => k));

export default function Bookings() {
  const { reloadOverview } = useOutletContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') ?? 'pending';
  const status = VALID_TABS.has(paramTab) ? paramTab : 'pending';
  const queryPath = status === 'unpaid' ? '/admin/bookings?status=confirmed&unpaid=true' : `/admin/bookings?status=${status}`;
  const list = useApi(queryPath);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [info, setInfo] = useState('');
  const [reasonFor, setReasonFor] = useState(null); // {b, action}
  const [reason, setReason] = useState('');
  const [payFor, setPayFor] = useState(null);
  const [pay, setPay] = useState({ amount: '', method: 'cash', referenceNo: '', note: '' });
  const [proofFor, setProofFor] = useState(null); // booking being viewed/approved with screenshot
  const [approvePay, setApprovePay] = useState({ record: true, amount: '', method: 'upi', referenceNo: '', note: '' });
  const [receiptFor, setReceiptFor] = useState(null);
  const [busy, setBusy] = useState(false);

  const selectTab = (next) => {
    setError('');
    setSearchParams(next && next !== 'pending' ? { tab: next } : {}, { replace: true });
  };

  const openProofReview = (b) => {
    setModalError('');
    setProofFor(b);
    setApprovePay({
      record: b.balancePaise > 0,
      amount: String(b.balancePaise / 100),
      method: 'upi',
      referenceNo: b.paymentProofRef || '',
      note: b.paymentProofNote || '',
    });
  };

  const decide = async (b, action, why = '', recordPayment = null) => {
    setError(''); setModalError(''); setInfo(''); setBusy(true);
    try {
      const payload = { action, reason: why, ...(recordPayment ? { recordPayment } : {}) };
      const r = await apiRequest(`/admin/bookings/${b.id}/decision`, { method: 'PATCH', body: JSON.stringify(payload) });
      if (r.autoRejected) setInfo(`Booking auto-rejected: ${r.message}`);
      else if (action === 'confirm' && r.booking) {
        const lastPay = r.booking.payments?.[r.booking.payments.length - 1];
        if (lastPay) setReceiptFor({ booking: r.booking, paymentId: lastPay.id });
      }
      setReasonFor(null); setReason(''); setProofFor(null);
      list.reload(); reloadOverview();
    } catch (err) {
      if (reasonFor || proofFor) setModalError(err.message);
      else setError(err.message);
    } finally { setBusy(false); }
  };

  const approveWithProof = (e) => {
    e.preventDefault();
    if (!proofFor) return;
    const recordPayment = approvePay.record
      ? {
          amount: approvePay.amount,
          method: approvePay.method,
          referenceNo: approvePay.referenceNo,
          note: approvePay.note,
        }
      : null;
    decide(proofFor, 'confirm', '', recordPayment);
  };

  const record = async (e) => {
    e.preventDefault(); setModalError(''); setBusy(true);
    try {
      const priorIds = new Set((payFor.payments || []).map((p) => p.id));
      const updated = await apiRequest(`/admin/bookings/${payFor.id}/payments`, { method: 'POST', body: JSON.stringify(pay) });
      const created = updated.payments?.find((p) => !priorIds.has(p.id)) || updated.payments?.[updated.payments.length - 1];
      setPayFor(null);
      setPay({ amount: '', method: 'cash', referenceNo: '', note: '' });
      setReceiptFor({ booking: updated, paymentId: created?.id || null });
      list.reload();
      reloadOverview();
    } catch (err) { setModalError(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Bookings</h1><p>Inspect room payment screenshots, confirm requests, and record payments.</p></div></div>
      <div className="tabs">{FILTERS.map(([k, l]) => <button key={k} className={`tab ${status === k ? 'active' : ''}`} onClick={() => selectTab(k)}>{l}</button>)}</div>
      <Notice tone="error">{error}</Notice>
      <Notice tone="warn">{info}</Notice>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No bookings in this view.</Empty> : list.data.map((b) => (
        <BookingCard key={b.id} booking={b} showApplicant actions={
          <>
            {b.hasPaymentProof && (
              <button className="btn-outline btn-sm" onClick={() => openProofReview(b)}>
                {b.status === 'pending' ? 'Review screenshot & approve' : 'View payment screenshot'}
              </button>
            )}
            {b.status === 'pending' && <>
              {!b.hasPaymentProof && <button className="btn-ok btn-sm" disabled={busy} onClick={() => decide(b, 'confirm')}>Confirm</button>}
              <button className="btn-danger btn-sm" onClick={() => { setReasonFor({ b, action: 'reject' }); setReason(''); setModalError(''); }}>Reject</button>
            </>}
            {b.status === 'confirmed' && b.balancePaise > 0 && <button className="btn-primary-solid btn-sm" style={{ width: 'auto' }} onClick={() => { setPayFor(b); setPay({ amount: String(b.balancePaise / 100), method: 'cash', referenceNo: '', note: '' }); setModalError(''); }}>Record payment</button>}
            {['pending', 'confirmed'].includes(b.status) && b.paidPaise === 0 && <button className="btn-outline btn-sm" onClick={() => { setReasonFor({ b, action: 'cancel' }); setReason(''); setModalError(''); }}>Cancel</button>}
          </>
        } />
      ))}

      {proofFor && (
        <Modal title={`Payment screenshot: ${proofFor.reference}`} onClose={() => { setProofFor(null); setModalError(''); }} wide>
          <form className="form-stack" onSubmit={approveWithProof}>
            <Notice tone="error">{modalError}</Notice>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <AuthImage
                path={`/admin/bookings/${proofFor.id}/payment-proof`}
                alt="Member payment screenshot"
                width={260}
                height={340}
                className="avatar"
              />
              <div style={{ flex: 1, minWidth: 220, display: 'grid', gap: 8, fontSize: 13.5 }}>
                <div><strong>Member:</strong> {proofFor.applicantName} {proofFor.memberNo ? `(${proofFor.memberNo})` : ''}</div>
                <div><strong>Rooms:</strong> {proofFor.facilities.map((f) => f.name).join(', ')}</div>
                <div><strong>Total due:</strong> {formatINR(proofFor.totalAmountPaise)}</div>
                {proofFor.paymentProofSubmittedAt && <div><strong>Submitted:</strong> {formatDateTime(proofFor.paymentProofSubmittedAt)}</div>}
                {proofFor.paymentProofRef && <div><strong>Member UTR / Ref:</strong> {proofFor.paymentProofRef}</div>}
                {proofFor.paymentProofNote && <div><strong>Member note:</strong> {proofFor.paymentProofNote}</div>}
              </div>
            </div>

            {proofFor.status === 'pending' && (
              <>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={approvePay.record}
                    onChange={(e) => setApprovePay((p) => ({ ...p, record: e.target.checked }))}
                  />
                  Record this payment and issue the confirmation receipt immediately
                </label>

                {approvePay.record && (
                  <div className="form-grid">
                    <Field label="Amount received (₹)" required>
                      <input className="text-input" type="number" min="1" step="0.01" value={approvePay.amount} onChange={(e) => setApprovePay((p) => ({ ...p, amount: e.target.value }))} required />
                    </Field>
                    <Field label="Method">
                      <select className="select-input" value={approvePay.method} onChange={(e) => setApprovePay((p) => ({ ...p, method: e.target.value }))}>
                        <option value="upi">UPI</option>
                        <option value="bank_transfer">Bank transfer</option>
                        <option value="cash">Cash</option>
                        <option value="cheque">Cheque</option>
                      </select>
                    </Field>
                    <Field label="Reference no.">
                      <input className="text-input" value={approvePay.referenceNo} onChange={(e) => setApprovePay((p) => ({ ...p, referenceNo: e.target.value }))} />
                    </Field>
                    <Field label="Note">
                      <input className="text-input" value={approvePay.note} onChange={(e) => setApprovePay((p) => ({ ...p, note: e.target.value }))} />
                    </Field>
                  </div>
                )}

                <div className="btn-row">
                  <button type="submit" className="btn-ok" disabled={busy}>
                    {busy ? 'Approving…' : 'Approve room & issue confirmation receipt'}
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={busy}
                    onClick={() => {
                      const target = proofFor;
                      setProofFor(null);
                      setReasonFor({ b: target, action: 'reject' });
                      setReason('');
                      setModalError('');
                    }}
                  >
                    Reject
                  </button>
                </div>
              </>
            )}
          </form>
        </Modal>
      )}

      {reasonFor && (
        <Modal title={`${reasonFor.action === 'reject' ? 'Reject' : 'Cancel'} ${reasonFor.b.reference}`} onClose={() => { setReasonFor(null); setModalError(''); }}>
          <div className="form-stack">
            <Notice tone="error">{modalError}</Notice>
            <Field label="Reason (shown to the applicant)" required><textarea className="text-area" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
            <button className="btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => decide(reasonFor.b, reasonFor.action, reason)}>Confirm</button>
          </div>
        </Modal>
      )}

      {payFor && (
        <Modal title={`Record payment: ${payFor.reference}`} onClose={() => { setPayFor(null); setModalError(''); }}>
          <form className="form-stack" onSubmit={record}>
            <Notice tone="error">{modalError}</Notice>
            <p style={{ fontSize: 13 }}>Total {formatINR(payFor.totalAmountPaise)}, Paid {formatINR(payFor.paidPaise)}, <strong>Balance {formatINR(payFor.balancePaise)}</strong></p>
            <div className="form-grid">
              <Field label="Amount received (₹)" required><input className="text-input" type="number" min="1" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} required /></Field>
              <Field label="Method"><select className="select-input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option></select></Field>
              <Field label="Reference no. (UPI / cheque)"><input className="text-input" value={pay.referenceNo} onChange={(e) => setPay({ ...pay, referenceNo: e.target.value })} /></Field>
              <Field label="Note"><input className="text-input" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
            </div>
            <button className="btn-primary-solid" disabled={busy}>Save payment &amp; generate receipt</button>
          </form>
        </Modal>
      )}

      {receiptFor && (
        <ConfirmationReceiptModal
          booking={receiptFor.booking}
          initialPaymentId={receiptFor.paymentId}
          onClose={() => setReceiptFor(null)}
        />
      )}
    </>
  );
}
