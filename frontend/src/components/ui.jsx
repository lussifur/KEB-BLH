import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiBlobUrl } from '../services/api';

/** Flat grey placeholder bars while a page loads (no shimmer, no spinner). */
export function Loading({ text = 'Loading' }) {
  return (
    <div className="skeleton" role="status" aria-label={text}>
      <span /><span /><span /><span /><span />
    </div>
  );
}

export function Empty({ children }) {
  return <div className="state-box">{children}</div>;
}

export function Notice({ tone = 'info', children }) {
  if (!children) return null;
  return <div className={`notice notice-${tone}`}>{children}</div>;
}

export function Modal({ title, onClose, children, wide = false }) {
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label={title} style={wide ? { maxWidth: 760 } : undefined} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="back-pill-btn" onClick={onClose} style={{ padding: '4px 12px' }}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function Field({ label, hint, required, children, full = false }) {
  return (
    <label className={`field ${full ? 'field-full' : ''}`}>
      <span className="input-label">
        {label}
        {required && <span className="req"> *</span>}
      </span>
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

const TONES = {
  active: 'green', confirmed: 'green', approved: 'amber', completed: 'green', paid: 'blue', payment_due: 'amber', applicant: 'amber', clear: 'green', resolved: 'green', captured: 'green',
  pending: 'amber', submitted: 'amber', review: 'amber', open: 'amber', unknown: 'amber', in_progress: 'blue', created: 'amber',
  rejected: 'red', overdue: 'red', disabled: 'red', cancelled: 'gray', failed: 'red',
};

const LABELS = {
  pending: 'Pending', review: 'Office review', active: 'Active', rejected: 'Rejected', disabled: 'Disabled',
  submitted: 'Submitted', approved: 'Awaiting payment', completed: 'Member', paid: 'Payment received', payment_due: 'Payment due', applicant: 'Normal user', confirmed: 'Confirmed', cancelled: 'Cancelled',
  clear: 'Paid up', overdue: 'Owes money', unknown: 'Not checked', open: 'Open', in_progress: 'In progress',
  resolved: 'Resolved', captured: 'Paid', created: 'Awaiting payment',
};

export function Badge({ tone = 'gray', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  return <Badge tone={TONES[status] || 'gray'}>{LABELS[status] || status}</Badge>;
}

/** Protected image (needs the Bearer token) shown via an object URL. */
export function AuthImage({ path, alt, className, fallback = null, width = 110, height = 136 }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) return undefined;
    let url = '';
    let cancelled = false;
    apiBlobUrl(path)
      .then((u) => {
        url = u;
        if (cancelled) URL.revokeObjectURL(u);
        else setSrc(u);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  if (failed || !path) return fallback;
  if (!src) return <div className={`${className || ''} img-loading`} style={{ width, height }} aria-label="Loading image" />;
  return <img src={src} alt={alt} className={className} width={width} height={height} loading="lazy" decoding="async" />;
}

/** Route guard: logged-in users with one of `roles` only. */
export function RequireRole({ roles, children }) {
  const { user, authLoading } = useAuth();
  const location = useLocation();
  if (authLoading) return <Loading text="Loading your portal…" />;
  if (!user) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

/** Datetime-local <input> value (local time) for a Date. */
export function toLocalInput(date) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export const ROLE_LABEL = { member: 'Life Member', admin: 'Office Admin', master_admin: 'Master Admin' };
