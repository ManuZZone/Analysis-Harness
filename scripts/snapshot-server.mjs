import http from 'node:http';
import {createHash, timingSafeEqual} from 'node:crypto';
import pg from 'pg';
import {InputError, validateSnapshot} from './snapshot-format.mjs';

const key = process.env.SOURCE_UPLOAD_KEY;
if (!key || key.length < 32) throw Error('Configure a source upload key with local/setup.py first.');
const digest = data => createHash('sha256').update(data).digest();
const auth = digest('Bearer ' + key);
const pool = new pg.Pool({max: 2}); // PG* variables identify only the raw loader.
const limit = 16 * 1024 * 1024;
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function install(snapshot, sha) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtext('workspace-snapshot-import'))");
    const occupied = await db.query("SELECT EXISTS (SELECT FROM _raw_meta.snapshot) OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) AS occupied");
    if (occupied.rows[0].occupied) throw new HttpError(409, 'Snapshot already installed or source database not empty.');
    for (const t of snapshot.tables) {
      // Identifiers and type names have passed validateSnapshot. Values are always bound parameters.
      const fields = t.columns.map(c => `"${c.name}" ${c.type}${c.name === t.primaryKey ? ' PRIMARY KEY' : ''}`);
      const table = `public."${t.name}"`;
      await db.query(`CREATE TABLE ${table} (${fields.join(', ')})`);
      await db.query(`GRANT SELECT ON ${table} TO reader`);
      for (let offset = 0; offset < t.rows.length; offset += 100) {
        const rows = t.rows.slice(offset, offset + 100);
        const placeholders = rows.map((row, i) => '(' + row.map((_, j) => '$' + (i * row.length + j + 1)).join(',') + ')');
        await db.query(`INSERT INTO ${table} VALUES ${placeholders.join(',')}`, rows.flat());
      }
    }
    await db.query('INSERT INTO _raw_meta.snapshot(source_file,sha256,snapshot_at) VALUES($1,$2,$3)', [snapshot.name, sha, snapshot.snapshotAt]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    if (/^(22|23|42P07|42701|42939)/.test(error.code || '')) throw new InputError('Invalid table, column, key or cell value. Nothing was imported.');
    throw error;
  } finally { db.release(); }
}
const server = http.createServer(async (req, res) => {
  function reply(status, body) {
    res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify(body));
  }
  try {
    if (req.url !== '/v1/snapshots' || req.method !== 'POST') throw new HttpError(404, 'Not found.');
    if (!timingSafeEqual(digest(req.headers.authorization || ''), auth)) throw new HttpError(401, 'Upload token required.');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new HttpError(415, 'Expected application/json.');
    if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'Snapshot exceeds 16 MiB.');
    const parts = []; let size = 0;
    for await (const part of req.iterator({destroyOnReturn:false})) {
      size += part.length;
      if (size > limit) { res.setHeader('Connection','close'); throw new HttpError(413, 'Snapshot exceeds 16 MiB.'); }
      parts.push(part);
    }
    const bytes = Buffer.concat(parts), sha256 = digest(bytes).toString('hex');
    let input;
    try { input = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)); }
    catch { throw new InputError('Expected valid UTF-8 JSON.'); }
    const snapshot = validateSnapshot(input);
    await install(snapshot, sha256);
    reply(201, {name:snapshot.name, snapshotAt:snapshot.snapshotAt, tables:snapshot.tables.length, sha256});
  } catch (e) {
    const status = e instanceof InputError ? 400 : e.status || 503;
    reply(status, {error:status === 503 ? 'Source database unavailable.' : e.message});
  }
});
server.listen(3481, '0.0.0.0');
