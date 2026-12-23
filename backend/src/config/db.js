import pg from 'pg';
import { env } from './env.js';
import { databaseStream } from './databaseStream.js';

// BIGINT (int8) and COUNT(*) come back as strings by default. All our values
// (paise amounts, counts) are far below Number.MAX_SAFE_INTEGER, so parse them.
pg.types.setTypeParser(20, (v) => Number.parseInt(v, 10));
// DATE columns stay as plain 'YYYY-MM-DD' strings (no timezone shifting).
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  stream: databaseStream,
  enableChannelBinding: true,
  max: 15,
  // Reuse the remote TLS connection between visits instead of reconnecting after 30 seconds.
  idleTimeoutMillis: 5 * 60_000,
  // Generous enough for a Neon compute that has scaled to zero to wake up.
  connectionTimeoutMillis: 15_000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle client error:', err.message);
});

/** Run a parameterized query on the pool. */
export const query = (text, params) => pool.query(text, params);

/**
 * Run `fn(client)` inside BEGIN ... COMMIT. Rolls back and rethrows on any error.
 * The client is always released.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[db] Rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}
