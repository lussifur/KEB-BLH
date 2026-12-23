// Cache public data and serve the last successful value while refreshing it.
// This keeps public pages responsive when the remote database needs to wake up.
const entries = new Map();
const MAX_AGE_MS = 5 * 60_000;
const RETRY_AFTER_ERROR_MS = 30_000;

export function cachedPublic(key, load) {
  const existing = entries.get(key);
  if (existing?.expiresAt > Date.now()) return Promise.resolve(existing.value);
  if (existing?.promise) return existing.hasValue ? Promise.resolve(existing.value) : existing.promise;

  const entry = existing?.hasValue
    ? { value: existing.value, hasValue: true, expiresAt: existing.expiresAt }
    : { hasValue: false };
  entry.promise = Promise.resolve().then(load).then(
    (value) => {
      if (entries.get(key) === entry) entries.set(key, { value, hasValue: true, expiresAt: Date.now() + MAX_AGE_MS });
      return value;
    },
    (error) => {
      if (entries.get(key) === entry) {
        if (entry.hasValue) entries.set(key, { value: entry.value, hasValue: true, expiresAt: Date.now() + RETRY_AFTER_ERROR_MS });
        else entries.delete(key);
      }
      if (!entry.hasValue) throw error;
      console.error(`[public-cache] Refresh failed for ${key}:`, error.message);
      return entry.value;
    }
  );
  entries.set(key, entry);
  return entry.hasValue ? Promise.resolve(entry.value) : entry.promise;
}

export function clearPublicCache(key = null) {
  if (key) {
    entries.delete(key);
    return;
  }
  entries.clear();
}
