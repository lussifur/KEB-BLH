import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { apiRequest, formatDate, formatINR } from '../../services/api';
import { useApi } from '../../hooks';
import { AuthImage, Empty, Field, Loading, Modal, Notice, StatusBadge } from '../../components/ui';

const TABS = [
  ['submitted', 'To review'],
  ['approved', 'Awaiting payment'],
  ['paid', 'Verify payment'],
  ['completed', 'Members'],
  ['rejected', 'Rejected'],
];
const METHODS = [['cash', 'Cash'], ['upi', 'UPI'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer']];
const rupees = (paise) => String(paise / 100);

export default function Applications() {
  const { reloadOverview } = useOutletContext();
  const [status, setStatus] = useState('submitted');
  const list = useApi(`/admin/applications?status=${status}`);
  const fees = useApi('/admin/fees');
  const [open, setOpen] = useState(null);
  const [amounts, setAmounts] = useState({});
  const [note, setNote] = useState('');
  const [rejectNote, setRejectNote] = useState('');
  const [pay, setPay] = useState({ method: 'cash', referenceNo: '', note: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const feeList = (fees.data?.fees || []).filter((f) => f.isActive);

  // Pre-fill each fee with the current schedule: compulsory ones at full amount, optional ones at 0.
  useEffect(() => {
    if (!open || open.status !== 'submitted') return;
    const init = {};
    feeList.forEach((f) => { init[f.code] = f.isMandatory ? rupees(f.amountPaise) : '0'; });
    setAmounts(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, fees.data]);

  const totalPaise = feeList.reduce((s, f) => s + Math.round((Number(amounts[f.code]) || 0) * 100), 0);

  const openApp = (x) => {
    setOpen(x); setError(''); setNote(''); setRejectNote('');
    setPay({ method: 'cash', referenceNo: '', note: '' });
  };
  const done = () => { setOpen(null); list.reload(); reloadOverview(); };

  const call = async (path, method, body) => {
    setError(''); setBusy(true);
    try { await apiRequest(path, { method, body: JSON.stringify(body) }); done(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const approve = () => call(`/admin/applications/${open.id}/decision`, 'PATCH', {
    action: 'approve', note,
    fees: Object.fromEntries(feeList.map((f) => [f.code, Number(amounts[f.code]) || 0])),
  });
  const reject = () => call(`/admin/applications/${open.id}/decision`, 'PATCH', { action: 'reject', note: rejectNote });
  const verifyPayment = () => call(`/admin/applications/${open.id}/verify-payment`, 'POST', {});
  const recordPayment = () => call(`/admin/applications/${open.id}/payment`, 'POST', pay);

  const a = open;
  return (
    <>
      <div className="page-head"><div><h1>Membership applications</h1><p>Accept or reject each application. Accepted applicants pay the fee from their own login; after you verify the payment they become members.</p></div></div>
      <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={`tab ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No applications here.</Empty> : (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Applicant</th><th>Reference</th><th>Applied</th><th>Status</th><th /></tr></thead>
          <tbody>{list.data.map((x) => (
            <tr key={x.id}>
              <td><strong>{x.fullName}</strong><div className="cell-sub">{x.designation}, {x.workplace}</div></td>
              <td>{x.reference}{x.office.assignedMemberNo && <div className="cell-sub">{x.office.assignedMemberNo}</div>}</td>
              <td>{formatDate(x.createdAt)}</td>
              <td><StatusBadge status={x.status} /></td>
              <td><button className="btn-outline btn-sm" onClick={() => openApp(x)}>Open</button></td>
            </tr>))}</tbody>
        </table></div>
      )}

      {a && (
        <Modal title={`${a.fullName}: ${a.reference}`} onClose={() => setOpen(null)} wide>
          <div className="dash-two" style={{ gridTemplateColumns: '130px 1fr' }}>
            {a.hasPhoto ? <AuthImage path={`/admin/applications/${a.id}/photo`} alt="Applicant" className="avatar" /> : <div className="avatar" />}
            <div className="kv">
              <div>Designation: {a.designation}</div><div>Workplace: {a.workplace}</div>
              <div>Qualification: {a.qualification}</div><div>DOB: {formatDate(a.dateOfBirth)}</div>
              <div>Aadhaar: {a.aadhaarMasked || '-'}</div><div>PAN: {a.panMasked || '-'}</div>
              <div>Joined service: {formatDate(a.serviceJoiningDate)}</div><div>Reported as AAO: {formatDate(a.aaoReportingDate)}</div>
              <div>Email: {a.email}</div><div>Residence mobile: {a.mobile}</div>
              <div style={{ gridColumn: '1/-1' }}>Office: {a.officeAddress || '-'} {a.officePhone && `(${a.officePhone})`} {a.officeMobile && `· ${a.officeMobile}`}</div>
              <div style={{ gridColumn: '1/-1' }}>Residence: {a.residentialAddress} {a.residentialPhone && `(${a.residentialPhone})`}</div>
              <div style={{ gridColumn: '1/-1' }}>Declared at {a.declaration.place} on {formatDate(a.declaration.date)}, signed “{a.declaration.signatureName}”</div>
            </div>
          </div>
          <Notice tone="error">{error}</Notice>

          {a.status === 'submitted' && (
            <>
              <div className="section-label" style={{ marginTop: 14 }}>Accept: check the fee to collect (₹). The Life Membership ID is generated automatically.</div>
              <div className="form-grid">
                <Field label="Note to applicant (optional)" full><input className="text-input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                {feeList.map((f) => (
                  <Field key={f.code} label={`${f.label}${f.isMandatory ? '' : ' (optional)'}`}>
                    <input className="text-input" type="number" min="0" step="0.01" value={amounts[f.code] ?? ''} onChange={(e) => setAmounts((s) => ({ ...s, [f.code]: e.target.value }))} />
                  </Field>
                ))}
                <Field label="Total the applicant will pay"><input className="text-input" value={formatINR(totalPaise)} readOnly /></Field>
              </div>
              <div className="btn-row" style={{ marginTop: 12 }}>
                <button className="btn-ok" disabled={busy || totalPaise <= 0} onClick={approve}>Accept and ask the applicant to pay</button>
              </div>
              <div className="section-label" style={{ marginTop: 16 }}>Or reject (the person stays a normal user and may apply again)</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="text-input" placeholder="Reason for rejection" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
                <button className="btn-danger" disabled={busy || rejectNote.trim().length < 3} onClick={reject}>Reject</button>
              </div>
            </>
          )}

          {a.status !== 'submitted' && (
            <div className="kv" style={{ marginTop: 14 }}>
              <div>Life Membership ID (automatic): <strong>{a.office.assignedMemberNo || '-'}</strong></div>
              <div>Approved on: {formatDate(a.office.approvalDate || a.office.decidedAt)}</div>
              {(a.office.feeLines || []).map((f) => <div key={f.code}>{f.label}: {formatINR(f.amountPaise)}</div>)}
              <div>Total fee: <strong>{formatINR(a.office.totalFeePaise)}</strong></div>
              {a.office.decisionNote && <div style={{ gridColumn: '1/-1' }}>Note: {a.office.decisionNote}</div>}
              {a.status === 'completed' && (
                <div style={{ gridColumn: '1/-1' }}>Paid {formatDate(a.office.paidAt)} by {a.office.paymentMethod}{a.office.paymentReference ? ` (${a.office.paymentReference})` : ''}: receipt <strong>{a.office.receiptNo}</strong> dated {formatDate(a.office.receiptDate)}. Now an active member.</div>
              )}
            </div>
          )}

          {a.status === 'paid' && a.office.onlinePayment && (
            <>
              <Notice tone="success">Online payment received: {formatINR(a.office.totalFeePaise)} by {a.office.onlinePayment.method}, receipt {a.office.onlinePayment.receiptNo}, on {formatDate(a.office.onlinePayment.paidAt)}. Check it, then verify to make {a.fullName} a member.</Notice>
              <div className="btn-row" style={{ marginTop: 12 }}>
                <button className="btn-ok" disabled={busy} onClick={verifyPayment}>Verify payment &amp; make member</button>
              </div>
            </>
          )}

          {a.status === 'approved' && (
            <>
              <div className="section-label" style={{ marginTop: 16 }}>Applicant paid at the office? Record it here</div>
              <div className="form-grid">
                <Field label="Paid by" required>
                  <select className="text-input" value={pay.method} onChange={(e) => setPay((p) => ({ ...p, method: e.target.value }))}>
                    {METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Reference / cheque no. (optional)"><input className="text-input" value={pay.referenceNo} onChange={(e) => setPay((p) => ({ ...p, referenceNo: e.target.value }))} /></Field>
                <Field label="Note (optional)" full><input className="text-input" value={pay.note} onChange={(e) => setPay((p) => ({ ...p, note: e.target.value }))} /></Field>
              </div>
              <div className="btn-row" style={{ marginTop: 12 }}>
                <button className="btn-ok" disabled={busy} onClick={recordPayment}>Record {formatINR(a.office.totalFeePaise)} received &amp; make member</button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
