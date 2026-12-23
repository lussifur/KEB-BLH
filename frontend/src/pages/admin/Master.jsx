import { useEffect, useState } from 'react';
import { Navigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { apiDownloadFile, apiRequest, formatDateTime, formatINR } from '../../services/api';
import { resetSiteCache, useApi } from '../../hooks';
import { Badge, Field, Loading, Modal, Notice, StatusBadge } from '../../components/ui';
import GatewaySwitch from '../../components/GatewaySwitch';
import MasterQrScanner from '../../components/MasterQrScanner';
import HomeSlidesAdmin from './HomeSlidesAdmin';
import People from './People';

const RATE_GROUPS = [
  ['ac_4bed', 'AC four-bed rooms'], ['ac_2bed', 'AC two-bed rooms'],
  ['nonac_2bed', 'Non-AC two-bed rooms'], ['nonac_1bed', 'Non-AC one-bed rooms'],
  ['convention_hall', 'Convention hall'], ['dining_hall', 'Dining hall'],
];

export default function Master() {
  const { user } = useOutletContext();
  if (user.role !== 'master_admin') return <Navigate to="/admin" replace />;
  return <MasterInner />;
}

function MasterInner() {
  const { reloadOverview } = useOutletContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get('tab');
  const initialQr = searchParams.get('qr') || '';
  const [tab, setTab] = useState(paramTab || (initialQr ? 'qr_scanner' : 'controls'));

  useEffect(() => {
    if (paramTab && paramTab !== tab) setTab(paramTab);
  }, [paramTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const chooseTab = (next) => {
    setTab(next);
    if (searchParams.has('tab') || searchParams.has('qr')) {
      setSearchParams(next === 'controls' ? {} : { tab: next }, { replace: true });
    }
  };

  return (
    <>
      <div className="page-head"><div><h1>Master admin</h1><p>Controls available only to the master admin.</p></div></div>
      <div className="tabs">{[['controls', 'Payment & pricing'], ['qr_scanner', 'QR Check-In / Out'], ['bearers', 'Office bearer profiles'], ['home_photos', 'Home slideshow'], ['admins', 'Admin accounts'], ['bookings_data', 'Room bookings & export'], ['delete_member', 'Delete member'], ['audit', 'Audit log']].map(([k, l]) => <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => chooseTab(k)}>{l}</button>)}</div>
      {tab === 'controls' && <Controls />}
      {tab === 'qr_scanner' && <MasterQrScanner initialQr={initialQr} onScanned={() => reloadOverview?.()} />}
      {tab === 'bearers' && <People officeOnly />}
      {tab === 'home_photos' && <HomeSlidesAdmin />}
      {tab === 'admins' && <Admins />}
      {tab === 'bookings_data' && <BookingDataPanel reloadOverview={reloadOverview} />}
      {tab === 'delete_member' && <MemberDeletion />}
      {tab === 'audit' && <Audit />}
    </>
  );
}

function BookingDataPanel({ reloadOverview }) {
  const [scope, setScope] = useState('room');
  const summary = useApi(`/master/bookings/summary?scope=${scope}`);
  const [exportProof, setExportProof] = useState(null);
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const d = summary.data;
  const expectedConfirm = scope === 'room' ? 'DELETE ALL ROOM BOOKINGS' : 'DELETE ALL BOOKINGS';
  const scopeLabel = scope === 'room' ? 'room booking' : 'all booking';
  const isExportValid = Boolean(
    exportProof?.exportToken &&
    exportProof.scope === scope &&
    d?.snapshotHash &&
    exportProof.checksum === d.snapshotHash
  );

  const changeScope = (nextScope) => {
    setScope(nextScope);
    setConfirmText('');
    setError('');
    setInfo('');
  };

  const downloadExcel = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiDownloadFile(`/master/bookings/export?scope=${scope}`, `keb-${scope}-bookings.xlsx`);
      setExportProof(res);
      setInfo(`Downloaded ${res.filename} (${res.count} booking${res.count === 1 ? '' : 's'}). Deletion is now unlocked for this snapshot.`);
      summary.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      const res = await apiRequest('/master/bookings', {
        method: 'DELETE',
        body: JSON.stringify({ scope, exportToken: exportProof.exportToken, confirmText }),
      });
      setExportProof(null);
      setConfirmText('');
      setInfo(`Deleted ${res.deletedBookings} booking(s) and ${res.deletedBookingPayments} payment record(s) after verified Excel export.`);
      summary.reload();
      reloadOverview?.();
    } catch (err) {
      setError(err.message);
      summary.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-stack">
      <div className="white-panel form-stack">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0 }}>Download &amp; manage booking data</h3>
            <p className="field-hint" style={{ marginTop: 4 }}>
              Download booking records as an Excel (.xlsx) workbook anytime. Deleting records is unlocked only after downloading a matching Excel backup.
            </p>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className={scope === 'room' ? 'btn-primary-solid btn-sm' : 'btn-outline btn-sm'}
              style={{ width: 'auto' }}
              onClick={() => changeScope('room')}
            >
              Room bookings only
            </button>
            <button
              type="button"
              className={scope === 'all' ? 'btn-primary-solid btn-sm' : 'btn-outline btn-sm'}
              style={{ width: 'auto' }}
              onClick={() => changeScope('all')}
            >
              All bookings (Rooms &amp; Halls)
            </button>
          </div>
        </div>

        <Notice tone="error">{error || summary.error}</Notice>
        <Notice tone="success">{info}</Notice>

        {summary.loading || !d ? <Loading /> : (
          <>
            <div className="reg-stats" style={{ marginBottom: 4 }}>
              <div><strong>{d.bookingsCount}</strong><span>{scope === 'room' ? 'Room bookings' : 'Total bookings'}</span></div>
              <div><strong>{d.confirmedCount}</strong><span>Confirmed</span></div>
              <div><strong>{d.pendingCount}</strong><span>Pending</span></div>
              <div><strong>{d.paymentsCount}</strong><span>Payment receipts</span></div>
              <div><strong>{formatINR(d.totalAmountPaise)}</strong><span>Total billed</span></div>
              <div><strong>{formatINR(d.paidPaise)}</strong><span>Total collected</span></div>
            </div>

            <div className="btn-row">
              <button
                type="button"
                className="btn-primary-solid"
                style={{ width: 'auto' }}
                disabled={busy}
                onClick={downloadExcel}
              >
                {busy ? 'Preparing Excel…' : scope === 'room' ? 'Download room bookings (.xlsx)' : 'Download all bookings (.xlsx)'}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="white-panel form-stack">
        <h3>Delete exported {scopeLabel} data</h3>
        {!d || d.bookingsCount === 0 ? (
          <Notice tone="info">There are currently no {scopeLabel} records in the database to delete.</Notice>
        ) : !isExportValid ? (
          <Notice tone="warn">
            Deletion is locked. Download the latest Excel (.xlsx) export above first so you have a verified backup of all {d.bookingsCount} record(s).
          </Notice>
        ) : (
          <>
            <Notice tone="success">
              Excel backup verified: <strong>{exportProof.filename}</strong> ({exportProof.count} booking(s), checksum <code data-i18n-skip>{exportProof.checksum.slice(0, 12)}</code>).
            </Notice>
            <Notice tone="warn">
              This will permanently delete all {d.bookingsCount} {scopeLabel} record(s) and {d.paymentsCount} linked payment receipt(s) from the database. Type <strong>{expectedConfirm}</strong> below to confirm.
            </Notice>
            <Field label={`Type ${expectedConfirm} to confirm`} required>
              <input
                className="text-input"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={expectedConfirm}
              />
            </Field>
            <div className="btn-row">
              <button
                type="button"
                className="btn-danger"
                style={{ width: 'fit-content' }}
                disabled={busy || confirmText.trim().toUpperCase() !== expectedConfirm}
                onClick={deleteAll}
              >
                {busy ? 'Deleting…' : scope === 'room' ? 'Delete all room booking data' : 'Delete all booking data'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MemberDeletion() {
  const [memberNo, setMemberNo] = useState('');
  const [preview, setPreview] = useState(null);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const lookup = async (e) => {
    e.preventDefault();
    setError(''); setInfo(''); setPreview(null); setConfirmation(''); setBusy(true);
    try {
      setPreview(await apiRequest(`/master/members/purge-preview?memberNo=${encodeURIComponent(memberNo.trim())}`));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    setError(''); setBusy(true);
    try {
      await apiRequest('/master/members', {
        method: 'DELETE',
        body: JSON.stringify({
          memberNo: preview.memberNo,
          confirmMemberNo: confirmation,
          expected: { counts: preview.counts, recordIds: preview.recordIds },
        }),
      });
      setInfo(`Member ${preview.memberNo} was permanently deleted.`);
      setPreview(null); setConfirmation(''); setMemberNo('');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const c = preview?.counts;

  return (
    <div className="form-stack">
      <p>Find a member by exact Life Membership ID. The account, member register record, applications, bookings, payments, identity data and stored photos will be removed together.</p>
      <Notice tone="error">{error}</Notice><Notice tone="success">{info}</Notice>
      <form className="toolbar" onSubmit={lookup}>
        <input className="text-input" aria-label="Life Membership ID to delete" placeholder="Life Membership ID" value={memberNo} onChange={(e) => { setMemberNo(e.target.value); setPreview(null); setConfirmation(''); }} required />
        <button className="btn-outline btn-sm" disabled={busy || !memberNo.trim()}>{busy ? 'Searching…' : 'Find member'}</button>
      </form>
      {preview && <div className="white-panel form-stack">
        <h3>{preview.fullName || 'Member'} — {preview.memberNo}</h3>
        <p>{preview.accountStatus ? `Account status: ${preview.accountStatus}` : 'No login account linked to this ID.'}</p>
        <div className="kv">
          <div>Register records: {c.register}</div><div>Accounts: {c.accounts}</div>
          <div>Applications: {c.applications}</div><div>Bookings: {c.bookings}</div>
          <div>Payments: {c.payments + c.membershipFeePayments + c.bookingPayments}</div>
          <div>Payment events: {c.paymentEvents}</div>
        </div>
        <Notice tone="warn">This deletion cannot be undone. Type the Life Membership ID below to confirm.</Notice>
        <Field label="Confirm Life Membership ID" required><input className="text-input" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required /></Field>
        <button type="button" className="btn-danger" style={{ width: 'fit-content' }} disabled={busy || confirmation.trim().toUpperCase() !== preview.memberNo} onClick={remove}>{busy ? 'Deleting…' : 'Delete member permanently'}</button>
      </div>}
    </div>
  );
}

function Controls() {
  const settings = useApi('/admin/settings');
  const facilities = useApi('/admin/facilities');
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [rates, setRates] = useState({});
  useEffect(() => { if (settings.data) setS({ ...settings.data, memberDiscountPercent: String(settings.data.memberDiscountPercent) }); }, [settings.data]);
  if (!s || !facilities.data) return <Loading />;

  const saveSettings = async (e) => {
    e.preventDefault();
    const prevSettings = settings.data;
    const prevLocal = { ...s };
    setError('');
    setInfo('Settings saved.');
    const payload = {
      memberDiscountPercent: Number(s.memberDiscountPercent),
      diningStandaloneAllowed: s.diningStandaloneAllowed,
      ratesConfirmed: s.ratesConfirmed,
      upiPayeeVpa: s.upiPayeeVpa,
      upiPayeeName: s.upiPayeeName,
    };
    settings.setData((cur) => (cur ? { ...cur, ...payload } : cur));
    try {
      await apiRequest('/master/settings', { method: 'PATCH', body: JSON.stringify(payload) });
      resetSiteCache();
    } catch (err) {
      settings.setData(prevSettings);
      setS(prevLocal);
      setInfo('');
      setError(`${err.message} Settings reverted.`);
    }
  };
  const saveRate = async ([key, label]) => {
    setError(''); setInfo('');
    const rupees = Number(rates[key]);
    if (!Number.isFinite(rupees) || rupees < 0) return setError('Enter a valid rate.');
    try {
      await apiRequest(`/master/rates/${key}`, { method: 'PATCH', body: JSON.stringify({ publicRatePaise: Math.round(rupees * 100) }) });
      setInfo(`${label} price updated.`); setRates((r) => { const n = { ...r }; delete n[key]; return n; }); facilities.reload();
    } catch (err) { setError(err.message); }
  };
  const toggleActive = async (f) => {
    const prevFacilities = facilities.data;
    const nextActive = !f.isActive;
    setError('');
    facilities.setData((cur) => (cur || []).map((row) => (row.id === f.id ? { ...row, isActive: nextActive } : row)));
    try {
      await apiRequest(`/master/facilities/${f.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: nextActive }) });
    } catch (err) {
      facilities.setData(prevFacilities);
      setError(`${err.message} Facility toggle reverted.`);
    }
  };

  return (
    <>
      <GatewaySwitch enabled={s.paymentGatewayEnabled} onChange={(v) => setS((x) => ({ ...x, paymentGatewayEnabled: v }))} />
      <Notice tone="error">{error}</Notice><Notice tone="success">{info}</Notice>
      <form className="white-panel form-stack" onSubmit={saveSettings} style={{ marginBottom: 22 }}>
        <h3>Booking rules</h3>
        <div className="form-grid">
          <Field label="Member discount (%)" hint="Applied to association members; guests always pay the full rate."><input className="text-input" type="number" min="0" max="100" value={s.memberDiscountPercent} onChange={(e) => setS({ ...s, memberDiscountPercent: e.target.value })} /></Field>
          <Field label="UPI ID for room payment QR"><input className="text-input" value={s.upiPayeeVpa || ''} onChange={(e) => setS({ ...s, upiPayeeVpa: e.target.value })} placeholder="association@bank" /></Field>
          <Field label="UPI payee name"><input className="text-input" value={s.upiPayeeName || ''} onChange={(e) => setS({ ...s, upiPayeeName: e.target.value })} placeholder="Name shown in payment apps" /></Field>
        </div>
        <p className="field-hint">Room payment QR codes use the exact unpaid booking total. The office must verify UPI payments before recording a receipt.</p>
        <label className="check-row"><input type="checkbox" checked={s.diningStandaloneAllowed} onChange={(e) => setS({ ...s, diningStandaloneAllowed: e.target.checked })} /> Allow the dining hall to be booked on its own</label>
        <label className="check-row"><input type="checkbox" checked={s.ratesConfirmed} onChange={(e) => setS({ ...s, ratesConfirmed: e.target.checked })} /> Rates below are the office-approved prices (removes the “temporary rates” notice)</label>
        <button className="btn-primary-solid" style={{ width: 'auto' }}>Save booking rules</button>
      </form>
      <h3 style={{ marginBottom: 10 }}>Booking prices (₹ per day)</h3>
      <p style={{ marginBottom: 12 }}>{s.ratesConfirmed ? 'These are the office-approved prices.' : 'These are placeholder prices until the office confirms them.'} Changing a room type updates every room in that type. Existing booking totals stay as recorded.</p>
      <div className="table-wrap" style={{ marginBottom: 24 }}><table className="data-table">
        <thead><tr><th>Room type / hall</th><th>Spaces</th><th>Current price</th><th>New price (₹)</th></tr></thead>
        <tbody>{RATE_GROUPS.map((group) => {
          const [key, label] = group;
          const items = facilities.data.filter((f) => f.roomType === key || f.kind === key);
          if (!items.length) return null;
          const current = [...new Set(items.map((f) => f.publicRatePaise))];
          return <tr key={key}><td><strong>{label}</strong></td><td>{items.length}</td>
            <td>{current.length === 1 ? formatINR(current[0]) : 'Varies'}</td>
            <td><div style={{ display: 'flex', gap: 6 }}><input className="text-input" style={{ width: 110 }} type="number" min="0" step="0.01" value={rates[key] ?? ''} onChange={(e) => setRates({ ...rates, [key]: e.target.value })} /><button className="btn-outline btn-sm" disabled={rates[key] === undefined || rates[key] === ''} onClick={() => saveRate(group)}>Set price</button></div></td></tr>;
        })}</tbody>
      </table></div>
      <h3 style={{ marginBottom: 10 }}>Availability controls</h3>
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Room / hall</th><th>Current price / day</th><th>Active</th></tr></thead>
        <tbody>{facilities.data.map((f) => (
          <tr key={f.id}><td><strong>{f.name}</strong><div className="cell-sub">{f.kind === 'room' ? `${f.isAc ? 'AC' : 'Non-AC'}, ${f.beds} beds` : `${f.capacity} persons`}</div></td>
            <td>{formatINR(f.publicRatePaise)}</td>
            <td><button className="btn-outline btn-sm" onClick={() => toggleActive(f)}>{f.isActive ? 'Disable' : 'Enable'}</button></td></tr>))}</tbody>
      </table></div>
    </>
  );
}

function Admins() {
  const list = useApi('/master/admins');
  const [create, setCreate] = useState(null);
  const [pw, setPw] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (a, action, extra = {}) => {
    setError(''); setBusy(true);
    try { await apiRequest(`/master/admins/${a.id}`, { method: 'PATCH', body: JSON.stringify({ action, ...extra }) }); setPw(null); list.reload(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const add = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try { await apiRequest('/master/admins', { method: 'POST', body: JSON.stringify(create) }); setCreate(null); list.reload(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="toolbar"><button className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => { setCreate({ fullName: '', email: '', phone: '', password: '' }); setError(''); }}>Add admin</button></div>
      <Notice tone="error">{!create && !pw ? error : ''}</Notice>
      {list.loading ? <Loading /> : (
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Name</th><th>Role</th><th>Status</th><th /></tr></thead>
          <tbody>{list.data.map((a) => (
            <tr key={a.id}><td><strong>{a.fullName}</strong><div className="cell-sub">{a.email}</div></td>
              <td>{a.role === 'master_admin' ? <Badge tone="blue">Master admin</Badge> : <Badge>Admin</Badge>}</td><td><StatusBadge status={a.accountStatus} /></td>
              <td>{a.role === 'admin' && <div className="btn-row">
                {a.accountStatus === 'disabled' ? <button className="btn-ok btn-sm" onClick={() => act(a, 'enable')}>Enable</button> : <button className="btn-danger btn-sm" onClick={() => act(a, 'disable')}>Disable</button>}
                <button className="btn-outline btn-sm" onClick={() => { setPw({ admin: a, password: '' }); setError(''); }}>Reset password</button></div>}</td></tr>))}</tbody>
        </table></div>
      )}
      {create && (
        <Modal title="Add admin" onClose={() => setCreate(null)}>
          <form className="form-stack" onSubmit={add}>
            <Notice tone="error">{error}</Notice>
            <Field label="Full name" required><input className="text-input" value={create.fullName} onChange={(e) => setCreate({ ...create, fullName: e.target.value })} required /></Field>
            <Field label="Email (login)" required><input className="text-input" type="email" value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} required /></Field>
            <Field label="Phone"><input className="text-input" value={create.phone} onChange={(e) => setCreate({ ...create, phone: e.target.value })} /></Field>
            <Field label="Temporary password" required hint="8 to 72 characters"><input className="text-input" type="password" minLength={8} value={create.password} onChange={(e) => setCreate({ ...create, password: e.target.value })} required autoComplete="new-password" /></Field>
            <button className="btn-primary-solid" disabled={busy}>Create admin</button>
          </form>
        </Modal>
      )}
      {pw && (
        <Modal title={`Reset password: ${pw.admin.fullName}`} onClose={() => setPw(null)}>
          <div className="form-stack">
            <Notice tone="error">{error}</Notice>
            <Field label="New password" required hint="8 to 72 characters. The admin is signed out everywhere."><input className="text-input" type="password" minLength={8} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} autoComplete="new-password" /></Field>
            <button className="btn-primary-solid" disabled={busy || pw.password.length < 8} onClick={() => act(pw.admin, 'reset_password', { password: pw.password })}>Reset password</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Audit() {
  const log = useApi('/master/audit-log?limit=200');
  if (log.loading) return <Loading />;
  return (
    <div className="table-wrap"><table className="data-table">
      <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th></tr></thead>
      <tbody>{log.data.map((r) => (
        <tr key={r.id}><td>{formatDateTime(r.createdAt)}</td><td>{r.actorName || 'System'}<div className="cell-sub">{r.actorRole}</div></td><td>{r.action}</td>
          <td className="cell-sub">{r.targetType} {r.details && Object.keys(r.details).length ? JSON.stringify(r.details) : ''}</td></tr>))}</tbody>
    </table></div>
  );
}
