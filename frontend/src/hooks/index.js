import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';

const PUBLIC_PATHS = new Set([
  '/gallery/albums', '/office-bearers', '/officials', '/facilities', '/bylaws', '/membership-fees',
  '/site', '/admin/companies', '/admin/settings', '/admin/facilities', '/admin/bylaws', '/admin/fees',
  '/admin/site', '/admin/gallery', '/admin/office-bearers', '/admin/officials',
]);
const PUBLIC_CACHE_MS = 15_000;
const PUBLIC_STALE_MS = 5 * 60_000;
const PUBLIC_PERSIST_MS = 24 * 60 * 60_000;
const STORAGE_PREFIX = 'keb-public-v1:';
const publicResponses = new Map();
const pendingRequests = new Map();
const PERSISTENT_PATHS = new Set(['/site', '/gallery/albums', '/office-bearers', '/officials', '/facilities', '/bylaws', '/membership-fees']);
const storageFor = (path) => PERSISTENT_PATHS.has(path) ? localStorage : sessionStorage;

export function invalidatePublicCaches() {
  publicResponses.clear();
  pendingRequests.clear();
  for (const path of PUBLIC_PATHS) {
    try { storageFor(path).removeItem(STORAGE_PREFIX + path); } catch { /* storage may be unavailable */ }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('keb:public-data-changed', invalidatePublicCaches);
}

function getPublicEntry(path) {
  if (!PUBLIC_PATHS.has(path)) return null;
  const entry = publicResponses.get(path);
  if (entry && (!entry.staleUntil || entry.staleUntil > Date.now())) return entry;
  try {
    const saved = JSON.parse(storageFor(path).getItem(STORAGE_PREFIX + path) || 'null');
    const maxStale = PERSISTENT_PATHS.has(path) ? PUBLIC_PERSIST_MS : PUBLIC_STALE_MS;
    if (saved && saved.savedAt + maxStale > Date.now()) {
      const restored = { value: saved.value, expiresAt: saved.savedAt + PUBLIC_CACHE_MS, staleUntil: saved.savedAt + maxStale };
      publicResponses.set(path, restored);
      return restored;
    }
  } catch { /* storage may be unavailable */ }
  return null;
}

function setPublicEntry(path, value) {
  if (!PUBLIC_PATHS.has(path)) return;
  const savedAt = Date.now();
  const maxStale = PERSISTENT_PATHS.has(path) ? PUBLIC_PERSIST_MS : PUBLIC_STALE_MS;
  publicResponses.set(path, { value, expiresAt: savedAt + PUBLIC_CACHE_MS, staleUntil: savedAt + maxStale });
  try { storageFor(path).setItem(STORAGE_PREFIX + path, JSON.stringify({ value, savedAt })); } catch { /* storage may be unavailable */ }
}

function cachedValue(path) {
  return getPublicEntry(path)?.value ?? null;
}

function load(path) {
  if (!PUBLIC_PATHS.has(path)) {
    const pending = pendingRequests.get(path);
    if (pending) return pending;
    const request = apiRequest(path).finally(() => {
      if (pendingRequests.get(path) === request) pendingRequests.delete(path);
    });
    pendingRequests.set(path, request);
    return request;
  }
  const existing = getPublicEntry(path);
  if (existing?.expiresAt > Date.now()) return Promise.resolve(existing.value);
  if (existing?.promise) return existing.promise;
  const entry = existing ? { value: existing.value, expiresAt: existing.expiresAt, staleUntil: existing.staleUntil } : {};
  entry.promise = apiRequest(path).then(
    (value) => {
      if (publicResponses.get(path) === entry) {
        setPublicEntry(path, value);
      }
      return value;
    },
    (error) => {
      if (publicResponses.get(path) === entry) {
        if (existing?.value !== undefined) publicResponses.set(path, existing);
        else publicResponses.delete(path);
      }
      throw error;
    }
  );
  publicResponses.set(path, entry);
  return entry.promise;
}

/**
 * Load JSON from the API. Pass a falsy path to skip. `reload()` refetches.
 * `setData(updater)` allows optimistic UI updates and clean rollbacks while syncing cache.
 */
export function useApi(path) {
  const [state, setState] = useState(() => ({ data: cachedValue(path), loading: Boolean(path && !cachedValue(path)), error: '' }));
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    const cached = cachedValue(path);
    setState({ data: cached, loading: !cached, error: '' });
    load(path)
      .then((data) => !cancelled && setState({ data, loading: false, error: '' }))
      .catch((err) => !cancelled && setState({ data: cachedValue(path), loading: false, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  const setData = useCallback((updater) => {
    setState((prev) => {
      const nextData = typeof updater === 'function' ? updater(prev.data) : updater;
      if (path) setPublicEntry(path, nextData);
      return { ...prev, data: nextData };
    });
  }, [path]);

  const reload = useCallback(() => {
    if (path) {
      pendingRequests.delete(path);
      publicResponses.delete(path);
      try { storageFor(path).removeItem(STORAGE_PREFIX + path); } catch { /* storage may be unavailable */ }
    }
    setTick((t) => t + 1);
  }, [path]);

  return { ...state, setData, reload };
}

/** Public site content + public settings (gateway flag, discount, office hours). */
export function useSite() {
  const [site, setSite] = useState(() => cachedValue('/site'));
  useEffect(() => {
    let cancelled = false;
    const loadSite = () => {
      const cached = cachedValue('/site');
      if (cached && !cancelled) setSite(cached);
      load('/site').then((value) => !cancelled && setSite(value))
        .catch(() => { if (!cancelled) setSite(cachedValue('/site')); });
    };
    const onChange = (event) => {
      if (/^\/(admin\/(site|settings)|master\/settings)(\/|$)/.test(event.detail?.path || '')) {
        publicResponses.delete('/site');
        try { storageFor('/site').removeItem(`${STORAGE_PREFIX}/site`); } catch { /* storage may be unavailable */ }
        loadSite();
      }
    };
    loadSite();
    window.addEventListener('keb:public-data-changed', onChange);
    return () => {
      cancelled = true;
      window.removeEventListener('keb:public-data-changed', onChange);
    };
  }, []);
  return site;
}

export function resetSiteCache() {
  invalidatePublicCaches();
  window.dispatchEvent(new CustomEvent('keb:public-data-changed', { detail: { path: '/admin/site' } }));
}
