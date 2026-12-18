import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../services/api';
import { Field, Notice } from '../components/ui';

/** A free normal-user account. It cannot book anything; from its dashboard the person can apply for membership. */
export default function Signup() {
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      const { confirm, ...body } = form; // eslint-disable-line no-unused-vars
      const r = await apiRequest('/auth/signup', { method: 'POST', body: JSON.stringify(body) });
      setMessage(r.message);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 460 }}>
        <div className="white-panel form-stack">
          <div style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: 22 }}>Create an account</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>A free normal-user account. You can apply for membership from it later.</p>
          </div>
          {message ? (
            <>
              <Notice tone="success">{message}</Notice>
              <Link className="btn-primary-solid" to="/login">Go to login</Link>
            </>
          ) : (
            <form className="form-stack" onSubmit={submit}>
              <Notice tone="error">{error}</Notice>
              <Field label="Full name" required><input className="text-input" value={form.fullName} onChange={set('fullName')} required /></Field>
              <Field label="Email" required hint="This is your login."><input className="text-input" type="email" value={form.email} onChange={set('email')} required autoComplete="email" /></Field>
              <Field label="Mobile number" required><input className="text-input" inputMode="tel" value={form.phone} onChange={set('phone')} required /></Field>
              <Field label="Password" required hint="At least 8 characters"><input className="text-input" type="password" minLength={8} maxLength={72} value={form.password} onChange={set('password')} required autoComplete="new-password" /></Field>
              <Field label="Confirm password" required><input className="text-input" type="password" value={form.confirm} onChange={set('confirm')} required autoComplete="new-password" /></Field>
              <button className="btn-primary-solid" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
              <p style={{ fontSize: 13, textAlign: 'center' }}>Already have an account? <Link to="/login" className="link-magenta">Login</Link></p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
