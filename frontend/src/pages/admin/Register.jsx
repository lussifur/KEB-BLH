import { useState } from 'react';
import { apiRequest, formatINR, toFormData } from '../../services/api';
import { useApi } from '../../hooks';
import { AuthImage, Badge, Empty, Field, Loading, Modal, Notice, StatusBadge } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

// Dues, in plain words. These three states decide what happens when a member asks to book.
const DUES_HELP = [
  { key: 'clear', title: 'Paid up', text: 'The member owes nothing. Their booking is accepted and they get the member discount.' },
  { key: 'overdue', title: 'Owes money', text: 'The member has unpaid subscription. Their booking is refused until the office marks them Paid up.' },
  { key: 'unknown', title: 'Not checked yet', text: 'The office has not recorded their payment position. Their booking goes to the office to be checked by hand.' },
];

// What the "missing details" list shows, in the words an office clerk uses.
const FIELD_LABEL = {
  designation: 'Designation', workplace: 'Place of working', company: 'Company', academic_qualification: 'Academic qualification',
  date_of_birth: 'Date of birth', aadhaar: 'Aadhaar number', pan: 'PAN', service_joining_date: 'Date of entry into service',
  aao_reporting_date: 'Date of report as AAO', photo: 'Photo', office_address: 'Office address', office_phone: 'Office phone',
  office_mobile: 'Office mobile', residential_address: 'Residential address', residential_phone: 'Residential phone',
  mobile: 'Mobile', email: 'Email',
};

const BLANK = {
  memberNo: '', fullName: '', serviceStatus: 'working', designation: '', workplace: '', companyId: '', academicQualification: '',
  dateOfBirth: '', aadhaar: '', pan: '', serviceJoiningDate: '', aaoReportingDate: '',
  officeAddress: '', officePhone: '', officeMobile: '', officeEmail: '',
  residentialAddress: '', residentialPhone: '', mobile: '', email: '',
  duesStatus: 'unknown', duesAmount: '', duesNote: '', isActive: true,
};

const toForm = (r) => ({
  id: r.id, memberNo: r.memberNo, fullName: r.fullName, serviceStatus: r.serviceStatus, designation: r.designation, workplace: r.workplace,
  companyId: r.companyId ?? '', academicQualification: r.academicQualification, dateOfBirth: r.dateOfBirth, aadhaar: '', pan: '',
  serviceJoiningDate: r.serviceJoiningDate, aaoReportingDate: r.aaoReportingDate,
  officeAddress: r.officeAddress, officePhone: r.officePhone, officeMobile: r.officeMobile, officeEmail: r.officeEmail,
  residentialAddress: r.residentialAddress, residentialPhone: r.residentialPhone, mobile: r.mobile, email: r.email,
  duesStatus: r.duesStatus, duesAmount: r.duesAmountPaise ? String(r.duesAmountPaise / 100) : '', duesNote: r.duesNote, isActive: r.isActive,
  aadhaarMasked: r.aadhaarMasked, panMasked: r.panMasked, hasPhoto: r.hasPhoto, missingFields: r.missingFields,
});

function Section({ title, hint, children }) {
  return (
    <fieldset className="reg-section">
      <legend>{title}</legend>
      {hint && <p className="reg-section-hint">{hint}</p>}
      <div className="form-grid">{children}</div>
    </fieldset>
  );
}

