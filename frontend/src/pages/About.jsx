import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSite } from '../hooks';
import { HISTORY_TEXT, HISTORY_SOURCES } from '../data/history';

const BYE_LAWS_PDF = '/documents/kptcl-constitution-and-bye-laws.pdf';

export default function About() {
  const site = useSite();
  const { hash } = useLocation();

  // A link ending in #bye-laws opens the page at the Bye-Laws.
  useEffect(() => {
    if (hash === '#bye-laws') document.getElementById('bye-laws')?.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <section className="section watermark-section">
      <div className="container" style={{ maxWidth: 880 }}>
        <div className="section-header">
          <h1 className="section-title">History &amp; Bye-Laws</h1>
        </div>
        <div className="white-panel">
          <div className="prose">{site?.content?.history_text || HISTORY_TEXT}</div>
          <div className="history-sources">
            <strong>Sources for this overview</strong>
            <ul>
              {HISTORY_SOURCES.map(({ label, url }) => (
                <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>
              ))}
            </ul>
          </div>
        </div>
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
