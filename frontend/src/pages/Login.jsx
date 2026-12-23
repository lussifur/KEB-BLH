import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, homeFor } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { Field, Notice } from '../components/ui';
import BrandLogo from '../components/BrandLogo';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState('login'); // login | reset
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [reset, setReset] = useState({ step: 1, code: '', newPassword: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const submitLogin = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const user = await login(identifier.trim(), password);
      const redirect = params.get('redirect');
      navigate(redirect && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : homeFor(user), { replace: true });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const requestCode = async (e) => {
    e.preventDefault();
    setError(''); setInfo(''); setBusy(true);
    try {
      const r = await apiRequest('/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ identifier: identifier.trim() }) });
      setInfo(r.message + (r.devResetCode ? ` (Test mode code: ${r.devResetCode})` : ''));
      setReset((s) => ({ ...s, step: 2 }));
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const confirmReset = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await apiRequest('/auth/password-reset/confirm', {
        method: 'POST', body: JSON.stringify({ identifier: identifier.trim(), resetCode: reset.code, newPassword: reset.newPassword }),
      });
      setInfo(r.message); setMode('login'); setPassword(''); setReset({ step: 1, code: '', newPassword: '' });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 460 }}>
        <div className="white-panel form-stack">
          <div style={{ textAlign: 'center' }}>
            <BrandLogo style={{ width: 84, height: 84, objectFit: 'contain' }} />
            <h1 style={{ fontSize: 22, marginTop: 8 }}>{mode === 'login' ? 'Login' : 'Reset password'}</h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Members, normal users, office admins and the master admin.</p>
          </div>
          <Notice tone="error">{error}</Notice>
          <Notice tone="success">{info}</Notice>

          {mode === 'login' ? (
            <form className="form-stack" onSubmit={submitLogin}>
              <Field label="Life Membership ID or email" required><input className="text-input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoComplete="username" /></Field>
              <Field label="Password" required><input className="text-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></Field>
              <button className="btn-primary-solid" disabled={busy}>{busy ? 'Signing in…' : 'Login'}</button>
              <button type="button" className="btn-outline" onClick={() => { setMode('reset'); setError(''); setInfo(''); }}>Forgot password?</button>
              <p style={{ fontSize: 13, textAlign: 'center' }}>
                Life member but no account yet? <Link to="/register" className="link-magenta">Register here</Link><br />
                New here? <Link to="/signup" className="link-magenta">Create an account</Link><br />
                Want to become a member? <Link to="/apply-membership" className="link-magenta">Apply for membership</Link><br />
                Booking rooms on Android? <a href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk" className="link-magenta">Download Member App (.apk)</a>
              </p>
            </form>
          ) : (
            <form className="form-stack" onSubmit={reset.step === 1 ? requestCode : confirmReset}>
              <Field label="Life Membership ID or email" required><input className="text-input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required /></Field>
              {reset.step === 2 && (
                <>
                  <Field label="6-digit reset code" required><input className="text-input" value={reset.code} onChange={(e) => setReset((s) => ({ ...s, code: e.target.value }))} required inputMode="numeric" maxLength={6} /></Field>
                  <Field label="New password" required hint="8 to 72 characters"><input className="text-input" type="password" value={reset.newPassword} onChange={(e) => setReset((s) => ({ ...s, newPassword: e.target.value }))} required minLength={8} /></Field>
                </>
              )}
              <button className="btn-primary-solid" disabled={busy}>{reset.step === 1 ? 'Send reset code' : 'Set new password'}</button>
              <button type="button" className="btn-outline" onClick={() => { setMode('login'); setError(''); setInfo(''); setReset({ step: 1, code: '', newPassword: '' }); }}>Back to login</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