export default function Register() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [dues, setDues] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const [page, setPage] = useState(1);
  const list = useApi(`/admin/register?q=${encodeURIComponent(query)}&duesStatus=${dues}&incomplete=${incomplete ? 1 : 0}&page=${page}`);
  const companies = useApi('/admin/companies');
  const [edit, setEdit] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setEdit((f) => ({ ...f, [k]: e.target.value }));

  const data = list.data;
  const items = data?.items ?? [];
  const summary = data?.summary;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const openEdit = (r) => { setEdit(toForm(r)); setPhoto(null); setError(''); };
  const openNew = () => { setEdit({ ...BLANK }); setPhoto(null); setError(''); };

  const save = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const { id, aadhaarMasked, panMasked, hasPhoto, missingFields, ...body } = edit; // eslint-disable-line no-unused-vars
      const saved = await apiRequest(id ? `/admin/register/${id}` : '/admin/register', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      if (photo) await apiRequest(`/admin/register/${saved.id}/photo`, { method: 'POST', body: toFormData({ photo }) });
      setInfo(`Saved ${saved.fullName} (${saved.memberNo}).${saved.missingFields?.length ? ` Still missing: ${saved.missingFields.map((m) => FIELD_LABEL[m] || m).join(', ')}.` : ' All details are now complete.'}`);
      setEdit(null); setPhoto(null); list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const importCsv = async () => {
    setError(''); setInfo(''); setBusy(true);
    try {
      const r = await apiRequest('/admin/register/import', { method: 'POST', body: JSON.stringify({ csv }) });
      setInfo(r.message); setCsv(''); setCsvOpen(false); list.reload();
    } catch (err) {
      setError(err.message + (err.details?.length ? `: ${err.details.slice(0, 5).map((d) => (typeof d === 'string' ? d : JSON.stringify(d))).join('; ')}` : ''));
    } finally { setBusy(false); }
  };

  const retired = edit?.serviceStatus === 'retired';

  return (
    <>
      <div className="page-head"><div><h1>Members</h1><p>Every member of the association: their details, and whether they are paid up.</p></div>
        <div className="btn-row">
          <button className="btn-outline" onClick={() => { setCsvOpen(true); setError(''); }}>Import CSV</button>
          <button className="btn-primary-solid" style={{ width: 'auto' }} onClick={openNew}>Add member</button>
        </div>
      </div>
      <Notice tone="success">{info}</Notice>

      {summary && (
        <div className="reg-stats">
          <div><strong>{summary.total}</strong><span>Members</span></div>
          <div><strong>{summary.complete}</strong><span>Details complete</span></div>
          <div className={summary.total - summary.complete ? 'reg-stat-warn' : ''}><strong>{summary.total - summary.complete}</strong><span>Need details</span></div>
          <div><strong>{summary.clear}</strong><span>Paid up</span></div>
          <div><strong>{summary.overdue}</strong><span>Owe money</span></div>
          <div><strong>{summary.unknown}</strong><span>Not checked</span></div>
        </div>
      )}

      <button type="button" className="reg-help-toggle" onClick={() => setHelpOpen((v) => !v)} aria-expanded={helpOpen}>
        {helpOpen ? 'Hide' : 'What do “Paid up”, “Owes money” and “Not checked” mean?'}
      </button>
      {helpOpen && (
        <div className="reg-help">
          {DUES_HELP.map((d) => (
            <div key={d.key}><StatusBadge status={d.key} /><p>{d.text}</p></div>
          ))}
          <p className="reg-help-foot">“Dues” means the association subscription the member still has to pay. You change it in the member’s form, under <em>Subscription (dues)</em>.</p>
        </div>
      )}

      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setQuery(q); setPage(1); }}>
        <input className="text-input" placeholder="Search name or L.M. number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select-input" value={dues} onChange={(e) => { setDues(e.target.value); setPage(1); }}>
          <option value="">Any payment position</option><option value="clear">Paid up</option><option value="overdue">Owes money</option><option value="unknown">Not checked yet</option>
        </select>
        <label className="check-row reg-filter"><input type="checkbox" checked={incomplete} onChange={(e) => { setIncomplete(e.target.checked); setPage(1); }} /> Only members with missing details</label>
        <button className="btn-outline btn-sm">Search</button>
      </form>

      {list.error && <Notice tone="error">{list.error}</Notice>}
      {list.loading && !data ? <Loading /> : !items.length ? <Empty>{data?.total === 0 && !query && !dues && !incomplete ? 'No members yet. Add a member or import a CSV.' : 'No member matches this search.'}</Empty> : (
        <>
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>L.M. no</th><th>Name</th><th>Payment position</th><th>Details</th><th /></tr></thead>
            <tbody>{items.map((r) => (
              <tr key={r.id}><td>{r.memberNo}</td><td><strong>{r.fullName}</strong><div className="cell-sub">{[r.designation, r.workplace].filter(Boolean).join(', ') || '-'}{r.serviceStatus === 'retired' ? ', Retired' : ''}</div></td>
                <td><StatusBadge status={r.duesStatus} />{r.duesStatus === 'overdue' && r.duesAmountPaise > 0 && <div className="cell-sub">{formatINR(r.duesAmountPaise)} owed</div>}{!r.isActive && <div className="cell-sub">Inactive</div>}</td>
                <td>{r.missingFields.length === 0 ? <Badge tone="green">Complete</Badge> : <span title={r.missingFields.map((m) => FIELD_LABEL[m] || m).join(', ')}><Badge tone="amber">{r.missingFields.length} missing</Badge></span>}</td>
                <td><button className="btn-outline btn-sm" onClick={() => openEdit(r)}>{r.missingFields.length ? 'Complete' : 'Edit'}</button></td></tr>))}</tbody>
          </table></div>
          <div className="reg-pager">
            <span>Showing {(page - 1) * data.pageSize + 1} to {Math.min(page * data.pageSize, data.total)} of {data.total}</span>
            <div className="btn-row">
              <button className="btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <button className="btn-outline btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        </>
      )}

      {edit && (
        <Modal title={edit.id ? `Edit member: ${edit.fullName}` : 'Add member'} onClose={() => setEdit(null)} wide>
          <form className="form-stack" onSubmit={save}>
            <Notice tone="error">{error}</Notice>
            {edit.id && edit.missingFields?.length > 0 && (
              <Notice tone="info">Still to fill in: {edit.missingFields.map((m) => FIELD_LABEL[m] || m).join(', ')}.</Notice>
            )}

            <Section title="Personal and professional information">
              <Field label="Life Membership (L.M.) number" required><input className="text-input" value={edit.memberNo} onChange={set('memberNo')} required /></Field>
              <Field label="Name of the Officer (block letters)" required><input className="text-input" value={edit.fullName} onChange={set('fullName')} required /></Field>
              <Field label="Designation"><input className="text-input" value={edit.designation} onChange={set('designation')} placeholder="AAO, AO, DCA, CA, FA…" /></Field>
              <Field label="Place of working"><input className="text-input" value={edit.workplace} onChange={set('workplace')} /></Field>
              <Field label="Company" hint={companies.data?.length === 0 ? 'No companies are set up yet.' : undefined}>
                <select className="select-input" value={edit.companyId} onChange={set('companyId')}>
                  <option value="">Not set</option>
                  {(companies.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                </select>
              </Field>
              <Field label="Working or retired"><select className="select-input" value={edit.serviceStatus} onChange={set('serviceStatus')}><option value="working">Working</option><option value="retired">Retired</option></select></Field>
              <Field label="Academic qualification"><input className="text-input" value={edit.academicQualification} onChange={set('academicQualification')} /></Field>
              <Field label="Date of birth"><input className="text-input" type="date" value={edit.dateOfBirth} onChange={set('dateOfBirth')} /></Field>
              <Field label="Aadhaar card number" hint={edit.aadhaarMasked ? `On file: ${edit.aadhaarMasked}. Type a new number only to replace it.` : 'Not recorded yet. 12 digits, starting with 2–9.'}>
                <input className="text-input" inputMode="numeric" autoComplete="off" value={edit.aadhaar} onChange={set('aadhaar')} placeholder={edit.aadhaarMasked || 'Enter 12 digits'} />
              </Field>
              <Field label="PAN number" hint={edit.panMasked ? `On file: ${edit.panMasked}. Type a new PAN only to replace it.` : 'Not recorded yet. Example ABCPD1234F.'}>
                <input className="text-input" autoComplete="off" value={edit.pan} onChange={(e) => setEdit((f) => ({ ...f, pan: e.target.value.toUpperCase() }))} placeholder={edit.panMasked || 'ABCPD1234F'} maxLength={10} />
              </Field>
              <Field label="Date of entry into service"><input className="text-input" type="date" value={edit.serviceJoiningDate} onChange={set('serviceJoiningDate')} /></Field>
              <Field label="Date of report as Assistant Accounts Officer"><input className="text-input" type="date" value={edit.aaoReportingDate} onChange={set('aaoReportingDate')} /></Field>
              <Field label="Passport-size photograph" full>
                <div className="reg-photo">
                  {edit.id && edit.hasPhoto && !photo && <AuthImage path={`/admin/register/${edit.id}/photo`} alt="Member" className="avatar" />}
                  <PhotoInput file={photo} onChange={setPhoto} crop={CROP_PRESETS.passport} label={edit.hasPhoto ? 'Replace photo' : 'Choose photo'} />
                </div>
              </Field>
            </Section>

            <Section title="Office contact information" hint={retired ? 'Not needed for a retired member.' : undefined}>
              <Field label="Office address" full><textarea className="text-area" rows={2} value={edit.officeAddress} onChange={set('officeAddress')} /></Field>
              <Field label="Office phone (with STD code)"><input className="text-input" value={edit.officePhone} onChange={set('officePhone')} placeholder="080-22212345" /></Field>
              <Field label="Office mobile"><input className="text-input" inputMode="numeric" value={edit.officeMobile} onChange={set('officeMobile')} placeholder="10 digits" /></Field>
              <Field label="Office email"><input className="text-input" type="email" value={edit.officeEmail} onChange={set('officeEmail')} /></Field>
            </Section>

            <Section title="Residential contact information">
              <Field label="Residential address" full><textarea className="text-area" rows={2} value={edit.residentialAddress} onChange={set('residentialAddress')} /></Field>
              <Field label="Residential phone (with STD code)"><input className="text-input" value={edit.residentialPhone} onChange={set('residentialPhone')} /></Field>
              <Field label="Mobile number"><input className="text-input" inputMode="numeric" value={edit.mobile} onChange={set('mobile')} placeholder="10 digits" /></Field>
              <Field label="Email address" full><input className="text-input" type="email" value={edit.email} onChange={set('email')} /></Field>
            </Section>

            <Section title="Subscription (dues)" hint="Does this member owe the association money? This decides whether their room bookings are accepted.">
              <Field label="Payment position">
                <select className="select-input" value={edit.duesStatus} onChange={set('duesStatus')}>
                  <option value="clear">Paid up, owes nothing</option>
                  <option value="overdue">Owes money</option>
                  <option value="unknown">Not checked yet</option>
                </select>
              </Field>
              <Field label="Amount owed (₹)" hint="Only when they owe money."><input className="text-input" type="number" min="0" step="0.01" value={edit.duesAmount} onChange={set('duesAmount')} /></Field>
              <Field label="Note" full><input className="text-input" value={edit.duesNote} onChange={set('duesNote')} /></Field>
              {edit.id && <label className="check-row" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit((f) => ({ ...f, isActive: e.target.checked }))} /> Active member (untick if they have left the association)</label>}
            </Section>

            <button className="btn-primary-solid" disabled={busy}>{busy ? 'Saving…' : 'Save member'}</button>
          </form>
        </Modal>
      )}

      {csvOpen && (
        <Modal title="Import members from CSV" onClose={() => setCsvOpen(false)} wide>
          <div className="form-stack">
            <Notice tone="error">{error}</Notice>
            <p style={{ fontSize: 13 }}>Header row required: <code>member_no, full_name</code> (optional: <code>designation, workplace, dues_status, dues_amount, dues_note</code>). Existing numbers are updated. The other details are added member by member afterwards.</p>
            <textarea className="text-area" rows={10} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="member_no,full_name,designation,workplace,dues_status,dues_amount" />
            <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
            <button className="btn-primary-solid" disabled={busy || !csv.trim()} onClick={importCsv}>Import</button>
          </div>
        </Modal>
      )}
    </>
  );
}
