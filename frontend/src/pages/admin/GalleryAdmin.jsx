import { useState } from 'react';
import { apiRequest, assetUrl, formatDate, toFormData } from '../../services/api';
import { useApi } from '../../hooks';
import { Empty, Field, Loading, Notice } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

export default function GalleryAdmin() {
  const list = useApi('/admin/gallery');
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ caption: '', takenOn: '', category: 'Events' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const upload = async (e) => {
    e.preventDefault(); setError('');
    if (!file) return setError('Choose a photo first.');
    setBusy(true);
    try {
      await apiRequest('/admin/gallery/photos', { method: 'POST', body: toFormData({ ...form, image: file }) });
      setFile(null); setForm({ ...form, caption: '', takenOn: '' }); list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async (p) => {
    if (!window.confirm('Delete this photo?')) return;
    try { await apiRequest(`/admin/gallery/photos/${p.id}`, { method: 'DELETE' }); list.reload(); } catch (err) { setError(err.message); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Photo gallery</h1><p>Upload photos with a date and caption.</p></div></div>
      <form className="white-panel form-stack" onSubmit={upload} style={{ marginBottom: 22 }}>
        <Notice tone="error">{error}</Notice>
        <PhotoInput file={file} onChange={setFile} crop={CROP_PRESETS.gallery} />
        <div className="form-grid">
          <Field label="Caption"><input className="text-input" value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} maxLength={200} /></Field>
          <Field label="Photo date"><input className="text-input" type="date" max={today} value={form.takenOn} onChange={(e) => setForm({ ...form, takenOn: e.target.value })} /></Field>
          <Field label="Album / category"><input className="text-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required /></Field>
        </div>
        <button className="btn-primary-solid" disabled={busy}>{busy ? 'Uploading…' : 'Upload photo'}</button>
      </form>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No photos uploaded yet.</Empty> : (
        <div className="gallery-grid">
          {list.data.map((p) => (
            <figure className="gallery-tile" key={p.id}>
              <img src={assetUrl(p.imageUrl)} alt={p.caption} loading="lazy" />
              <figcaption className="gallery-caption">
                <strong>{p.caption || p.category}</strong>
                <small style={{ display: 'block' }}>{p.category}, {formatDate(p.takenOn)}</small>
                <button className="btn-danger btn-sm" style={{ marginTop: 6 }} onClick={() => remove(p)}>Delete</button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </>
  );
}
