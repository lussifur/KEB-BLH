import { useEffect, useState } from 'react';
import { useApi } from '../hooks';
import { assetUrl, formatDate } from '../services/api';
import { Empty, Loading, Notice } from '../components/ui';

export default function Gallery() {
  const { data, loading, error } = useApi('/gallery/albums');
  const albums = (data || []).filter((a) => a.photos.length);
  const [open, setOpen] = useState(null); // { photo, title }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <h1 className="section-title">Gallery</h1>
          <p className="section-desc">Select a photo to see it in full.</p>
        </div>
        <Notice tone="error">{error}</Notice>
        {loading ? <Loading /> : !albums.length ? <Empty>No photos have been published yet.</Empty> : albums.map((a) => (
          <div key={a.id} style={{ marginBottom: 32 }}>
            <h2 style={{ fontSize: 20, marginBottom: 14 }}>{a.title}</h2>
            <div className="gallery-grid">
              {a.photos.map((p) => (
                <figure
                  className="gallery-tile" key={p.id} role="button" tabIndex={0}
                  onClick={() => setOpen({ photo: p, title: a.title })}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen({ photo: p, title: a.title }))}
                >
                  <img src={assetUrl(p.imageUrl)} alt={p.caption || a.title} loading="lazy" />
                  <figcaption className="gallery-caption">
                    <strong>{p.caption || a.title}</strong>
                    {p.takenOn && <small style={{ display: 'block' }}>{formatDate(p.takenOn)}</small>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>

      {open && (
        <figure className="lightbox" role="dialog" aria-modal="true" aria-label={open.photo.caption || open.title} onClick={() => setOpen(null)}>
          <img src={assetUrl(open.photo.imageUrl)} alt={open.photo.caption || open.title} />
          <figcaption>
            {open.photo.caption || open.title}
            <small>{open.title}{open.photo.takenOn ? `, ${formatDate(open.photo.takenOn)}` : ''}</small>
          </figcaption>
        </figure>
      )}
    </section>
  );
}
