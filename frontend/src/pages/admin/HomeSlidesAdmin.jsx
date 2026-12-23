import { useState } from 'react';
import { apiRequest, assetUrl, toFormData } from '../../services/api';
import { resetSiteCache, useApi } from '../../hooks';
import { Field, Loading, Notice } from '../../components/ui';
import PhotoInput, { CROP_PRESETS } from '../../components/PhotoInput';

const SLIDES = [
  { number: 1, imageKey: 'hero_image_url', titleKey: 'hero_slide_1_title', detailKey: 'hero_slide_1_detail', fallback: '/photography/building.jpg', title: 'Silver Jubilee Building', detail: 'A home for members in the heart of Bengaluru' },
  { number: 2, imageKey: 'hero_image_2_url', titleKey: 'hero_slide_2_title', detailKey: 'hero_slide_2_detail', fallback: '/photography/facilities.jpg', title: 'Spaces to come together', detail: 'Guest rooms, meeting spaces and halls' },
  { number: 3, imageKey: 'hero_image_3_url', titleKey: 'hero_slide_3_title', detailKey: 'hero_slide_3_detail', fallback: '/photography/gathering.jpg', title: 'A community in action', detail: 'Celebrating the people behind Karnataka power' },
  { number: 4, imageKey: 'hero_image_4_url', titleKey: 'hero_slide_4_title', detailKey: 'hero_slide_4_detail', fallback: '', title: 'Association moments', detail: 'Members and events of the association' },
];

function SlideCard({ slide, content, reload }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const current = content[slide.imageKey];
  const preview = current ? assetUrl(current) : slide.fallback;

  const update = async (task, message) => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await task();
      resetSiteCache();
      reload();
      setInfo(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const upload = () => update(async () => {
    await apiRequest('/admin/site/image', { method: 'POST', body: toFormData({ key: slide.imageKey, image: file }) });
    setFile(null);
  }, 'Photo saved.');

  const remove = () => update(() => apiRequest(`/admin/site/image/${slide.imageKey}`, { method: 'DELETE' }), 'Photo removed.');

  const saveText = (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    update(() => apiRequest('/admin/site', {
      method: 'PATCH',
      body: JSON.stringify({
        [slide.titleKey]: String(values.get('title') || ''),
        [slide.detailKey]: String(values.get('detail') || ''),
      }),
    }), 'Caption saved.');
  };

  return (
    <article className="white-panel form-stack home-slide-admin-card">
      <h3>Slide {slide.number}</h3>
      <Notice tone="error">{error}</Notice>
      <Notice tone="success">{info}</Notice>
      {preview ? <img className="home-slide-admin-preview" src={preview} alt={`Current slide ${slide.number}`} width="400" height="300" decoding="async" />
        : <div className="home-slide-admin-empty">Add a fourth photo to the home slideshow.</div>}
      {!current && slide.fallback && <small className="field-hint">Showing the built-in photo until you upload a replacement.</small>}
      <PhotoInput file={file} onChange={setFile} label={current ? 'Replace photo' : 'Choose photo'} crop={CROP_PRESETS.hero} allowDrop />
      <div className="btn-row">
        <button type="button" className="btn-primary-solid" style={{ width: 'auto' }} disabled={!file || busy} onClick={upload}>{busy ? 'Saving…' : 'Upload photo'}</button>
        {current && <button type="button" className="btn-danger" disabled={busy} onClick={remove}>Remove photo</button>}
      </div>
      <form className="form-stack" onSubmit={saveText} key={`${content[slide.titleKey] || ''}:${content[slide.detailKey] || ''}`}>
        <Field label="Title"><input className="text-input" name="title" defaultValue={content[slide.titleKey] || ''} placeholder={slide.title} maxLength={100} /></Field>
        <Field label="Description"><input className="text-input" name="detail" defaultValue={content[slide.detailKey] || ''} placeholder={slide.detail} maxLength={160} /></Field>
        <button className="btn-outline" disabled={busy}>Save caption</button>
      </form>
    </article>
  );
}

export default function HomeSlidesAdmin() {
  const site = useApi('/admin/site');
  if (site.loading && !site.data) return <Loading />;
  return (
    <section>
      <div className="page-head"><div><h2>Home slideshow</h2><p>Replace the three current photos and add a fourth. Photos appear in this order on the home page.</p></div></div>
      <Notice tone="error">{site.error}</Notice>
      <div className="home-slide-admin-grid">
        {SLIDES.map((slide) => <SlideCard key={slide.imageKey} slide={slide} content={site.data || {}} reload={site.reload} />)}
      </div>
    </section>
  );
}
