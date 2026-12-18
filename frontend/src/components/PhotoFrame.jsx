import { useState } from 'react';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Shows a photo at its own shape (within limits) so any upload, portrait, landscape or square, is never cut off.
 *
 * props: src, alt, minRatio / maxRatio (width ÷ height limits), className, children (overlays)
 */
export default function PhotoFrame({ src, alt = '', minRatio = 0.75, maxRatio = 1.6, className = '', children, onError, ...rest }) {
  const [ratio, setRatio] = useState(null);
  const onLoad = (e) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setRatio(clamp(w / h, minRatio, maxRatio));
  };
  return (
    <div className={`photo-frame ${className}`} style={{ aspectRatio: ratio ? String(ratio) : String((minRatio + maxRatio) / 2) }} {...rest}>
      <img className="pf-main" src={src} alt={alt} onLoad={onLoad} onError={onError} />
      {children}
    </div>
  );
}
