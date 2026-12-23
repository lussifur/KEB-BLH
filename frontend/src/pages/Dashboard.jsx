import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, isAdminRole } from '../context/AuthContext';
import { apiRequest, formatDate, formatINR } from '../services/api';
import { useApi } from '../hooks';
import { AuthImage, Empty, Loading, Modal, Notice, ROLE_LABEL, StatusBadge } from '../components/ui';
import BookingCard from '../components/BookingCard';
import ConfirmationReceiptModal from '../components/ConfirmationReceipt';
import PaymentModal from '../components/PaymentModal';
import UpiQrPanel from '../components/UpiQrPanel';

const STATUS_NOTE = {
  pending: ['warn', 'Your registration is waiting to be verified by an authorized official. You can book once it is verified.'],
  review: ['warn', 'Your registration is under office review. You can book once it is verified.'],
  rejected: ['error', 'Your registration was not approved. Please contact the office.'],
};

export default function Dashboard() {
  const { user, logout, reloadUser } = useAuth();
  const bookings = useApi('/bookings/mine');
  const site = useApi('/site');
  const membership = useApi(isAdminRole(user.role) ? null : '/membership/mine');
  const [paying, setPaying] = useState(null);
  const [qrBooking, setQrBooking] = useState(null);
  const [qrReceipt, setQrReceipt] = useState(null);
  const [payingMembership, setPayingMembership] = useState(false);
  const [error, setError] = useState('');

  if (isAdminRole(user.role)) {
    return <section className="section"><div className="container"><Link to="/admin" className="btn-primary-solid" style={{ width: 'auto' }}>Open admin</Link></div></section>;
  }

  const gatewayOn = site.data?.settings?.paymentGatewayEnabled;
  const m = membership.data;
  const note = STATUS_NOTE[user.accountStatus];
  const roleLabel = user.accountStatus === 'applicant' ? 'Normal user' : user.accountStatus === 'payment_due' ? 'Membership applicant' : ROLE_LABEL[user.role];
  const cancel = async (b) => {
    setError('');
    try { await apiRequest(`/bookings/${b.id}/cancel`, { method: 'POST' }); bookings.reload(); } catch (err) { setError(err.message); }
  };

  return (
    <section className="section">
      <div className="container">
        <div className="page-head">
          <div><h1>Welcome, {user.fullName}</h1><p>{roleLabel}{user.memberNo ? `, ${user.memberNo}` : ''}</p></div>
          <div className="btn-row">
            {user.accountStatus === 'active' && <Link to="/book" className="btn-primary-solid" style={{ width: 'auto' }}>Book a room or hall</Link>}
            {user.accountStatus === 'active' && <a href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk" className="btn-outline">Member App (.apk)</a>}
            {user.accountStatus !== 'active' && <button className="btn-outline" onClick={() => { reloadUser(); membership.reload(); }}>Refresh status</button>}
            <button className="btn-outline" onClick={logout}>Logout</button>
          </div>
        </div>
        {note && <Notice tone={note[0]}>{note[1]}{user.statusReason ? ` (${user.statusReason})` : ''}</Notice>}

        {user.accountStatus === 'applicant' && !m && (
          <div className="white-panel fee-panel">
            <h3>You are a normal user</h3>
            <p>Normal users can look around the site but cannot book rooms or halls. To become a member, apply for membership: the office reviews your application, you pay the membership fee if it is accepted, and the office verifies your payment.</p>
            <Link to="/apply-membership" className="btn-primary-solid" style={{ width: 'auto', marginTop: 10 }}>Apply for membership</Link>
          </div>
        )}
        {m && m.status === 'submitted' && (
          <Notice tone="info">Your membership application <strong>{m.reference}</strong> has been received and is being reviewed by the office. You will see the result here.</Notice>
        )}
        {m && m.status === 'rejected' && (
          <div className="white-panel fee-panel">
            <h3>Your membership application was not accepted</h3>
            <p>Application <strong>{m.reference}</strong>. Reason given by the office: <strong>{m.decisionNote}</strong></p>
            <p>You remain a normal user. You can correct the details and apply again.</p>
            <Link to="/apply-membership" className="btn-primary-solid" style={{ width: 'auto', marginTop: 10 }}>Apply again</Link>
          </div>
        )}
        {m && m.status === 'approved' && (
          <div className="white-panel fee-panel">
            <h3>Good news: your application is accepted. Please pay the membership fee</h3>
            <p>Application <strong>{m.reference}</strong>. Your Life Membership ID is <strong>{m.memberNo}</strong>. Pay the fee below; once the office has verified your payment you become a member and can use the members’ facilities.</p>
            <div className="price-box">
              {m.feeLines.map((f) => <div className="row" key={f.code}><span>{f.label}</span><span>{formatINR(f.amountPaise)}</span></div>)}
              <div className="row total"><span>Total to pay</span><span>{formatINR(m.totalFeePaise)}</span></div>
            </div>
            {m.onlinePaymentOn
              ? <button className="btn-primary-solid" style={{ width: 'auto', marginTop: 14 }} onClick={() => setPayingMembership(true)}>Pay {formatINR(m.totalFeePaise)} online</button>
              : <Notice tone="warn">Online payment is switched off right now. Please pay {formatINR(m.totalFeePaise)} at the association office and quote your Life Membership ID <strong>{m.memberNo}</strong>. Your membership starts as soon as the office records it; use “Refresh status” afterwards.</Notice>}
          </div>
        )}
        {m && m.status === 'paid' && (
          <Notice tone="success">Payment received (receipt {m.receiptNo}, {formatINR(m.totalFeePaise)}). The office is verifying it; you become a member as soon as it is verified. Your Life Membership ID will be <strong>{m.memberNo}</strong>. Use “Refresh status” to check.</Notice>
        )}
        {m && m.status === 'completed' && (
          <Notice tone="success">Membership active. Fee {formatINR(m.totalFeePaise)} received on {formatDate(m.paidAt)}, receipt {m.receiptNo}.</Notice>
        )}

        <div className="dash-two">
          <div className="white-panel">
            {user.hasPhoto && <AuthImage path="/auth/me/photo" alt="Your photo" className="avatar" />}
            <h3 style={{ margin: '10px 0' }}>My profile <StatusBadge status={user.accountStatus} /></h3>
            <div className="kv" style={{ gridTemplateColumns: '1fr' }}>
              <div>Designation: {user.designation || '-'}</div>
              <div>Place of work: {user.workplace || '-'}</div>
              <div>Date of birth: {formatDate(user.dateOfBirth)}</div>
              <div>Address: {user.residentialAddress || '-'}</div>
              <div>Personal: {user.phone}, {user.email}</div>
              <div>Official: {user.officialPhone || '-'}, {user.officialEmail || '-'}</div>
            </div>
          </div>
          <div>
            <h3 style={{ marginBottom: 12 }}>My bookings</h3>
            <Notice tone="error">{error}</Notice>
            {bookings.loading ? <Loading /> : !bookings.data?.length ? <Empty>You have no bookings yet.</Empty> : bookings.data.map((b) => (
              <BookingCard key={b.id} booking={b} actions={
                <>
                  {b.status === 'pending' && b.bookingType === 'room' && b.balancePaise > 0 && (
                    <button className="btn-primary-solid btn-sm" style={{ width: 'auto' }} onClick={() => setQrBooking(b)}>
                      {b.hasPaymentProof ? 'View QR / update screenshot' : 'Pay & upload screenshot'}
                    </button>
                  )}
                  {b.status === 'pending' && <button className="btn-outline btn-sm" onClick={() => cancel(b)}>Cancel request</button>}
                  {b.status === 'confirmed' && b.balancePaise > 0 && (b.bookingType === 'room'
                    ? (site.data?.settings?.upiQrAvailable
                      ? <button className="btn-primary-solid btn-sm" style={{ width: 'auto' }} onClick={() => setQrBooking(b)}>Show payment QR</button>
                      : <small style={{ color: 'var(--text-muted)' }}>UPI QR payment is not configured yet. Please contact the office.</small>)
                    : (gatewayOn
                      ? <button className="btn-primary-solid btn-sm" style={{ width: 'auto' }} onClick={() => setPaying(b)}>Pay balance online</button>
                      : <small style={{ color: 'var(--text-muted)' }}>Online payment is off. Please pay the balance at the office.</small>))}
                </>
              } />
            ))}
          </div>
        </div>
      </div>
      {paying && <PaymentModal booking={paying} onClose={() => setPaying(null)} onSuccess={() => bookings.reload()} />}
      {qrBooking && (
        <Modal title={qrBooking.status === 'pending' ? 'Pay & upload payment screenshot' : 'Room payment QR'} onClose={() => { setQrBooking(null); bookings.reload(); }}>
          <UpiQrPanel
            bookingId={qrBooking.id}
            initialBooking={qrBooking}
            onPaid={(booking) => {
              bookings.reload();
              setQrBooking(null);
              setQrReceipt(booking);
            }}
            onProofSubmitted={(updated) => {
              setQrBooking(updated);
              bookings.reload();
            }}
          />
        </Modal>
      )}
      {qrReceipt && <ConfirmationReceiptModal booking={qrReceipt} onClose={() => setQrReceipt(null)} />}
      {payingMembership && m && (
        <PaymentModal membership={{ reference: m.reference, totalPaise: m.totalFeePaise }}
          onClose={() => setPayingMembership(false)} onSuccess={() => { reloadUser(); membership.reload(); }} />
      )}
    </section>
  );
}
