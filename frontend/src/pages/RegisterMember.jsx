import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest, toFormData } from '../services/api';
import { Field, Notice } from '../components/ui';
import PhotoInput, { CROP_PRESETS } from '../components/PhotoInput';

const UPPERCASE_DETAIL_FIELDS = new Set(['fullName', 'designation', 'workplace', 'residentialAddress']);

export default function RegisterMember() {
  const { register } = useAuth();
  const [form, setForm] = useState({
    lifeMembershipId: '', fullName: '', designation: '', dateOfBirth: '', workplace: '', residentialAddress: '',
    officialEmail: '', officialPhone: '', email: '', phone: '', password: '', confirm: '',
  });
  const [photo, setPhoto] = useState(null);
  const [idCheck, setIdCheck] = useState('');
  const [idCheckTone, setIdCheckTone] = useState('info');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const loadedFields = useRef({});
  const lookupSerial = useRef(0);
  const set = (k) => (e) => {
    const value = UPPERCASE_DETAIL_FIELDS.has(k) ? e.target.value.toUpperCase() : e.target.value;
    if (k === 'lifeMembershipId' || k === 'dateOfBirth') {
      lookupSerial.current += 1;
      setIdCheck('');
      setIdCheckTone('info');
      setChecking(false);
      const previous = loadedFields.current;
      loadedFields.current = {};
      setForm((f) => {
        const next = { ...f, [k]: value };
        for (const [field, oldValue] of Object.entries(previous)) {
          if (next[field] === oldValue) next[field] = '';
        }
        return next;
      });
      return;
    }
    setForm((f) => ({ ...f, [k]: value }));
  };

  const checkId = async () => {
    const serial = ++lookupSerial.current;
    setIdCheck(''); setError(''); setChecking(true);
    try {
      const r = await apiRequest('/auth/check-member-id', { method: 'POST', body: JSON.stringify({ lifeMembershipId: form.lifeMembershipId, dateOfBirth: form.dateOfBirth }) });
      if (serial !== lookupSerial.current) return;
      setIdCheck(r.message);
      setIdCheckTone(r.profile ? 'success' : 'warn');
      if (r.profile) {
        const loaded = Object.fromEntries(Object.entries(r.profile)
          .filter(([, value]) => value)
          .map(([key, value]) => [key, UPPERCASE_DETAIL_FIELDS.has(key) ? value.toUpperCase() : value]));
        loadedFields.current = loaded;
        setForm((f) => ({ ...f, ...loaded, lifeMembershipId: r.memberNo || f.lifeMembershipId }));
      }
    } catch (err) { if (serial === lookupSerial.current) setError(err.message); }
    finally { if (serial === lookupSerial.current) setChecking(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('Passwords do not match.');
    if (!photo) return setError('Please attach a passport-size photo.');
    setBusy(true);
    try {
      const { confirm, ...rest } = form;
      void confirm;
      const r = await register(toFormData({ ...rest, photo }));
      setMessage(r.message);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  if (message) {
    return (
      <section className="section"><div className="container" style={{ maxWidth: 640 }}>
        <div className="white-panel"><Notice tone="success">{message}</Notice>
          <Link to="/login" className="btn-primary-solid" style={{ marginTop: 14, width: 'auto' }}>Go to login</Link></div>
      </div></section>
    );
  }

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 860 }}>
        <div className="section-header">
          <h1 className="section-title">Existing Member Registration</h1>
          <p className="section-desc">For current life members. Enter your L.M. number and date of birth, then press Check to load saved details. Older records may contain only your name and designation; please fill in the remaining fields. Set a password here, then log in with your L.M. number. An authorized official verifies your account before you can book. New officer? <Link to="/apply-membership" className="link-magenta">Apply for membership</Link>.</p>
        </div>
        <form className="white-panel form-stack" onSubmit={submit}>
          <Notice tone="error">{error}</Notice>
          <div className="section-label">Passport-size photo</div>
          <PhotoInput file={photo} onChange={setPhoto} crop={CROP_PRESETS.passport} />

          <div className="section-label">Membership</div>
          <div className="form-grid">
            <Field label="Life Membership ID" required hint="Enter the number on your membership record. LM-123 is also accepted.">
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="text-input" value={form.lifeMembershipId} onChange={set('lifeMembershipId')} required />
                <button type="button" className="btn-outline btn-sm" onClick={checkId} disabled={checking || !form.lifeMembershipId.trim() || !form.dateOfBirth}>{checking ? 'Checking…' : 'Check'}</button>
              </div>
            </Field>
            <Field label="Date of birth" required hint="Enter this to verify your record and load saved details."><input className="text-input" type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} required /></Field>
          </div>
          <Notice tone={idCheckTone}>{idCheck}</Notice>

          <div className="section-label">Your details</div>
          <div className="form-grid">
            <Field label="Name" required><input className="text-input" autoCapitalize="characters" value={form.fullName} onChange={set('fullName')} required /></Field>
            <Field label="Designation" required><input className="text-input" autoCapitalize="characters" value={form.designation} onChange={set('designation')} required /></Field>
            <Field label="Place of work" required><input className="text-input" autoCapitalize="characters" value={form.workplace} onChange={set('workplace')} required /></Field>
            <Field label="Residential address" required full><textarea className="text-area" autoCapitalize="characters" rows={2} value={form.residentialAddress} onChange={set('residentialAddress')} required /></Field>
          </div>

          <div className="section-label">Contacts</div>
          <div className="form-grid">
            <Field label="Official email"><input className="text-input" type="email" value={form.officialEmail} onChange={set('officialEmail')} /></Field>
            <Field label="Official phone"><input className="text-input" value={form.officialPhone} onChange={set('officialPhone')} /></Field>
            <Field label="Personal email (you can also log in with this)" required><input className="text-input" type="email" value={form.email} onChange={set('email')} required /></Field>
            <Field label="Personal mobile" required><input className="text-input" value={form.phone} onChange={set('phone')} required /></Field>
          </div>

          <div className="section-label">Password</div>
          <div className="form-grid">
            <Field label="Password" required hint="8 to 72 characters"><input className="text-input" type="password" value={form.password} onChange={set('password')} required minLength={8} autoComplete="new-password" /></Field>
            <Field label="Confirm password" required><input className="text-input" type="password" value={form.confirm} onChange={set('confirm')} required autoComplete="new-password" /></Field>
          </div>
          <button className="btn-primary-solid" disabled={busy}>{busy ? 'Submitting…' : 'Register'}</button>
        </form>
      </div>
    </section>
  );
}
