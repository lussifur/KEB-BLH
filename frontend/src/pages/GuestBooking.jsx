import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiRequest } from '../services/api';
import { useApi } from '../hooks';
import { Loading, Notice } from '../components/ui';
import BookingCard from '../components/BookingCard';
import PaymentModal from '../components/PaymentModal';

export default function GuestBooking() {
  const { id } = useParams();
  const { hash } = useLocation();
  const guestAccessToken = hash.slice(1);
  const site = useApi('/site');
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!guestAccessToken) return undefined;
    let cancelled = false;
    apiRequest(`/bookings/guest/${id}/access`, {
      method: 'POST', body: JSON.stringify({ guestAccessToken }),
    }).then((data) => {
      if (!cancelled) { setBooking(data); setError(''); setLoading(false); }
    }).catch((err) => {
      if (!cancelled) { setBooking(null); setError(err.message); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [id, guestAccessToken, tick]);

  const event = booking && ['hall', 'hall_with_dining', 'dining'].includes(booking.bookingType);
  const gatewayOn = site.data?.settings?.paymentGatewayEnabled;
  return (
    <section className="section"><div className="container" style={{ maxWidth: 820 }}>
      <div className="section-header"><h1 className="section-title">Your guest booking</h1>
        <p className="section-desc">Keep this private link to check the office decision and payment balance.</p></div>
      {!guestAccessToken && <Notice tone="error">This private booking link is incomplete. Please use the link saved after applying.</Notice>}
      <Notice tone="error">{error}</Notice>
      {guestAccessToken && (loading ? <Loading /> : booking && <>
        <BookingCard booking={booking} />
        {booking.status === 'pending' && <Notice tone="info">The office will check availability and confirm your request during office hours, 8:00 AM to 6:00 PM.</Notice>}
        {event && booking.status === 'confirmed' && booking.balancePaise > 0 && (
          gatewayOn
            ? <button className="btn-primary-solid" style={{ width: 'auto', marginTop: 16 }} onClick={() => setPaying(true)}>Pay event balance online</button>
            : <Notice tone="warn">Online payment is switched off. Please quote booking {booking.reference} when paying at the association office.</Notice>
        )}
        {event && booking.status === 'confirmed' && booking.balancePaise === 0 && <Notice tone="success">Your event booking is paid in full.</Notice>}
        <div className="btn-row" style={{ marginTop: 16 }}>
          <button className="btn-outline btn-sm" onClick={() => { setLoading(true); setTick((n) => n + 1); }}>Refresh booking</button>
          <Link className="btn-outline btn-sm" to="/rooms">Rooms &amp; Halls</Link>
        </div>
      </>)}
      {paying && booking && <PaymentModal booking={booking} guestAccessToken={guestAccessToken}
        onClose={() => setPaying(false)} onSuccess={() => setTick((n) => n + 1)} />}
    </div></section>
  );
}
