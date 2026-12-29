import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as D from './lib/data.js';
import * as db from './lib/db.js';
import * as V from './lib/views.js';
import { startAutoUpdate } from './lib/actualiza.js';
import * as B from './lib/buzon.js';
import { esRuta, sirve } from './lib/imagenes.js';
import { scanner } from './lib/vista-escaner.js';
import { anuncios } from './lib/ebay.js';
import * as R from './lib/reto.js';

const PORT = Number(process.env.PORT || 4311);
const HOST = process.env.HOST || undefined;
const isProd = () => process.env.NODE_ENV === 'production';
const trustProxy = () => process.env.TRUST_PROXY === '1';
const PUB = path.join(import.meta.dirname, 'public');
const MIME = Object.assign(Object.create(null), {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png',
  '.bin': 'application/octet-stream', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
});
const COMPRESSIBLE = /css|javascript|svg|json|manifest|text|html/;
const files = new Map();
/** El CSS de todas las páginas va en una sola respuesta: el móvil abre seis conexiones a la vez y las hojas pequeñas dejaban a las cartas en la cola. */
const JUNTAS = { '/css/app.css': ['tokens.css', 'app.css', 'estadio.css', 'pwa.css'] };
function loadStatic(entry) {
  if (!entry.raw || !isProd()) {
    const partes = entry.partes ?? [entry.path], sts = partes.map((p) => fs.statSync(p));
    const st = { mtimeMs: Math.max(...sts.map((x) => x.mtimeMs)), size: sts.reduce((a, x) => a + x.size, 0) };
    if (!entry.raw || st.mtimeMs !== entry.mtimeMs || st.size !== entry.size) {
      entry.raw = partes.length > 1 ? Buffer.from(partes.map((p) => fs.readFileSync(p, 'utf8')).join('\n')) : fs.readFileSync(entry.path);
      entry.gz = COMPRESSIBLE.test(entry.type) ? gzipSync(entry.raw, { level: 6 }) : null;
      entry.hash = createHash('sha1').update(entry.raw).digest('hex').slice(0, 8);
      entry.mtimeMs = st.mtimeMs;
      entry.size = st.size;
    }
  }
  return entry;
}
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else {
      const url = '/' + path.relative(PUB, p).replaceAll('\\', '/');
      const entry = { path: p, type: MIME[path.extname(p)] ?? 'application/octet-stream', raw: null, gz: null, hash: '', mtimeMs: 0, size: 0, partes: JUNTAS[url]?.map((f) => path.join(d, f)) };
      loadStatic(entry);
      files.set(url, entry);
    }
  }
})(PUB);
V.setAssets((u) => { const e = files.get(u); return e ? `${u}?v=${loadStatic(e).hash}` : u; });

let swCache = { key: '', raw: null, gz: null, etag: '' };
function swShellUrls() {
  const juntas = new Set(Object.values(JUNTAS).flat().filter((f) => f !== 'app.css').map((f) => `/css/${f}`)); // ya van dentro de app.css
  const sobra = (u) => juntas.has(u) || (V.SIN_BUZON && /\/buzon/.test(u)) || u === (V.SIN_CUENTAS ? '/js/cuenta.js' : '/js/perfil.js');
  return [...files.keys()].filter((u) => u !== '/sw.js' && !sobra(u) && !u.endsWith('.txt') && !/^\/img\/campo-/.test(u)).sort();
}
function swVersion() {
  if (process.env.SW_VERSION) return process.env.SW_VERSION;
  const h = createHash('sha1').update(D.etiqueta);
  for (const [url, entry] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    h.update(url).update(':').update(loadStatic(entry).hash).update('\n');
  }
  return h.digest('hex').slice(0, 10);
}
function etagMatch(inm, etag) {
  if (!inm) return false;
  if (inm.trim() === '*') return true;
  return inm.split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
}
function serveSw(c, entry) {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    c.res.setHeader('allow', 'GET, HEAD');
    throw new Bad(405, 'Método no permitido.');
  }
  const e = loadStatic(entry);
  const ver = swVersion();
  const shellUrls = swShellUrls();
  const key = `${e.hash}:${ver}:${shellUrls.length}`;
  if (swCache.key !== key) {
    const src = e.raw.toString('utf8')
      .replaceAll('__SW_VERSION__', ver)
      .replace('/*__SW_SHELL__*/[]', JSON.stringify(shellUrls));
    const raw = Buffer.from(src);
    swCache = { key, raw, gz: gzipSync(raw, { level: 6 }), etag: `"${createHash('sha1').update(raw).digest('hex').slice(0, 12)}"` };
  }
  const baseH = {
    'x-content-type-options': 'nosniff', etag: swCache.etag, 'cache-control': 'no-cache',
    'service-worker-allowed': '/', vary: 'accept-encoding',
  };
  if (isProd()) baseH['strict-transport-security'] = 'max-age=31536000';
  if (etagMatch(c.req.headers['if-none-match'], swCache.etag)) {
    c.res.writeHead(304, baseH);
    return c.res.end();
  }
  const useGz = /\bgzip\b/.test(c.req.headers['accept-encoding'] ?? '');
  const payload = useGz ? swCache.gz : swCache.raw;
  const h = { ...baseH, 'content-type': 'text/javascript; charset=utf-8', 'content-length': payload.length };
  if (useGz) h['content-encoding'] = 'gzip';
  c.res.writeHead(200, h);
  c.res.end(c.req.method === 'HEAD' ? undefined : payload);
}

