import { useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useAuth, isAdminRole } from '../context/AuthContext';
import { useSite } from '../hooks';
import { useLanguage } from '../i18n/useLanguage';
import { kannada, localizedContent } from '../i18n/translations';
import BrandLogo from './BrandLogo';
import { BackToTop, ScrollProgress, useScrolled, useScrollReveal } from './MotionEffects';

const NAV_ITEMS = [
  { to: '/', label: 'Home' },
  { to: '/office-bearers', label: 'Office Bearers' },
  { to: '/boards-of-dignitaries', label: 'Boards of Dignitaries' },
  { to: '/officials', label: 'KPTCL/ESCOMS' },
  { to: '/rooms', label: 'Rooms & Halls' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/about', label: 'History & Bye-Laws' },
  { to: '/volumes-and-compendiums', label: 'Volumes&Compendiums' },
  { to: '/contact', label: 'Contact' },
];
const PRIMARY_NAV_ITEMS = NAV_ITEMS.filter(({ to }) => ['/', '/rooms', '/gallery', '/contact'].includes(to));

export const ORG_NAME = 'KEB Accounts Officers Association';

// Screens where the call-to-action band would only get in the way (the signed-in areas).
const NO_BAND = ['/admin', '/dashboard', '/book'];

export default function Layout({ children }) {
  const { user } = useAuth();
  const { language, setLanguage } = useLanguage();
  const site = useSite();
  const content = site?.content || {};
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const closeButtonRef = useRef(null);
  const drawerRef = useRef(null);
  const { pathname, hash } = useLocation();
  const scrolled = useScrolled(24);
  const pageKey = pathname.startsWith('/admin') ? '/admin' : pathname;
  useScrollReveal(pathname);
  const showBand = !NO_BAND.some((p) => pathname === p || pathname.startsWith(p + '/'));

  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pageKey, hash]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    closeButtonRef.current?.focus();
    const handleMenuKeys = (event) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
      if (event.key !== 'Tab') return;
      const items = drawerRef.current?.querySelectorAll('a[href], button:not([disabled])');
      if (!items?.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    };
    window.addEventListener('keydown', handleMenuKeys);
    return () => window.removeEventListener('keydown', handleMenuKeys);
  }, [drawerOpen]);

  const accountLink = user ? (isAdminRole(user.role) ? '/admin' : '/dashboard') : '/login';
  const accountLabel = user ? (isAdminRole(user.role) ? 'Admin' : user.fullName.split(' ')[0]) : 'Login';

  return (
    <>
      <ScrollProgress />
      <header className={`site-header ${pathname === '/' ? 'is-home' : ''} ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="cobrand-strip">
          <span className="jubilee-chip">
            <img src="/branding/jubilee-50.png" alt="" width="34" height="26" decoding="async" />
            Suvarna Mahotsava, 50 years
          </span>
          <span className="cobrand-tagline">{localizedContent(content, 'slogan', language, 'Service is Our Motto')}</span>
        </div>

        <nav className="pill-nav" aria-label="Main">
          <Link to="/" className="brand-mark" aria-label="KEB Accounts Officers Association, home">
            <BrandLogo className="brand-logo" width={72} height={72} />
            <img src="/branding/aoa-50.png" alt="" className="brand-logo brand-logo-50" width="88" height="72" decoding="async" />
            <span className="brand-wordmark" aria-hidden="true">
              <strong>KEB Accounts Officers</strong>
              <span>Association</span>
            </span>
          </Link>

          <ul className="nav-links">
            {PRIMARY_NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="nav-actions">
            <div className="language-switch" role="group" aria-label={language === 'kn' ? 'ಭಾಷೆ' : 'Language'} data-active={language} data-i18n-skip>
              <button type="button" lang="en" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>English</button>
              <button type="button" lang="kn" aria-pressed={language === 'kn'} onClick={() => setLanguage('kn')}>ಕನ್ನಡ</button>
            </div>
            <Link to={accountLink} className={user ? 'nav-user-pill' : 'nav-login-btn'}>
              <span>{accountLabel}</span>
            </Link>
            <button type="button" ref={menuButtonRef} className="hamburger-btn" aria-expanded={drawerOpen} aria-controls="site-menu" onClick={() => setDrawerOpen(true)}>
              <span className="menu-icon" aria-hidden="true"><span /><span /><span /></span>
              <span>Menu</span>
            </button>
          </div>
        </nav>
      </header>

      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" ref={drawerRef} id="site-menu" role="dialog" aria-modal="true" aria-label="Site menu" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <strong>Menu</strong>
              <button type="button" ref={closeButtonRef} className="back-pill-btn" onClick={() => setDrawerOpen(false)} style={{ padding: '6px 12px' }}>Close</button>
            </div>
            <div className="drawer-links">
              <div className="language-switch language-switch-drawer" role="group" aria-label={language === 'kn' ? 'ಭಾಷೆ' : 'Language'} data-active={language} data-i18n-skip>
                <button type="button" lang="en" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>English</button>
                <button type="button" lang="kn" aria-pressed={language === 'kn'} onClick={() => setLanguage('kn')}>ಕನ್ನಡ</button>
              </div>
              {NAV_ITEMS.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setDrawerOpen(false)}>
                  {item.label}
                </NavLink>
              ))}
              <NavLink to="/apply-membership" onClick={() => setDrawerOpen(false)}>Apply for Membership</NavLink>
              <NavLink to="/guest-room" onClick={() => setDrawerOpen(false)}>Public Hall Booking</NavLink>
              <a href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk" onClick={() => setDrawerOpen(false)}>Download Member App (.apk)</a>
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

      <main>
        <div key={pageKey} className="page-transition">
          {children}
        </div>
      </main>
      <BackToTop />

      {showBand && (
        <section className="call-band" aria-label="Join or contact the office">
          <div className="container">
            <div>
              <h2>Join the association or ask the office</h2>
              <p>Members receive the member rate when booking for themselves.</p>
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
                <BrandLogo lazy width={56} height={56} />
                <strong>{ORG_NAME}</strong>
              </div>
              <p style={{ fontSize: 14, marginTop: 14, maxWidth: 320 }}>
                Established 1976. Trade Union Reg. No. 20/1997-98. {localizedContent(content, 'slogan', language, 'Service is Our Motto')}.
              </p>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Explore</h4>
              <ul className="footer-links">
                <li><Link to="/about">History &amp; Bye-Laws</Link></li>
                <li><Link to="/office-bearers">Office Bearers</Link></li>
                <li><Link to="/boards-of-dignitaries">Boards of Dignitaries</Link></li>
                <li><Link to="/officials">Power-sector Officials</Link></li>
                <li><Link to="/gallery">Gallery</Link></li>
              </ul>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Members &amp; Guests</h4>
              <ul className="footer-links">
                <li><Link to="/login">Member Login</Link></li>
                <li><Link to="/apply-membership">Apply for Membership</Link></li>
                <li><Link to="/guest-room">Public Hall Booking</Link></li>
                <li><Link to="/rooms">Rooms &amp; Halls</Link></li>
                <li><a href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk">Download Member App (.apk)</a></li>
              </ul>
            </div>
            <div>
              <h4 style={{ marginBottom: 12 }}>Office</h4>
              <ul className="footer-links">
                <li>{localizedContent(content, 'office_address', language, 'Silver Jubilee Building, Bangalore')}</li>
                {content.office_phone && <li>Phone: {content.office_phone}</li>}
                {content.manager_name && <li>Manager: {localizedContent(content, 'manager_name', language)}</li>}
                <li>Hours: {site?.officeHours || '8:00 AM to 6:00 PM'}</li>
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <span>&copy; {new Date().getFullYear()} {language === 'kn' ? kannada[ORG_NAME] : ORG_NAME}</span>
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
