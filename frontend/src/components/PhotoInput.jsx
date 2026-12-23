import { useEffect, useRef, useState } from 'react';
import ImageCropper from './ImageCropper';

/** Ready-made frame settings for the places photos are used. */
export const CROP_PRESETS = {
  passport: { title: 'Adjust passport photo', aspects: [{ label: 'Passport (35 × 45)', value: 35 / 45 }], maxWidth: 700 },
  person: { title: 'Adjust photo', aspects: [{ label: 'Square', value: 1 }], maxWidth: 800 },
  gallery: {
    title: 'Adjust gallery photo',
    aspects: [
      { label: 'Landscape 4:3', value: 4 / 3 },
      { label: 'Wide 16:9', value: 16 / 9 },
      { label: 'Square 1:1', value: 1 },
      { label: 'Portrait 4:5', value: 4 / 5 },
      { label: 'Original', value: 'original' },
    ],
    maxWidth: 1600,
  },
  hero: {
    title: 'Adjust home page photo',
    aspects: [
      { label: 'Original (no cropping)', value: 'original' },
      { label: 'Portrait 4:5', value: 4 / 5 },
      { label: 'Landscape 4:3', value: 4 / 3 },
      { label: 'Wide 16:9', value: 16 / 9 },
    ],
    maxWidth: 1800,
  },
  page: { title: 'Adjust page image', aspects: [{ label: 'Original (no cropping)', value: 'original' }, { label: 'Portrait 3:4', value: 3 / 4 }], maxWidth: 1600 },
};

/**
 * Photo picker. After choosing a file the crop dialog opens so the photo can be moved, zoomed and
 * rotated inside the frame. `onChange(file|null)` receives the adjusted JPEG.
 */
export default function PhotoInput({ file, onChange, label = 'Choose photo', existingUrl = '', crop = CROP_PRESETS.gallery, allowDrop = false }) {
  const [original, setOriginal] = useState(null); // untouched file, kept so the crop can be redone
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = (chosen) => {
    if (!chosen) return;
    if (!/^image\/(jpeg|png|webp)$/.test(chosen.type)) {
      setError('Please choose a JPG, PNG or WebP image.');
      return;
    }
    setError('');
    setOriginal(chosen);
    setEditing(true);
  };

  const pick = (e) => {
    choose(e.target.files?.[0]);
    e.target.value = ''; // lets the same file be chosen again
  };

  const hasDraggedFiles = (e) => allowDrop && Array.from(e.dataTransfer?.types || []).includes('Files');
  const dragEnter = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const dragOver = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const dragLeave = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const drop = (e) => {
    if (!allowDrop) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (e.dataTransfer.files.length !== 1) {
      setError('Drop one photo at a time.');
      return;
    }
    choose(e.dataTransfer.files[0]);
  };

  const done = (cropped) => {
    setEditing(false);
    onChange(cropped);
  };

  const remove = () => {
    setOriginal(null);
    onChange(null);
  };

  const shown = preview || existingUrl;
  const single = crop.aspects.length === 1 && crop.aspects[0].value !== 'original';
  const previewStyle = single
    ? { aspectRatio: String(crop.aspects[0].value), height: 'auto', width: crop.aspects[0].value >= 1 ? 120 : 84 }
    : { width: 140, height: 104 };

  return (
    <div className={`photo-pick${allowDrop ? ' photo-pick-drop' : ''}${dragging ? ' is-dragging' : ''}`}
      onDragEnter={dragEnter} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
      {shown ? <img src={shown} alt="Preview" style={previewStyle} width="140" height="104" decoding="async" /> : <div className="photo-ph" style={previewStyle}>No photo</div>}
      <div>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} onChange={pick} hidden />
        <div className="btn-row">
          <button type="button" className="btn-outline btn-sm" onClick={() => inputRef.current?.click()}>
            {file ? 'Change photo' : label}
          </button>
          {file && original && (
            <button type="button" className="btn-outline btn-sm" onClick={() => setEditing(true)}>
              Adjust
            </button>
          )}
          {file && (
            <button type="button" className="btn-outline btn-sm" onClick={remove} >
              Remove
            </button>
          )}
        </div>
        <small className="field-hint" style={{ display: 'block', marginTop: 6 }}>
          {allowDrop ? 'Drag and drop one photo here, or choose a file. ' : ''}
          JPG, PNG or WebP. You can move, zoom and rotate the photo inside the frame before it is used.
        </small>
        {error && <small className="field-hint" style={{ display: 'block', color: '#B91C1C' }}>{error}</small>}
      </div>
      {editing && original && (
        <ImageCropper file={original} aspects={crop.aspects} maxWidth={crop.maxWidth} title={crop.title} onCancel={() => setEditing(false)} onDone={done} />
      )}
    </div>
  );
}
