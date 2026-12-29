import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { local, turso } from './motor.js';

const scrypt = promisify(_scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const file = process.env.DB_PATH || path.join(import.meta.dirname, '..', 'data', 'inazumatracker.db');
const DE_USUARIO = ['sessions', 'items', 'reports', 'correos', 'retratos', 'retos'];
const ESQUEMA = [`CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, name_key TEXT, pass TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')))`,
`CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL)`,
`CREATE TABLE IF NOT EXISTS items(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 999), cond TEXT NOT NULL DEFAULT '', paid INTEGER, note TEXT NOT NULL DEFAULT '',
  updated TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(user_id, card))`,
`CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000), kind TEXT NOT NULL CHECK(kind IN ('venta','oferta')),
  source TEXT NOT NULL, url TEXT, seen TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')))`,
`CREATE TABLE IF NOT EXISTS correos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, correo TEXT NOT NULL UNIQUE)`,
`CREATE TABLE IF NOT EXISTS retratos(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, ver TEXT NOT NULL, tipo TEXT NOT NULL, datos BLOB NOT NULL)`,
`CREATE TABLE IF NOT EXISTS limites(k TEXT PRIMARY KEY, n INTEGER NOT NULL, hasta INTEGER NOT NULL)`,
`CREATE TABLE IF NOT EXISTS retos(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, dia TEXT NOT NULL,
  dichos TEXT NOT NULL DEFAULT '[]', acierto INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, dia))`,
'CREATE INDEX IF NOT EXISTS reports_card ON reports(card)',
'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
'CREATE INDEX IF NOT EXISTS items_user_updated ON items(user_id, updated)',
'CREATE INDEX IF NOT EXISTS retos_dia ON retos(dia)'];
export const nameKey = (s) => String(s ?? '').normalize('NFC').toLowerCase();

/** El archivo local. Con la base en la nube solo queda en memoria, para el buzón, que allí está apagado. */
export const db = new DatabaseSync(file);
db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; ${ESQUEMA.join(';')};`);
const userCols = db.prepare('PRAGMA table_info(users)').all();
if (!userCols.some((c) => c.name === 'name_key')) db.exec('ALTER TABLE users ADD COLUMN name_key TEXT');
const missingKeys = db.prepare('SELECT id, name FROM users WHERE name_key IS NULL').all();
if (missingKeys.length) {
  const upd = db.prepare('UPDATE users SET name_key = ? WHERE id = ?');
  db.exec('BEGIN');
  try { for (const r of missingKeys) upd.run(nameKey(r.name), r.id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_name_key ON users(name_key)'); } catch { db.exec('CREATE INDEX IF NOT EXISTS users_name_key_nonuniq ON users(name_key)'); }

const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: token } = process.env;
export const enNube = Boolean(url);
const m = url ? turso({ url, token, esquema: [...ESQUEMA, 'CREATE UNIQUE INDEX IF NOT EXISTS users_name_key ON users(name_key)'] }) : local(db);
const todas = async (sql, ...v) => (await m.pide(sql, ...v)).filas;
const una = async (sql, ...v) => (await m.pide(sql, ...v)).filas[0] ?? null;
const hace = async (sql, ...v) => (await m.pide(sql, ...v)).cambios;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const DAYS = 60;
const repetida = (e) => /UNIQUE/.test(e.message);

export async function hashPass(p) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await scrypt(p, salt, 32, SCRYPT)).toString('base64')}`;
}
const DUMMY = await hashPass(randomBytes(12).toString('hex'));
async function coincide(guardada, pass) {
  const [salt, key] = (guardada ?? DUMMY).split('.').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await scrypt(pass, salt, 32, SCRYPT), key) && Boolean(guardada);
}
/** Un correo tal como se guarda y se compara, o '' si no lo parece. */
export const limpiaCorreo = (s) => { const t = String(s ?? '').normalize('NFC').trim().toLowerCase(); return t.length <= 200 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(t) ? t : ''; };
const porCorreo = (correo) => una('SELECT u.* FROM correos c JOIN users u ON u.id = c.user_id WHERE c.correo = ?', correo);
export const userByName = (n) => una('SELECT u.*, r.ver foto FROM users u LEFT JOIN retratos r ON r.user_id = u.id WHERE u.name_key = ?', nameKey(n));
/** Con el nombre o con el correo: un nombre de usuario no puede llevar arroba. */
export async function checkLogin(name, pass) {
  const u = String(name).includes('@') ? await porCorreo(limpiaCorreo(name)) : await userByName(name);
  return (await coincide(u?.pass, pass)) ? u : null;
}
export const checkPassword = async (userId, pass) => coincide((await una('SELECT pass FROM users WHERE id = ?', userId))?.pass, pass);
/** Crea la cuenta y, si lo hay, su correo: o las dos cosas o ninguna. Devuelve la cuenta, o en `repe` lo que ya estaba cogido. */
export async function createUser(name, pass, correo = '') {
  const clean = name.normalize('NFC'), key = nameKey(clean);
  if (await userByName(key)) return { repe: 'nombre' };
  const orden = [['INSERT INTO users(name, name_key, pass) VALUES(?, ?, ?) RETURNING id, name, public', clean, key, await hashPass(pass)]];
  if (correo) orden.push(['INSERT INTO correos(user_id, correo) SELECT id, ? FROM users WHERE name_key = ?', correo, key]);
  try { return (await m.bloque(orden))[0].filas[0]; } catch (e) { if (repetida(e)) return { repe: /correo/.test(e.message) ? 'correo' : 'nombre' }; throw e; }
}
export async function openSession(userId) {
  const token = randomBytes(32).toString('base64url'), ahora = Date.now();
  await m.bloque([['DELETE FROM sessions WHERE expires <= ?', ahora], ['INSERT INTO sessions(token, user_id, expires) VALUES(?, ?, ?)', sha(token), userId, ahora + DAYS * 864e5]]);
  return { token, maxAge: DAYS * 86400 };
}
export const sessionUser = async (token) => (token ? una('SELECT u.id, u.name, u.public, u.created, c.correo, r.ver foto FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN correos c ON c.user_id = u.id LEFT JOIN retratos r ON r.user_id = u.id WHERE s.token = ? AND s.expires > ?', sha(token), Date.now()) : null);
export const closeSession = async (token) => { if (token) await hace('DELETE FROM sessions WHERE token = ?', sha(token)); };
export const closeAllSessions = (uid) => hace('DELETE FROM sessions WHERE user_id = ?', uid);
export const correoLibre = async (correo, uid = 0) => { const u = await porCorreo(correo); return !u || u.id === uid; };
/** Pone el correo de una cuenta, o lo quita si va vacío. Devuelve false si ya es de otra. */
export async function ponCorreo(uid, correo) {
  if (!correo) { await hace('DELETE FROM correos WHERE user_id = ?', uid); return true; }
  try { await hace('INSERT INTO correos(user_id, correo) VALUES(?, ?) ON CONFLICT(user_id) DO UPDATE SET correo = excluded.correo', uid, correo); return true; } catch (e) { if (repetida(e)) return false; throw e; }
}
/** Cambia la contraseña y cierra las sesiones de la cuenta, menos la de `token`: o las dos cosas o ninguna. */
export const cambiaClave = async (uid, pass, token) => m.bloque([['UPDATE users SET pass = ? WHERE id = ?', await hashPass(pass), uid], ['DELETE FROM sessions WHERE user_id = ? AND token <> ?', uid, sha(token)]]);
export const retrato = (uid) => una('SELECT ver, tipo, datos FROM retratos WHERE user_id = ?', uid);
export const ponRetrato = (uid, tipo, datos) => (datos
  ? hace('INSERT INTO retratos(user_id, ver, tipo, datos) VALUES(?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET ver = excluded.ver, tipo = excluded.tipo, datos = excluded.datos', uid, createHash('sha1').update(datos).digest('hex').slice(0, 10), tipo, datos)
  : hace('DELETE FROM retratos WHERE user_id = ?', uid));
