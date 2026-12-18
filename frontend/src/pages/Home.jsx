import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, useSite } from '../hooks';
import { assetUrl } from '../services/api';
import { COMPANIES } from '../data/companies';

const FEATURED = [
  { src: '/photography/building.jpg', title: 'Silver Jubilee Building', detail: 'A home for members in the heart of Bengaluru' },
  { src: '/photography/facilities.jpg', title: 'Spaces to come together', detail: 'Guest rooms, meeting spaces and halls' },
  { src: '/photography/gathering.jpg', title: 'A community in action', detail: 'Celebrating the people behind Karnataka power' },
];

const ACTIONS = [
  { to: '/login', title: 'Member Login', text: 'Life members: view your profile and book rooms.' },
  { to: '/apply-membership', title: 'Apply for Membership', text: 'New officers: fill in the membership application.' },
  { to: '/guest-room', title: 'Guest Room Application', text: 'Book rooms or halls. No login needed.' },
];

const FACTS = [
  { n: '17', label: 'Guest rooms' },
  { n: '34', label: 'Beds' },
  { n: '250', label: 'Seats in the convention hall' },
  { n: '50', label: 'Years of service' },
];

const ROOMS = [
  { title: 'Convention hall', text: 'Seats 250. Book it alone, or together with the dining hall for functions and programmes.' },
  { title: 'Guest rooms', text: '17 rooms, AC and non-AC, with one to four beds.' },
  { title: 'Dining hall', text: 'Seating for about 175 to 200.' },
  { title: 'Availability', text: 'Stays of 24 hours to 7 days. Check which rooms are free before you apply.', to: '/guest-room' },
];

export default function Home() {
  const site = useSite();
  const gallery = useApi('/gallery/albums');
  const content = site?.content || {};
  const [heroMissing, setHeroMissing] = useState(false);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const photos = (gallery.data || []).flatMap((a) => a.photos.map((p) => ({ ...p, album: a.title }))).slice(0, 6);
  const slides = FEATURED.map((slide, index) => index === 0 && content.hero_image_url && !heroMissing
    ? { ...slide, src: assetUrl(content.hero_image_url) }
    : slide);
  const galleryItems = photos.length ? photos.map((p) => ({ ...p, src: assetUrl(p.imageUrl), alt: p.caption || p.album }))
    : FEATURED.map((p, index) => ({ id: `featured-${index}`, src: p.src, alt: p.title }));

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setActive((value) => (value + 1) % FEATURED.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  useEffect(() => {
    const elements = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    elements.forEach((element) => { element.classList.add('reveal-ready'); observer.observe(element); });
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <section className="mh-hero">
        <div className="container mh-hero-grid">
          <div className="mh-copy">
            <span className="mh-eyebrow"><span className="mh-eyebrow-dot" /> Suvarna Mahotsava · 1976—2026</span>
            <h1 className="mh-title">KEB Accounts Officers Association</h1>
            <p className="mh-slogan">{content.slogan || 'Service is Our Motto'}</p>
            <p className="mh-lead">
              The association of the accounts officers of the Karnataka power sector. Members meet here, stay here and work together.
            </p>
            <div className="mh-cta">
              <Link to="/login" className="mh-btn mh-btn-primary">Member Login</Link>
              <Link to="/apply-membership" className="mh-btn mh-btn-soft">Apply for Membership</Link>
            </div>
            <div className="mh-trust">
              <img src="/branding/emblem-seal.png" alt="" />
              <span>Established 1976. Trade Union Reg. No. 20/1998.</span>
            </div>
          </div>

          <div className="mh-visual">
            <div className="mh-showcase">
              <div className="mh-showcase-image">
                <img key={slides[active].src} src={slides[active].src} alt={slides[active].title} onError={() => { if (active === 0) setHeroMissing(true); }} />
                <span className="mh-showcase-tag">50 years of service</span>
              </div>
              <div className="mh-showcase-foot">
                <div><strong>{slides[active].title}</strong><span>{slides[active].detail}</span></div>
                <div className="mh-showcase-controls" aria-label="Featured photographs">
                  {slides.map((slide, index) => (
                    <button key={slide.title} type="button" className={index === active ? 'active' : ''} aria-label={`Show ${slide.title}`} aria-current={index === active ? 'true' : undefined} onClick={() => { setActive(index); setPaused(true); }} />
                  ))}
                  <button type="button" className="mh-showcase-pause" aria-label={paused ? 'Resume slideshow' : 'Pause slideshow'} aria-pressed={paused} onClick={() => setPaused((value) => !value)}>{paused ? '▶' : 'Ⅱ'}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mh-actions container reveal" aria-label="What would you like to do?">
        {ACTIONS.map(({ to, title, text }) => (
          <Link key={to} to={to} className="mh-action">
            <strong>{title}</strong>
            <small>{text}</small>
          </Link>
        ))}
      </section>

      <section className="container mh-facts reveal" aria-label="The building at a glance">
        <div className="mh-statement">
          <h2>A home for the accounts officers of Karnataka's power sector.</h2>
          <p>
            Since 1976 the association has kept its members together: a place to meet, halls for functions,
            and rooms for members and guests in the middle of Bengaluru.
          </p>
        </div>
        <dl className="mh-numbers">
          {FACTS.map(({ n, label }) => (
            <div key={label}><dt>{label}</dt><dd>{n}</dd></div>
          ))}
        </dl>
      </section>

      <section className="container mh-block reveal">
        <div className="mh-block-head">
          <div>
            <h2>Rooms and halls for members and guests</h2>
            <p>Rooms, a 250-seat convention hall and a dining hall, in the middle of Bengaluru.</p>
          </div>
          <Link to="/rooms" className="mh-link">See rooms and rates</Link>
        </div>
        <div className="mh-rooms">
          {ROOMS.map((r) => (
            <Link key={r.title} to={r.to || '/rooms'} className="mh-room">
              <h3>{r.title}</h3>
              <p>{r.text}</p>
            </Link>
          ))}
        </div>
      </section>

      {galleryItems.length > 0 && (
        <section className="container mh-block reveal">
          <div className="mh-block-head">
            <div><h2>From the gallery</h2></div>
            <Link to="/gallery" className="mh-link">View all photos</Link>
          </div>
          <div className="mh-strip">
            {galleryItems.map((p) => (
              <Link to="/gallery" key={p.id} className="mh-strip-item">
                <img src={p.src} alt={p.alt} loading="lazy" />
                <span>{p.alt}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="container mh-block reveal">
        <div className="mh-block-head">
          <div>
            <h2>Our power companies</h2>
            <p>Select the Kannada name to open the company website.</p>
          </div>
        </div>
        <div className="mh-companies">
          {COMPANIES.map((c) => (
            <a key={c.short} className="mh-company" href={c.url} target="_blank" rel="noopener noreferrer">
              <small>{c.short}</small>
              <strong>{c.kannada}</strong>
            </a>
          ))}
        </div>
      </section>
    </>
  );
}
