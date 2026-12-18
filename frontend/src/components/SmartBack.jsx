import { useNavigate, Link } from 'react-router-dom';

export default function SmartBack({ fallbackTo = '/', fallbackLabel = 'Back', crumbs = [] }) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate(fallbackTo);
    }
  };

  return (
    <div className="smart-back-bar">
      <button type="button" className="back-pill-btn" onClick={handleBack}>
        {fallbackLabel}
      </button>

      {crumbs.length > 0 && (
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          {crumbs.map((c, idx) => (
            <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {c.to ? <Link to={c.to}>{c.label}</Link> : <strong>{c.label}</strong>}
              {idx < crumbs.length - 1 && <span aria-hidden="true">/</span>}
            </span>
          ))}
        </nav>
      )}
    </div>
  );
}