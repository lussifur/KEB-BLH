// Loads the starting Bye-Laws text (src/data/byLaws2014.js) into `bylaw_pages`.
// It only fills an EMPTY table, so text already edited from Admin -> Bye-Laws is never overwritten.
//   npm run bylaws:load
import { pool, withTransaction } from './config/db.js';
import { BYE_LAWS_2014 } from './data/byLaws2014.js';

export async function loadBylawsIfEmpty(client) {
  const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM bylaw_pages');
  if (rows[0].n > 0) return 0;
  let pageNo = 0;
  for (const page of BYE_LAWS_2014) {
    pageNo += 1;
    await client.query('INSERT INTO bylaw_pages (page_no, title, body) VALUES ($1, $2, $3)', [pageNo, page.title, page.body]);
  }
  return pageNo;
}

// Run directly (not when imported by the seed script).
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/loadBylaws.js')) {
  try {
    const added = await withTransaction((client) => loadBylawsIfEmpty(client));
    console.log(added ? `[bylaws] Loaded ${added} pages.` : '[bylaws] The table already has pages; nothing was changed.');
  } catch (err) {
    console.error('[bylaws] Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
