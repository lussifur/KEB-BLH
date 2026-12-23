import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatINR } from '../services/api';
import { useApi } from '../hooks';
import { Field, Loading, Notice, toLocalInput } from './ui';

const TYPE_LABEL = {
  room: 'Guest room(s)',
  hall: 'Convention hall (250 seats)',
  hall_with_dining: 'Convention hall with dining hall',
  dining: 'Dining hall only',
};

const defaultStart = () => {
  const d = new Date(Date.now() + 2 * 86400000);
  d.setHours(10, 0, 0, 0);
  return d;
};

/**
 * Booking request form. `mode` is 'member' (logged-in, discounted) or 'guest' (public, full rate).
 * `onDone(result)` receives the API response.
 */
export default function BookingForm({ mode, onDone, discountPercent = 0, diningAlone = false, initialBookingType = 'room' }) {
  const isGuest = mode === 'guest';
  const [form, setForm] = useState({
    bookingType: isGuest && initialBookingType === 'room' ? 'hall' : initialBookingType,
    bookingFor: isGuest ? 'others' : 'member', startsAt: toLocalInput(defaultStart()),
    endsAt: toLocalInput(new Date(defaultStart().getTime() + 86400000)),
    purpose: '', name: '', phone: '', email: '', organization: '',
  });
  const [roomIds, setRoomIds] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const start = new Date(form.startsAt);
  const end = new Date(form.endsAt);
  const validDates = !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start;
  const hours = validDates ? (end - start) / 3600000 : 0;
  const days = validDates ? Math.ceil(hours / 24) : 0;
  let stayError = '';
  if (!validDates) stayError = 'Check-out must be after check-in.';
  else if (start <= new Date()) stayError = 'Check-in must be in the future.';
  else if (hours < 24) stayError = 'A booking must be at least 24 hours.';
  else if (hours > 168) stayError = 'A booking can be at most 7 days.';

  const availPath = !stayError
    ? `/facilities/availability?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`
    : null;
  const { data: facilities, loading } = useApi(availPath);

  // Drop rooms that stop being available after a date change.
  useEffect(() => {
    if (facilities) {
      const free = new Set(facilities.filter((f) => f.available).map((f) => f.id));
      setRoomIds((ids) => ids.filter((id) => free.has(id)));
    }
  }, [facilities]);

  const rooms = useMemo(() => (facilities || []).filter((f) => f.kind === 'room'), [facilities]);
  const hall = (facilities || []).find((f) => f.kind === 'convention_hall');
  const dining = (facilities || []).find((f) => f.kind === 'dining_hall');

  const chosen = useMemo(() => {
    if (form.bookingType === 'room') return rooms.filter((r) => roomIds.includes(r.id));
    if (form.bookingType === 'hall') return hall ? [hall] : [];
    if (form.bookingType === 'hall_with_dining') return [hall, dining].filter(Boolean);
    return dining ? [dining] : [];
  }, [form.bookingType, rooms, roomIds, hall, dining]);

  const base = chosen.reduce((s, f) => s + f.publicRatePaise * days, 0);
  const pct = !isGuest && form.bookingFor === 'member' ? discountPercent : 0;
  const discount = Math.round((base * pct) / 100);

  const toggleRoom = (r) => {
    if (!r.available) return;
    setRoomIds((ids) => (ids.includes(r.id) ? ids.filter((x) => x !== r.id) : ids.length < 5 ? [...ids, r.id] : ids));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (stayError) return setError(stayError);
    if (isGuest && form.bookingType === 'room') return setError('Room booking is available to signed-in members only.');
    if (form.bookingType === 'room' && roomIds.length === 0) return setError('Select at least one room.');
    if (chosen.some((f) => f.available === false)) return setError('The selected hall is already booked for these dates.');
    setBusy(true);
    try {
      const body = {
        bookingType: form.bookingType, startsAt: start.toISOString(), endsAt: end.toISOString(), purpose: form.purpose,
        ...(!isGuest ? { bookingFor: form.bookingFor } : {}),
        ...(form.bookingType === 'room' ? { roomIds } : {}),
        ...(isGuest ? { name: form.name, phone: form.phone, email: form.email, organization: form.organization } : {}),
      };
      const result = await apiRequest(isGuest ? '/bookings/guest' : '/bookings', { method: 'POST', body: JSON.stringify(body) });
      onDone(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-stack">
      <Notice tone="error">{error}</Notice>
      <div className="form-grid">
        {isGuest && (
          <>
            <Field label="Your name" required><input className="text-input" value={form.name} onChange={set('name')} required maxLength={100} /></Field>
            <Field label="Mobile number" required><input className="text-input" value={form.phone} onChange={set('phone')} required inputMode="tel" /></Field>
            <Field label="Email (optional)"><input className="text-input" type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Organization (optional)"><input className="text-input" value={form.organization} onChange={set('organization')} maxLength={150} /></Field>
          </>
        )}
        <Field label="What do you want to book?" required full>
          <select className="select-input" value={form.bookingType} onChange={set('bookingType')}>
            {Object.entries(TYPE_LABEL).filter(([k]) => (k !== 'room' || !isGuest) && (k !== 'dining' || diningAlone)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <div className="field field-full">
          <span className="input-label">Booking for <span className="req">*</span></span>
          <div className="booking-audience" role="group" aria-label="Booking for">
            {isGuest ? (
              <Link to={`/book?type=${form.bookingType}`} className="booking-audience-option">Member</Link>
            ) : (
              <button type="button" className="booking-audience-option" aria-pressed={form.bookingFor === 'member'} onClick={() => setForm((f) => ({ ...f, bookingFor: 'member' }))}>Member</button>
            )}
            <button type="button" className="booking-audience-option" aria-pressed={form.bookingFor === 'others'} onClick={() => setForm((f) => ({ ...f, bookingFor: 'others' }))}>Others</button>
          </div>
          <small className="field-hint">{isGuest ? 'Sign in as a member to book at the member rate.' : form.bookingFor === 'member' ? 'Member discount applies.' : 'Full rate applies. No member discount.'}</small>
        </div>
        <Field label="Check-in" required><input className="text-input" type="datetime-local" value={form.startsAt} onChange={set('startsAt')} required /></Field>
        <Field label="Check-out" required hint="Stay must be 24 hours to 7 days."><input className="text-input" type="datetime-local" value={form.endsAt} onChange={set('endsAt')} required /></Field>
      </div>
      <Notice tone="warn">{stayError}</Notice>

      {form.bookingType === 'room' && !stayError && (
        <div>
          <div className="section-label">Choose rooms (up to 5). Greyed rooms are already booked for these dates</div>
          {loading && !facilities ? <Loading /> : (
            <div className="avail-grid">
              {rooms.map((r) => (
                <label key={r.id} className={`avail-item ${roomIds.includes(r.id) ? 'selected' : ''} ${r.available ? '' : 'unavailable'}`}>
                  <input type="checkbox" checked={roomIds.includes(r.id)} disabled={!r.available} onChange={() => toggleRoom(r)} />
                  <div>
                    <b>{r.name}</b>
                    <span>{r.isAc ? 'AC' : 'Non-AC'}, {r.beds} bed{r.beds > 1 ? 's' : ''}, {formatINR(r.publicRatePaise)}/day{!r.available ? ', Booked' : ''}</span>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {form.bookingType !== 'room' && !stayError && facilities && chosen.some((f) => !f.available) && (
        <Notice tone="warn">The selected hall is already booked for these dates. Please choose other dates.</Notice>
      )}

      <Field label="Purpose / occasion (optional)" full>
        <textarea className="text-area" rows={2} value={form.purpose} onChange={set('purpose')} maxLength={300} />
      </Field>

      <div className="price-box">
        <div className="row"><span>{chosen.length} space(s) × {days || 0} day(s)</span><span>{formatINR(base)}</span></div>
        {pct > 0 && <div className="row"><span>Member discount ({pct}%)</span><span>− {formatINR(discount)}</span></div>}
        <div className="row total"><span>Estimated total</span><span>{formatINR(base - discount)}</span></div>
        <small style={{ color: 'var(--text-muted)' }}>
          {form.bookingType === 'room'
            ? 'After submitting, scan the UPI QR to pay and upload your payment screenshot. Once approved by the office, you receive your confirmation receipt and Check-in QR.'
            : 'Estimate only. The office confirms availability and the final amount; staff hours are 8:00 AM to 6:00 PM.'}
        </small>
      </div>

      <button className="btn-primary-solid" disabled={busy}>{busy ? 'Submitting…' : isGuest ? 'Submit application' : 'Request booking'}</button>
    </form>
  );
}
