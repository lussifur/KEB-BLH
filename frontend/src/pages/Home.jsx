import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, useSite } from '../hooks';
import { assetUrl } from '../services/api';
import { COMPANIES } from '../data/companies';
import { useLanguage } from '../i18n/useLanguage';
import { CountUp } from '../components/MotionEffects';

const FEATURED = [
  { key: 'hero_image_url', titleKey: 'hero_slide_1_title', detailKey: 'hero_slide_1_detail', src: '/photography/building.jpg', title: 'Silver Jubilee Building', detail: 'A home for members in the heart of Bengaluru' },
  { key: 'hero_image_2_url', titleKey: 'hero_slide_2_title', detailKey: 'hero_slide_2_detail', src: '/photography/facilities.jpg', title: 'Spaces to come together', detail: 'Guest rooms, meeting spaces and halls' },
  { key: 'hero_image_3_url', titleKey: 'hero_slide_3_title', detailKey: 'hero_slide_3_detail', src: '/photography/gathering.jpg', title: 'A community in action', detail: 'Celebrating the people behind Karnataka power' },
  { key: 'hero_image_4_url', titleKey: 'hero_slide_4_title', detailKey: 'hero_slide_4_detail', src: '/photography/gathering.jpg', title: 'Association moments', detail: 'Members and events of the association', optional: true },
];

const ACTIONS = [
  { to: '/login', title: 'Member Login', text: 'Life members: view your profile and book rooms.' },
  { to: '/apply-membership', title: 'Apply for Membership', text: 'New officers: fill in the membership application.' },
  { to: '/guest-room', title: 'Public Hall Booking', text: 'Request a hall or dining space. No login needed.' },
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
  { title: 'Availability', text: 'Members can sign in to check room availability and book.', to: '/book' },
];

const SLOGANS = [
  { language: 'en', text: 'Precision in Numbers, Strength in Unity.' },
  { language: 'en', text: 'Guardians of Fiscal Prudence & Integrity.' },
  { language: 'en', text: 'Unity for Professional or Career Growth and Member Welfare.' },
  { language: 'en', text: 'United in Numbers, Driven by Passion to Excel.' },
  { language: 'kn', text: 'ಉಜ್ವಲ ಕರ್ನಾಟಕಕ್ಕಾಗಿ ಆರ್ಥಿಕ ಪಾರದರ್ಶಕತೆಯ ಪಣತೊಟ್ಟು.' },
  { language: 'kn', text: 'ನಿಷ್ಠೆ, ನಿಖರತೆ, ಒಗ್ಗಟ್ಟು.' },
  { language: 'kn', text: 'ಅರ್ಥ ರಕ್ಷಕರ ಒಗ್ಗಟ್ಟಿನ ಧ್ವನಿ.' },
];

