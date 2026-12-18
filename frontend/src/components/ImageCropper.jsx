import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const MAX_ZOOM = 4;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Largest frame with the given width/height ratio that fits the available space. */
function frameFor(aspect) {
  const maxW = Math.min(480, window.innerWidth - 56);
  const maxH = Math.min(440, Math.round(window.innerHeight * 0.5));
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  return { w: Math.round(w), h: Math.round(h) };
}

/**
 * Crop dialog: the photo sits behind a fixed frame; drag to move it, zoom with the slider,
 * mouse wheel or a two-finger pinch, and rotate in quarter turns. "Use photo" returns a JPEG File
 * of exactly what is inside the frame.
 *
 * props:
 *   file      - the image File picked by the user
 *   aspects   - [{ label, value }] where value is width/height, or 'original'
 *   maxWidth  - longest output width in pixels (the photo is never enlarged)
 *   title     - dialog title
 *   onCancel(), onDone(File)
 */
export default function ImageCropper({ file, aspects, maxWidth = 1600, title = 'Adjust photo', onCancel, onDone }) {
  const [img, setImg] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [aspectIdx, setAspectIdx] = useState(0);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 }); // image centre relative to frame centre, in screen px
  const [viewport, setViewport] = useState(0); // bumps on window resize
  const [saving, setSaving] = useState(false);
  const frameRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  // Load the picked file.
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    let cancelled = false;
    image.onload = () => !cancelled && setImg(image);
    image.onerror = () => !cancelled && setLoadError('This file could not be opened as an image.');
    image.src = url;
    // The loaded <img> keeps using this URL, so it is released only when the dialog closes
    // (or this effect is re-run); a load that finishes after that is ignored.
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    const onResize = () => setViewport((v) => v + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close with Escape.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const sideways = rotation % 180 !== 0;
  const natW = img ? (sideways ? img.naturalHeight : img.naturalWidth) : 1;
  const natH = img ? (sideways ? img.naturalWidth : img.naturalHeight) : 1;

  const aspectValue = aspects[aspectIdx].value === 'original' ? natW / natH : aspects[aspectIdx].value;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `viewport` forces a recompute after a resize
  const frame = useMemo(() => frameFor(aspectValue), [aspectValue, viewport]);

  // Scale at zoom 1 makes the photo just cover the frame.
  const baseScale = Math.max(frame.w / natW, frame.h / natH);
  const scale = baseScale * zoom;

  const limit = useCallback(
    (o, z = zoom) => {
      const s = baseScale * z;
      const mx = Math.max(0, (natW * s - frame.w) / 2);
      const my = Math.max(0, (natH * s - frame.h) / 2);
      return { x: clamp(o.x, -mx, mx), y: clamp(o.y, -my, my) };
    },
    [baseScale, zoom, natW, natH, frame.w, frame.h]
  );
  const shown = limit(offset); // always render a valid position, even right after a frame change

  const applyZoom = useCallback(
    (next) => {
      const z = clamp(next, 1, MAX_ZOOM);
      setZoom(z);
      setOffset((o) => limit(o, z));
    },
    [limit]
  );

  // Mouse wheel zoom (needs a non-passive listener to stop the page scrolling).
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      applyZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyZoom, zoom, img]);

  const pinchDistance = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current =
      pointers.current.size === 2
        ? { type: 'pinch', distance: pinchDistance(), zoom }
        : { type: 'drag', x: e.clientX, y: e.clientY, offset: shown };
  };

  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g.type === 'pinch' && pointers.current.size === 2) {
      applyZoom(g.zoom * (pinchDistance() / g.distance));
    } else if (g.type === 'drag') {
      setOffset(limit({ x: g.offset.x + e.clientX - g.x, y: g.offset.y + e.clientY - g.y }));
    }
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    const rest = [...pointers.current.values()][0];
    gesture.current = rest ? { type: 'drag', x: rest.x, y: rest.y, offset: shown } : null;
  };

  const onKeyDown = (e) => {
    const step = e.shiftKey ? 20 : 5;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      setOffset(limit({ x: shown.x + moves[e.key][0], y: shown.y + moves[e.key][1] }));
    } else if (e.key === '+' || e.key === '=') applyZoom(zoom * 1.1);
    else if (e.key === '-') applyZoom(zoom / 1.1);
  };

  const rotate = (delta) => {
    setRotation((r) => (r + delta + 360) % 360);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const reset = () => {
    setRotation(0);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const chooseAspect = (i) => {
    setAspectIdx(i);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const finish = () => {
    setSaving(true);
    // Source pixels inside the frame decide the output size; never enlarge beyond the original.
    const outW = Math.max(1, Math.round(Math.min(maxWidth, frame.w / scale)));
    const outH = Math.max(1, Math.round(outW / (frame.w / frame.h)));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingQuality = 'high';
    const k = outW / frame.w; // output pixels per screen pixel
    ctx.translate(outW / 2, outH / 2);
    ctx.scale(k, k);
    ctx.translate(shown.x, shown.y);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    canvas.toBlob(
      (blob) => {
        setSaving(false);
        if (!blob) return setLoadError('The photo could not be prepared. Please try another file.');
        const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
        onDone(new File([blob], `${base}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.9
    );
  };

  return (
    <div className="crop-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="crop-dialog">
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="back-pill-btn" onClick={onCancel} aria-label="Cancel" style={{ padding: '4px 10px' }}>
            Cancel
          </button>
        </div>

        {loadError && <div className="notice notice-error">{loadError}</div>}

        {aspects.length > 1 && (
          <div className="crop-aspects" role="group" aria-label="Frame shape">
            {aspects.map((a, i) => (
              <button key={a.label} type="button" className={`crop-chip ${i === aspectIdx ? 'active' : ''}`} onClick={() => chooseAspect(i)}>
                {a.label}
              </button>
            ))}
          </div>
        )}

        <div className="crop-stage">
          <div
            ref={frameRef}
            className="crop-frame"
            style={{ width: frame.w, height: frame.h }}
            tabIndex={0}
            aria-label="Photo frame. Drag or use the arrow keys to move the photo, plus and minus to zoom."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          >
            {img ? (
              <img
                src={img.src}
                alt=""
                draggable={false}
                style={{
                  width: img.naturalWidth * scale,
                  height: img.naturalHeight * scale,
                  transform: `translate(-50%, -50%) translate(${shown.x}px, ${shown.y}px) rotate(${rotation}deg)`,
                }}
              />
            ) : (
              !loadError && <span className="crop-loading">Loading photo…</span>
            )}
            <div className="crop-grid" aria-hidden="true" />
          </div>
        </div>

        <div className="crop-controls">
          <button type="button" className="crop-icon-btn" onClick={() => applyZoom(zoom / 1.15)} aria-label="Zoom out">Smaller</button>
          <input
            type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom} aria-label="Zoom"
            onChange={(e) => applyZoom(Number(e.target.value))}
          />
          <button type="button" className="crop-icon-btn" onClick={() => applyZoom(zoom * 1.15)} aria-label="Zoom in">Larger</button>
          <button type="button" className="crop-icon-btn" onClick={() => rotate(-90)} aria-label="Rotate left">Turn left</button>
          <button type="button" className="crop-icon-btn" onClick={() => rotate(90)} aria-label="Rotate right">Turn right</button>
        </div>
        <p className="crop-hint">Drag the photo to position it inside the frame. Use the slider, mouse wheel or a pinch to zoom.</p>

        <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn-outline" onClick={reset}>Reset</button>
          <button type="button" className="btn-outline" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-primary-solid" onClick={finish} disabled={!img || saving}>
            {saving ? 'Preparing…' : 'Use photo'}
          </button>
        </div>
      </div>
    </div>
  );
}