const SEC = {
  'content-security-policy': "default-src 'none'; img-src 'self' data: blob: https://static.wikia.nocookie.net; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'; media-src 'self' blob:",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
};
const secHeaders = () => (isProd() ? { ...SEC, 'strict-transport-security': 'max-age=31536000' } : SEC);
class Bad extends Error { constructor(code, msg) { super(msg); this.code = code; } }

export const MAX_HITS = 10_000;
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(); const h = hits.get(key);
  if (!h || h.until < now) {
    if (!h && hits.size >= MAX_HITS) {
      for (const [k, v] of hits) if (v.until < now) hits.delete(k);
      while (hits.size >= MAX_HITS) hits.delete(hits.keys().next().value);
    }
    hits.set(key, { n: 1, until: now + ms });
    return;
  }
  if (++h.n > max) throw new Bad(429, 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.');
}
/** Como `limit`, pero con la base en la nube la cuenta es común: allí hay varias copias del servidor y cada una olvida la suya. */
async function tope(key, max, ms) { limit(key, max, ms); if (db.enNube && await db.intentos(key, ms) > max) throw new Bad(429, 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.'); }
export const resetLimits = () => hits.clear();
export const hitsSize = () => hits.size;
setInterval(() => { const n = Date.now(); for (const [k, h] of hits) if (h.until < n) hits.delete(k); }, 60000).unref();

function clientIp(req) {
  if (trustProxy()) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const ip = xff.split(',').at(-1).trim();
      if (ip) return ip;
    }
  }
  return req.socket.remoteAddress ?? 'unknown';
}
function reqProto(req) {
  if (req.socket?.encrypted) return 'https:';
  if (trustProxy()) {
    const xf = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    if (xf === 'https' || xf === 'http') return `${xf}:`;
  }
  if (isProd()) return 'https:';
  return 'http:';
}
function checkCsrf(req) {
  const host = req.headers.host;
  if (!host || /[\s/@\\]/.test(host)) throw new Bad(403, 'Petición de otro sitio.');
  const expected = URL.parse(`${reqProto(req)}//${host}`);
  const origin = req.headers.origin ? URL.parse(req.headers.origin) : null;
  if (!expected || !origin || origin.origin === 'null' || (origin.protocol !== 'http:' && origin.protocol !== 'https:')
    || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password
    || origin.origin !== expected.origin) {
    throw new Bad(403, 'Petición de otro sitio.');
  }
}
async function loadMine(c) {
  if (c.items) return c;
  c.items = c.user ? await db.itemsOf(c.user.id) : [];
  c.mine = new Map(c.items.map((i) => [i.card, i.qty]));
  return c;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => {
  if (v === undefined) return '';
  if (typeof v !== 'string') throw new Bad(400, 'Los datos enviados no son válidos.');
  return v;
};
function validIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
async function body(req, max = 400_000) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Bad(413, 'El envío es demasiado grande.'); parts.push(c); }
  const t = Buffer.concat(parts).toString('utf8');
  if ((req.headers['content-type'] ?? '').startsWith('application/json')) {
    let parsed;
    try { parsed = JSON.parse(t); } catch { throw new Bad(400, 'El envío no es JSON válido.'); }
    if (!isPlainObject(parsed)) throw new Bad(400, 'El envío debe ser un objeto JSON.');
    return parsed;
  }
  return Object.fromEntries(new URLSearchParams(t));
}
const COND = ['', 'NM', 'EX', 'GD', 'PL'];
function cleanItem(i) {
  if (!isPlainObject(i) || typeof i.card !== 'string' || !D.cardById.has(i.card)) throw new Bad(400, 'Esa carta no existe.');
  if (typeof i.qty !== 'number' || !Number.isInteger(i.qty) || i.qty < 0 || i.qty > 999) throw new Bad(400, 'La cantidad tiene que ir de 0 a 999.');
  let paid = null;
  if (i.paid !== undefined && i.paid !== null) {
    if (typeof i.paid !== 'number' || !Number.isInteger(i.paid) || i.paid < 0 || i.paid > 1e8) throw new Bad(400, 'El precio pagado no es válido.');
    paid = i.paid;
  }
  let cond = '';
  if (i.cond !== undefined) {
    if (typeof i.cond !== 'string' || !COND.includes(i.cond)) throw new Bad(400, 'El estado de la carta no es válido.');
    cond = i.cond;
  }
  let note = '';
  if (i.note !== undefined) {
    if (typeof i.note !== 'string') throw new Bad(400, 'La nota no es válida.');
    note = i.note.replace(/[\r\n]+/g, ' ').slice(0, 200);
  }
  return { card: i.card, qty: i.qty, cond, paid, note };
}
function cleanItems(l) {
  if (!Array.isArray(l)) throw new Bad(400, 'Falta la lista de cartas.');
  const valid = []; let rejected = Math.max(0, l.length - 5000);
  for (const i of l.slice(0, 5000)) {
    try { const x = cleanItem(i); if (x.qty > 0) valid.push(x); else rejected++; } catch { rejected++; }
  }
  return { valid, rejected };
}
const MAX_COLLECTION_BODY = 2 * 1024 * 1024;

