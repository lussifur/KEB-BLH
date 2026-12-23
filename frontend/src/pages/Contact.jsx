import { useState } from 'react';
import { apiRequest } from '../services/api';
import { useSite } from '../hooks';
import { Field, Notice } from '../components/ui';
import { useLanguage } from '../i18n/useLanguage';
import { localizedContent } from '../i18n/translations';

export default function Contact() {
  const site = useSite();
  const { language } = useLanguage();
  const c = site?.content || {};
  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setDone(''); setBusy(true);
    try {
      const r = await apiRequest('/contact', { method: 'POST', body: JSON.stringify(form) });
      setDone(r.message);
      setForm({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 980 }}>
        <div className="section-header"><h1 className="section-title">Contact the Office</h1></div>
        <div className="dash-two">
          <div className="white-panel">
            <h3 style={{ marginBottom: 12 }}>{c.manager_name ? `${localizedContent(c, 'manager_title', language, 'Manager')}: ${localizedContent(c, 'manager_name', language)}` : 'Association Manager'}</h3>
            <div className="kv" style={{ gridTemplateColumns: '1fr' }}>
              <div>Address: {localizedContent(c, 'office_address', language, 'Not given')}</div>
              {(c.manager_phone || c.office_phone) && <div>Phone: {c.manager_phone || c.office_phone}</div>}
              {c.manager_email && <div>Email: {c.manager_email}</div>}
              <div>Office hours: {site?.officeHours || '8:00 AM to 6:00 PM'}</div>
            </div>
          </div>
          <form className="white-panel form-stack" onSubmit={submit}>
            <Notice tone="error">{error}</Notice>
            <Notice tone="success">{done}</Notice>
            <div className="form-grid">
              <Field label="Name" required><input className="text-input" value={form.name} onChange={set('name')} required /></Field>
              <Field label="Email" required><input className="text-input" type="email" value={form.email} onChange={set('email')} required /></Field>
              <Field label="Phone" required><input className="text-input" value={form.phone} onChange={set('phone')} required /></Field>
              <Field label="Subject"><input className="text-input" value={form.subject} onChange={set('subject')} /></Field>
              <Field label="Message" required full><textarea className="text-area" rows={4} value={form.message} onChange={set('message')} required maxLength={2000} /></Field>
            </div>
            <button className="btn-primary-solid" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
          </form>
        </div>
      </div>
    </section>
  );
}
