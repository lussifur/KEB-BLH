import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { apiRequest, formatINR } from '../../services/api';
import { useApi } from '../../hooks';
import { Empty, Field, Loading, Modal, Notice } from '../../components/ui';
import BookingCard from '../../components/BookingCard';

const FILTERS = [['pending', 'Pending'], ['confirmed', 'Confirmed'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled'], ['', 'All']];

export default function Bookings() {
  const { reloadOverview } = useOutletContext();
  const [status, setStatus] = useState('pending');
  const list = useApi(`/admin/bookings?status=${status}`);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [reasonFor, setReasonFor] = useState(null); // {booking, action}
  const [reason, setReason] = useState('');
  const [payFor, setPayFor] = useState(null);
  const [pay, setPay] = useState({ amount: '', method: 'cash', referenceNo: '', note: '' });
  const [busy, setBusy] = useState(false);

  const decide = async (b, action, why = '') => {
    setError(''); setInfo(''); setBusy(true);
    try {
      const r = await apiRequest(`/admin/bookings/${b.id}/decision`, { method: 'PATCH', body: JSON.stringify({ action, reason: why }) });
      if (r.autoRejected) setInfo(`Booking auto-rejected: ${r.message}`);
      setReasonFor(null); setReason(''); list.reload(); reloadOverview();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const record = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiRequest(`/admin/bookings/${payFor.id}/payments`, { method: 'POST', body: JSON.stringify(pay) });
      setPayFor(null); setPay({ amount: '', method: 'cash', referenceNo: '', note: '' }); list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Bookings</h1><p>Confirm requests (availability is re-checked), and record advance or full payments.</p></div></div>
      <div className="tabs">{FILTERS.map(([k, l]) => <button key={k} className={`tab ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
      <Notice tone="error">{error}</Notice>
      <Notice tone="warn">{info}</Notice>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No bookings in this view.</Empty> : list.data.map((b) => (
        <BookingCard key={b.id} booking={b} showApplicant actions={
          <>
            {b.status === 'pending' && <>
              <button className="btn-ok btn-sm" disabled={busy} onClick={() => decide(b, 'confirm')}>Confirm</button>
              <button className="btn-danger btn-sm" onClick={() => { setReasonFor({ b, action: 'reject' }); setReason(''); }}>Reject</button>
            </>}
            {b.status === 'confirmed' && b.balancePaise > 0 && <button className="btn-primary-solid btn-sm" style={{ width: 'auto' }} onClick={() => { setPayFor(b); setPay({ amount: String(b.balancePaise / 100), method: 'cash', referenceNo: '', note: '' }); setError(''); }}>Record payment</button>}
            {['pending', 'confirmed'].includes(b.status) && b.paidPaise === 0 && <button className="btn-outline btn-sm" onClick={() => { setReasonFor({ b, action: 'cancel' }); setReason(''); }}>Cancel</button>}
          </>
        } />
      ))}

      {reasonFor && (
        <Modal title={`${reasonFor.action === 'reject' ? 'Reject' : 'Cancel'} ${reasonFor.b.reference}`} onClose={() => setReasonFor(null)}>
          <div className="form-stack">
            <Notice tone="error">{error}</Notice>
            <Field label="Reason (shown to the applicant)" required><textarea className="text-area" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
            <button className="btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => decide(reasonFor.b, reasonFor.action, reason)}>Confirm</button>
          </div>
        </Modal>
      )}

      {payFor && (
        <Modal title={`Record payment: ${payFor.reference}`} onClose={() => setPayFor(null)}>
          <form className="form-stack" onSubmit={record}>
            <Notice tone="error">{error}</Notice>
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
    </>
  );
}
