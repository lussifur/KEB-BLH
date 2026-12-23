import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks';
import BookingForm from '../components/BookingForm';
import ConfirmationReceiptModal from '../components/ConfirmationReceipt';
import { Loading, Notice } from '../components/ui';
import UpiQrPanel from '../components/UpiQrPanel';

export default function BookRoom() {
  const [searchParams] = useSearchParams();
  const requestedType = ['hall', 'hall_with_dining', 'dining'].includes(searchParams.get('type')) ? searchParams.get('type') : 'room';
  const { data: site, loading } = useApi('/site');
  const initialBookingType = requestedType === 'dining' && !site?.settings?.diningStandaloneAllowed ? 'hall' : requestedType;
  const [result, setResult] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  if (loading) return <Loading />;
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <div className="section-header"><h1 className="section-title">Book Rooms or Halls</h1></div>
        {result ? (
          <div className="white-panel">
            <Notice tone={result.autoRejected ? 'error' : 'success'}>{result.message}</Notice>
            <p style={{ marginTop: 10 }}>Reference: <strong data-i18n-skip>{result.booking.reference}</strong></p>
            {result.booking.bookingType === 'room' && result.booking.status === 'pending' && result.booking.balancePaise > 0 && (
              <UpiQrPanel
                bookingId={result.booking.id}
                initialBooking={result.booking}
                onPaid={(booking) => setResult((r) => (r ? { ...r, booking } : r))}
                onProofSubmitted={(booking) => setResult((r) => (r ? { ...r, booking } : r))}
              />
            )}
            {result.booking.bookingType === 'room' && result.booking.status === 'confirmed' && (
              <>
                {result.booking.balancePaise > 0
                  ? (site?.settings?.upiQrAvailable
                    ? <UpiQrPanel bookingId={result.booking.id} initialBooking={result.booking} onPaid={(booking) => setResult((r) => (r ? { ...r, booking } : r))} />
                    : <Notice tone="warn">UPI QR payment is not configured yet. Please contact the office to pay.</Notice>)
                  : (
                    <div style={{ marginTop: 14 }}>
                      <Notice tone="success">
                        {result.booking.payments?.length > 0
                          ? 'Room payment received and confirmed.'
                          : 'Room booking confirmed. No payment is due.'}
                      </Notice>
                    </div>
                  )}
                <div style={{ marginTop: 12 }}>
                  <button type="button" className="btn-outline" onClick={() => setReceiptOpen(true)}>
                    View receipt &amp; check-in/out QR
                  </button>
                </div>
              </>
            )}
            <div className="btn-row" style={{ marginTop: 12 }}>
              <Link to="/dashboard" className="btn-primary-solid" style={{ width: 'auto' }}>Go to my dashboard</Link>
            </div>
            {receiptOpen && <ConfirmationReceiptModal booking={result.booking} onClose={() => setReceiptOpen(false)} />}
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
