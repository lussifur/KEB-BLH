// Applies database/schema.sql. The script is idempotent, so it is safe to run on every deploy.
// Uses the direct (unpooled) connection: schema changes must not go through a connection pooler.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from './config/env.js';
import { databaseStream } from './config/databaseStream.js';

const schemaFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../database/schema.sql');

const client = new pg.Client({ connectionString: env.databaseUrlUnpooled, stream: databaseStream, enableChannelBinding: true, connectionTimeoutMillis: 15_000 });
try {
  await client.connect();
  await client.query(await fs.readFile(schemaFile, 'utf8'));
  const { rows } = await client.query(
    "SELECT COUNT(*)::int AS tables FROM information_schema.tables WHERE table_schema = 'public'"
  );
  console.log(`[schema] Applied ${path.basename(schemaFile)}: ${rows[0].tables} tables in schema "public".`);
} catch (err) {
  console.error('[schema] Failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