/** Qué parte de una colección se pide: orden, búsqueda, repes, por dónde va y, si toca, un solo trozo. */
const verCol = (x) => ({ orden: x?.orden === 'set' ? 'set' : 'valor', q: str(x?.q).slice(0, 80), repes: String(x?.repes ?? '') === '1', desde: Math.max(0, Math.min(1e5, Math.trunc(Number(x?.desde)) || 0)), album: D.setByCode.has(x?.album) ? x.album : '', solo: ['valor', 'cartas'].includes(x?.solo) ? x.solo : '' });
const parsePage = (v) => Math.max(1, Math.min(200, Math.trunc(Number(v)) || 1));
const get = Object.assign(Object.create(null), {
  '/': async (c) => { await loadMine(c); if (c.user) try { const e = await estadoRetoUsuario(c.user.id); c.reto = { acabado: e.acabado, racha: e.stats.racha }; } catch (e) { console.error(e); /* la portada sale igual */ } return V.home(c); },
  '/reto': async (c) => {
    const dia = R.diaMadrid(), card = R.cartaDeDia(dia); if (!card) throw new Bad(500, 'No hay carta para hoy.');
    let estado = null;
    if (c.user) {
      const { hoyRow, stats, acabado } = await estadoRetoUsuario(c.user.id, dia);
      const dichos = hoyRow?.dichos ?? [], acierto = Boolean(hoyRow?.acierto), todas = R.pistasDe(card);
      estado = { dichos, pistas: acabado ? todas : todas.slice(0, dichos.length), acierto, acabado, carta: acabado ? R.revelaCarta(card) : null, stats, global: acabado && !V.SIN_CUENTAS ? await globalReto(dia) : null };
    }
    return V.reto(c, { dia, num: R.numeroReto(dia), hasta: R.proximaMedianoche(dia), encuadre: R.encuadre(card.id), estado });
  },
  '/reto/foto': async (c) => {
    limit(`rf:${c.ip}`, 120, 6e4); const dia = str(c.q.get('d'));
    if (!validIsoDate(dia) || !(await R.sirveFoto(c, dia))) throw new Bad(404, 'Esta imagen no existe.');
  },
  '/api/reto/jugadores': (c) => {
    c.res.setHeader('etag', R.jugadoresEtag);
    if (etagMatch(c.req.headers['if-none-match'], R.jugadoresEtag)) { c.res.writeHead(304, secHeaders()); return c.res.end(); }
    return send(c, 200, R.jugadoresJson, 'application/json; charset=utf-8');
  },
  '/cartas': async (c) => {
    await loadMine(c); D.cuadraSerie(c.q);
    const r = D.search(c.q, c.mine); const page = parsePage(c.q.get('p'));
    return c.q.get('parcial') ? V.results(c, r, page) : V.catalog(c, r, page);
  },
  '/sets': async (c) => V.setsPage(await loadMine(c)),
  '/coleccion': async (c) => { await loadMine(c); const o = verCol(Object.fromEntries(c.q)); return c.user && c.q.get('parcial') ? V.collectionPart(c, D.summary(c.items), o) : V.collection(c, o); },
  '/perfil': (c) => (V.SIN_CUENTAS ? V.perfil(c) : redirect(c, '/cuenta')),
  '/colecciones': async (c) => { limit(`cs:${c.ip}`, 120, 6e4); const l = await colecciones(); return V.colecciones(c, l, c.q.get('orden') === 'expansiones' ? 'expansiones' : 'valor'); },
  '/escanear': async (c) => scanner(await loadMine(c)),
  '/api/cartas.json': (c) => { c.res.setHeader('etag', D.etiqueta); if (c.req.headers['if-none-match'] === D.etiqueta) { c.res.writeHead(304, secHeaders()); return c.res.end(); } return send(c, 200, D.escaneables, 'application/json; charset=utf-8'); },
  '/metodo': (c) => V.method(c),
  '/entrar': (c) => (c.user ? redirect(c, '/coleccion') : V.login(c, {})),
  '/registro': (c) => (c.user ? redirect(c, '/coleccion') : V.register(c, {})),
  '/cuenta': async (c) => (c.user ? V.account(await loadMine(c)) : redirect(c, '/entrar')),
  '/cuenta/foto': (c) => sirveRetrato(c, need(c).id),
  '/coleccion.csv': async (c) => (c.user ? enCsv(c, await db.itemsOf(c.user.id)) : redirect(c, '/entrar')),
  '/cuenta/copia.json': async (c) => {
    const l = await db.itemsOf(need(c).id); c.res.setHeader('content-disposition', `attachment; filename="inazumatracker-${new Date().toISOString().slice(0, 10)}.json"`);
    return json(c, { app: 'InazumaTracker', version: 1, coleccion: Object.fromEntries(l.map((i) => [i.card, { q: i.qty, ...(i.cond && { c: i.cond }), ...(i.paid != null && { p: i.paid }), ...(i.note && { n: i.note }) }])) });
  },
  '/api/coleccion': async (c) => json(c, { items: await db.itemsOf(need(c).id) }),
  '/parcial/ebay': async (c) => { const k = D.cardById.get(c.q.get('carta')); if (!k) throw new Bad(404, 'Esa carta no existe.'); limit(`ebay:${c.ip}`, 120, 10 * 60e3); return V.enEbay(c, await anuncios(k, D.setByCode.get(k.set))); },
  '/robots.txt': (c) => send(c, 200, 'User-agent: *\nDisallow: /api/\nDisallow: /cuenta\nDisallow: /buzon\nDisallow: /*parcial=\nDisallow: /parcial/\n', 'text/plain; charset=utf-8'),
});
/** Las colecciones que quieren salir en la lista. Quién sale se mira siempre, para que quitarse valga al momento; sus sumas se repiten un minuto. */
const sumas = new Map();
async function colecciones() {
  const gente = await db.enLista(), ahora = Date.now(), vale = (u) => sumas.get(u.id)?.hasta > ahora && sumas.get(u.id).precios === D.etiqueta;
  const faltan = gente.filter((u) => !vale(u)).map((u) => u.id);
  if (faltan.length) { const g = Map.groupBy(await db.cartasDe(faltan), (i) => i.user_id); for (const id of faltan) sumas.set(id, { hasta: ahora + 6e4, precios: D.etiqueta, r: D.resumenLista(g.get(id) ?? []) }); }
  const estan = new Set(gente.map((u) => u.id)); for (const id of sumas.keys()) if (!estan.has(id)) sumas.delete(id);
  return gente.map((u) => ({ ...u, ...sumas.get(u.id).r })).filter((x) => x.cartas);
}
/** La colección en CSV, igual con cuenta que con lo que manda el navegador. */
const enCsv = (c, items) => { c.res.setHeader('content-disposition', 'attachment; filename="inazumatracker.csv"'); return send(c, 200, V.csv(D.summary(items)), 'text/csv; charset=utf-8'); };
/** Lo que ha apuntado la gente de una carta. Si la base falla, la ficha se enseña igual. */
const apuntados = async (k) => { if (V.SIN_CUENTAS) return []; try { return await db.reportsOf(k.id); } catch (e) { console.error(e); return []; } };
async function estadoRetoUsuario(uid, dia = R.diaMadrid()) {
  const todas = await db.retosDe(uid), hoyRow = todas.find((x) => x.dia === dia) ?? null;
  return { hoyRow, stats: R.estadisticas(todas, dia), acabado: Boolean(hoyRow && (hoyRow.acierto || hoyRow.dichos.length >= R.MAX_INTENTOS)) };
}
async function globalReto(dia) {
  try { const r = await db.resumenDiaReto(dia); return r.jugados >= 3 ? r : null; } catch { return null; }
}
const need = (c) => { if (!c.user) throw new Bad(401, 'Entra en tu cuenta para guardar esto.'); return c.user; };
const MAX_RETRATO = 400_000;
/** La foto de perfil. La dirección lleva su versión, así que se puede guardar; solo en el navegador de quien la ve. */
async function sirveRetrato(c, uid) {
  const r = await db.retrato(uid); if (!r) throw new Bad(404, 'No hay foto.');
  c.res.writeHead(200, { ...secHeaders(), 'content-type': r.tipo, 'content-length': r.datos.length, 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin', 'cache-control': c.q.get('v') === r.ver ? 'private, max-age=31536000, immutable' : 'private, no-cache' });
  c.res.end(c.req.method === 'HEAD' ? undefined : r.datos);
}
const NAME = /^[\p{L}\p{N}_.-]{3,20}$/u;

const post = Object.assign(Object.create(null), {
  '/entrar': async (c) => {
    const b = await body(c.req, 5000); const name = str(b.nombre).trim(); const pass = str(b.clave).slice(0, 200);
    const key = db.nameKey(name);
    await tope(`l:ip:${c.ip}`, 20, 6e5); await tope(`l:pair:${c.ip}:${key}`, 8, 6e5); await tope(`l:user:${key}`, 40, 6e5);
    const u = await db.checkLogin(name, pass);
    if (!u) return V.login(c, { name, error: 'El nombre, el correo o la contraseña no coinciden.' }, 401);
    if (c.token) await db.closeSession(c.token);
    cookie(c, await db.openSession(u.id)); return redirect(c, '/coleccion?fusionar=1');
  },
  '/registro': async (c) => {
    const b = await body(c.req, 5000); const name = str(b.nombre).trim(); const pass = str(b.clave); const correo = str(b.correo).trim(), limpio = db.limpiaCorreo(correo);
    await tope(`r:${c.ip}`, 10, 36e5);
    const err = {};
    if (!NAME.test(name)) err.nombre = 'Usa de 3 a 20 letras, números, puntos o guiones.';
    if (pass.length < 10 || pass.length > 200) err.clave = 'Pon al menos 10 caracteres.';
    if (correo && !limpio) err.correo = 'Ese correo no parece válido.'; else if (limpio && !await db.correoLibre(limpio)) err.correo = 'Ese correo ya está en otra cuenta.';
    if (Object.keys(err).length) return V.register(c, { name, correo, err }, 422);
    const u = await db.createUser(name, pass, limpio);
    if (u.repe) return V.register(c, { name, correo, err: u.repe === 'correo' ? { correo: 'Ese correo ya está en otra cuenta.' } : { nombre: 'Ese nombre ya está cogido. Prueba con otro.' } }, 422);
    if (c.token) await db.closeSession(c.token);
    cookie(c, await db.openSession(u.id)); return redirect(c, '/coleccion?fusionar=1');
  },
  '/salir': async (c) => { await db.closeSession(c.token); cookie(c, { token: '', maxAge: 0 }); return redirect(c, '/'); },
  '/cuenta/salir-todas': async (c) => { await db.closeAllSessions(need(c).id); cookie(c, { token: '', maxAge: 0 }); return redirect(c, '/'); },
  '/cuenta/publica': async (c) => { const b = await body(c.req, 1000); const nivel = ['0', '1', '2'].indexOf(str(b.publica)); if (nivel < 0) throw new Bad(400, 'Elige quién ve tu colección.'); await db.setPublic(need(c).id, nivel); return redirect(c, b.volver === 'colecciones' ? '/colecciones' : '/cuenta?hecho=publica'); },
  '/cuenta/correo': async (c) => {
    const u = need(c); const b = await body(c.req, 2000); await tope(`co:${c.ip}:${u.id}`, 10, 6e5);
    const escrito = str(b.correo).trim(), correo = db.limpiaCorreo(escrito); const mal = async (correoError) => V.account(await loadMine(c), { correoError, escrito }, 422);
    if (escrito && !correo) return mal('Ese correo no parece válido.');
    if (!(await db.checkPassword(u.id, str(b.clave).slice(0, 200)))) return mal('La contraseña no coincide.');
    return await db.ponCorreo(u.id, correo) ? redirect(c, '/cuenta?hecho=correo') : mal('Ese correo ya está en otra cuenta.');
  },
  '/cuenta/clave': async (c) => {
    const u = need(c); const b = await body(c.req, 5000), nueva = str(b.nueva); await tope(`cl:${c.ip}:${u.id}`, 8, 6e5);
    const mal = async (e) => V.account(await loadMine(c), e, 422);
    if (!(await db.checkPassword(u.id, str(b.clave).slice(0, 200)))) return mal({ actualError: 'La contraseña no coincide.' });
    if (nueva.length < 10 || nueva.length > 200) return mal({ nuevaError: 'Pon de 10 a 200 caracteres.' });
    await db.cambiaClave(u.id, nueva, c.token); return redirect(c, '/cuenta?hecho=clave');
  },
  '/cuenta/foto': async (c) => {
    const u = need(c); await tope(`f:${u.id}`, 30, 6e5); const partes = []; let n = 0;
    for await (const x of c.req) { n += x.length; if (n <= MAX_RETRATO) partes.push(x); else if (n > 20 * MAX_RETRATO) break; }
    if (n > MAX_RETRATO) throw new Bad(413, 'La foto pesa demasiado.');
    const b = Buffer.concat(partes), t = b.length > 40 && B.tipoImagen(b);
    if (t?.ext !== 'jpg' || !t.w || !t.h || t.w > 1024 || t.h > 1024) throw new Bad(422, 'Tiene que ser una foto JPG de 1024 píxeles como mucho.');
    await db.ponRetrato(u.id, 'image/jpeg', B.sinDatosDeFoto(b)); return json(c, { ok: true });
  },
  '/cuenta/foto/quitar': async (c) => { await db.ponRetrato(need(c).id); return redirect(c, '/cuenta'); },
  '/cuenta/borrar': async (c) => {
    const u = need(c); const b = await body(c.req, 2000);
    await tope(`d:${c.ip}:${u.id}`, 8, 6e5);
    if (db.nameKey(str(b.confirmar).trim()) !== db.nameKey(u.name)) return V.account(await loadMine(c), { error: 'Escribe tu nombre de usuario tal cual para borrar la cuenta.' }, 422);
    if (!(await db.checkPassword(u.id, str(b.clave).slice(0, 200)))) return V.account(await loadMine(c), { error: 'La contraseña no coincide.' }, 422);
    if (!V.SIN_BUZON) B.borraTodo(u.id); await db.deleteUser(u.id); if (!V.SIN_BUZON) B.publica(); cookie(c, { token: '', maxAge: 0 }); return redirect(c, '/');
  },
  '/parcial/cartas': async (c) => {
    limit(`p:${c.ip}`, 60, 6e4); D.cuadraSerie(c.q);
    const { valid: i } = cleanItems((await body(c.req, MAX_COLLECTION_BODY)).items); c.mine = new Map(i.map((x) => [x.card, x.qty]));
    return V.results(c, D.search(c.q, c.mine), parsePage(c.q.get('p')));
  },
  '/parcial/resumen': async (c) => { limit(`p:${c.ip}`, 60, 6e4); return send(c, 200, V.mini(D.summary(cleanItems((await body(c.req, MAX_COLLECTION_BODY)).items).valid))); },
  '/parcial/perfil': async (c) => { limit(`p:${c.ip}`, 60, 6e4); return V.perfilDatos(c, D.summary(cleanItems((await body(c.req, MAX_COLLECTION_BODY)).items).valid)); },
  '/parcial/csv': async (c) => { limit(`p:${c.ip}`, 60, 6e4); return enCsv(c, cleanItems((await body(c.req, MAX_COLLECTION_BODY)).items).valid); },
  '/parcial/coleccion': async (c) => { limit(`pc:${c.ip}`, 240, 6e4); const b = await body(c.req, MAX_COLLECTION_BODY); return V.collectionPart(c, D.summary(cleanItems(b.items).valid), verCol(b.ver)); },
  '/api/coleccion': async (c) => {
    const u = need(c); const b = await body(c.req, 5000);
    if (typeof b.card !== 'string' || !D.cardById.has(b.card)) throw new Bad(400, 'Esa carta no existe.');
    const cur = await db.itemOf(u.id, b.card);
    const i = cleanItem({ ...(cur ?? {}), ...b });
    await db.putItem(u.id, i.card, i);
    return json(c, { ok: true });
  },
  '/api/coleccion/varias': async (c) => {
    const u = need(c); const b = await body(c.req, 200000);
    if (!Array.isArray(b.cartas) || !b.cartas.length || b.cartas.length > 1000 || typeof b.tener !== 'boolean' || !b.cartas.every((x) => typeof x === 'string' && D.cardById.has(x))) throw new Bad(400, 'La lista de cartas no es válida.');
    return json(c, { ok: true, cambiadas: await db.marca(u.id, b.cartas, b.tener) });
  },
  '/api/coleccion/fusionar': async (c) => {
    const u = need(c); const b = await body(c.req, MAX_COLLECTION_BODY);
    const { valid, rejected } = cleanItems(b.items);
    const merged = await db.mergeItems(u.id, valid);
    return json(c, { items: await db.itemsOf(u.id), merged, rejected });
  },
  '/api/precio': async (c) => {
    const u = need(c); const b = await body(c.req, 5000); const card = D.cardById.get(str(b.card)); if (!card) throw new Bad(400, 'Esa carta no existe.');
    const precio = str(b.precio), tipo = str(b.tipo), sitio = str(b.sitio), fecha = str(b.fecha), enlace = str(b.enlace);
    const back = async (error) => V.card(await loadMine(c), card, { reports: await apuntados(card), error, form: { precio, tipo, sitio, fecha, enlace } }, 422);
    const cents = Math.round(Number(precio.replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents < 1 || cents > 1e7) return back('Escribe el precio en euros, por ejemplo 12,50.');
    if (!['venta', 'oferta'].includes(tipo)) return back('Elige si se vendió o si seguía en venta.');
    if (!V.SOURCES.includes(sitio)) return back('Elige dónde lo viste.');
    const today = new Date().toISOString().slice(0, 10);
    if (!validIsoDate(fecha) || fecha > today || fecha < '2008-11-15') return back('La fecha no es válida.');
    let url = null;
    if (enlace) {
      try { const x = new URL(enlace); if (x.protocol === 'https:' && V.HOSTS.test(x.hostname)) url = x.href.slice(0, 500); } catch { /* se avisa abajo */ }
      if (!url) return back('El enlace tiene que ser de eBay, Vinted, Wallapop, Cardmarket, Todocolección o Mercari.');
    }
    if (await db.reportsToday(u.id) >= 30) return back('Has llegado al máximo de 30 precios al día.');
    await db.addReport(u.id, { card: card.id, cents, kind: tipo, source: sitio, url, seen: fecha });
    return redirect(c, `/carta/${card.id}#precios`);
  },
  '/api/precio/borrar': async (c) => {
    const u = need(c); const b = await body(c.req, 1000);
    if (!(await db.deleteReport(Number(str(b.id)) || 0, u.id))) throw new Bad(404, 'Ese precio no existe o no es tuyo.');
    const k = D.cardById.get(str(b.card)); return redirect(c, k ? `/carta/${k.id}#precios` : '/');
  },
  '/api/reto': async (c) => {
    limit(`reto:${c.ip}`, 40, 6e4);
    const b = await body(c.req, 2000), dia = str(b.dia).trim(), hoy = R.diaMadrid();
    if (!validIsoDate(dia)) throw new Bad(400, 'La fecha no es válida.');
    if (dia > hoy) throw new Bad(400, 'Ese reto todavía no está abierto.');
    if (dia < hoy) throw new Bad(400, 'El reto ha cambiado de día. Recarga la página.');
    const jugador = R.resuelveJugador(str(b.nombre));
    if (!jugador) throw new Bad(400, 'Ese jugador no está en el catálogo.');
    const card = R.cartaDeDia(dia); if (!card) throw new Bad(500, 'No hay carta para hoy.');
    const acierto = R.esAcierto(jugador, card), todasPistas = R.pistasDe(card);
    if (c.user) {
      const r = await db.intentaReto(c.user.id, dia, jugador.name, acierto);
      if (!r.aplicado) {
        if (r.acierto || r.dichos.length >= R.MAX_INTENTOS) throw new Bad(409, 'Ya has terminado el reto de hoy.');
        throw new Bad(400, 'Ya has dicho a ese jugador.');
      }
      const intento = r.dichos.length, acabado = r.acierto || intento >= R.MAX_INTENTOS;
      if (!acabado) return json(c, { acierto: false, acabado: false, intento, jugador: jugador.name, pista: todasPistas[intento - 1] });
      const stats = R.estadisticas(await db.retosDe(c.user.id), dia);
      return json(c, { acierto: r.acierto, acabado: true, intento, jugador: jugador.name, carta: R.revelaCarta(card), pistas: todasPistas, stats, global: !V.SIN_CUENTAS ? await globalReto(dia) : null });
    }
    if (typeof b.n !== 'number' || !Number.isInteger(b.n) || b.n < 1 || b.n > R.MAX_INTENTOS) throw new Bad(400, 'El número de intento no es válido.');
    const acabado = acierto || b.n >= R.MAX_INTENTOS;
    if (!acabado) return json(c, { acierto: false, acabado: false, intento: b.n, jugador: jugador.name, pista: todasPistas[b.n - 1] });
    return json(c, { acierto, acabado: true, intento: b.n, jugador: jugador.name, carta: R.revelaCarta(card), pistas: todasPistas, global: !V.SIN_CUENTAS ? await globalReto(dia) : null });
  },
});

function send(c, code, text, type = 'text/html; charset=utf-8') {
  const h = { ...secHeaders(), 'content-type': type, 'cache-control': 'private, no-cache', vary: 'accept-encoding, cookie' };
  let b = Buffer.from(text);
  if (b.length > 1200 && /\bgzip\b/.test(c.req.headers['accept-encoding'] ?? '')) { b = gzipSync(b, { level: 5 }); h['content-encoding'] = 'gzip'; }
  h['content-length'] = b.length;
  c.res.writeHead(code, h); c.res.end(c.req.method === 'HEAD' ? undefined : b);
}
const json = (c, o, code = 200) => send(c, code, JSON.stringify(o), 'application/json; charset=utf-8');
const redirect = (c, to) => { c.res.writeHead(303, { ...secHeaders(), location: to, 'cache-control': 'no-store' }); c.res.end(); };
const cookie = (c, { token, maxAge }) => c.res.setHeader('set-cookie', `s=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isProd() ? '; Secure' : ''}`);
V.wire(send);
const kit = { Bad, body, json, redirect, limit, secHeaders };
/** Con SIN_CUENTAS=1 (la versión publicada) la colección vive en cada navegador y el servidor no guarda nada de nadie. */
const DE_CUENTAS = /^\/(?:entrar|registro|salir|cuenta|u|colecciones|coleccion\.csv|api\/(?:coleccion|precio))(?:\/|$)/;
const delBuzon = (p) => /^\/(?:api\/)?buzon(?:\/|$)/.test(p);

function serveFile(c, entry) {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    c.res.setHeader('allow', 'GET, HEAD');
    throw new Bad(405, 'Método no permitido.');
  }
  const e = loadStatic(entry);
  const etag = `"${e.hash}"`;
  const versioned = c.url.searchParams.get('v') === e.hash;
  const baseH = {
    ...(e.type.startsWith('text/html') ? secHeaders() : { 'x-content-type-options': 'nosniff' }),
    etag,
    'cache-control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
    vary: 'accept-encoding',
  };
  if (isProd() && !baseH['strict-transport-security']) baseH['strict-transport-security'] = 'max-age=31536000';
  if (etagMatch(c.req.headers['if-none-match'], etag)) {
    c.res.writeHead(304, baseH);
    return c.res.end();
  }
  const useGz = Boolean(e.gz) && /\bgzip\b/.test(c.req.headers['accept-encoding'] ?? '');
  const payload = useGz ? e.gz : e.raw;
  const h = { ...baseH, 'content-type': e.type, 'content-length': payload.length };
  if (useGz) h['content-encoding'] = 'gzip';
  c.res.writeHead(200, h);
  c.res.end(c.req.method === 'HEAD' ? undefined : payload);
}

/** eBay exige una dirección donde avisar de las cuentas que se borran para activar las claves. No guardamos nada de sus usuarios: basta con contestar. */
function avisoEbay(c) {
  if (c.req.method === 'POST') { c.req.resume(); c.res.writeHead(204, secHeaders()); return c.res.end(); }
  const reto = str(c.q.get('challenge_code')); if (c.req.method !== 'GET' || !reto || reto.length > 500) throw new Bad(400, 'Falta el código de eBay.');
  return json(c, { challengeResponse: createHash('sha256').update(reto).update(process.env.EBAY_AVISOS).update('https://inazumatracker.vercel.app/ebay/avisos').digest('hex') });
}

export const server = http.createServer(async (req, res) => {
  const c = { req, res, ip: clientIp(req) };
  try {
    c.url = new URL(req.url, 'http://x'); c.q = c.url.searchParams;
    const p = decodeURIComponent(c.url.pathname);
    if (p === '/sw.js' && files.has(p)) return serveSw(c, files.get(p));
    if (files.has(p)) return serveFile(c, files.get(p));
    if (esRuta(p) && (req.method === 'GET' || req.method === 'HEAD')) { if (await sirve(c, p)) return; throw new Bad(404, 'Esta imagen no existe.'); }
    if ((V.SIN_CUENTAS && DE_CUENTAS.test(p)) || (V.SIN_BUZON && delBuzon(p))) throw new Bad(404, 'Esta página no existe.');
    c.token = /(?:^|;\s*)s=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    c.user = await db.sessionUser(c.token);
    if (p === '/ebay/avisos' && process.env.EBAY_AVISOS) return avisoEbay(c);
    if (req.method === 'POST' && p === '/buzon/compartir') return await B.compartirSinApp(c, kit); // viene de fuera: no guarda nada
    if (req.method === 'POST') {
      checkCsrf(req);
      if (delBuzon(p)) return await B.atiende(c, p, kit);
      if (!post[p]) throw new Bad(404, 'No existe.');
      return await post[p](c);
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new Bad(405, 'Método no permitido.');
    if (get[p]) return await get[p](c);
    if (delBuzon(p)) return await B.atiende(c, p, kit);
    let m;
    if ((m = /^\/carta\/([\w-]+)$/.exec(p)) && D.cardById.has(m[1])) return V.card(await loadMine(c), D.cardById.get(m[1]), { reports: await apuntados({ id: m[1] }) });
    if ((m = /^\/set\/([\w-]+)$/.exec(p)) && D.setByCode.has(m[1])) return V.set(await loadMine(c), D.setByCode.get(m[1]));
    if ((m = /^\/u\/([^/]+)$/.exec(p))) { const u = await db.userByName(m[1]); if (u?.public) return V.profile(c, u, D.summary(await db.itemsOf(u.id)), verCol(Object.fromEntries(c.q))); }
    if ((m = /^\/u\/([^/]+)\/foto$/.exec(p))) { const u = await db.userByName(m[1]); if (u?.public) return sirveRetrato(c, u.id); }
    throw new Bad(404, 'Esta página no existe.');
  } catch (e) {
    if (res.headersSent) return res.end();
    if (!req.complete) res.setHeader('connection', 'close');
    const code = e instanceof Bad ? e.code : e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 500;
    if (code === 500) console.error(e);
    const msg = code === 500 ? 'Algo ha fallado en el servidor. Vuelve a intentarlo.' : code === 400 && !(e instanceof Bad) ? 'Dirección no válida.' : e.message;
    c.q ??= new URLSearchParams(); c.mine ??= new Map();
    const isJsonReq = (req.headers['content-type'] ?? '').startsWith('application/json') || (req.headers.accept ?? '').includes('application/json');
    const wantsJson = c.url?.pathname.startsWith('/api/') && (!c.url?.pathname.startsWith('/api/precio') || isJsonReq);
    if (wantsJson) return json(c, { error: msg }, code);
    V.error(c, code, msg);
  }
});
let closing = false;
export function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  const timer = setTimeout(() => { server.closeAllConnections?.(); db.closeDb(); process.exit(code); }, 5000);
  timer.unref();
  server.close(() => { clearTimeout(timer); db.closeDb(); process.exit(code); });
  server.closeIdleConnections?.();
}
if (import.meta.main) {
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));
  const onListen = () => console.log(`InazumaTracker en http://${HOST || 'localhost'}:${server.address().port}`);
  if (HOST) server.listen(PORT, HOST, onListen);
  else server.listen(PORT, onListen);
  setInterval(D.repasaEscaneos, 60_000).unref();
  startAutoUpdate({ reload: D.reload, avisos: db.huellaAvisos });
}
