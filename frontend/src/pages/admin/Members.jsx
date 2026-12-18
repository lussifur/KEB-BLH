import { useState } from 'react';
import { apiRequest, formatDate } from '../../services/api';
import { useApi } from '../../hooks';
import { AuthImage, Badge, Empty, Loading, Modal, Notice, StatusBadge } from '../../components/ui';
import { useOutletContext } from 'react-router-dom';

const FILTERS = [['', 'All'], ['pending', 'Awaiting verification'], ['review', 'Office review'], ['active', 'Active'], ['rejected', 'Rejected'], ['disabled', 'Disabled']];

export default function Members() {
  const { reloadOverview } = useOutletContext();
  const [status, setStatus] = useState('pending');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const list = useApi(`/admin/members?status=${status}&q=${encodeURIComponent(query)}`);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [reasonFor, setReasonFor] = useState(null); // { member, action }
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (member, action, why = '') => {
    setError(''); setBusy(true);
    try {
      await apiRequest(`/admin/members/${member.id}/status`, { method: 'PATCH', body: JSON.stringify({ action, reason: why }) });
      setReasonFor(null); setReason(''); setSelected(null);
      list.reload(); reloadOverview();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const needsReason = (action) => ['reject', 'review', 'disable'].includes(action);
  const start = (member, action) => (needsReason(action) ? (setReasonFor({ member, action }), setReason('')) : act(member, action));

  const buttons = (m) => (
    <div className="btn-row">
      {['pending', 'review', 'rejected'].includes(m.accountStatus) && <button className="btn-ok btn-sm" onClick={() => start(m, 'approve')}>Approve</button>}
      {['pending', 'active'].includes(m.accountStatus) && <button className="btn-outline btn-sm" onClick={() => start(m, 'review')}>Send to review</button>}
      {['pending', 'review', 'active'].includes(m.accountStatus) && <button className="btn-danger btn-sm" onClick={() => start(m, 'reject')}>Reject</button>}
      {m.accountStatus === 'disabled' ? <button className="btn-ok btn-sm" onClick={() => start(m, 'enable')}>Enable</button> : <button className="btn-outline btn-sm" onClick={() => start(m, 'disable')}>Disable</button>}
    </div>
  );

  return (
    <>
      <div className="page-head"><div><h1>Members</h1><p>Verify member registrations before they can book. Compare each with the member register.</p></div></div>
      <div className="tabs">{FILTERS.map(([k, l]) => <button key={k} className={`tab ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <input className="text-input" placeholder="Search name, email or ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-outline btn-sm">Search</button>
      </form>
      <Notice tone="error">{error}</Notice>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No members in this view.</Empty> : (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Member</th><th>ID</th><th>Register</th><th>Status</th><th /></tr></thead>
          <tbody>{list.data.map((m) => (
            <tr key={m.id}>
              <td><strong>{m.fullName}</strong><div className="cell-sub">{m.designation}, {m.workplace}</div></td>
              <td>{m.memberNo}</td>
              <td>{m.register.found ? <><Badge tone="green">In register</Badge> <StatusBadge status={m.register.duesStatus} /></> : <Badge tone="red">Not in register</Badge>}</td>
              <td><StatusBadge status={m.accountStatus} />{m.statusReason && <div className="cell-sub">{m.statusReason}</div>}</td>
              <td><button className="btn-outline btn-sm" onClick={() => setSelected(m)}>View</button></td>
            </tr>))}</tbody>
        </table></div>
      )}

      {selected && (
        <Modal title={selected.fullName} onClose={() => setSelected(null)} wide>
          <div className="dash-two" style={{ gridTemplateColumns: '130px 1fr' }}>
            {selected.hasPhoto ? <AuthImage path={`/admin/members/${selected.id}/photo`} alt="Member" className="avatar" /> : <div className="avatar" />}
            <MemberDetail id={selected.id} />
          </div>
          <div style={{ marginTop: 14 }}>{buttons(selected)}</div>
        </Modal>
      )}

      {reasonFor && (
        <Modal title={`${reasonFor.action[0].toUpperCase()}${reasonFor.action.slice(1)}: ${reasonFor.member.fullName}`} onClose={() => setReasonFor(null)}>
          <div className="form-stack">
            <label className="field"><span className="input-label">Reason (shown to the member)</span>
              <textarea className="text-area" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></label>
            <button className="btn-primary-solid" disabled={busy || reason.trim().length < 3} onClick={() => act(reasonFor.member, reasonFor.action, reason)}>Confirm</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function MemberDetail({ id }) {
  const { data, loading } = useApi(`/admin/members/${id}`);
  if (loading || !data) return <Loading />;
  const { user: u, register: r } = data;
  return (
    <div>
      <div className="kv">
        <div>ID: <strong>{u.memberNo}</strong></div><div>DOB: {formatDate(u.dateOfBirth)}</div>
        <div>Designation: {u.designation}</div><div>Workplace: {u.workplace}</div>
        <div>Personal: {u.phone}, {u.email}</div><div>Official: {u.officialPhone || '-'}, {u.officialEmail || '-'}</div>
        <div style={{ gridColumn: '1/-1' }}>Address: {u.residentialAddress}</div>
      </div>
      <div className="section-label" style={{ marginTop: 12 }}>Member register</div>
      {r.found ? (
        <div className="kv">
          <div>Name on register: {r.name}</div><div>Dues: <StatusBadge status={r.duesStatus} /></div>
          <div>Designation: {r.designation || '-'}</div><div>Workplace: {r.workplace || '-'}</div>
          {r.duesNote && <div style={{ gridColumn: '1/-1' }}>Note: {r.duesNote}</div>}
        </div>
      ) : <Notice tone="warn">This Life Membership ID is not in the register.</Notice>}
    </div>
  );
}
