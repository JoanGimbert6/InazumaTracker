import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';

const scrypt = promisify(_scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const file = process.env.DB_PATH || path.join(import.meta.dirname, '..', 'data', 'inazumatracker.db');
export const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, name_key TEXT, pass TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 999), cond TEXT NOT NULL DEFAULT '', paid INTEGER, note TEXT NOT NULL DEFAULT '',
  updated TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(user_id, card));
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000), kind TEXT NOT NULL CHECK(kind IN ('venta','oferta')),
  source TEXT NOT NULL, url TEXT, seen TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS correos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, correo TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS retratos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, ver TEXT NOT NULL, tipo TEXT NOT NULL, datos BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS reports_card ON reports(card);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS items_user_updated ON items(user_id, updated);
`);

export const nameKey = (s) => String(s ?? '').normalize('NFC').toLowerCase();
const userCols = db.prepare('PRAGMA table_info(users)').all();
if (!userCols.some((c) => c.name === 'name_key')) db.exec('ALTER TABLE users ADD COLUMN name_key TEXT');
const missingKeys = db.prepare('SELECT id, name FROM users WHERE name_key IS NULL').all();
if (missingKeys.length) {
  const upd = db.prepare('UPDATE users SET name_key = ? WHERE id = ?');
  db.exec('BEGIN');
  try { for (const r of missingKeys) upd.run(nameKey(r.name), r.id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_name_key ON users(name_key)'); } catch { db.exec('CREATE INDEX IF NOT EXISTS users_name_key_nonuniq ON users(name_key)'); }

const q = (sql) => db.prepare(sql);
const st = {
  userByName: q('SELECT u.*, r.ver foto FROM users u LEFT JOIN retratos r ON r.user_id = u.id WHERE u.name_key = ?'),
  userByMail: q('SELECT u.* FROM correos c JOIN users u ON u.id = c.user_id WHERE c.correo = ?'),
  ponCorreo: q('INSERT INTO correos(user_id, correo) VALUES(?, ?) ON CONFLICT(user_id) DO UPDATE SET correo = excluded.correo'),
  quitaCorreo: q('DELETE FROM correos WHERE user_id = ?'),
  retrato: q('SELECT ver, tipo, datos FROM retratos WHERE user_id = ?'),
  ponRetrato: q('INSERT INTO retratos(user_id, ver, tipo, datos) VALUES(?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET ver = excluded.ver, tipo = excluded.tipo, datos = excluded.datos'),
  quitaRetrato: q('DELETE FROM retratos WHERE user_id = ?'),
  userPassById: q('SELECT pass FROM users WHERE id = ?'),
  addUser: q('INSERT INTO users(name, name_key, pass) VALUES(?, ?, ?) RETURNING id, name, public'),
  addSession: q('INSERT INTO sessions(token, user_id, expires) VALUES(?, ?, ?)'),
  session: q('SELECT u.id, u.name, u.public, u.created, c.correo, r.ver foto FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN correos c ON c.user_id = u.id LEFT JOIN retratos r ON r.user_id = u.id WHERE s.token = ? AND s.expires > ?'),
  dropSession: q('DELETE FROM sessions WHERE token = ?'),
  dropAllSessions: q('DELETE FROM sessions WHERE user_id = ?'),
  purge: q('DELETE FROM sessions WHERE expires <= ?'),
  items: q('SELECT card, qty, cond, paid, note FROM items WHERE user_id = ? ORDER BY updated DESC'),
  item: q('SELECT card, qty, cond, paid, note FROM items WHERE user_id = ? AND card = ?'),
  put: q(`INSERT INTO items(user_id, card, qty, cond, paid, note) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, card) DO UPDATE SET qty = excluded.qty, cond = excluded.cond, paid = excluded.paid, note = excluded.note, updated = datetime('now')`),
  del: q('DELETE FROM items WHERE user_id = ? AND card = ?'),
  setPublic: q('UPDATE users SET public = ? WHERE id = ?'),
  delUser: q('DELETE FROM users WHERE id = ?'),
  reports: q('SELECT r.id, r.cents, r.kind, r.source, r.url, r.seen, u.name FROM reports r JOIN users u ON u.id = r.user_id WHERE r.card = ? ORDER BY r.seen DESC, r.id DESC LIMIT 30'),
  addReport: q('INSERT INTO reports(user_id, card, cents, kind, source, url, seen) VALUES(?, ?, ?, ?, ?, ?, ?)'),
  reportsToday: q("SELECT count(*) n FROM reports WHERE user_id = ? AND created > datetime('now', '-1 day')"),
  huellaAvisos: q('SELECT count(*) n, max(id) m FROM reports'),
  delReport: q('DELETE FROM reports WHERE id = ? AND user_id = ?'),
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
const DAYS = 60;

export async function hashPass(p) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await scrypt(p, salt, 32, SCRYPT)).toString('base64')}`;
}
const DUMMY = await hashPass(randomBytes(12).toString('hex'));
/** Un correo tal como se guarda y se compara, o '' si no lo parece. */
export const limpiaCorreo = (s) => { const t = String(s ?? '').normalize('NFC').trim().toLowerCase(); return t.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(t) ? t : ''; };
/** Con el nombre o con el correo: un nombre de usuario no puede llevar arroba. */
export async function checkLogin(name, pass) {
  const u = String(name).includes('@') ? st.userByMail.get(limpiaCorreo(name)) : st.userByName.get(nameKey(name));
  const [salt, key] = (u?.pass ?? DUMMY).split('.').map((x) => Buffer.from(x, 'base64'));
  const ok = timingSafeEqual(await scrypt(pass, salt, 32, SCRYPT), key);
  return u && ok ? u : null;
}
export async function checkPassword(userId, pass) {
  const u = st.userPassById.get(userId);
  const [salt, key] = (u?.pass ?? DUMMY).split('.').map((x) => Buffer.from(x, 'base64'));
  const ok = timingSafeEqual(await scrypt(pass, salt, 32, SCRYPT), key);
  return Boolean(u && ok);
}
export async function createUser(name, pass) {
  const clean = name.normalize('NFC');
  const key = nameKey(clean);
  if (st.userByName.get(key)) return null;
  const h = await hashPass(pass);
  try { return st.addUser.get(clean, key, h); } catch (e) { if (/UNIQUE/.test(e.message)) return null; throw e; }
}
export function openSession(userId) {
  const token = randomBytes(32).toString('base64url');
  st.purge.run(Date.now());
  st.addSession.run(sha(token), userId, Date.now() + DAYS * 864e5);
  return { token, maxAge: DAYS * 86400 };
}
export const sessionUser = (token) => (token ? st.session.get(sha(token), Date.now()) ?? null : null);
export const closeSession = (token) => token && st.dropSession.run(sha(token));
export const closeAllSessions = (uid) => st.dropAllSessions.run(uid);
export const correoLibre = (correo, uid = 0) => { const u = st.userByMail.get(correo); return !u || u.id === uid; };
/** Pone el correo de una cuenta, o lo quita si va vacío. Devuelve false si ya es de otra. */
export function ponCorreo(uid, correo) { if (!correo) { st.quitaCorreo.run(uid); return true; } try { st.ponCorreo.run(uid, correo); return true; } catch (e) { if (/UNIQUE/.test(e.message)) return false; throw e; } }
export const retrato = (uid) => st.retrato.get(uid) ?? null;
export const ponRetrato = (uid, tipo, datos) => (datos ? st.ponRetrato.run(uid, createHash('sha1').update(datos).digest('hex').slice(0, 10), tipo, datos) : st.quitaRetrato.run(uid));
export const userByName = (n) => st.userByName.get(nameKey(n));
export const itemsOf = (uid) => st.items.all(uid);
export const itemOf = (uid, card) => st.item.get(uid, card) ?? null;
export const putItem = (uid, card, i) => (i.qty > 0 ? st.put.run(uid, card, i.qty, i.cond, i.paid, i.note) : st.del.run(uid, card));
export function mergeItems(uid, list) {
  const have = new Map(itemsOf(uid).map((i) => [i.card, i]));
  let merged = 0;
  db.exec('BEGIN');
  try {
    for (const i of list) {
      const cur = have.get(i.card);
      const next = cur
        ? { card: i.card, qty: Math.max(cur.qty, i.qty), cond: cur.cond || i.cond, paid: cur.paid != null ? cur.paid : i.paid, note: cur.note || i.note }
        : i;
      putItem(uid, i.card, next);
      have.set(i.card, next);
      merged++;
    }
    db.exec('COMMIT');
    return merged;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Añade una copia de cada carta que falte o, con `tener` a false, quita las indicadas. Devuelve cuántas han cambiado. */
export function marca(uid, cartas, tener) {
  const have = new Set(itemsOf(uid).map((i) => i.card)); let n = 0;
  db.exec('BEGIN');
  try {
    for (const id of new Set(cartas)) if (have.has(id) !== tener) { putItem(uid, id, { qty: tener ? 1 : 0, cond: '', paid: null, note: '' }); n++; }
    db.exec('COMMIT');
    return n;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const setPublic = (uid, on) => st.setPublic.run(on ? 1 : 0, uid);
export const deleteUser = (uid) => st.delUser.run(uid);
export const reportsOf = (card) => st.reports.all(card);
/** Cambia si se apunta o se borra un precio. */
export const huellaAvisos = () => { const { n, m } = st.huellaAvisos.get(); return n ? `${n}:${m}` : ''; };
export const reportsToday = (uid) => st.reportsToday.get(uid).n;
export const addReport = (uid, r) => st.addReport.run(uid, r.card, r.cents, r.kind, r.source, r.url, r.seen);
export const deleteReport = (id, uid) => st.delReport.run(id, uid).changes > 0;
let closed = false;
export function closeDb() {
  if (closed) return;
  closed = true;
  db.close();
}
