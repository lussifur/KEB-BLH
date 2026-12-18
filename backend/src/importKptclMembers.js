// One-time import of only L.M. number, name, designation and valid DOB.
// Requires Python 3 and openpyxl. Existing register rows are left unchanged.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './config/db.js';

const run = promisify(execFile);
const workbook = process.argv[2];
if (!workbook) {
  console.error('Usage: node src/importKptclMembers.js /path/to/kptcl.xlsx');
  process.exit(1);
}

try {
  const helper = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/extract_kptcl_members.py');
  const { stdout } = await run('python3', [helper, workbook], { maxBuffer: 8 * 1024 * 1024 });
  const { records, invalid_date_rows: invalidDateRows, missing_date_count: missingDates,
    missing_designation_count: missingDesignations } = JSON.parse(stdout);
  const inserted = await withTransaction(async (client) => {
    const result = await client.query(
      `INSERT INTO member_register (member_no, full_name, designation, date_of_birth, record_source)
       SELECT member_no, full_name, designation, date_of_birth, 'legacy_import'
       FROM json_to_recordset($1::json) AS x(member_no text, full_name text, designation text, date_of_birth date)
       ON CONFLICT (member_no) DO NOTHING`,
      [JSON.stringify(records)]
    );
    return result.rowCount;
  });
  console.log(JSON.stringify({ sourceRows: records.length, inserted, alreadyPresent: records.length - inserted,
    validDates: records.length - missingDates - invalidDateRows.length, missingDates,
    invalidDateRows, missingDesignations }));
} catch (error) {
  console.error('Member import failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
