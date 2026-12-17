'use strict';
/*
  MedLife Pharmacy: local server and SQLite database.
  No packages to install. The zip includes its own copy of Node.js (folder 'runtime').
  Data is stored in data/medlife.db (accounts, medicines and stock, carts, sales).
*/
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { exec } = require('child_process');

const [NMAJ, NMIN] = process.versions.node.split('.').map(Number);
if (NMAJ < 22 || (NMAJ === 22 && NMIN < 13)) {
  console.log(`This app needs Node.js 22.13 or newer (you have ${process.versions.node}).\nUse the start.bat / start.sh files from the zip: they run the Node.js copy that is included in the runtime folder.`);
  process.exit(1);
}
const db = require('./db');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // local PC only. Set HOST=0.0.0.0 to share on your network.
const DATA = path.join(__dirname, 'data');
const DBFILE = path.join(DATA, 'medlife.db');
const PAGE = path.join(__dirname, 'public', 'index.html');
const CATS = ['Pain relief', 'Cold & flu', 'Vitamins', 'Digestive', 'Medical equipment', 'Prescription'];
const DEFAULT_PASSWORD = 'medlife12345';

/* ---------- helpers ---------- */
const ymd = d => d.toLocaleDateString('sv-SE');
const dayOff = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d); };
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const newAccount = (email, name, role, pw) => { const salt = crypto.randomBytes(16).toString('hex'); return { email, name, role, salt, hash: hashPw(pw, salt) }; };
const fail = (status, msg) => { throw { status, msg }; };
const norm = e => String(e || '').trim().toLowerCase();

