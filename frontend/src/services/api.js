// All data comes from the live Node.js + PostgreSQL backend.
// In development, use Vite's same-origin proxy. This keeps an inherited
// VITE_API_URL from pointing the browser at an unrelated local port.
const API_BASE = import.meta.env.DEV ? '/api/v1' : (import.meta.env.VITE_API_URL || 'http://localhost:5050/api/v1');
export const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '');

let accessToken = null;

export function setAccessToken(token) {
  accessToken = token;
}

/** Uploaded public images are stored as /uploads/public/...; prefix them with the API origin. */
export const assetUrl = (path) => {
  if (!path) return '';
  return /^https?:\/\//i.test(path) ? path : `${API_ORIGIN}${path}`;
};

/** Paise -> "₹1,499" (or "₹1,000.50" when there are paise). */
export const formatINR = (paise) => {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';

export const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '-';

// One in-flight refresh shared by every caller (React StrictMode fires two on page load).
let refreshing = null;
export async function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const json = await res.json();
      setAccessToken(json.data.accessToken);
      return json.data;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

function buildHeaders(options) {
  const headers = { ...(options.headers || {}) };
  // Let the browser set the multipart boundary for FormData uploads.
  if (!(options.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

async function authedFetch(path, options, retry) {
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers: buildHeaders(options), credentials: 'include' });
  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const refreshed = await refreshSession();
    if (refreshed?.accessToken) return authedFetch(path, options, false);
  }
  return res;
}

export async function apiRequest(path, options = {}, retry = true) {
  const res = await authedFetch(path, options, retry);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.error?.message || 'Request failed.');
    err.status = res.status;
    err.code = json?.error?.code;
    err.details = json?.error?.errors;
    throw err;
  }
  if ((options.method || 'GET').toUpperCase() !== 'GET'
    && (/^\/(admin\/(site|gallery|office-bearers|officials|bylaws|fees|settings|facilities|companies)|master\/(settings|facilities|rates))(\/|$)/.test(path)
      || /^\/gallery\/photos\/[^/]+\/like(\/|$)/.test(path))) {
    window.dispatchEvent(new CustomEvent('keb:public-data-changed', { detail: { path } }));
  }
  return json.data;
}

/** Fetch a protected image (needs the Bearer token, so <img src> cannot be used) as an object URL. */
export async function apiBlobUrl(path) {
  const res = await authedFetch(path, {}, true);
  if (!res.ok) throw new Error('Image not available.');
  return URL.createObjectURL(await res.blob());
}

/** Download an authenticated binary file (e.g. .xlsx export) and return export verification headers. */
export async function apiDownloadFile(path, fallbackFilename = 'export.xlsx') {
  const res = await authedFetch(path, {}, true);
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || 'Download failed.');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {
    filename,
    exportToken: res.headers.get('X-Export-Token') || '',
    checksum: res.headers.get('X-Export-Checksum') || '',
    count: Number(res.headers.get('X-Export-Count') || 0),
    scope: res.headers.get('X-Export-Scope') || '',
  };
}

/** Build FormData from a plain object, skipping empty values. Files are passed through as-is. */
export function toFormData(values) {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    fd.append(k, typeof v === 'boolean' ? String(v) : v);
  });
  return fd;
}
