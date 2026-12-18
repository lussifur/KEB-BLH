import { useEffect, useRef, useState } from 'react';
import { formatDate } from '../services/api';
import { useApi } from '../hooks';
import { Empty, Loading, Notice } from './ui';
import ByLawText from './ByLawText';

/**
 * The Bye-Laws as readable text, one page at a time (Previous / Next).
 * It never changes the address of the website, so wherever it is placed (the History page, or a window opened
 * from the application form) the reader stays exactly where they were. The office edits the text under Admin -> Bye-Laws.
 */
export default function ByeLawsReader({ keys = true }) {
  const { data, loading, error } = useApi('/bylaws');
  const [current, setCurrent] = useState(1);
  const top = useRef(null);
  const turned = useRef(false);
  const pages = data?.pages || [];
  const total = pages.length;
  const shown = Math.min(Math.max(1, current), Math.max(1, total));
  const page = pages[shown - 1];

  const go = (n) => {
    if (n >= 1 && n <= total) { turned.current = true; setCurrent(n); }
  };

  // After turning a page, bring the top of the page into view (the window or the pop-up scrolls as needed).
  useEffect(() => {
    if (turned.current) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [shown]);

  // Left / right arrow keys turn the page.
  useEffect(() => {
    if (!keys) return undefined;
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select')) return;
      if (e.key === 'ArrowRight') go(shown + 1);
      if (e.key === 'ArrowLeft') go(shown - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Loading />;
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!total) return <Empty>The Bye-Laws have not been added yet.</Empty>;

  const pager = (
    <div className="bylaw-pager">
      <button type="button" className="btn-outline" onClick={() => go(shown - 1)} disabled={shown <= 1}>Previous page</button>
      <label className="bylaw-jump">
        <span>Page</span>
        <select className="text-input" value={shown} onChange={(e) => go(Number(e.target.value))} aria-label="Go to page">
          {pages.map((p) => <option key={p.id} value={p.pageNo}>{p.title || `Page ${p.pageNo}`}</option>)}
        </select>
        <span>({shown} of {total})</span>
      </label>
      <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} onClick={() => go(shown + 1)} disabled={shown >= total}>Next page</button>
    </div>
  );

  return (
    <div ref={top} className="bylaw-reader">
      {pager}
      <article className="white-panel bylaw-page" aria-label={page.title || `Page ${page.pageNo}`}>
        <ByLawText body={page.body} />
        <div className="bylaw-folio">{page.title || `Page ${page.pageNo}`}</div>
      </article>
      {pager}
      {data.updatedAt && <p className="bylaw-updated">Last updated {formatDate(data.updatedAt)}</p>}
    </div>
  );
}
