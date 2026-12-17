'use strict';
/*
 * MedLife database adapter.
 * Uses Turso over its HTTPS pipeline when TURSO_DATABASE_URL and
 * TURSO_AUTH_TOKEN are set in .env. Otherwise uses data/medlife.db.
 *
 * The synchronous interface keeps the existing application routes intact.
 * Online mode uses the system curl executable (available on current Windows,
 * macOS and Linux releases); no npm packages are required.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}
const URL = String(process.env.TURSO_DATABASE_URL || '').trim()
  .replace(/^libsql:/, 'https:').replace(/\/+$/, '');
const TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();
const ONLINE = !!URL;
const DBFILE = path.join(__dirname, 'data', 'medlife.db');

let local = null;
let activeStream = null;

if (ONLINE && !TOKEN) {
  throw new Error('TURSO_AUTH_TOKEN is missing in .env. Add your Turso authentication token.');
}
if (!ONLINE) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(DBFILE), { recursive: true });
  local = new DatabaseSync(DBFILE);
  local.exec('PRAGMA foreign_keys = ON');
}

const enc = v => v === null || v === undefined ? { type: 'null' }
  : typeof v === 'string' ? { type: 'text', value: v }
  : typeof v === 'bigint' || Number.isInteger(v) ? { type: 'integer', value: String(v) }
  : typeof v === 'number' ? { type: 'float', value: v }
  : { type: 'text', value: String(v) };
const dec = c => c.type === 'null' ? null
  : c.type === 'integer' || c.type === 'float' ? Number(c.value)
  : c.value;
const stmt = (sql, args = []) => ({
  type: 'execute',
  stmt: { sql, args: args.map(enc) }
});

function remote(requests, stream) {
  const payload = JSON.stringify({
    baton: stream ? stream.baton || null : null,
    requests
  });
  let raw;
  try {
    raw = execFileSync('curl', [
      '-sS', '--fail-with-body', '--max-time', '30',
      URL + '/v2/pipeline',
      '-H', 'Authorization: Bearer ' + TOKEN,
      '-H', 'Content-Type: application/json',
      '--data-binary', '@-'
    ], { input: payload, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  } catch (e) {
    const detail = e.stdout || e.stderr || e.message || 'curl request failed';
    throw new Error('Turso connection failed: ' + String(detail).slice(0, 700));
  }
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error('Turso returned an invalid response.'); }
  if (stream) {
    stream.baton = data.baton || stream.baton;
    if (data.base_url) stream.base = data.base_url;
  }
  const bad = (data.results || []).find(x => x.type === 'error');
  if (bad) throw new Error('Turso SQL error: ' + (bad.error?.message || 'unknown database error'));
  return data.results || [];
}
function query(sql, args, mode) {
  if (!ONLINE) {
    const s = local.prepare(sql);
    return mode === 'all' ? s.all(...args) : mode === 'get' ? s.get(...args) : s.run(...args);
  }
  const inTx = !!activeStream;
  const requests = inTx
    ? [stmt(sql, args)]
    : [stmt('PRAGMA foreign_keys = ON'), stmt(sql, args), { type: 'close' }];
  const results = remote(requests, activeStream);
  const result = results[inTx ? 0 : 1]?.response?.result;
  if (!result) return mode === 'all' ? [] : mode === 'get' ? undefined : { changes: 0, lastInsertRowid: 0 };
  if (mode === 'run') return {
    changes: Number(result.affected_row_count || 0),
    lastInsertRowid: Number(result.last_insert_rowid || 0)
  };
  const rows = (result.rows || []).map(row =>
    Object.fromEntries((result.cols || []).map((col, i) => [col.name, dec(row[i])]))
  );
  return mode === 'get' ? rows[0] : rows;
}

const db = {
  prepare(sql) {
    return {
      all: (...args) => query(sql, args, 'all'),
      get: (...args) => query(sql, args, 'get'),
      run: (...args) => query(sql, args, 'run')
    };
  },
  exec(sql) {
    if (!ONLINE) return local.exec(sql);
    // SQLite schema strings may contain several statements.
    for (const part of String(sql).split(';').map(s => s.trim()).filter(Boolean)) {
      query(part, [], 'run');
    }
  },
  copyLocal() {
    if (!ONLINE || !fs.existsSync(DBFILE)) return false;
    const { DatabaseSync } = require('node:sqlite');
    const source = new DatabaseSync(DBFILE, { readOnly: true });
    try {
      const exists = source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='accounts'").get();
      if (!exists || !source.prepare('SELECT 1 FROM accounts LIMIT 1').get()) return false;
      // Never overwrite or duplicate the already-populated shared Turso database.
      if (query('SELECT 1 FROM accounts LIMIT 1', [], 'get')) return false;
      const tables = ['accounts', 'meds', 'carts', 'sales', 'sale_lines',
        'customer_profiles', 'orders', 'meta'];
      this.transaction(() => {
        for (const table of tables) {
          const found = source.prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
          ).get(table);
          if (!found) continue;
          for (const row of source.prepare(`SELECT * FROM "${table}"`).all()) {
            const columns = Object.keys(row);
            const marks = columns.map(() => '?').join(',');
            query(`INSERT INTO "${table}" (${columns.map(c => `"${c}"`).join(',')}) VALUES (${marks})`,
              columns.map(c => row[c]), 'run');
          }
        }
      });
      return true;
    } finally { source.close(); }
  },
  transaction(fn) {
    if (!ONLINE) {
      local.exec('BEGIN IMMEDIATE');
      try { const value = fn(); local.exec('COMMIT'); return value; }
      catch (e) { try { local.exec('ROLLBACK'); } catch {} throw e; }
    }
    if (activeStream) return fn();
    const stream = {};
    remote([stmt('PRAGMA foreign_keys = ON'), stmt('BEGIN IMMEDIATE')], stream);
    activeStream = stream;
    try {
      const value = fn();
      remote([stmt('COMMIT'), { type: 'close' }], stream);
      return value;
    } catch (e) {
      try { remote([stmt('ROLLBACK'), { type: 'close' }], stream); } catch {}
      throw e;
    } finally { activeStream = null; }
  },
  get online() { return ONLINE; },
  get location() { return ONLINE ? URL : DBFILE; }
};
module.exports = db;
