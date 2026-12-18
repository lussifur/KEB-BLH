import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks';
import BookingForm from '../components/BookingForm';
import { Loading, Notice } from '../components/ui';

export default function BookRoom() {
  const [searchParams] = useSearchParams();
  const initialBookingType = ['hall', 'hall_with_dining'].includes(searchParams.get('type')) ? searchParams.get('type') : 'room';
  const { data: site, loading } = useApi('/site');
  const [result, setResult] = useState(null);
  if (loading) return <Loading />;
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <div className="section-header"><h1 className="section-title">Book Rooms or Halls</h1></div>
        {result ? (
          <div className="white-panel">
            <Notice tone={result.autoRejected ? 'error' : 'success'}>{result.message}</Notice>
            <p style={{ marginTop: 10 }}>Reference: <strong>{result.booking.reference}</strong></p>
            <Link to="/dashboard" className="btn-primary-solid" style={{ marginTop: 12, width: 'auto' }}>Go to my dashboard</Link>
          </div>
        ) : (
          <div className="white-panel">
            <BookingForm mode="member" onDone={setResult}
              initialBookingType={initialBookingType}
              discountPercent={site?.settings?.memberDiscountPercent || 0}
              diningAlone={site?.settings?.diningStandaloneAllowed} />
          </div>
        )}
      </div>
    </section>
  );
}
