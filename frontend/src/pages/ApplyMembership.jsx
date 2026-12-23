import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR, toFormData } from '../services/api';
import { useApi } from '../hooks';
import { Field, Loading, Notice } from '../components/ui';
import PhotoInput, { CROP_PRESETS } from '../components/PhotoInput';
import ByeLawsLink from '../components/ByeLawsLink';

const EMPTY = {
  fullName: '', designation: '', workplace: '', qualification: '', dateOfBirth: '', aadhaar: '', pan: '',
  serviceJoiningDate: '', aaoReportingDate: '',
  officeAddress: '', officePhone: '', officeMobile: '',
  residentialAddress: '', residentialPhone: '', mobile: '', email: '',
  password: '', confirmPassword: '',
  declarationPlace: '', declarationDate: '', signatureName: '',
};

// Wait until we know whether someone is signed in, so a normal user's name and mobile can pre-fill the form.
export default function ApplyMembership() {
  const { user, authLoading } = useAuth();
  if (authLoading) return <Loading />;
  return <ApplyForm user={user} />;
}

function ApplyForm({ user }) {
  const fromAccount = Boolean(user); // a signed-in normal user applies from their account (no email / password to enter)
  const [form, setForm] = useState(() => ({ ...EMPTY, fullName: (user?.fullName || '').toUpperCase(), mobile: user?.phone || '' }));
  const [photo, setPhoto] = useState(null);
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const fees = useApi('/membership-fees');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const today = new Date().toISOString().slice(0, 10);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!photo) return setError('Please attach a passport-size photo.');
    if (!fromAccount && form.password !== form.confirmPassword) return setError('The two passwords do not match.');
    if (!agree) return setError('Please accept the declaration.');
    setBusy(true);
    try {
      const { confirmPassword, email, password, ...rest } = form; // eslint-disable-line no-unused-vars
      const body = fromAccount ? rest : { ...rest, email, password };
      const r = await apiRequest(fromAccount ? '/membership/apply' : '/membership-applications', {
        method: 'POST', body: toFormData({ ...body, declarationAccepted: true, photo }),
      });
      setResult(r);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  if (user && user.accountStatus !== 'applicant') {
    return (
      <section className="section"><div className="container" style={{ maxWidth: 720 }}>
        <div className="white-panel">
          <Notice tone="info">
            {user.role === 'member' && user.accountStatus === 'payment_due'
              ? 'Your membership application is already approved. Please pay the fee from your dashboard.'
              : user.role === 'member' && user.accountStatus === 'active'
                ? 'You are already a member.'
                : 'This page is for normal user accounts that want to become members.'}
          </Notice>
          <div className="btn-row" style={{ marginTop: 14 }}><Link className="btn-primary-solid" style={{ width: 'auto' }} to="/dashboard">Go to my dashboard</Link></div>
        </div>
      </div></section>
    );
  }

  if (result) {
    return (
      <section className="section"><div className="container" style={{ maxWidth: 720 }}>
        <div className="white-panel">
          <Notice tone="success">{result.message}</Notice>
          <p style={{ marginTop: 12 }}>Your reference: <strong>{result.reference}</strong></p>
          <div className="btn-row" style={{ marginTop: 14 }}>
            <Link className="btn-primary-solid" style={{ width: 'auto' }} to={fromAccount ? '/dashboard' : '/login'}>{fromAccount ? 'Go to my dashboard' : 'Log in to follow your application'}</Link>
            <Link className="btn-outline" to="/">Back to home</Link>
          </div>
        </div>
      </div></section>
    );
  }

  const text = (k, label, props = {}) => (
    <Field label={label} required={props.required !== false} full={props.full} hint={props.hint}>
      <input className="text-input" value={form[k]} onChange={set(k)} required={props.required !== false} {...props.input} />
    </Field>
  );
  const date = (k, label) => (
    <Field label={label} required><input className="text-input" type="date" max={today} value={form[k]} onChange={set(k)} required /></Field>
  );

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <div className="section-header">
          <h1 className="section-title">Apply for Membership</h1>
          <p className="section-desc">
            Please read the <ByeLawsLink /> first. Fill in every field: the office checks your
            application. If it is accepted you pay the membership fee from your own account, and you become a member once the office verifies the payment.
          </p>
        </div>

        <div className="white-panel apply-steps">
          <ol>
            <li><strong>Apply:</strong> {fromAccount ? 'fill in this form.' : 'fill in this form and choose a password. This creates your login as a normal user.'}</li>
            <li><strong>Review:</strong> the office accepts or rejects it. If rejected, you stay a normal user and may apply again.</li>
            <li><strong>Pay:</strong> if accepted, you get your Life Membership ID and pay the fee{fees.data ? ` (${formatINR(fees.data.totalPaise)})` : ''} from your dashboard.</li>
            <li><strong>Member:</strong> the office verifies the payment and you become a member.</li>
          </ol>
          {fees.data?.fees?.length > 0 && (
            <div className="apply-fees">
              <div className="section-label">Membership fee</div>
              <div className="price-box">
                {fees.data.fees.map((f) => <div className="row" key={f.code}><span>{f.label}{!f.isMandatory && ' (optional)'}</span><span>{formatINR(f.amountPaise)}</span></div>)}
                <div className="row total"><span>Required fee total</span><span>{formatINR(fees.data.totalPaise)}</span></div>
              </div>
              <small className="field-hint">Optional funds are not included in the required total. The office confirms the exact amount when it approves your application.</small>
            </div>
          )}
        </div>

        <form className="white-panel form-stack" onSubmit={submit}>
          <Notice tone="error">{error}</Notice>

          <div className="section-label">Personal and professional information</div>
          <div className="form-grid">
            {text('fullName', 'Name of the officer (in block letters)', { input: { style: { textTransform: 'uppercase' } } })}
            {text('designation', 'Designation')}
            {text('workplace', 'Place of working')}
            {text('qualification', 'Academic qualification')}
            {date('dateOfBirth', 'Date of birth')}
            {text('aadhaar', 'Aadhaar card number', { hint: '12 digits, starting with 2–9. Use the number shown on the card.', input: { inputMode: 'numeric', autoComplete: 'off', maxLength: 14, placeholder: 'Enter 12 digits' } })}
            {text('pan', 'PAN number', { hint: '10 characters. Example: ABCPD1234F', input: { autoComplete: 'off', maxLength: 10, style: { textTransform: 'uppercase' } } })}
            {date('serviceJoiningDate', 'Date of entry into service')}
            {date('aaoReportingDate', 'Date of report as Assistant Accounts Officer')}
          </div>
          <div className="section-label">Passport-size photograph</div>
          <PhotoInput file={photo} onChange={setPhoto} crop={CROP_PRESETS.passport} />

          <div className="section-label">Office contact information</div>
          <div className="form-grid">
            <Field label="Office address" required full><textarea className="text-area" rows={2} value={form.officeAddress} onChange={set('officeAddress')} required /></Field>
            {text('officePhone', 'Office phone (with STD code)', { input: { inputMode: 'tel' } })}
            {text('officeMobile', 'Office mobile number', { hint: '10 digits', input: { inputMode: 'numeric' } })}
          </div>

          <div className="section-label">Residential contact information</div>
          <div className="form-grid">
            <Field label="Residential address" required full><textarea className="text-area" rows={2} value={form.residentialAddress} onChange={set('residentialAddress')} required /></Field>
            {text('residentialPhone', 'Residential phone (with STD code)', { input: { inputMode: 'tel' } })}
            {text('mobile', 'Mobile number', { hint: '10 digits', input: { inputMode: 'numeric' } })}
            {!fromAccount && <Field label="Email address" required full hint="This is your login. Your application and fee payment are followed from this account."><input className="text-input" type="email" value={form.email} onChange={set('email')} required /></Field>}
          </div>

          {!fromAccount && (
            <>
              <div className="section-label">Choose a password</div>
              <div className="form-grid">
                <Field label="Password" required hint="At least 8 characters"><input className="text-input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={set('password')} required /></Field>
                <Field label="Confirm password" required><input className="text-input" type="password" autoComplete="new-password" value={form.confirmPassword} onChange={set('confirmPassword')} required /></Field>
              </div>
            </>
          )}

          <div className="section-label">Declaration</div>
          <label className="check-row">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>I declare that the particulars above are true, agree to abide by the Bye-Laws of the Association, and undertake to pay any remaining Life Membership fee in one lump sum.</span>
          </label>
          <div className="form-grid">
            {text('declarationPlace', 'Place')}
            <Field label="Date" required><input className="text-input" type="date" max={today} value={form.declarationDate} onChange={set('declarationDate')} required /></Field>
            <Field label="Signature (type your full name)" required full><input className="text-input" value={form.signatureName} onChange={set('signatureName')} required /></Field>
          </div>
          <button className="btn-primary-solid" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button>
        </form>
      </div>
    </section>
  );
}