export const itemsOf = (uid) => todas('SELECT card, qty, cond, paid, note FROM items WHERE user_id = ? ORDER BY updated DESC', uid);
export const itemOf = (uid, card) => una('SELECT card, qty, cond, paid, note FROM items WHERE user_id = ? AND card = ?', uid, card);
export const putItem = (uid, card, i) => (i.qty > 0
  ? hace(`INSERT INTO items(user_id, card, qty, cond, paid, note) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, card) DO UPDATE SET qty = excluded.qty, cond = excluded.cond, paid = excluded.paid, note = excluded.note, updated = datetime('now')`, uid, card, i.qty, i.cond, i.paid, i.note)
  : hace('DELETE FROM items WHERE user_id = ? AND card = ?', uid, card));
/** Junta una lista con lo que ya hay: de cada carta queda la cantidad mayor, y sus datos solo se rellenan si faltaban. */
export async function mergeItems(uid, list) {
  if (list.length) await hace(`INSERT INTO items(user_id, card, qty, cond, paid, note)
    SELECT ?, json_extract(value, '$.card'), max(json_extract(value, '$.qty')), json_extract(value, '$.cond'), json_extract(value, '$.paid'), json_extract(value, '$.note') FROM json_each(?) WHERE true GROUP BY 2
    ON CONFLICT(user_id, card) DO UPDATE SET qty = max(qty, excluded.qty), cond = CASE WHEN cond = '' THEN excluded.cond ELSE cond END,
      paid = coalesce(paid, excluded.paid), note = CASE WHEN note = '' THEN excluded.note ELSE note END, updated = datetime('now')`, uid, JSON.stringify(list));
  return list.length;
}
/** Añade una copia de cada carta que falte o, con `tener` a false, quita las indicadas. Devuelve cuántas han cambiado. */
export const marca = (uid, cartas, tener) => (tener
  ? hace('INSERT INTO items(user_id, card, qty) SELECT ?, value, 1 FROM json_each(?) WHERE true ON CONFLICT(user_id, card) DO NOTHING', uid, JSON.stringify(cartas))
  : hace('DELETE FROM items WHERE user_id = ? AND card IN (SELECT value FROM json_each(?))', uid, JSON.stringify(cartas)));
