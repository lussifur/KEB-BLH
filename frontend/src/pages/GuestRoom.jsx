import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSite } from '../hooks';
import BookingForm from '../components/BookingForm';
import { Notice } from '../components/ui';

export default function GuestRoom() {
  const [searchParams] = useSearchParams();
  const initialBookingType = ['hall', 'hall_with_dining'].includes(searchParams.get('type')) ? searchParams.get('type') : 'room';
  const site = useSite();
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const privateLink = result?.guestAccessToken
    ? `${window.location.origin}/guest-booking/${result.booking.id}#${result.guestAccessToken}` : '';
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <div className="section-header">
          <h1 className="section-title">Guest Room or Hall Application</h1>
          <p className="section-desc">No login needed. Guests pay the full public rate. The office confirms availability before payment.</p>
        </div>
        {result ? (
          <div className="white-panel">
            <Notice tone="success">{result.message}</Notice>
            <p style={{ marginTop: 12 }}>Reference: <strong>{result.booking.reference}</strong></p>
            {result.guestAccessToken && <>
              <p style={{ marginTop: 12 }}>Save your private booking link to check the decision and pay online after confirmation.</p>
              <Link className="btn-primary-solid" style={{ width: 'auto', marginTop: 10 }} to={`/guest-booking/${result.booking.id}#${result.guestAccessToken}`}>View booking and payment</Link>
              <button type="button" className="btn-outline" style={{ marginLeft: 8 }} onClick={async () => {
                try { await navigator.clipboard.writeText(privateLink); setCopied(true); }
                catch { window.prompt('Copy your private booking link:', privateLink); }
              }}>{copied ? 'Link copied' : 'Copy private link'}</button>
            </>}
            <div className="btn-row" style={{ marginTop: 14 }}><Link className="btn-outline" to="/">Back to home</Link></div>
          </div>
        ) : (
          <div className="white-panel">
            <BookingForm mode="guest" onDone={setResult} diningAlone={site?.settings?.diningStandaloneAllowed} initialBookingType={initialBookingType} />
          </div>
        )}
      </div>
    </section>
  );
}
