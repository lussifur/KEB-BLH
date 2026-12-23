import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useApi } from '../../hooks';
import { ROLE_LABEL } from '../../components/ui';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const overview = useApi('/admin/overview');
  const o = overview.data;
  const link = (to, label, count, end = false) => (
    <NavLink to={to} end={end}>
      <span>{label}</span>
      {count > 0 && <span className="count">{count}</span>}
    </NavLink>
  );

  return (
    <div className="container admin-shell">
      <aside className="admin-side">
        <h5>{ROLE_LABEL[user.role]}</h5>
        {link('/admin', 'Overview', 0, true)}
        <h5>Approvals</h5>
        {link('/admin/members', 'Members', (o?.pendingMembers || 0) + (o?.reviewMembers || 0))}
        {link('/admin/applications', 'Applications', (o?.pendingApplications || 0) + (o?.awaitingVerification || 0))}
        {link('/admin/bookings', 'Bookings', (o?.pendingBookings || 0) + (o?.unpaidBookings || 0))}
        <h5>Records</h5>
        {link('/admin/register', 'Member register', 0)}
        {link('/admin/fees', 'Membership fees', 0)}
        {link('/admin/inquiries', 'Inquiries', o?.openInquiries)}
        <h5>Website</h5>
        {link('/admin/gallery', 'Photo gallery', 0)}
        {link('/admin/people', 'Office bearers & officials', 0)}
        {link('/admin/site', 'Site content', 0)}
        {link('/admin/bylaws', 'Bye-Laws', 0)}
        {user.role === 'master_admin' && (<><h5>Master</h5>{link('/admin/master', 'Master controls', 0)}</>)}
        <h5>Account</h5>
        <a href="#logout" onClick={(e) => { e.preventDefault(); logout(); }}>Logout</a>
      </aside>
      <div className="admin-main">
        <Outlet context={{ overview: o, reloadOverview: overview.reload, user }} />
      </div>
    </div>
  );
}
