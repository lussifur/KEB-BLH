import { pool } from '../config/db.js';
import { cachedPublic, clearPublicCache } from './publicCache.js';

/** Defaults used when a setting row does not exist yet. The gateway starts OFF (online payments on hold). */
export const SETTING_DEFAULTS = {
  payment_gateway_enabled: false,
  member_discount_percent: 20, // TEMPORARY placeholder until the office supplies the approved discount
  dining_standalone_allowed: false, // office has not confirmed the dining hall can be booked alone
  rates_confirmed: false, // false = rates shown as temporary
  upi_payee_vpa: '',
  upi_payee_name: '',
};

async function loadSettingsFromDb(client) {
  const { rows } = await client.query('SELECT key, value FROM app_settings');
  const out = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in out) out[r.key] = r.value;
  return out;
}

export async function getSettings(client = pool) {
  if (client !== pool) return loadSettingsFromDb(client);
  return cachedPublic('settings', () => loadSettingsFromDb(pool));
}

export async function setSetting(client, key, value, userId) {
  await setSettings(client, [[key, value]], userId);
}

/** Batch upsert multiple settings in a single query and invalidate the settings/public caches. */
export async function setSettings(client, entries, userId) {
  if (!entries.length) return;
  const keys = entries.map(([k]) => k);
  const values = entries.map(([, v]) => JSON.stringify(v));
  await client.query(
    `INSERT INTO app_settings (key, value, updated_by, updated_at)
     SELECT k, v::jsonb, $3, now()
       FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [keys, values, userId]
  );
  clearPublicCache('settings');
  clearPublicCache('site');
  clearPublicCache('facilities');
}

export const toPublicSettings = (s) => ({
  paymentGatewayEnabled: s.payment_gateway_enabled,
  memberDiscountPercent: s.member_discount_percent,
  diningStandaloneAllowed: s.dining_standalone_allowed,
  ratesConfirmed: s.rates_confirmed,
  upiQrAvailable: Boolean(s.upi_payee_vpa && s.upi_payee_name),
});

/** Append an entry to the audit trail. `actor` is req.user (or null for system actions). */
export async function audit(client, actor, action, targetType = '', targetId = '', details = {}) {
  await client.query(
    `INSERT INTO audit_log (actor_id, actor_name, actor_role, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [actor?.id ?? null, actor?.full_name ?? '', actor?.role ?? '', action, targetType, String(targetId), JSON.stringify(details)]
  );
}
