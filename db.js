'use strict';
/*
  Database layer. With TURSO_DATABASE_URL and TURSO_AUTH_TOKEN set (file .env) the data
  is stored in the online Turso database (SQLite in the cloud, over HTTPS).
  Without them the local file data/medlife.db is used. No packages to install.
*/
const fs = require('fs'), path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const URL_ = (process.env.TURSO_DATABASE_URL || '').trim().replace(/^libsql:/, 'https:').replace(/\/+$/, '');
const TOKEN = (process.env.TURSO_AUTH_TOKEN || '').trim();
const online = !!URL_;
const DBFILE = path.join(__dirname, 'data', 'medlife.db');
const current = new AsyncLocalStorage(); // the transaction this request is inside, if any
let all, run, exec, tx;

if (online) {
  if (!TOKEN) { console.log('TURSO_AUTH_TOKEN is missing in the .env file.'); process.exit(1); }

  const enc = v => v === null || v === undefined ? { type: 'null' }
    : typeof v === 'string' ? { type: 'text', value: v }
    : Number.isInteger(v) ? { type: 'integer', value: String(v) }
    : { type: 'float', value: v };
  const dec = c => c.type === 'null' ? null : c.type === 'integer' || c.type === 'float' ? Number(c.value) : c.value;
  const step = (sql, args = []) => ({ type: 'execute', stmt: { sql, args: args.map(enc) } });
  const FK = step('PRAGMA foreign_keys = ON');

  // One HTTPS request. A "stream" keeps the same connection between requests (for transactions).
  async function send(stream, requests) {
    const res = await fetch((stream.base || URL_) + '/v2/pipeline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ baton: stream.baton || null, requests }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Online database answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    stream.baton = data.baton; if (data.base_url) stream.base = data.base_url;
    const bad = data.results.find(r => r.type === 'error');
    if (bad) throw new Error('Database error: ' + bad.error.message);
    return data.results;
  }

  async function one(sql, args) {
    const stream = current.getStore();
    const results = stream
      ? await send(stream, [step(sql, args)])
      : await send({}, [FK, step(sql, args), { type: 'close' }]);
    return results[stream ? 0 : 1].response.result;
  }
  all = async (sql, ...p) => {
    const r = await one(sql, p);
    return r.rows.map(row => Object.fromEntries(r.cols.map((c, i) => [c.name, dec(row[i])])));
  };
  run = async (sql, ...p) => {
    const r = await one(sql, p);
    return { changes: r.affected_row_count, lastInsertRowid: Number(r.last_insert_rowid || 0) };
  };
  exec = async sql => { for (const s of sql.split(';').map(x => x.trim()).filter(Boolean)) await run(s); };
  tx = async fn => {
    const stream = {};
    await send(stream, [FK, step('BEGIN IMMEDIATE')]);
    try {
      const r = await current.run(stream, fn);
      await send(stream, [step('COMMIT'), { type: 'close' }]);
      return r;
    } catch (e) {
      try { await send(stream, [step('ROLLBACK'), { type: 'close' }]); } catch (x) {}
      throw e;
    }
  };
} else {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(DBFILE), { recursive: true });
  const db = new DatabaseSync(DBFILE);
  db.exec('PRAGMA foreign_keys = ON');
  let queue = Promise.resolve(); // nothing else touches the file while a transaction is open
  const free = () => current.getStore() ? null : queue;
  all = async (sql, ...p) => { await free(); return db.prepare(sql).all(...p); };
  run = async (sql, ...p) => { await free(); return db.prepare(sql).run(...p); };
  exec = async sql => { await free(); db.exec(sql); };
  tx = fn => {
    const result = queue.then(() => current.run(true, async () => {
      db.exec('BEGIN IMMEDIATE');
      try { const r = await fn(); db.exec('COMMIT'); return r; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }));
    queue = result.catch(() => {});
    return result;
  };
}
const get = async (sql, ...p) => (await all(sql, ...p))[0];

// First start with an empty online database: upload what is already in data/medlife.db.
async function copyLocal() {
  if (!online || !fs.existsSync(DBFILE)) return false;
  const { DatabaseSync } = require('node:sqlite');
  const local = new DatabaseSync(DBFILE, { readOnly: true });
  if (!local.prepare("SELECT 1 FROM sqlite_master WHERE name = 'accounts'").get()) return false;
  if (!local.prepare('SELECT 1 FROM accounts LIMIT 1').get()) return false;
  await tx(async () => {
    for (const t of ['accounts', 'meds', 'carts', 'sales', 'sale_lines'])
      for (const row of local.prepare(`SELECT * FROM ${t}`).all()) {
        const cols = Object.keys(row);
        await run(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...Object.values(row));
      }
  });
  return true;
}

module.exports = { all, get, run, exec, tx, copyLocal, online, where: online ? URL_ : DBFILE };
