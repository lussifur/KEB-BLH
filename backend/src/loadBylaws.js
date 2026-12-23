// Loads the starting Bye-Laws text (src/data/byLaws2014.js) into `bylaw_pages`.
// It only fills an EMPTY table, so text already edited from Admin -> Bye-Laws is never overwritten.
//   npm run bylaws:load
import { pool, withTransaction } from './config/db.js';
import { BYE_LAWS_2014 } from './data/byLaws2014.js';

export async function loadBylawsIfEmpty(client) {
  const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM bylaw_pages');
  if (rows[0].n > 0) return 0;
  const records = BYE_LAWS_2014.map((page, idx) => ({
    page_no: idx + 1,
    title: page.title,
    body: page.body,
  }));
  const { rowCount } = await client.query(
    `INSERT INTO bylaw_pages (page_no, title, body)
     SELECT page_no, title, body
       FROM json_to_recordset($1::json) AS x(page_no integer, title text, body text)`,
    [JSON.stringify(records)]
  );
  return rowCount;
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
