import { useState } from 'react';
import { apiRequest, assetUrl, toFormData } from '../../services/api';
import { useApi } from '../../hooks';
import { Badge, Empty, Field, Loading, Modal, Notice } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

const KINDS = {
  'office-bearers': {
    label: 'Office bearers', extra: ['term', 'Term (e.g. 2023 to 2026)'],
    categories: [['office_bearer', 'Central office bearer'], ['vice_president', 'ESCOM vice president'], ['cec_member', 'Central Executive Committee member'], ['organizing_secretary', 'ESCOM organizing secretary'], ['leadership', 'Chairperson / director'], ['general_manager', 'General manager (A & HR)'], ['company_secretary', 'Company secretary'], ['circle_member', 'Circle executive member'], ['special_invitee', 'Special invitee']],
  },
  officials: {
    label: 'Power-sector officials', extra: ['organization', 'Organization'],
    categories: [['chairperson', 'Chairperson'], ['managing_director', 'Managing director'], ['other', 'Other']],
  },
};

export default function People({ officeOnly = false }) {
  const [kind, setKind] = useState('office-bearers');
  const [search, setSearch] = useState('');
  const cfg = KINDS[kind];
  const list = useApi(`/admin/${kind}`);
  const [edit, setEdit] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const blank = () => ({ fullName: '', designation: '', category: cfg.categories[0][0], [cfg.extra[0]]: '', organization: '', officePhone: '', phone: '', email: '', displayOrder: '0', isActive: true });
  const set = (k) => (e) => setEdit((f) => ({ ...f, [k]: e.target.value }));
  const labelOf = (c) => cfg.categories.find(([k]) => k === c)?.[1] || c;
  const query = search.trim().toLocaleLowerCase();
  const people = (list.data || []).filter((p) => !query || [
    p.fullName, p.designation, p.category, labelOf(p.category), p.term,
    p.organization, p.phone, p.email, p.displayOrder,
  ].some((value) => String(value ?? '').toLocaleLowerCase().includes(query)));

  const save = async (e) => {
    e.preventDefault(); setError('');
    const { id, photoUrl, ...rest } = edit; void photoUrl;
    if (id && !photo) {
      const prevList = list.data;
      const snapshot = { ...edit };
      list.setData((cur) =>
        (cur || []).map((row) => (row.id === id ? { ...row, ...rest, displayOrder: Number(rest.displayOrder || 0) } : row))
      );
      setEdit(null);
      try {
        await apiRequest(`/admin/${kind}/${id}`, { method: 'PATCH', body: toFormData(rest) });
        list.reload();
      } catch (err) {
        list.setData(prevList);
        setEdit(snapshot);
        setError(`${err.message} Reverted changes.`);
      }
      return;
    }

    setBusy(true);
    try {
      const body = toFormData({ ...rest, photo });
      await apiRequest(id ? `/admin/${kind}/${id}` : `/admin/${kind}`, { method: id ? 'PATCH' : 'POST', body });
      setEdit(null); setPhoto(null); list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async (p) => {
    if (!window.confirm(`Remove ${p.fullName}?`)) return;
    try { await apiRequest(`/admin/${kind}/${p.id}`, { method: 'DELETE' }); list.reload(); } catch (err) { setError(err.message); }
  };

  return (
    <>
      <div className="page-head"><div><h1>People</h1><p>Office bearers and power-sector officials shown on the public site.</p></div>
        <button className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => { setEdit(blank()); setPhoto(null); setError(''); }}>Add person</button></div>
      {!officeOnly && <div className="tabs">{Object.entries(KINDS).map(([k, v]) => <button key={k} className={`tab ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{v.label}</button>)}</div>}
      <div className="toolbar" role="search">
        <input
          className="text-input"
          type="search"
          aria-label="Search people"
          placeholder="Search name, group, or order"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: '1 1 260px', maxWidth: 440 }}
        />
        {search && <button type="button" className="btn-outline btn-sm" onClick={() => setSearch('')}>Clear</button>}
        {!list.loading && <span className="field-hint" role="status">{people.length} of {list.data?.length || 0} people</span>}
      </div>
      <Notice tone="error">{!edit ? error : ''}</Notice>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>Nobody added yet.</Empty> : (
        !people.length ? <Empty>No people match your search.</Empty> :
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Person</th><th>Group</th><th>Order</th><th /></tr></thead>
          <tbody>{people.map((p) => (
            <tr key={p.id}>
              <td style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {p.photoUrl ? <img src={assetUrl(p.photoUrl)} alt="" loading="lazy" decoding="async" width="40" height="40" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }} /> : <span className="avatar" style={{ width: 40, height: 40 }} />}
                <div><strong>{p.fullName}</strong><div className="cell-sub">{p.designation}{p[cfg.extra[0]] ? `, ${p[cfg.extra[0]]}` : ''}</div></div>
              </td>
              <td>{labelOf(p.category)} {!p.isActive && <Badge tone="gray">Hidden</Badge>}</td><td>{p.displayOrder}</td>
              <td><div className="btn-row">
                <button className="btn-outline btn-sm" onClick={() => { setEdit({ ...p, displayOrder: String(p.displayOrder), [cfg.extra[0]]: p[cfg.extra[0]] || '' }); setPhoto(null); setError(''); }}>Edit</button>
                <button className="btn-danger btn-sm" onClick={() => remove(p)}>Delete</button></div></td>
            </tr>))}</tbody>
        </table></div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit person' : 'Add person'} onClose={() => setEdit(null)} wide>
          <form className="form-stack" onSubmit={save}>
            <Notice tone="error">{error}</Notice>
            <PhotoInput file={photo} onChange={setPhoto} existingUrl={edit.photoUrl ? assetUrl(edit.photoUrl) : ''} crop={CROP_PRESETS.person} />
            <div className="form-grid">
              <Field label="Name" required><input className="text-input" value={edit.fullName} onChange={set('fullName')} required /></Field>
              <Field label="Designation" required><input className="text-input" value={edit.designation} onChange={set('designation')} required /></Field>
              <Field label="Group" required><select className="select-input" value={edit.category} onChange={set('category')}>{cfg.categories.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label={cfg.extra[1]}><input className="text-input" value={edit[cfg.extra[0]] || ''} onChange={set(cfg.extra[0])} /></Field>
              {kind === 'office-bearers' && <>
                <Field label="Workplace / address" full><input className="text-input" value={edit.organization || ''} onChange={set('organization')} /></Field>
                <Field label="Office phone"><input className="text-input" value={edit.officePhone || ''} onChange={set('officePhone')} /></Field>
              </>}
              <Field label="Phone"><input className="text-input" value={edit.phone || ''} onChange={set('phone')} /></Field>
              <Field label="Email"><input className="text-input" type="email" value={edit.email || ''} onChange={set('email')} /></Field>
              <Field label="Display order" hint="Smaller numbers appear first"><input className="text-input" type="number" min="0" max="9999" value={edit.displayOrder} onChange={set('displayOrder')} /></Field>
              <label className="check-row"><input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit((f) => ({ ...f, isActive: e.target.checked }))} /> Show on website</label>
            </div>
            <button className="btn-primary-solid" disabled={busy}>Save</button>
          </form>
        </Modal>
      )}
    </>
  );
}
