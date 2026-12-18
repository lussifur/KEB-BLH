import { useEffect, useState } from 'react';
import { apiRequest, assetUrl, toFormData } from '../../services/api';
import { resetSiteCache, useApi } from '../../hooks';
import { Field, Loading, Notice } from '../../components/ui';
import PhotoFrame from '../../components/PhotoFrame';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

const TEXT = ['slogan', 'manager_name', 'manager_title', 'manager_phone', 'manager_email', 'office_address', 'office_phone', 'history_text'];

function ImageBox({ title, keyName, current, reload }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    setError(''); setBusy(true);
    try { await apiRequest('/admin/site/image', { method: 'POST', body: toFormData({ key: keyName, image: file }) }); setFile(null); resetSiteCache(); reload(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    try { await apiRequest(`/admin/site/image/${keyName}`, { method: 'DELETE' }); resetSiteCache(); reload(); } catch (err) { setError(err.message); }
  };
  return (
    <div className="white-panel form-stack" style={{ marginBottom: 18 }}>
      <h3>{title}</h3>
      <Notice tone="error">{error}</Notice>
      {current ? (
        <div className="site-img-preview">
          <PhotoFrame src={assetUrl(current)} alt={title} minRatio={0.6} maxRatio={1.6} />
          <small>Currently on the website, shown here the way visitors see it.</small>
        </div>
      ) : (
        <small className="field-hint">Nothing uploaded yet.</small>
      )}
      <PhotoInput file={file} onChange={setFile} label={current ? 'Choose a new photo' : 'Choose photo'} crop={keyName === 'hero_image_url' ? CROP_PRESETS.hero : CROP_PRESETS.page} />
      <div className="btn-row">
        <button className="btn-primary-solid" style={{ width: 'auto' }} disabled={!file || busy} onClick={upload}>{busy ? 'Uploading…' : 'Upload'}</button>
        {current && <button className="btn-danger" onClick={remove}>Remove</button>}
      </div>
    </div>
  );
}

export default function SiteContent() {
  const site = useApi('/admin/site');
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (site.data) setForm(Object.fromEntries(TEXT.map((k) => [k, site.data[k] || '']))); }, [site.data]);
  if (!form) return <Loading />;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault(); setError(''); setInfo(''); setBusy(true);
    try { await apiRequest('/admin/site', { method: 'PATCH', body: JSON.stringify(form) }); resetSiteCache(); setInfo('Saved.'); site.reload(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Site content</h1><p>Home page photo, texts and manager contact.</p></div></div>
      <ImageBox title="Home page photo (Silver Jubilee Building)" keyName="hero_image_url" current={site.data.hero_image_url} reload={site.reload} />
      <form className="white-panel form-stack" onSubmit={save}>
        <Notice tone="error">{error}</Notice><Notice tone="success">{info}</Notice>
        <div className="form-grid">
          <Field label="Slogan"><input className="text-input" value={form.slogan} onChange={set('slogan')} maxLength={150} /></Field>
          <Field label="Manager name"><input className="text-input" value={form.manager_name} onChange={set('manager_name')} /></Field>
          <Field label="Manager title"><input className="text-input" value={form.manager_title} onChange={set('manager_title')} /></Field>
          <Field label="Manager phone"><input className="text-input" value={form.manager_phone} onChange={set('manager_phone')} /></Field>
          <Field label="Manager email"><input className="text-input" type="email" value={form.manager_email} onChange={set('manager_email')} /></Field>
          <Field label="Office phone"><input className="text-input" value={form.office_phone} onChange={set('office_phone')} /></Field>
          <Field label="Office address"><input className="text-input" value={form.office_address} onChange={set('office_address')} /></Field>
          <Field label="History text" full hint="Shown on the History & Bye-Laws page."><textarea className="text-area" rows={10} value={form.history_text} onChange={set('history_text')} maxLength={20000} /></Field>
        </div>
        <button className="btn-primary-solid" disabled={busy}>Save changes</button>
      </form>
    </>
  );
}
