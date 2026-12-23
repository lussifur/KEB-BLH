import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatDate } from '../../services/api';
import { useApi } from '../../hooks';
import { Empty, Field, Loading, Modal, Notice } from '../../components/ui';
import ByLawText from '../../components/ByLawText';

const HELP = [
  'One line is one paragraph. Press Enter to start a new paragraph.',
  'Two spaces at the start of a line move it one step to the right (indent).',
  'Start a line with a marker like 1]  a]  ii]  b) and the marker stays in the margin.',
  'Put two stars around words to make them bold: **TITLE :**',
  'Start a line with "= " (equals, space) to centre it.',
  'Leave an empty line for a gap.',
];

/** Edit the Bye-Laws text. Saving changes what every visitor reads on the Bye-Laws page. */
export default function ByeLawsAdmin() {
  const list = useApi('/admin/bylaws');
  const pages = list.data || [];
  const [selectedId, setSelectedId] = useState(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(null); // { title, body, afterPage }
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selected = pages.find((p) => p.id === selectedId) || null;
  const dirty = Boolean(selected) && (title !== selected.title || body !== selected.body);

  const open = (p) => { setSelectedId(p.id); setTitle(p.title); setBody(p.body); setError(''); setSaved(''); };

  // Open the first page once the list arrives (or after the open page is removed).
  useEffect(() => {
    if (pages.length && !pages.some((p) => p.id === selectedId)) open(pages[0]);
  }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (p) => {
    if (dirty && !window.confirm('You have changes on this page that are not saved. Leave without saving?')) return;
    open(p);
  };

  const save = async () => {
    const prevPages = pages;
    const prevTitle = selected.title;
    const prevBody = selected.body;
    const targetId = selected.id;
    const nextTitle = title;
    const nextBody = body;
    setError('');
    setSaved('Saved. Visitors now see this text.');
    list.setData((cur) =>
      (cur || []).map((p) => (p.id === targetId ? { ...p, title: nextTitle, body: nextBody } : p))
    );
    try {
      const r = await apiRequest(`/admin/bylaws/${targetId}`, { method: 'PATCH', body: JSON.stringify({ title: nextTitle, body: nextBody }) });
      setTitle(r.title); setBody(r.body);
      list.reload();
    } catch (err) {
      list.setData(prevPages);
      setTitle(prevTitle);
      setBody(prevBody);
      setSaved('');
      setError(`${err.message} Reverted changes.`);
    }
  };

  const add = async () => {
    setError(''); setBusy(true);
    try {
      const r = await apiRequest('/admin/bylaws', { method: 'POST', body: JSON.stringify(adding) });
      setAdding(null); setSelectedId(r.id); setTitle(r.title); setBody(r.body); setSaved('Page added.');
      list.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const remove = async () => {
    setError(''); setBusy(true);
    try {
      await apiRequest(`/admin/bylaws/${selected.id}`, { method: 'DELETE' });
      setConfirmDelete(false); setSelectedId(null); setSaved('');
      list.reload();
    } catch (err) { setError(err.message); setConfirmDelete(false); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div><h1>Bye-Laws</h1><p>The Bye-Laws are shown on the website as text, page by page. Change a page here and press Save: every visitor sees the new text at once.</p></div>
        <div className="btn-row">
          <Link className="btn-outline" to="/bye-laws" target="_blank" rel="noopener noreferrer">View on the website</Link>
          <button className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => { setError(''); setAdding({ title: '', body: '', afterPage: pages.length }); }}>Add a page</button>
        </div>
      </div>

      {list.loading && !pages.length ? <Loading /> : list.error ? <Notice tone="error">{list.error}</Notice> : !pages.length ? <Empty>No pages yet. Use “Add a page”.</Empty> : (
        <div className="bylaw-admin">
          <aside className="bylaw-admin-list" aria-label="Pages">
            {pages.map((p) => (
              <button key={p.id} type="button" className={p.id === selectedId ? 'active' : ''} onClick={() => choose(p)}>
                <strong>{p.pageNo}. {p.title || `Page ${p.pageNo}`}</strong>
                <small>{p.body.replace(/[=*]/g, '').trim().slice(0, 46)}…</small>
              </button>
            ))}
          </aside>

          {selected && (
            <div className="bylaw-admin-edit">
              <Notice tone="error">{error}</Notice>
              <Notice tone="success">{saved}</Notice>
              <div className="form-grid">
                <Field label="Page name" hint="Shown under the page and in the page list, e.g. Cover or Page 5."><input className="text-input" value={title} maxLength={80} onChange={(e) => { setTitle(e.target.value); setSaved(''); }} /></Field>
                <Field label="Position"><input className="text-input" value={`Page ${selected.pageNo} of ${pages.length}`} readOnly /></Field>
              </div>
              <Field label="Page text" full>
                <textarea className="text-area bylaw-editor" rows={22} value={body} spellCheck={false} onChange={(e) => { setBody(e.target.value); setSaved(''); }} />
              </Field>
              <details className="bylaw-help">
                <summary>How to format the text</summary>
                <ul>{HELP.map((h) => <li key={h}>{h}</li>)}</ul>
              </details>
              <div className="btn-row" style={{ marginTop: 12 }}>
                <button className="btn-ok" disabled={busy || !dirty || !body.trim()} onClick={save}>{busy ? 'Saving…' : 'Save this page'}</button>
                <button className="btn-outline" disabled={busy || !dirty} onClick={() => open(selected)}>Undo my changes</button>
                <button className="btn-danger" disabled={busy || pages.length <= 1} onClick={() => setConfirmDelete(true)}>Delete this page</button>
              </div>
              {selected.updatedBy && <p className="bylaw-updated">Last changed {formatDate(selected.updatedAt)} by {selected.updatedBy}</p>}

              <div className="section-label" style={{ marginTop: 20 }}>How this page will look{dirty ? ' (not saved yet)' : ''}</div>
              <div className="white-panel bylaw-page"><ByLawText body={body} /></div>
            </div>
          )}
        </div>
      )}

      {adding && (
        <Modal title="Add a page" onClose={() => setAdding(null)} wide>
          <Notice tone="error">{error}</Notice>
          <div className="form-grid">
            <Field label="Page name"><input className="text-input" value={adding.title} maxLength={80} placeholder={`Page ${pages.length}`} onChange={(e) => setAdding((a) => ({ ...a, title: e.target.value }))} /></Field>
            <Field label="Put it">
              <select className="text-input" value={adding.afterPage} onChange={(e) => setAdding((a) => ({ ...a, afterPage: Number(e.target.value) }))}>
                <option value={0}>First, before everything</option>
                {pages.map((p) => <option key={p.id} value={p.pageNo}>After {p.pageNo}. {p.title || `Page ${p.pageNo}`}</option>)}
              </select>
            </Field>
            <Field label="Page text" required full><textarea className="text-area bylaw-editor" rows={12} value={adding.body} spellCheck={false} onChange={(e) => setAdding((a) => ({ ...a, body: e.target.value }))} /></Field>
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn-ok" disabled={busy || !adding.body.trim()} onClick={add}>Add page</button>
          </div>
        </Modal>
      )}

      {confirmDelete && selected && (
        <Modal title="Delete this page?" onClose={() => setConfirmDelete(false)}>
          <p>“{selected.pageNo}. {selected.title || `Page ${selected.pageNo}`}” and all its text will be removed from the Bye-Laws for every visitor. This cannot be undone.</p>
          <div className="btn-row" style={{ marginTop: 14 }}>
            <button className="btn-danger" disabled={busy} onClick={remove}>Yes, delete the page</button>
            <button className="btn-outline" onClick={() => setConfirmDelete(false)}>Keep it</button>
          </div>
        </Modal>
      )}
    </>
  );
}
