import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';

/**
 * Load JSON from the API. Pass a falsy path to skip. `reload()` refetches.
 * Returns { data, loading, error, reload }.
 */
export function useApi(path) {
  const [state, setState] = useState({ data: null, loading: Boolean(path), error: '' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: '' }));
    apiRequest(path)
      .then((data) => !cancelled && setState({ data, loading: false, error: '' }))
      .catch((err) => !cancelled && setState({ data: null, loading: false, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return { ...state, reload: () => setTick((t) => t + 1) };
}

/** Public site content + public settings (gateway flag, discount, office hours). Cached per page load. */
let sitePromise = null;
export function useSite() {
  const [site, setSite] = useState(null);
  useEffect(() => {
    if (!sitePromise) sitePromise = apiRequest('/site').catch(() => null);
    let cancelled = false;
    sitePromise.then((s) => !cancelled && setSite(s));
    return () => {
      cancelled = true;
    };
  }, []);
  return site;
}

/** Call after an admin edits site content so public pages refetch it. */
export const resetSiteCache = () => {
  sitePromise = null;
};
