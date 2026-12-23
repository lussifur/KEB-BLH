import { useState } from 'react';
import { apiRequest, assetUrl, formatDate, toFormData } from '../../services/api';
import { useApi } from '../../hooks';
import { Empty, Field, Loading, Modal, Notice } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

function AlbumPicker({ value, onChange, categories }) {
  const [newAlbum, setNewAlbum] = useState(false);
  return (
    <>
      <Field label="Album / category" required>
        <select className="select-input" value={newAlbum ? '__new__' : value} onChange={(e) => {
          const isNew = e.target.value === '__new__';
          setNewAlbum(isNew);
          onChange(isNew ? '' : e.target.value);
        }} required>
          {categories.map((category) => <option key={category} value={category}>{category}</option>)}
          <option value="__new__">+ New album…</option>
        </select>
      </Field>
      {newAlbum && <Field label="New album name" required><input className="text-input" value={value} onChange={(e) => onChange(e.target.value)} minLength={2} maxLength={60} required /></Field>}
    </>
  );
}

export default function GalleryAdmin() {
  const list = useApi('/admin/gallery');
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ caption: '', takenOn: '', category: 'Events' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [edit, setEdit] = useState(null);
  const [editFile, setEditFile] = useState(null);
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const categories = [...new Set(['Events', ...(list.data || []).map((p) => p.category).filter(Boolean)])];

  const upload = async (e) => {
    e.preventDefault(); setError('');
    if (!file) return setError('Choose a photo first.');
    setBusy(true);
    try {
      await apiRequest('/admin/gallery/photos', { method: 'POST', body: toFormData({ ...form, image: file }) });
      setFile(null); setForm({ ...form, caption: '', takenOn: '' }); list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const startEdit = (p) => {
    setEdit({ id: p.id, imageUrl: p.imageUrl, caption: p.caption || '', takenOn: p.takenOn || '', category: p.category || 'Events' });
    setEditFile(null);
    setEditError('');
  };

  const closeEdit = () => {
    if (editBusy) return;
    setEdit(null);
    setEditFile(null);
    setEditError('');
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setEditError('');
    if (!editFile) {
      const prevList = list.data;
      const snapshot = { ...edit };
      list.setData((cur) =>
        (cur || []).map((item) =>
          item.id === snapshot.id
            ? { ...item, caption: snapshot.caption, takenOn: snapshot.takenOn || null, category: snapshot.category }
            : item
        )
      );
      setEdit(null);
      try {
        await apiRequest(`/admin/gallery/photos/${snapshot.id}`, {
          method: 'PATCH',
          body: toFormData({ caption: snapshot.caption, takenOn: snapshot.takenOn, category: snapshot.category }),
        });
        list.reload();
      } catch (err) {
        list.setData(prevList);
        setEdit(snapshot);
        setEditError(`${err.message} Reverted changes.`);
      }
      return;
    }

    setEditBusy(true);
    try {
      const payload = {
        caption: edit.caption,
        takenOn: edit.takenOn,
        category: edit.category,
        image: editFile,
      };
      await apiRequest(`/admin/gallery/photos/${edit.id}`, { method: 'PATCH', body: toFormData(payload) });
      setEdit(null);
      setEditFile(null);
      list.reload();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditBusy(false);
    }
  };

  const remove = async (p) => {
    if (!window.confirm('Delete this photo?')) return;
    setError('');
    try { await apiRequest(`/admin/gallery/photos/${p.id}`, { method: 'DELETE' }); list.reload(); } catch (err) { setError(err.message); }
  };

  return (
    <>
      <div className="page-head"><div><h1>Photo gallery</h1><p>Upload photos with a date and caption.</p></div></div>
      <form className="white-panel form-stack" onSubmit={upload} style={{ marginBottom: 22 }}>
        <Notice tone="error">{error}</Notice>
        <PhotoInput file={file} onChange={setFile} crop={CROP_PRESETS.gallery} allowDrop />
        <div className="form-grid">
          <Field label="Caption"><input className="text-input" value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} maxLength={200} /></Field>
          <Field label="Photo date"><input className="text-input" type="date" max={today} value={form.takenOn} onChange={(e) => setForm({ ...form, takenOn: e.target.value })} /></Field>
          <AlbumPicker value={form.category} onChange={(category) => setForm((current) => ({ ...current, category }))} categories={categories} />
        </div>
        <button className="btn-primary-solid" disabled={busy}>{busy ? 'Uploading…' : 'Upload photo'}</button>
      </form>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No photos uploaded yet.</Empty> : (
        <div className="gallery-grid">
          {list.data.map((p) => (
            <figure className="gallery-tile" key={p.id} style={{ cursor: 'default' }}>
              <img src={assetUrl(p.imageUrl)} alt={p.caption} loading="lazy" decoding="async" width="400" height="300" />
              <figcaption className="gallery-caption">
                <strong>{p.caption || p.category}</strong>
                <small style={{ display: 'block' }}>{p.category}{p.takenOn ? `, ${formatDate(p.takenOn)}` : ''}</small>
                <div className="btn-row" style={{ marginTop: 8 }}>
                  <button type="button" className="btn-outline btn-sm" onClick={() => startEdit(p)}>Edit</button>
                  <button type="button" className="btn-danger btn-sm" onClick={() => remove(p)}>Delete</button>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {edit && (
        <Modal title="Edit photo" onClose={closeEdit} wide>
          <form className="form-stack" onSubmit={saveEdit}>
            <Notice tone="error">{editError}</Notice>
            <PhotoInput file={editFile} onChange={setEditFile} label="Replace photo" existingUrl={assetUrl(edit.imageUrl)} crop={CROP_PRESETS.gallery} allowDrop />
            <div className="form-grid">
              <Field label="Caption"><input className="text-input" value={edit.caption} onChange={(e) => setEdit((f) => ({ ...f, caption: e.target.value }))} maxLength={200} /></Field>
              <Field label="Photo date"><input className="text-input" type="date" max={today} value={edit.takenOn} onChange={(e) => setEdit((f) => ({ ...f, takenOn: e.target.value }))} /></Field>
              <AlbumPicker value={edit.category} onChange={(category) => setEdit((current) => ({ ...current, category }))} categories={categories} />
            </div>
            <div className="btn-row">
              <button className="btn-primary-solid" style={{ width: 'auto' }} disabled={editBusy}>{editBusy ? 'Saving…' : 'Save changes'}</button>
              <button type="button" className="btn-outline" onClick={closeEdit} disabled={editBusy}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
