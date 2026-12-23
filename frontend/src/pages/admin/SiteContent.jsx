import { useEffect, useState } from 'react';
import { apiRequest, assetUrl, toFormData } from '../../services/api';
import { resetSiteCache, useApi } from '../../hooks';
import { Field, Loading, Notice } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

const TEXT = ['slogan', 'slogan_kn', 'manager_name', 'manager_name_kn', 'manager_title', 'manager_title_kn', 'manager_phone', 'manager_email', 'office_address', 'office_address_kn', 'office_phone'];

function ImageBox({ title, keyName, current, fallback = '', reload }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = current === undefined ? fallback : current;
  const shownUrl = shown?.startsWith('/photography/') ? shown : assetUrl(shown);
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
      {shown ? (
        <div className="site-img-preview">
          <img className="site-portrait-preview" src={shownUrl} alt={title} loading="lazy" decoding="async" width="152" height="152" />
          <small>{current === undefined && fallback ? 'Supplied photo. Upload another to replace it.' : 'Currently on the website, shown here the way visitors see it.'}</small>
        </div>
      ) : (
        <small className="field-hint">Nothing uploaded yet.</small>
      )}
      <PhotoInput file={file} onChange={setFile} label={shown ? 'Choose a new photo' : 'Choose photo'} crop={CROP_PRESETS.person} />
      <div className="btn-row">
        <button className="btn-primary-solid" style={{ width: 'auto' }} disabled={!file || busy} onClick={upload}>{busy ? 'Uploading…' : 'Upload'}</button>
        {shown && <button className="btn-danger" onClick={remove}>Remove</button>}
      </div>
    </div>
  );
}

export default function SiteContent() {
  const site = useApi('/admin/site');
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => { if (site.data) setForm(Object.fromEntries(TEXT.map((k) => [k, site.data[k] || '']))); }, [site.data]);
  if (!form) return <Loading />;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const prevSite = site.data;
    const prevForm = { ...form };
    setError('');
    setInfo('Saved.');
    site.setData(prevForm);
    try {
      await apiRequest('/admin/site', { method: 'PATCH', body: JSON.stringify(prevForm) });
      resetSiteCache();
      site.reload();
    } catch (err) {
      site.setData(prevSite);
      setForm(prevForm);
      setInfo('');
      setError(`${err.message} Reverted changes.`);
    }
  };

  return (
    <>
      <div className="page-head"><div><h1>Site content</h1><p>Site text, leadership photos and manager contact.</p></div></div>
      <div className="site-portrait-inputs">
        <ImageBox title="President photo" keyName="president_image_url" current={site.data.president_image_url} fallback="/photography/president.jpeg" reload={site.reload} />
        <ImageBox title="Founder President photo" keyName="founder_president_image_url" current={site.data.founder_president_image_url} reload={site.reload} />
      </div>
      <form className="white-panel form-stack" onSubmit={save}>
        <Notice tone="error">{error}</Notice><Notice tone="success">{info}</Notice>
        <div className="form-grid">
          <Field label="Slogan"><input className="text-input" value={form.slogan} onChange={set('slogan')} maxLength={150} /></Field>
          <Field label="Slogan (Kannada)"><input className="text-input" lang="kn" value={form.slogan_kn} onChange={set('slogan_kn')} maxLength={150} /></Field>
          <Field label="Manager name"><input className="text-input" value={form.manager_name} onChange={set('manager_name')} /></Field>
          <Field label="Manager name (Kannada)"><input className="text-input" lang="kn" value={form.manager_name_kn} onChange={set('manager_name_kn')} /></Field>
          <Field label="Manager title"><input className="text-input" value={form.manager_title} onChange={set('manager_title')} /></Field>
          <Field label="Manager title (Kannada)"><input className="text-input" lang="kn" value={form.manager_title_kn} onChange={set('manager_title_kn')} /></Field>
          <Field label="Manager phone"><input className="text-input" value={form.manager_phone} onChange={set('manager_phone')} /></Field>
          <Field label="Manager email"><input className="text-input" type="email" value={form.manager_email} onChange={set('manager_email')} /></Field>
          <Field label="Office phone"><input className="text-input" value={form.office_phone} onChange={set('office_phone')} /></Field>
          <Field label="Office address"><input className="text-input" value={form.office_address} onChange={set('office_address')} /></Field>
          <Field label="Office address (Kannada)"><input className="text-input" lang="kn" value={form.office_address_kn} onChange={set('office_address_kn')} /></Field>
        </div>
        <button className="btn-primary-solid">Save changes</button>
      </form>
    </>
  );
}