/** Quién ve una colección: 0, solo su dueño; 1, quien tenga el enlace; 2, además sale en /colecciones. */
export const setPublic = (uid, nivel) => hace('UPDATE users SET public = ? WHERE id = ?', nivel, uid);
export const enLista = () => todas('SELECT u.id, u.name, r.ver foto FROM users u LEFT JOIN retratos r ON r.user_id = u.id WHERE u.public = 2');
/** Las cartas y copias de varias cuentas, sin lo que pagaron ni sus notas. */
export const cartasDe = (uids) => todas('SELECT user_id, card, qty FROM items WHERE user_id IN (SELECT value FROM json_each(?))', JSON.stringify(uids));
export const deleteUser = (uid) => m.bloque([...DE_USUARIO.map((t) => [`DELETE FROM ${t} WHERE user_id = ?`, uid]), ['DELETE FROM users WHERE id = ?', uid]]);
export const reportsOf = (card) => todas('SELECT r.id, r.cents, r.kind, r.source, r.url, r.seen, u.name FROM reports r JOIN users u ON u.id = r.user_id WHERE r.card = ? ORDER BY r.seen DESC, r.id DESC LIMIT 30', card);
/** Cambia si se apunta o se borra un precio. */
export const huellaAvisos = () => { const { n, m: ult } = db.prepare('SELECT count(*) n, max(id) m FROM reports').get(); return n ? `${n}:${ult}` : ''; };
export const reportsToday = async (uid) => (await una("SELECT count(*) n FROM reports WHERE user_id = ? AND created > datetime('now', '-1 day')", uid)).n;
export const addReport = (uid, r) => hace('INSERT INTO reports(user_id, card, cents, kind, source, url, seen) VALUES(?, ?, ?, ?, ?, ?, ?)', uid, r.card, r.cents, r.kind, r.source, r.url, r.seen);
export const deleteReport = async (id, uid) => (await hace('DELETE FROM reports WHERE id = ? AND user_id = ?', id, uid)) > 0;
/** Cuenta intentos en la base, para que el tope valga entre todas las copias del servidor. La clave se guarda cifrada: puede llevar una IP. */
export async function intentos(k, ms) {
  const ahora = Date.now();
  const [, r] = await m.bloque([['DELETE FROM limites WHERE hasta <= ?', ahora], ['INSERT INTO limites(k, n, hasta) VALUES(?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n', sha(k), ahora + ms]]);
  return r.filas[0].n;
}
export const retoDe = async (uid, dia) => {
  const r = await una('SELECT dia, dichos, acierto FROM retos WHERE user_id = ? AND dia = ?', uid, dia);
  return r ? { dia: r.dia, dichos: JSON.parse(r.dichos), acierto: Boolean(r.acierto) } : null;
};
export const retosDe = async (uid) => (await todas('SELECT dia, dichos, acierto FROM retos WHERE user_id = ? ORDER BY dia ASC', uid))
  .map((r) => ({ dia: r.dia, dichos: JSON.parse(r.dichos), acierto: Boolean(r.acierto) }));
/** Registra un intento del reto diario en una sola transacción: nunca pasa de 6, ni sigue tras acertar, ni repite jugador aunque lleguen dos peticiones a la vez. */
export async function intentaReto(uid, dia, nombre, esAcierto) {
  const [, upd, sel] = await m.bloque([
    ['INSERT OR IGNORE INTO retos(user_id, dia, dichos, acierto) VALUES(?, ?, ?, 0)', uid, dia, '[]'],
    ["UPDATE retos SET dichos = json_insert(dichos, '$[#]', ?), acierto = CASE WHEN ? THEN 1 ELSE 0 END WHERE user_id = ? AND dia = ? AND acierto = 0 AND json_array_length(dichos) < 6 AND NOT EXISTS (SELECT 1 FROM json_each(dichos) WHERE value = ?) RETURNING dichos, acierto", nombre, esAcierto ? 1 : 0, uid, dia, nombre],
    ['SELECT dichos, acierto FROM retos WHERE user_id = ? AND dia = ?', uid, dia],
  ]);
  const fila = sel.filas[0];
  return { aplicado: upd.filas.length > 0, dichos: JSON.parse(fila.dichos), acierto: Boolean(fila.acierto) };
}
/** Cuántas cuentas han terminado y cuántas han acertado el reto de `dia`, sin nombres. */
export async function resumenDiaReto(dia) {
  const r = await una('SELECT count(*) jugados, coalesce(sum(acierto), 0) aciertos FROM retos WHERE dia = ? AND (acierto = 1 OR json_array_length(dichos) >= 6)', dia);
  return { jugados: Number(r?.jugados ?? 0), aciertos: Number(r?.aciertos ?? 0) };
}
let closed = false;
export function closeDb() {
  if (closed) return;
  closed = true;
  db.close();
}