export default function Home() {
  const { language } = useLanguage();
  const site = useSite();
  const gallery = useApi('/gallery/albums');
  const content = site?.content || {};
  const [failedSlideUrls, setFailedSlideUrls] = useState(() => new Set());
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sloganIndex, setSloganIndex] = useState(0);
  const heroRef = useRef(null);
  const slogans = SLOGANS.filter((slogan) => slogan.language === language);
  const activeSlogan = sloganIndex % slogans.length;
  const photos = (gallery.data || []).flatMap((a) => a.photos.map((p) => ({ ...p, album: a.title }))).slice(0, 6);
  const slides = FEATURED.filter((slide) => !slide.optional || content[slide.key]).map((slide) => {
    const uploaded = content[slide.key];
    return {
      ...slide,
      src: uploaded && !failedSlideUrls.has(uploaded) ? assetUrl(uploaded) : slide.src,
      title: content[slide.titleKey] || slide.title,
      detail: content[slide.detailKey] || slide.detail,
    };
  });
  const activeSlide = active % slides.length;
  const galleryItems = photos.length ? photos.map((p) => ({ ...p, src: assetUrl(p.imageUrl), alt: p.caption || p.album }))
    : FEATURED.map((p, index) => ({ id: `featured-${index}`, src: p.src, alt: p.title }));
  const leaders = [
    { label: 'Founder President', url: content.founder_president_image_url },
    { label: 'President', url: content.president_image_url === undefined ? '/photography/president.jpeg' : content.president_image_url },
  ];

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setActive((value) => (value + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setSloganIndex((index) => (index + 1) % slogans.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [slogans.length]);

  const handleHeroPointerMove = (e) => {
    const el = heroRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--mx', `${x}%`);
    el.style.setProperty('--my', `${y}%`);
  };

  return (
    <>
      <section className="mh-hero" ref={heroRef} onPointerMove={handleHeroPointerMove}>
        <div className="mh-hero-grid-bg" aria-hidden="true" />
        <div className="mh-orb mh-orb-1" aria-hidden="true" />
        <div className="mh-orb mh-orb-2" aria-hidden="true" />
        <div className="mh-orb mh-orb-3" aria-hidden="true" />
        <div className="mh-spotlight" aria-hidden="true" />
        <div className="mh-leaders" aria-label="Association leadership">
          {leaders.map(({ label, url }) => (
            <figure className="mh-leader" key={label}>
              <div className="mh-leader-photo">
                {url && <img src={url.startsWith('/photography/') ? url : assetUrl(url)} alt={label} width="148" height="148" decoding="async" />}
              </div>
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
        <div className="container mh-hero-grid">
          <div className="mh-copy">
            <span className="mh-eyebrow"><span className="mh-eyebrow-dot" /> Suvarna Mahotsava · 1976—2026</span>
            <h1 className="mh-title">KEB Accounts Officers Association</h1>
            <div className="mh-slogan-wrap" data-i18n-skip>
              <p className="mh-slogan" aria-live="off">
                {slogans.map((slogan, index) => (
                  <span key={slogan.text} lang={slogan.language} aria-hidden={index !== activeSlogan} className={`mh-slogan-line${index === activeSlogan ? ' is-active' : ''}`}>
                    {slogan.text}
                  </span>
                ))}
              </p>
            </div>
            <div className="mh-identity"><span>Estd. 1976</span><span>Reg. No. 20/1997-98</span></div>
            <p className="mh-lead">
              The association of the accounts officers of the Karnataka power sector. Members meet here, stay here and work together.
            </p>
            <div className="mh-cta">
              <Link to="/login" className="mh-btn mh-btn-primary">Member Login</Link>
              <Link to="/apply-membership" className="mh-btn mh-btn-soft">Apply for Membership</Link>
              <a href="/downloads/keb-member-rooms.apk" download="keb-member-rooms.apk" className="mh-btn mh-btn-soft">Download Member App (.apk)</a>
            </div>
          </div>

          <div className="mh-visual">
            <div className="mh-showcase">
              <div className="mh-showcase-image">
                <img key={slides[activeSlide].src} src={slides[activeSlide].src} alt={slides[activeSlide].title} width="640" height="460" decoding="async" onError={() => {
                  const uploaded = content[slides[activeSlide].key];
                  if (uploaded && !failedSlideUrls.has(uploaded)) setFailedSlideUrls((urls) => new Set(urls).add(uploaded));
                }} />
                <span className="mh-showcase-tag">50 years of service</span>
              </div>
              <div className="mh-showcase-foot">
                <div><strong>{slides[activeSlide].title}</strong><span>{slides[activeSlide].detail}</span></div>
                <div className="mh-showcase-controls" aria-label="Featured photographs">
                  {slides.map((slide, index) => (
                    <button key={slide.key} type="button" className={index === activeSlide ? 'active' : ''} aria-label={`Show ${slide.title}`} aria-current={index === activeSlide ? 'true' : undefined} onClick={() => { setActive(index); setPaused(true); }} />
                  ))}
                  <button type="button" className="mh-showcase-pause" aria-label={paused ? 'Resume slideshow' : 'Pause slideshow'} aria-pressed={paused} onClick={() => setPaused((value) => !value)}>{paused ? '▶' : 'Ⅱ'}</button>
                </div>
              </div>
              <div className="mh-showcase-progress" aria-hidden="true">
                <span key={`${activeSlide}-${slides.length}`} className={`mh-showcase-progress-fill${paused ? ' is-paused' : ''}`} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mh-actions container reveal" aria-label="What would you like to do?">
        {ACTIONS.map(({ to, title, text }) => (
          <Link key={to} to={to} className="mh-action reveal-item">
            <span className="mh-action-arrow" aria-hidden="true">→</span>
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
            and rooms for members in the middle of Bengaluru.
          </p>
        </div>
        <dl className="mh-numbers">
          {FACTS.map(({ n, label }) => (
            <div key={label} className="reveal-item"><dt>{label}</dt><dd><CountUp value={n} /></dd></div>
          ))}
        </dl>
      </section>

      <section className="container mh-block reveal">
        <div className="mh-block-head">
          <div>
            <h2>Rooms for members, halls for everyone</h2>
            <p>Rooms, a 250-seat convention hall and a dining hall, in the middle of Bengaluru.</p>
          </div>
          <Link to="/rooms" className="mh-link">See rooms and rates</Link>
        </div>
        <div className="mh-rooms">
          {ROOMS.map((r) => (
            <Link key={r.title} to={r.to || '/rooms'} className="mh-room reveal-item">
              <h3>{r.title}<span className="mh-room-arrow" aria-hidden="true">→</span></h3>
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
              <Link to="/gallery" key={p.id} className="mh-strip-item reveal-item">
                <div className="mh-strip-media">
                  <img src={p.src} alt={p.alt} loading="lazy" decoding="async" width="400" height="300" />
                </div>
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
            <a key={c.short} className="mh-company reveal-item" href={c.url} target="_blank" rel="noopener noreferrer">
              <small>{c.short}</small>
              <strong>{c.kannada}</strong>
            </a>
          ))}
        </div>
      </section>
    </>
  );
}
