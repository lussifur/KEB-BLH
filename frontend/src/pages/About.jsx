import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../i18n/useLanguage';

const BYE_LAWS_PDF = '/documents/kptcl-constitution-and-bye-laws.pdf';

export default function About() {
  const { language } = useLanguage();
  const { hash } = useLocation();
  const [associationHistory, setAssociationHistory] = useState(null);
  const [historyLoadError, setHistoryLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    import('../data/associationHistory').then(({ ASSOCIATION_HISTORY }) => {
      if (active) setAssociationHistory(ASSOCIATION_HISTORY);
    }).catch(() => { if (active) setHistoryLoadError(true); });
    return () => { active = false; };
  }, []);

  // A link ending in #bye-laws opens the page at the Bye-Laws.
  useEffect(() => {
    if (hash === '#bye-laws') document.getElementById('bye-laws')?.scrollIntoView({ block: 'start' });
  }, [hash, associationHistory]);

  return (
    <section className="section watermark-section">
      <div className="container" style={{ maxWidth: 880 }}>
        <div className="section-header">
          <h1 className="section-title">History &amp; Bye-Laws</h1>
        </div>
        {historyLoadError && <p role="alert">{language === 'kn' ? 'ಸಂಘದ ಇತಿಹಾಸವನ್ನು ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಪುಟವನ್ನು ಮರುಲೋಡ್ ಮಾಡಿ.' : 'The association history could not be loaded. Please reload the page.'}</p>}
        {associationHistory && <article className="white-panel association-history" data-i18n-skip lang={language}>
          {associationHistory.map(({ kind, en, kn }, index) => {
            const text = language === 'kn' ? kn : en;
            if (kind === 'title') return <h2 key={index}>{text}</h2>;
            if (kind === 'section') return <h3 key={index}>{text}</h3>;
            if (kind === 'subsection') return <h4 key={index}>{text}</h4>;
            return <p key={index} className={kind === 'subtitle' ? 'association-history-subtitle' : kind === 'milestone' ? 'association-history-milestone' : undefined}>{text}</p>;
          })}
        </article>}
        <div id="bye-laws" className="white-panel" style={{ marginTop: 18, scrollMarginTop: 90 }}>
          <div className="bylaw-pdf-head">
            <h2>Constitution and Bye-Laws</h2>
            <a className="btn-outline bylaw-pdf-link" href={BYE_LAWS_PDF} target="_blank" rel="noopener noreferrer">View Bye-Laws</a>
          </div>
        </div>
        <div className="btn-row" style={{ marginTop: 18 }}>
          <Link className="btn-outline" to="/how-to-join">How to become a member</Link>
        </div>
      </div>
    </section>
  );
}
