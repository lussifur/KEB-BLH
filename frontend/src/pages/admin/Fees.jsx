import { useState } from 'react';
import { apiRequest, formatDate, formatINR } from '../../services/api';
import { useApi } from '../../hooks';
import { Badge, Empty, Field, Loading, Modal, Notice } from '../../components/ui';

export default function Fees() {
  const data = useApi('/admin/fees');
  const [edit, setEdit] = useState(null); // existing fee being edited, or {} for a new one
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const start = (fee) => {
    setError('');
    setEdit(fee || {});
    setForm(fee
      ? { label: fee.label, amount: String(fee.amountPaise / 100), isMandatory: fee.isMandatory, isActive: fee.isActive, reason: '' }
      : { label: '', amount: '', isMandatory: true, isActive: true, reason: '' });
  };

  const save = async () => {
    setError('');
    const prev = data.data;
    const targetEdit = edit;
    const payload = targetEdit.id
      ? { label: form.label, amount: Number(form.amount), isMandatory: form.isMandatory, isActive: form.isActive, reason: form.reason }
      : { label: form.label, amount: Number(form.amount), isMandatory: form.isMandatory };

    if (targetEdit.id && prev) {
      const nextPaise = Math.round(Number(form.amount) * 100);
      const nextFees = prev.fees.map((f) =>
        f.id === targetEdit.id
          ? { ...f, label: form.label, amountPaise: nextPaise, isMandatory: Boolean(form.isMandatory), isActive: Boolean(form.isActive) }
          : f
      );
      data.setData({
        ...prev,
        fees: nextFees,
        totalPaise: nextFees.filter((f) => f.isActive && f.isMandatory).reduce((s, f) => s + f.amountPaise, 0),
      });
      setEdit(null);
      try {
        await apiRequest(`/admin/fees/${targetEdit.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        data.reload();
      } catch (err) {
        data.setData(prev);
        setEdit(targetEdit);
        setError(`${err.message} Reverted changes.`);
      }
      return;
    }

    setBusy(true);
    try {
      await apiRequest('/admin/fees', { method: 'POST', body: JSON.stringify(payload) });
      setEdit(null);
      data.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const d = data.data;
  return (
    <>
      <div className="page-head">
        <div><h1>Membership fees</h1><p>These amounts are what a new member pays after approval. Changing a fee affects only applications approved from now on.</p></div>
        <button className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => start(null)}>Add a fee</button>
      </div>
      {data.loading ? <Loading /> : !d ? <Notice tone="error">{data.error}</Notice> : (
        <>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Fee</th><th>Amount</th><th>Type</th><th>In use</th><th /></tr></thead>
            <tbody>{d.fees.map((f) => (
              <tr key={f.id}>
                <td><strong>{f.label}</strong></td>
                <td>{formatINR(f.amountPaise)}</td>
                <td>{f.isMandatory ? <Badge tone="blue">Compulsory</Badge> : <Badge tone="gray">Optional</Badge>}</td>
                <td>{f.isActive ? <Badge tone="green">Yes</Badge> : <Badge tone="red">Switched off</Badge>}</td>
                <td><button className="btn-outline btn-sm" onClick={() => start(f)}>Change</button></td>
              </tr>))}
              <tr><td><strong>Total a new member pays (compulsory fees)</strong></td><td colSpan={4}><strong>{formatINR(d.totalPaise)}</strong></td></tr>
            </tbody>
          </table></div>

          <h3 style={{ marginTop: 28 }}>Recent changes</h3>
          {!d.history.length ? <Empty>No changes yet.</Empty> : (
            <div className="table-wrap"><table className="data-table">
              <thead><tr><th>When</th><th>Fee</th><th>Change</th><th>By</th><th>Reason</th></tr></thead>
              <tbody>{d.history.map((h) => (
                <tr key={h.id}>
                  <td>{formatDate(h.changedAt)}</td><td>{h.label}</td>
                  <td>
                    {h.oldAmountPaise !== h.newAmountPaise && <div>{formatINR(h.oldAmountPaise)} to {formatINR(h.newAmountPaise)}</div>}
                    {h.oldIsMandatory !== h.newIsMandatory && <div>{h.newIsMandatory ? 'Now compulsory' : 'Now optional'}</div>}
                    {h.oldIsActive !== h.newIsActive && <div>{h.newIsActive ? 'Switched on' : 'Switched off'}</div>}
                  </td>
                  <td>{h.changedBy || '-'}</td><td>{h.note || '-'}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </>
      )}

      {edit && (
        <Modal title={edit.id ? `Change “${edit.label}”` : 'Add a fee'} onClose={() => setEdit(null)}>
          <Notice tone="error">{error}</Notice>
          <div className="form-grid">
            <Field label="Fee name" required full><input className="text-input" value={form.label} onChange={set('label')} /></Field>
            <Field label="Amount (₹)" required><input className="text-input" type="number" min="0" step="0.01" value={form.amount} onChange={set('amount')} /></Field>
            <Field label="Compulsory for every new member">
              <input type="checkbox" checked={form.isMandatory} onChange={set('isMandatory')} />
            </Field>
            {edit.id && <Field label="Currently in use"><input type="checkbox" checked={form.isActive} onChange={set('isActive')} /></Field>}
            {edit.id && <Field label="Reason for the change (optional)" full><input className="text-input" value={form.reason} onChange={set('reason')} /></Field>}
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn-ok" disabled={busy || form.label.trim().length < 2 || form.amount === ''} onClick={save}>Save</button>
          </div>
        </Modal>
      )}
    </>
  );
}
