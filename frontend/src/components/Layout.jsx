import { useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useAuth, isAdminRole } from '../context/AuthContext';
import { useSite } from '../hooks';

const NAV_ITEMS = [
  { to: '/', label: 'Home' },
  { to: '/about', label: 'History & Bye-Laws' },
  { to: '/office-bearers', label: 'Office Bearers' },
  { to: '/officials', label: 'Officials' },
  { to: '/rooms', label: 'Rooms & Halls' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/contact', label: 'Contact' },
];

export const ORG_NAME = 'KEB Accounts Officers Association';

// Screens where the call-to-action band would only get in the way (the signed-in areas).
const NO_BAND = ['/admin', '/dashboard', '/book'];

export default function Layout({ children }) {
  const { user } = useAuth();
  const site = useSite();
  const content = site?.content || {};
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { pathname } = useLocation();
  const showBand = !NO_BAND.some((p) => pathname === p || pathname.startsWith(p + '/'));

  const accountLink = user ? (isAdminRole(user.role) ? '/admin' : '/dashboard') : '/login';
  const accountLabel = user ? (isAdminRole(user.role) ? 'Admin' : user.fullName.split(' ')[0]) : 'Login';

  return (
    <>
      <header className={`site-header ${pathname === '/' ? 'is-home' : ''}`}>
        <div className="cobrand-strip">
          <span className="jubilee-chip">
            <img src="/branding/jubilee-50.png" alt="" />
            Suvarna Mahotsava, 50 years
          </span>
          <span className="cobrand-tagline">{content.slogan || 'Service is Our Motto'}</span>
        </div>

        <nav className="pill-nav" aria-label="Main">
          <Link to="/" className="brand-mark" aria-label="KEB Accounts Officers Association, home">
            <img src="/branding/emblem-seal.png" alt="" className="brand-logo" />
            <img src="/branding/keb-seal-en.png" alt="" className="brand-logo" />
            <img src="/branding/aoa-50.png" alt="" className="brand-logo brand-logo-50" />
            <span className="visually-hidden">KEB Accounts Officers Association</span>
          </Link>

          <ul className="nav-links">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="nav-actions">
            <Link to={accountLink} className={user ? 'nav-user-pill' : 'nav-login-btn'}>
              <span>{accountLabel}</span>
            </Link>
            <button type="button" className="hamburger-btn" onClick={() => setDrawerOpen(true)}>Menu</button>
          </div>
        </nav>
      </header>

      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <strong>Menu</strong>
              <button type="button" className="back-pill-btn" onClick={() => setDrawerOpen(false)} style={{ padding: '6px 12px' }}>Close</button>
            </div>
            <div className="drawer-links">
              {NAV_ITEMS.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setDrawerOpen(false)}>
                  {item.label}
                </NavLink>
              ))}
              <NavLink to="/apply-membership" onClick={() => setDrawerOpen(false)}>Apply for Membership</NavLink>
              <NavLink to="/guest-room" onClick={() => setDrawerOpen(false)}>Guest Room Application</NavLink>
              <NavLink to="/privacy" onClick={() => setDrawerOpen(false)}>Privacy Policy</NavLink>
              <NavLink to="/terms" onClick={() => setDrawerOpen(false)}>Terms of Use</NavLink>
            </div>
            <div style={{ marginTop: 'auto' }}>
              <Link to={accountLink} className="btn-primary-solid" onClick={() => setDrawerOpen(false)}>
                {user ? (isAdminRole(user.role) ? 'Open Admin' : 'Open My Dashboard') : 'Member Login'}
              </Link>
            </div>
          </div>
        </div>
      )}

      <main>{children}</main>

      {showBand && (
        <section className="call-band" aria-label="Join or contact the office">
          <div className="container">
            <div>
              <h2>Join the association or ask the office</h2>
              <p>Life members pay the member rate on every booking.</p>
            </div>
            <div className="call-actions">
              <Link to="/how-to-join" className="band-btn">How to join</Link>
              <Link to="/contact" className="band-btn band-btn-line">Contact the office</Link>
            </div>
          </div>
        </section>
      )}

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div className="footer-brand">
                <img src="/branding/emblem-seal.png" alt="" />
                <strong>{ORG_NAME}</strong>
              </div>
              <p style={{ fontSize: 14, marginTop: 14, maxWidth: 320 }}>
                Established 1976. Trade Union Reg. No. 20/1998. {content.slogan || 'Service is Our Motto'}.
              </p>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Explore</h4>
              <ul className="footer-links">
                <li><Link to="/about">History &amp; Bye-Laws</Link></li>
                <li><Link to="/office-bearers">Office Bearers</Link></li>
                <li><Link to="/officials">Power-sector Officials</Link></li>
                <li><Link to="/gallery">Gallery</Link></li>
              </ul>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Members &amp; Guests</h4>
              <ul className="footer-links">
                <li><Link to="/login">Member Login</Link></li>
                <li><Link to="/apply-membership">Apply for Membership</Link></li>
                <li><Link to="/guest-room">Guest Room Application</Link></li>
                <li><Link to="/rooms">Rooms &amp; Halls</Link></li>
              </ul>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Office</h4>
              <ul className="footer-links">
                <li>{content.office_address || 'Silver Jubilee Building, Bangalore'}</li>
                {content.office_phone && <li>Phone: {content.office_phone}</li>}
                {content.manager_name && <li>Manager: {content.manager_name}</li>}
                <li>Hours: {site?.officeHours || '8:00 AM to 6:00 PM'}</li>
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <span>&copy; {new Date().getFullYear()} {ORG_NAME}</span>
            <span>
              <Link to="/privacy" className="footer-legal">Privacy Policy</Link>
              {' '}
              <Link to="/terms" className="footer-legal">Terms of Use</Link>
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
