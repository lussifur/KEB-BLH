import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { formatINR } from '../services/api';
import { Loading, Notice } from '../components/ui';

export default function RoomsHalls() {
  const { data, loading, error } = useApi('/facilities');
  if (loading) return <Loading />;
  const facilities = data?.facilities || [];
  const settings = data?.settings;
  const rooms = facilities.filter((f) => f.kind === 'room');
  const groups = {};
  rooms.forEach((r) => {
    const key = `${r.isAc ? 'AC' : 'Non-AC'}, ${r.beds} bed${r.beds > 1 ? 's' : ''}`;
    groups[key] = groups[key] || { count: 0, beds: r.beds, rates: new Set() };
    groups[key].count += 1;
    groups[key].rates.add(r.publicRatePaise);
  });
  const halls = facilities.filter((f) => f.kind !== 'room');
  const totalBeds = rooms.reduce((sum, r) => sum + r.beds, 0);

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <div className="section-header">
          <h1 className="section-title">Rooms &amp; Halls</h1>
          <p className="section-desc">Guest rooms, a convention hall and a dining hall for stays and events.</p>
        </div>
        <Notice tone="error">{error}</Notice>
        {settings && !settings.ratesConfirmed && (
          <Notice tone="warn">These rates are temporary and will be replaced when the office confirms the approved prices.</Notice>
        )}
        <h2 style={{ margin: '22px 0 10px' }}>Room and hall capacity</h2>
        <div className="table-wrap" style={{ marginBottom: 20 }}>
          <table className="data-table rate-table">
            <thead><tr><th>Room type</th><th>Rooms</th><th>Beds / room</th><th>Total beds</th><th>{settings?.ratesConfirmed ? 'Base rate / day' : 'Placeholder rate / day'}</th></tr></thead>
            <tbody>
              {Object.entries(groups).map(([k, g]) => <tr key={k}><td>{k}</td><td>{g.count}</td><td>{g.beds}</td><td>{g.count * g.beds}</td><td><strong>{g.rates.size === 1 ? formatINR([...g.rates][0]) : `From ${formatINR(Math.min(...g.rates))}`}</strong></td></tr>)}
              <tr><td><strong>Total</strong></td><td><strong>{rooms.length}</strong></td><td>—</td><td><strong>{totalBeds}</strong></td><td>—</td></tr>
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table className="data-table rate-table">
            <thead><tr><th>Hall</th><th>Capacity</th><th>{settings?.ratesConfirmed ? 'Public rate / day' : 'Placeholder rate / day'}</th></tr></thead>
            <tbody>
              {halls.map((h) => <tr key={h.id}><td>{h.name}</td><td>{h.capacity} persons</td><td><strong>{formatINR(h.publicRatePaise)}</strong></td></tr>)}
            </tbody>
          </table>
        </div>
        <p style={{ marginTop: 14 }}>The convention hall can be booked alone or with dining. The dining hall seats around 175–200 people at a time.</p>
        <h2 style={{ margin: '28px 0 10px' }}>How a booking works</h2>
        <ul className="prose" style={{ margin: '18px 0', paddingLeft: 20, whiteSpace: 'normal', fontSize: 14 }}>
          <li>Members sign in to book rooms or halls. Public guests can request halls and dining.</li>
          <li>For room bookings, members scan the UPI QR to pay and share the payment screenshot; once the office approves the room, the confirmation receipt and Check-in/Check-out QR are issued.</li>
          <li>The office reviews hall requests and room payment screenshots from 8:00 AM to 6:00 PM.</li>
          <li>Hall-with-dining bookings reserve both spaces. Confirmed bookings cannot overlap for the same room or hall.</li>
          <li>A booking can last from 24 hours to 7 days, including both limits.</li>
          <li>Confirmed rooms show a UPI QR with the saved total. The office verifies and records UPI payments. Hall payments use the available checkout or the office.</li>
          <li>Members booking for themselves receive a discount. Bookings for others use the full rate.</li>
          {settings && <li>Current member discount: <strong>{settings.memberDiscountPercent}%</strong></li>}
        </ul>
        <div className="btn-row">
          <Link className="btn-primary-solid" to="/guest-room?type=hall" style={{ width: 'auto' }}>Book a hall event as guest</Link>
          <Link className="btn-outline" to="/book?type=hall">Book a hall event as member</Link>
          <Link className="btn-outline" to="/book">Book a room as member</Link>
          <a className="btn-outline" href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk">Download Member App (.apk)</a>
          <Link className="btn-outline" to="/login">Member Login</Link>
        </div>
      </div>
    </section>
  );
}