import { Link, useOutletContext } from 'react-router-dom';
import { useApi } from '../../hooks';
import { Loading } from '../../components/ui';
import GatewaySwitch from '../../components/GatewaySwitch';
import { useState, useEffect } from 'react';

export default function Overview() {
  const { overview, user } = useOutletContext();
  const settings = useApi('/admin/settings');
  const [enabled, setEnabled] = useState(null);
  useEffect(() => { if (settings.data) setEnabled(settings.data.paymentGatewayEnabled); }, [settings.data]);
  if (!overview || enabled === null) return <Loading />;

  const tile = (to, n, label, alert) => (
    <Link to={to} className={`stat-card ${alert && n > 0 ? 'alert-tile' : ''}`}><strong>{n}</strong><span>{label}</span></Link>
  );
  return (
    <>
      <div className="page-head"><div><h1>Welcome, {user.fullName}</h1><p>Summary of what needs your attention.</p></div></div>
      <GatewaySwitch enabled={enabled} onChange={setEnabled} />
      <div className="stat-grid">
        {tile('/admin/members', overview.pendingMembers, 'Members awaiting verification', true)}
        {tile('/admin/members', overview.reviewMembers, 'Members in office review', true)}
        {tile('/admin/applications', overview.pendingApplications, 'New membership applications', true)}
        {tile('/admin/bookings', overview.pendingBookings, 'Booking requests pending', true)}
        {tile('/admin/bookings?tab=unpaid', overview.unpaidBookings, 'Confirmed bookings awaiting payment', true)}
        {tile('/admin/bookings?tab=confirmed', overview.upcomingBookings, 'Upcoming confirmed bookings')}
        {tile('/admin/inquiries', overview.openInquiries, 'Open inquiries', true)}
        {tile('/admin/register', overview.registerSize, 'Members in register')}
      </div>
    </>
  );
}
