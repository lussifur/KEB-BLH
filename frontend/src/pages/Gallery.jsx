import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../hooks';
import { apiRequest, assetUrl, formatDate } from '../services/api';
import { Empty, Loading, Notice } from '../components/ui';

const LIKED_KEY = 'keb-liked-gallery-photos';
const readLiked = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(LIKED_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
};

export default function Gallery() {
  const { data, setData, loading, error } = useApi('/gallery/albums');
  const albums = (data || []).filter((a) => a.photos.length);
  const [open, setOpen] = useState(null); // { photo, title }
  const [likedIds, setLikedIds] = useState(readLiked);
  const [likeError, setLikeError] = useState('');
  const [albumFilter, setAlbumFilter] = useState('all');
  const [pulseLike, setPulseLike] = useState({});
  const filterTrackRef = useRef(null);
  const filterBtnRefs = useRef(new Map());
  const [thumb, setThumb] = useState({ x: 0, y: 0, w: 0, h: 0, ready: false });
  const selectedAlbum = albums.some((album) => album.id === albumFilter) ? albumFilter : 'all';
  const visibleAlbums = selectedAlbum === 'all' ? albums : albums.filter((album) => album.id === selectedAlbum);
  const albumOptions = useMemo(
    () => [{ id: 'all', title: 'All albums' }, ...albums.map((album) => ({ id: album.id, title: album.title }))],
    [albums]
  );
  const albumKey = albumOptions.map((item) => `${item.id}:${item.title}`).join('|');

  const updateThumb = useCallback(() => {
    const track = filterTrackRef.current;
    const btn = filterBtnRefs.current.get(selectedAlbum);
    if (!track || !btn) {
      setThumb((cur) => (cur.ready ? { ...cur, ready: false } : cur));
      return;
    }
    setThumb({
      x: btn.offsetLeft,
      y: btn.offsetTop,
      w: btn.offsetWidth,
      h: btn.offsetHeight,
      ready: true,
    });
  }, [selectedAlbum]);

  useLayoutEffect(() => {
    updateThumb();
  }, [updateThumb, albumKey]);

  useEffect(() => {
    const track = filterTrackRef.current;
    if (!track || albums.length <= 1) return undefined;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateThumb) : null;
    if (ro) ro.observe(track);
    window.addEventListener('resize', updateThumb);
    const raf = requestAnimationFrame(updateThumb);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateThumb);
      ro?.disconnect();
    };
  }, [updateThumb, albums.length, albumKey]);

  const onFilterKeyDown = (e, idx) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + step + albumOptions.length) % albumOptions.length;
    const next = albumOptions[nextIdx];
    setAlbumFilter(next.id);
    filterBtnRefs.current.get(next.id)?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggleLike = async (e, photo) => {
    e.stopPropagation();
    setLikeError('');
    const wasLiked = likedIds.has(photo.id);
    const delta = wasLiked ? -1 : 1;
    const prevAlbums = data;
    const prevLiked = new Set(likedIds);

    const nextLiked = new Set(likedIds);
    if (wasLiked) nextLiked.delete(photo.id);
    else nextLiked.add(photo.id);
    setLikedIds(nextLiked);
    setPulseLike((cur) => ({ ...cur, [photo.id]: wasLiked ? 'unlike' : 'like' }));
    try { localStorage.setItem(LIKED_KEY, JSON.stringify([...nextLiked])); } catch { /* ignore */ }

    setData((cur) =>
      (cur || []).map((album) => ({
        ...album,
        photos: album.photos.map((p) =>
          p.id === photo.id ? { ...p, likesCount: Math.max(0, Number(p.likesCount || 0) + delta) } : p
        ),
      }))
    );

    try {
      const updated = await apiRequest(`/gallery/photos/${photo.id}/like`, {
        method: 'POST',
        body: JSON.stringify({ action: wasLiked ? 'unlike' : 'like' }),
      });
      setData((cur) =>
        (cur || []).map((album) => ({
          ...album,
          photos: album.photos.map((p) =>
            p.id === photo.id ? { ...p, likesCount: updated.likesCount } : p
          ),
        }))
      );
    } catch (err) {
      setLikedIds(prevLiked);
      try { localStorage.setItem(LIKED_KEY, JSON.stringify([...prevLiked])); } catch { /* ignore */ }
      setData(prevAlbums);
      setLikeError(err.message || 'Could not update like. Reverted.');
    }
  };

  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <h1 className="section-title">Gallery</h1>
          <p className="section-desc">Select a photo to see it in full.</p>
        </div>
        <Notice tone="error">{error || likeError}</Notice>
        {albums.length > 1 && (
          <div className="gallery-album-filter">
            <span className="input-label">Choose album</span>
            <div className="gallery-album-track" role="tablist" aria-label="Choose album" ref={filterTrackRef}>
              <span
                className={`gallery-album-thumb ${thumb.ready ? 'is-ready' : ''}`}
                aria-hidden="true"
                style={{
                  width: `${thumb.w}px`,
                  height: `${thumb.h}px`,
                  transform: `translate3d(${thumb.x}px, ${thumb.y}px, 0)`,
                }}
              />
              {albumOptions.map((item, idx) => {
                const active = selectedAlbum === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    ref={(el) => {
                      if (el) filterBtnRefs.current.set(item.id, el);
                      else filterBtnRefs.current.delete(item.id);
                    }}
                    className={`gallery-album-btn ${active ? 'is-active' : ''}`}
                    onClick={() => setAlbumFilter(item.id)}
                    onKeyDown={(e) => onFilterKeyDown(e, idx)}
                  >
                    {item.title}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {loading ? <Loading /> : !albums.length ? <Empty>No photos have been published yet.</Empty> : (
          <div className="gallery-albums-view" key={selectedAlbum}>
            {visibleAlbums.map((a) => (
              <div key={a.id} style={{ marginBottom: 32 }}>
                <h2 style={{ fontSize: 20, marginBottom: 14 }}>{a.title}</h2>
                <div className="gallery-grid">
                  {a.photos.map((p) => {
                    const liked = likedIds.has(p.id);
                    const likeAnim = pulseLike[p.id];
                    return (
                      <figure
                        className="gallery-tile" key={p.id} role="button" tabIndex={0}
                        onClick={() => setOpen({ photo: p, title: a.title })}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen({ photo: p, title: a.title }))}
                      >
                        <div className="gallery-tile-media">
                          <img src={assetUrl(p.imageUrl)} alt={p.caption || a.title} loading="lazy" decoding="async" width="400" height="300" />
                        </div>
                        <figcaption className="gallery-caption" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div>
                            <strong>{p.caption || a.title}</strong>
                            {p.takenOn && <small style={{ display: 'block' }}>{formatDate(p.takenOn)}</small>}
                          </div>
                          <button
                            type="button"
                            className={`btn-outline btn-sm gallery-like-btn ${liked ? 'is-liked' : ''} ${likeAnim ? `is-${likeAnim}` : ''}`}
                            aria-pressed={liked}
                            aria-label={`${liked ? 'Unlike' : 'Like'} ${p.caption || a.title}`}
                            onClick={(e) => toggleLike(e, p)}
                            onAnimationEnd={() => setPulseLike((cur) => {
                              if (!cur[p.id]) return cur;
                              const next = { ...cur };
                              delete next[p.id];
                              return next;
                            })}
                          >
                            <span className="gallery-like-heart" aria-hidden="true">{liked ? '♥' : '♡'}</span>
                            <span>{Number(p.likesCount || 0)}</span>
                          </button>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {open && (
        <figure className="lightbox" role="dialog" aria-modal="true" aria-label={open.photo.caption || open.title} onClick={() => setOpen(null)}>
          <img src={assetUrl(open.photo.imageUrl)} alt={open.photo.caption || open.title} decoding="async" />
          <figcaption>
            {open.photo.caption || open.title}
            <small>{open.title}{open.photo.takenOn ? `, ${formatDate(open.photo.takenOn)}` : ''}</small>
          </figcaption>
        </figure>
      )}
    </section>
  );
}