/* ---------- SQLite database ---------- */
fs.mkdirSync(DATA, { recursive: true });
/* Database adapter: Turso online when .env credentials are present; otherwise local SQLite. */
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS meds (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, cat TEXT NOT NULL,
    price REAL NOT NULL CHECK (price >= 0), qty INTEGER NOT NULL CHECK (qty >= 0),
    min_qty INTEGER NOT NULL CHECK (min_qty >= 0), exp TEXT NOT NULL, rx INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS carts (
    email TEXT NOT NULL REFERENCES accounts(email) ON DELETE CASCADE,
    med_id INTEGER NOT NULL REFERENCES meds(id) ON DELETE CASCADE,
    qty INTEGER NOT NULL CHECK (qty > 0), PRIMARY KEY (email, med_id));
  CREATE TABLE IF NOT EXISTS sales (
    no INTEGER PRIMARY KEY, date TEXT NOT NULL, total REAL NOT NULL, by_user TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sale_lines (
    sale_no INTEGER NOT NULL REFERENCES sales(no) ON DELETE CASCADE,
    med_id INTEGER, name TEXT NOT NULL, price REAL NOT NULL, qty INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
  CREATE TABLE IF NOT EXISTS customer_profiles (
    email TEXT PRIMARY KEY REFERENCES accounts(email),
    group_name TEXT NOT NULL DEFAULT 'New',
    discount_percent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_email TEXT NOT NULL REFERENCES accounts(email),
    sale_no INTEGER UNIQUE REFERENCES sales(no),
    status TEXT NOT NULL DEFAULT 'Paid',
    payment_status TEXT NOT NULL DEFAULT 'Test payment completed',
    group_name TEXT NOT NULL DEFAULT 'New',
    discount_percent INTEGER NOT NULL DEFAULT 0,
    subtotal REAL NOT NULL,
    total REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_orders_customer
  ON orders(customer_email);

  CREATE INDEX IF NOT EXISTS idx_orders_created
  ON orders(created_at);
`);
if (db.copyLocal()) console.log('Copied the local database to the empty Turso database.');
console.log('Database: ' + (db.online ? 'online (Turso) ' + db.location : 'local SQLite ' + db.location));
const q = {
  medCols: 'id, name, cat, price, qty, min_qty AS "min", exp, rx',
};
const toMed = r => r && { ...r, rx: !!r.rx };
const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) { // all-or-nothing group of changes
  return db.transaction(fn);
}
const getMed = id => toMed(get(`SELECT ${q.medCols} FROM meds WHERE id = ?`, id));
const insAccount = a => run('INSERT INTO accounts (email, name, role, salt, hash) VALUES (?,?,?,?,?)', a.email, a.name, a.role, a.salt, a.hash);
const insMed = m => Number(run('INSERT INTO meds (name, cat, price, qty, min_qty, exp, rx) VALUES (?,?,?,?,?,?,?)', m.name, m.cat, m.price, m.qty, m.min, m.exp, m.rx ? 1 : 0).lastInsertRowid);

function seed() {
  const M = [['Paracetamol 500 mg', 0, 320, 140, 30, 400, 0], ['Ibuprofen 200 mg', 0, 540, 12, 30, 200, 0], ['Citramon tablets', 0, 280, 60, 20, 300, 0],
    ['Strepsils lozenges', 1, 1450, 45, 15, 500, 0], ['Nasal spray Otrivin', 1, 1890, 8, 10, 45, 0], ['Ascorbic acid 1000 mg', 2, 2300, 70, 20, 600, 0],
    ['Vitamin D3 2000 IU', 2, 3200, 6, 15, 700, 0], ['Omega-3 capsules', 2, 5400, 28, 10, 60, 0], ['Activated charcoal', 3, 250, 90, 25, 800, 0],
    ['Probiotic Linex', 3, 3900, 20, 10, 25, 0], ['Digital thermometer', 4, 4200, 18, 5, 900, 0], ['Blood pressure monitor', 4, 21500, 4, 5, 1500, 0],
    ['Amoxicillin 500 mg', 5, 1850, 35, 15, 350, 1], ['Omeprazole 20 mg', 5, 1200, 22, 15, 15, 1]];
  tx(() => {
    [['manager@kbtu.kz', 'Manager', 'Manager'], ['staff1@kbtu.kz', 'Aigerim', 'Pharmacist'], ['staff2@kbtu.kz', 'Daniyar', 'Pharmacist'],
     ['staff3@kbtu.kz', 'Madina', 'Pharmacist'], ['staff4@kbtu.kz', 'Timur', 'Pharmacist']]
      .forEach(([e, n, r]) => insAccount(newAccount(e, n, r, DEFAULT_PASSWORD)));
    M.forEach(a => insMed({ name: a[0], cat: CATS[a[1]], price: a[2], qty: a[3], min: a[4], exp: dayOff(a[5]), rx: !!a[6] }));
    for (let i = 29; i >= 1; i--) {
      const date = dayOff(-i), dow = new Date(date + 'T00:00:00').getDay();
      run('INSERT INTO sales (no, date, total, by_user) VALUES (?,?,?,?)', 1000 + (30 - i), date, 180000 + ((i * 7919) % 9) * 21000 + (dow % 6 === 0 ? -40000 : 0), 'history');
    }
  });
}
if (!get('SELECT 1 FROM accounts LIMIT 1')) { seed(); console.log('Created a new database: ' + DBFILE); }

/* ---------- sales history for the dashboard and the AI forecast ----------
   On the first start the file medlife_pharmacy_powerbi.csv (240 orders, 64 customers) is loaded into the
   same tables the app uses (accounts, sales, sale_lines, orders, customer_profiles). The dates are shifted
   so that the history ends yesterday, which keeps "last 30 days" and the forecast meaningful on any day.
   It runs once (flag in table meta). The old random daily totals (by_user = 'history') are removed,
   because they have no items and would not match the real history. */
db.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
const HISTORY_CSV = path.join(__dirname, 'medlife_pharmacy_powerbi.csv');
const STAFF_BY_NAME = { Aigerim: 'staff1@kbtu.kz', Daniyar: 'staff2@kbtu.kz', Madina: 'staff3@kbtu.kz', Timur: 'staff4@kbtu.kz' };
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const groupFor = completed => completed >= 5 ? ['VIP', 10] : completed >= 2 ? ['Regular', 5] : ['New', 0];
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); if (row.length > 1) rows.push(row); }
  const head = rows.shift().map(h => h.replace(/^﻿/, ''));
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
function importHistory() {
  if (get("SELECT 1 FROM meta WHERE k = 'history_v1'") || !fs.existsSync(HISTORY_CSV)) return;
  const rows = parseCsv(fs.readFileSync(HISTORY_CSV, 'utf8'));
  if (!rows.length) return;
  const shift = dayDiff(rows.reduce((m, r) => r.order_date > m ? r.order_date : m, ''), dayOff(-1));
  const medId = Object.fromEntries(all('SELECT id, name FROM meds').map(m => [m.name, m.id]));
  const bySale = new Map();
  for (const r of rows) { if (!bySale.has(r.sale_id)) bySale.set(r.sale_id, []); bySale.get(r.sale_id).push(r); }
  const pwdHash = newAccount('x', 'x', 'Customer', crypto.randomBytes(16).toString('hex')); // nobody knows this password
  tx(() => {
    run("DELETE FROM sales WHERE by_user = 'history'");
    const base = get('SELECT MAX(COALESCE(MAX(no), 0), 1040) AS n FROM sales').n;
    const done = {}; let nSales = 0;
    for (const [saleId, lines] of [...bySale].sort((a, b) => a[0] - b[0])) {
      const f = lines[0], online = f.sales_channel === 'Online';
      const email = 'customer' + f.customer_id + '@example.kz';
      if (online && !get('SELECT 1 FROM accounts WHERE email = ?', email)) {
        insAccount({ email, name: f.customer_name, role: 'Customer', salt: pwdHash.salt, hash: pwdHash.hash });
        run('INSERT INTO customer_profiles (email) VALUES (?)', email);
      }
      const items = lines.filter(l => medId[l.medicine_name]);
      if (!items.length) continue;
      const total = items.reduce((s, l) => s + Number(l.line_revenue), 0);
      const no = base + Number(saleId), date = addDays(f.order_date, shift);
      run('INSERT INTO sales (no, date, total, by_user) VALUES (?,?,?,?)', no, date, total, online ? email : (STAFF_BY_NAME[f.employee_name] || 'staff1@kbtu.kz'));
      items.forEach(l => run('INSERT INTO sale_lines (sale_no, med_id, name, price, qty) VALUES (?,?,?,?,?)', no, medId[l.medicine_name], l.medicine_name, Number(l.unit_price), Number(l.quantity)));
      if (online) {
        const at = addDays(f.order_datetime.slice(0, 10), shift) + ' ' + f.order_datetime.slice(11, 19);
        run(`INSERT INTO orders (customer_email, sale_no, status, payment_status, subtotal, total, created_at, updated_at)
             VALUES (?, ?, 'Completed', 'Test payment completed', ?, ?, ?, ?)`, email, no, total, total, at, at);
        done[email] = (done[email] || 0) + 1;
      }
      nSales++;
    }
    for (const [email, n] of Object.entries(done)) { const [g, d] = groupFor(n); run('UPDATE customer_profiles SET group_name = ?, discount_percent = ? WHERE email = ?', g, d, email); }
    run("INSERT INTO meta (k, v) VALUES ('history_v1', ?)", new Date().toISOString());
    console.log(`Loaded sales history: ${nSales} sales, ${Object.keys(done).length} online customers (dates shifted by ${shift} days).`);
  });
}
importHistory();

/* ---------- command line: node server.js setpw <email> <new password> ---------- */
if (process.argv[2] === 'setpw') {
  const a = get('SELECT * FROM accounts WHERE email = ?', norm(process.argv[3]));
  if (!a || !process.argv[4]) { console.log('Usage: node server.js setpw <email> <new password>'); process.exit(1); }
  const n = newAccount(a.email, a.name, a.role, process.argv[4]);
  run('UPDATE accounts SET salt = ?, hash = ? WHERE email = ?', n.salt, n.hash, a.email);
  console.log('Password updated for ' + a.email); process.exit(0);
}

/* ---------- sessions and login protection ---------- */
const sessions = new Map(), tries = new Map(), SESSION_MS = 8 * 3600e3;
function auth(req, need) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, ''), s = sessions.get(t);
  if (!s || s.exp < Date.now()) fail(401, 'Your session has expired. Log in again.');
  const u = get('SELECT * FROM accounts WHERE email = ?', s.email);
  if (!u) fail(401, 'Account not found.');
  if (need === 'staff' && !['Manager', 'Pharmacist'].includes(u.role)) fail(403, 'Staff access only.');
  if (need === 'Manager' && u.role !== 'Manager') fail(403, 'Only managers can do this.');
  return u;
}
const pub = u => ({ email: u.email, name: u.name, role: u.role });

/* ---------- validation ---------- */
function cleanMed(o) {
  const name = String(o.name || '').trim();
  if (!name || name.length > 100) fail(400, 'Enter a medicine name (up to 100 characters).');
  if (!CATS.includes(o.cat)) fail(400, 'Choose a category.');
  const price = Number(o.price), qty = Number(o.qty), min = Number(o.min);
  if (![price, qty, min].every(Number.isFinite) || price < 0 || qty < 0 || min < 0 || !Number.isInteger(qty) || !Number.isInteger(min))
    fail(400, 'Price, quantity and minimum stock must be whole, non-negative numbers.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.exp)) fail(400, 'Enter a valid expiry date.');
  return { name, cat: o.cat, price, qty, min, exp: o.exp, rx: !!o.rx };
}

/* ---------- AI: demand forecast ----------
   Method: simple exponential smoothing of weekly units sold per medicine (last 26 weeks, alpha 0.1).
   From the forecast we get days of stock left and a reorder suggestion. The model is checked against
   the data it has not seen (rolling backtest) and compared with a naive "same as the last 2 weeks" guess. */
const FC = { WEEKS: 26, ALPHA: 0.1, LEAD_DAYS: 7, HORIZON_DAYS: 14 };
function weeklyUnits() {
  const start = dayOff(-(FC.WEEKS * 7 - 1)), out = {};
  for (const r of all(`SELECT sl.med_id AS id, s.date AS date, SUM(sl.qty) AS n FROM sale_lines sl JOIN sales s ON s.no = sl.sale_no
                       WHERE sl.med_id IS NOT NULL AND s.date >= ? GROUP BY sl.med_id, s.date`, start)) {
    const w = Math.floor(dayDiff(start, r.date) / 7);
    if (w >= 0 && w < FC.WEEKS) (out[r.id] = out[r.id] || Array(FC.WEEKS).fill(0))[w] += r.n;
  }
  return out;
}
const sum = a => a.reduce((x, y) => x + y, 0);
function smooth(series) { // expected units per week
  let level = sum(series.slice(0, 3)) / 3;
  for (const x of series) level = FC.ALPHA * x + (1 - FC.ALPHA) * level;
  return level;
}
function backtest(history) { // train on the first k weeks, predict the next 2 weeks, compare with what happened
  let err = 0, errNaive = 0, actual = 0, errTotal = 0, cases = 0;
  for (const k of [14, 18, 22]) {
    let predAll = 0, realAll = 0;
    for (const s of Object.values(history)) {
      const real = sum(s.slice(k, k + 2)), pred = smooth(s.slice(0, k)) * 2;
      err += Math.abs(pred - real); errNaive += Math.abs(sum(s.slice(k - 2, k)) - real);
      actual += real; predAll += pred; realAll += real; cases++;
    }
    errTotal += Math.abs(predAll - realAll);
  }
  const r = x => actual ? Math.round(x / actual * 100) : null;
  return { itemError: r(err), naiveItemError: r(errNaive), totalError: r(errTotal), cases, weeks: 2 }; // errors in % (WAPE)
}
function forecast() {
  const hist = weeklyUnits(), items = [];
  for (const m of all(`SELECT ${q.medCols} FROM meds ORDER BY id`).map(toMed)) {
    const h = hist[m.id] || Array(FC.WEEKS).fill(0), perWeek = smooth(h), perDay = perWeek / 7;
    const cover = perDay > 0 ? m.qty / perDay : null;
    const action = m.qty <= m.min || (cover !== null && cover <= FC.LEAD_DAYS) ? 'Reorder now' : cover !== null && cover <= 14 ? 'Reorder soon' : 'OK';
    const order = Math.max(0, Math.ceil(perDay * (FC.LEAD_DAYS + FC.HORIZON_DAYS) + m.min - m.qty));
    items.push({ id: m.id, name: m.name, cat: m.cat, qty: m.qty, min: m.min, history: h, perWeek: +perWeek.toFixed(2),
      perDay: +perDay.toFixed(2), next14: +(perDay * FC.HORIZON_DAYS).toFixed(1), coverDays: cover === null ? null : Math.round(cover),
      action, order: action === 'OK' ? 0 : order });
  }
  const rank = { 'Reorder now': 0, 'Reorder soon': 1, OK: 2 };
  items.sort((a, b) => rank[a.action] - rank[b.action] || (a.coverDays ?? 1e9) - (b.coverDays ?? 1e9));
  return { items, accuracy: backtest(hist), model: { method: 'Exponential smoothing of weekly sales', alpha: FC.ALPHA, weeks: FC.WEEKS, leadDays: FC.LEAD_DAYS, horizonDays: FC.HORIZON_DAYS } };
}

/* ---------- BI: manager dashboard (all numbers come from the live database) ---------- */
function dashboard() {
  const revenue = (a, b) => get('SELECT COALESCE(SUM(total), 0) AS v FROM sales WHERE date BETWEEN ? AND ?', a, b).v;
  const rev30 = revenue(dayOff(-29), dayOff(0)), revPrev = revenue(dayOff(-59), dayOff(-30));
  const fc = forecast(), now = fc.items.filter(i => i.action === 'Reorder now').length, soon = fc.items.filter(i => i.action === 'Reorder soon').length;
  const risky = all(`SELECT ${q.medCols} FROM meds WHERE exp <= ? ORDER BY exp`, dayOff(90)).map(toMed);
  const open = all(`SELECT status, COUNT(*) AS n FROM orders WHERE status NOT IN ('Completed', 'Delivered') GROUP BY status`);
  const byDay = Object.fromEntries(all('SELECT date, SUM(total) AS total FROM sales WHERE date >= ? GROUP BY date', dayOff(-29)).map(r => [r.date, r.total]));
  const online30 = get(`SELECT COALESCE(SUM(total), 0) AS v FROM sales WHERE date >= ? AND by_user IN (SELECT email FROM accounts WHERE role = 'Customer')`, dayOff(-29)).v;
  return {
    revenue: { last30: rev30, prev30: revPrev, changePct: revPrev ? Math.round((rev30 - revPrev) / revPrev * 100) : null, onlineShare: rev30 ? Math.round(online30 / rev30 * 100) : 0 },
    reorder: { now, soon, names: fc.items.filter(i => i.action === 'Reorder now').slice(0, 4).map(i => i.name) },
    expiring: { count: risky.length, value: Math.round(sum(risky.map(m => m.price * m.qty))), expired: risky.filter(m => m.exp <= dayOff(0)).length, names: risky.slice(0, 3).map(m => m.name) },
    openOrders: { count: sum(open.map(o => o.n)), byStatus: open },
    daily: Array.from({ length: 30 }, (_, i) => { const d = dayOff(i - 29); return { date: d, total: byDay[d] || 0 }; }),
    top: all(`SELECT sl.name, SUM(sl.qty) AS units, SUM(sl.qty * sl.price) AS revenue FROM sale_lines sl JOIN sales s ON s.no = sl.sale_no
              WHERE s.date >= ? GROUP BY sl.name ORDER BY revenue DESC LIMIT 5`, dayOff(-29)),
    asOf: new Date().toISOString()
  };
}

/* ---------- API ---------- */
async function api(req, parts, b) {
  const m = req.method, r = parts[0];
    // CUSTOMER REGISTRATION
    if (r === 'register' && m === 'POST') {
      const email = norm(b.email);
      const name = String(b.name || '').trim();
      const password = String(b.password || '');

      if (!name || name.length > 80) {
        fail(400, 'Enter your name (maximum 80 characters).');
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fail(400, 'Enter a valid email address.');
      }

      if (password.length < 8 || password.length > 100) {
        fail(400, 'Password must contain at least 8 characters.');
      }

      if (get('SELECT 1 FROM accounts WHERE email = ?', email)) {
        fail(409, 'An account with this email already exists.');
      }

      const account = newAccount(email, name, 'Customer', password);

      tx(() => {
        insAccount(account);

        run(
          `INSERT INTO customer_profiles
           (email, group_name, discount_percent)
           VALUES (?, 'New', 0)`,
          email
        );
      });

      const token = crypto.randomBytes(24).toString('hex');

      sessions.set(token, {
        email,
        exp: Date.now() + SESSION_MS
      });

      return {
        token,
        user: pub(account)
      };
    }
  if (r === 'login' && m === 'POST') {
    const email = norm(b.email), t = tries.get(email) || { n: 0, until: 0 };
    if (t.until > Date.now()) fail(429, 'Too many attempts. Wait a minute and try again.');
    const a = get('SELECT * FROM accounts WHERE email = ?', email);
    let ok = false;
    if (a && typeof b.password === 'string') {
      const h = Buffer.from(hashPw(b.password, a.salt), 'hex'), s = Buffer.from(a.hash, 'hex');
      ok = h.length === s.length && crypto.timingSafeEqual(h, s);
    }
    if (!ok) { t.n++; if (t.n >= 5) { t.until = Date.now() + 60e3; t.n = 0; } tries.set(email, t); fail(401, 'Email or password is incorrect. Check both and try again.'); }
    tries.delete(email);
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { email, exp: Date.now() + SESSION_MS });
    return { token, user: pub(a) };
  }
  if (r === 'logout' && m === 'POST') { sessions.delete((req.headers.authorization || '').replace(/^Bearer /, '')); return { ok: true }; }
  if (r === 'me' && m === 'GET') return { user: pub(auth(req)) };

  if (r === 'dashboard' && m === 'GET') { auth(req, 'Manager'); return dashboard(); }
  if (r === 'forecast' && m === 'GET') { auth(req, 'staff'); return forecast(); }

  if (r === 'meds') {
    if (m === 'GET' && parts.length === 1) return all(`SELECT ${q.medCols} FROM meds ORDER BY id`).map(toMed);
    if (m === 'POST' && parts.length === 1) { auth(req, 'staff'); return getMed(insMed(cleanMed(b))); }
    const med = parts.length >= 2 ? getMed(+parts[1]) : null;
    if (parts.length >= 2 && !med) fail(404, 'Medicine not found.');
    if (m === 'PUT' && parts.length === 2) {
      auth(req, 'staff'); const o = cleanMed(b);
      run('UPDATE meds SET name=?, cat=?, price=?, qty=?, min_qty=?, exp=?, rx=? WHERE id=?', o.name, o.cat, o.price, o.qty, o.min, o.exp, o.rx ? 1 : 0, med.id);
      return getMed(med.id);
    }
    if (m === 'DELETE' && parts.length === 2) { auth(req, 'Manager'); run('DELETE FROM meds WHERE id = ?', med.id); return { ok: true }; }
    if (m === 'POST' && parts[2] === 'restock') {
      auth(req, 'staff'); const n = Number(b.amount);
      if (!Number.isInteger(n) || n < 1 || n > 10000) fail(400, 'Enter a delivery amount between 1 and 10000.');
      run('UPDATE meds SET qty = qty + ? WHERE id = ?', n, med.id); return getMed(med.id);
    }
  }

  if (r === 'sales') {
    if (m === 'GET' && parts[1] === 'daily') {
      const u = auth(req, 'staff');
      return u.role === 'Manager'
        ? all('SELECT date, SUM(total) AS total FROM sales GROUP BY date ORDER BY date')
        : all('SELECT date, SUM(total) AS total FROM sales WHERE date = ? GROUP BY date', dayOff(0));
    }
    if (m === 'POST' && parts.length === 1) {
      const u = auth(req, 'staff'), lines = Array.isArray(b.lines) ? b.lines : [];
      if (!lines.length || lines.length > 50) fail(400, 'Add at least one item to the sale.');
      const need = {};
      for (const l of lines) {
        const id = +l.id, n = +l.n;
        if (!Number.isInteger(id) || !Number.isInteger(n) || n < 1 || n > 1000) fail(400, 'Invalid sale line.');
        need[id] = (need[id] || 0) + n;
      }
      // One transaction: stock is checked and reduced, and the sale is recorded, or nothing changes.
      return tx(() => {
        let total = 0; const rl = [];
        for (const id of Object.keys(need)) {
          const med = getMed(+id);
          if (!med) fail(404, 'A medicine in this sale no longer exists.');
          if (med.exp <= dayOff(0)) fail(409, med.name + ' is expired and cannot be sold.');
          if (run('UPDATE meds SET qty = qty - ? WHERE id = ? AND qty >= ?', need[id], med.id, need[id]).changes === 0)
            fail(409, 'Only ' + med.qty + ' units of ' + med.name + ' left.');
          total += med.price * need[id]; rl.push({ id: med.id, name: med.name, price: med.price, n: need[id] });
        }
        const no = get('SELECT MAX(COALESCE(MAX(no), 0), 1040) + 1 AS n FROM sales').n, date = dayOff(0);
        run('INSERT INTO sales (no, date, total, by_user) VALUES (?,?,?,?)', no, date, total, u.email);
        rl.forEach(l => run('INSERT INTO sale_lines VALUES (?,?,?,?,?)', no, l.id, l.name, l.price, l.n));
        return { no, date, total, by: u.name, lines: rl };
      });
    }
  }

  if (r === 'cart') {
    const u = auth(req), read = () => Object.fromEntries(all('SELECT med_id, qty FROM carts WHERE email = ?', u.email).map(x => [x.med_id, x.qty]));
    if (m === 'GET') return { items: read() };
    if (m === 'PUT') {
      tx(() => {
        run('DELETE FROM carts WHERE email = ?', u.email);
        for (const [k, v] of Object.entries(b.items || {})) {
          const n = Math.floor(Number(v));
          if (n >= 1 && get('SELECT 1 FROM meds WHERE id = ?', +k)) run('INSERT INTO carts VALUES (?,?,?)', u.email, +k, Math.min(n, 99));
        }
      });
      return { items: read() };
    }
  }
    // CUSTOMER PROFILE AND AUTOMATIC CRM GROUPS
    if (r === 'customer' && m === 'GET') {
      const u = auth(req);

      if (u.role !== 'Customer') {
        fail(403, 'Customer access only.');
      }

      const completed = get(
        `SELECT COUNT(*) AS n
         FROM orders
         WHERE customer_email = ?
         AND status = 'Completed'`,
        u.email
      ).n;

      let groupName = 'New';
      let discount = 0;

      if (completed >= 5) {
        groupName = 'VIP';
        discount = 10;
      } else if (completed >= 2) {
        groupName = 'Regular';
        discount = 5;
      }

      run(
        `UPDATE customer_profiles
         SET group_name = ?, discount_percent = ?
         WHERE email = ?`,
        groupName, discount, u.email
      );

      return {
        email: u.email,
        name: u.name,
        group: groupName,
        discount,
        completedOrders: completed
      };
    }

    // CUSTOMER ORDER HISTORY
    if (r === 'orders' && parts[1] === 'my' && m === 'GET') {
      const u = auth(req);

      if (u.role !== 'Customer') {
        fail(403, 'Customer access only.');
      }

      const orders = all(
        `SELECT id, sale_no, status, payment_status,
                group_name, discount_percent,
                subtotal, total, created_at
         FROM orders
         WHERE customer_email = ?
         ORDER BY id DESC`,
        u.email
      );

      return orders.map(order => ({
        ...order,
        lines: all(
          `SELECT name, price, qty
           FROM sale_lines
           WHERE sale_no = ?`,
          order.sale_no
        )
      }));
    }

    // ONLINE CHECKOUT — TEST PAYMENT
    if (r === 'orders' && parts.length === 1 && m === 'POST') {
      const u = auth(req);

      if (u.role !== 'Customer') {
        fail(403, 'Only customers can place online orders.');
      }

      const cartItems = all(
        `SELECT c.med_id, c.qty
         FROM carts c
         WHERE c.email = ?`,
        u.email
      );

      if (!cartItems.length) {
        fail(400, 'Your shopping cart is empty.');
      }

      return tx(() => {
        const profile = get(
          `SELECT group_name, discount_percent
           FROM customer_profiles
           WHERE email = ?`,
          u.email
        );

        let groupName = profile?.group_name || 'New';
        let discount = profile?.discount_percent || 0;

        let subtotal = 0;
        const lines = [];

        for (const item of cartItems) {
          const med = getMed(item.med_id);

          if (!med) {
            fail(404, 'A product in your cart no longer exists.');
          }

          if (med.rx) {
            fail(400, med.name + ' requires a prescription and cannot be ordered online.');
          }

          if (med.exp <= dayOff(0)) {
            fail(409, med.name + ' is expired and cannot be sold.');
          }

          if (item.qty < 1 || item.qty > 99) {
            fail(400, 'Invalid product quantity.');
          }

          if (med.qty < item.qty) {
            fail(409, 'Only ' + med.qty + ' units of ' + med.name + ' are available.');
          }

          subtotal += med.price * item.qty;

          lines.push({
            id: med.id,
            name: med.name,
            price: med.price,
            qty: item.qty
          });
        }

        const total = Math.round(
          subtotal * (100 - discount)
        ) / 100;

        // Reduce stock inside the same transaction.
        for (const line of lines) {
          const result = run(
            `UPDATE meds
             SET qty = qty - ?
             WHERE id = ? AND qty >= ?`,
            line.qty, line.id, line.qty
          );

          if (result.changes !== 1) {
            fail(409, 'Stock changed. Please check your cart again.');
          }
        }

        const no = get(
          'SELECT MAX(COALESCE(MAX(no), 0), 1040) + 1 AS n FROM sales'
        ).n;

        const date = dayOff(0);

        // Save the online order as a sale too.
        // This keeps the existing Dashboard and sales reports connected.
        run(
          `INSERT INTO sales (no, date, total, by_user)
           VALUES (?, ?, ?, ?)`,
          no, date, total, u.email
        );

        for (const line of lines) {
          run(
            `INSERT INTO sale_lines
             (sale_no, med_id, name, price, qty)
             VALUES (?, ?, ?, ?, ?)`,
            no, line.id, line.name, line.price, line.qty
          );
        }

        const orderResult = run(
          `INSERT INTO orders
           (customer_email, sale_no, status, payment_status,
            group_name, discount_percent, subtotal, total)
           VALUES (?, ?, 'Order placed', 'Test payment completed',
                   ?, ?, ?, ?)`,
          u.email, no, groupName, discount, subtotal, total
        );

        const orderId = Number(orderResult.lastInsertRowid);

        // Empty the customer's cart after successful checkout.
        run('DELETE FROM carts WHERE email = ?', u.email);

        return {
          success: true,
          orderId,
          saleNo: no,
          status: 'Order placed',
          paymentStatus: 'Test payment completed',
          group: groupName,
          discount,
          subtotal,
          total,
          lines
        };
      });
    }

    // MANAGER: VIEW ALL CUSTOMERS
    if (r === 'crm' && parts[1] === 'customers' && m === 'GET') {
      auth(req, 'Manager');

      return all(
        `SELECT
           a.email,
           a.name,
           cp.group_name,
           cp.discount_percent,
           COUNT(o.id) AS total_orders,
           COALESCE(SUM(o.total), 0) AS total_spent
         FROM accounts a
         LEFT JOIN customer_profiles cp ON cp.email = a.email
         LEFT JOIN orders o ON o.customer_email = a.email
         WHERE a.role = 'Customer'
         GROUP BY a.email, a.name,
                  cp.group_name, cp.discount_percent
         ORDER BY total_spent DESC`
      );
    }

    // MANAGER: VIEW ALL ONLINE ORDERS
    if (r === 'crm' && parts[1] === 'orders' && m === 'GET') {
      auth(req, 'Manager');

      return all(
        `SELECT
           o.id,
           o.sale_no,
           o.customer_email,
           a.name AS customer_name,
           o.status,
           o.payment_status,
           o.group_name,
           o.discount_percent,
           o.subtotal,
           o.total,
           o.created_at
         FROM orders o
         JOIN accounts a ON a.email = o.customer_email
         ORDER BY o.id DESC`
      );
    }

    // MANAGER: UPDATE ORDER STATUS
    if (r === 'orders' && parts.length === 2 && m === 'PATCH') {
      auth(req, 'Manager');

      const id = Number(parts[1]);
      const status = String(b.status || '');

      const allowed = [
        'Order placed',
        'Packing',
        'Ready for pickup',
        'Out for delivery',
        'Delivered',
        'Completed'
      ];

      if (!Number.isInteger(id)) {
        fail(400, 'Invalid order number.');
      }

      if (!allowed.includes(status)) {
        fail(400, 'Invalid order status.');
      }

      const order = get(
        'SELECT * FROM orders WHERE id = ?',
        id
      );

      if (!order) {
        fail(404, 'Order not found.');
      }

      run(
        `UPDATE orders
         SET status = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        status, id
      );

      return {
        success: true,
        orderId: id,
        status
      };
    }
  fail(404, 'Not found.');
}

/* ---------- HTTP server ---------- */
function readBody(req) {
  return new Promise((res, rej) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 1e5) { rej({ status: 413, msg: 'Request too large.' }); req.destroy(); } });
    req.on('end', () => { try { res(s ? JSON.parse(s) : {}); } catch (e) { rej({ status: 400, msg: 'Invalid JSON.' }); } });
  });
}
const send = (res, status, data, type) => {
  res.writeHead(status, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type ? data : JSON.stringify(data));
};
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const b = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      return send(res, 200, await api(req, url.pathname.slice(5).split('/').filter(Boolean), b));
    }
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, fs.readFileSync(PAGE), 'text/html; charset=utf-8');
    send(res, 404, { error: 'Not found.' });
  } catch (e) {
    if (e && e.status) send(res, e.status, { error: e.msg });
    else { console.error(e); send(res, 500, { error: 'Server error.' }); }
  }
}).on('error', e => {
  console.log(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other program or start with a different port, for example: PORT=3001 node server.js` : e.message);
  process.exit(1);
}).listen(PORT, HOST, () => {
  const link = `http://localhost:${PORT}`;
  console.log(`MedLife Pharmacy is running at ${link}\nPress Ctrl+C to stop.`);
  if (!process.env.NO_OPEN) exec((process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open') + ' ' + link, () => {});
});
