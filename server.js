import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import * as D from './lib/data.js';
import * as db from './lib/db.js';
import * as V from './lib/views.js';

const PORT = Number(process.env.PORT || 4311);
const PROD = process.env.NODE_ENV === 'production';
const PUB = path.join(import.meta.dirname, 'public');
const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.bin': 'application/octet-stream', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const files = new Map();
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else files.set('/' + path.relative(PUB, p).replaceAll('\\', '/'), p);
  }
})(PUB);
V.setAssets((u) => `${u}?v=${createHash('sha1').update(fs.readFileSync(files.get(u))).digest('hex').slice(0, 8)}`);

const SEC = {
  'content-security-policy': "default-src 'none'; img-src 'self' data: blob: https://static.wikia.nocookie.net; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'; media-src 'self' blob:",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
};
class Bad extends Error { constructor(code, msg) { super(msg); this.code = code; } }

const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(); const h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + ms }); return; }
  if (++h.n > max) throw new Bad(429, 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.');
}
export const resetLimits = () => hits.clear();
setInterval(() => { const n = Date.now(); for (const [k, h] of hits) if (h.until < n) hits.delete(k); }, 60000).unref();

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

const get = {
  '/': (c) => V.home(c),
  '/cartas': (c) => {
    const r = D.search(c.q, c.mine); const page = Math.max(1, Math.min(200, Number(c.q.get('p')) || 1));
    return c.q.get('parcial') ? V.results(c, r, page) : V.catalog(c, r, page);
  },
  '/sets': (c) => V.setsPage(c),
  '/coleccion': (c) => V.collection(c),
  '/escanear': (c) => V.scanner(c),
  '/api/cartas.json': (c) => { c.res.setHeader('etag', D.etiqueta); if (c.req.headers['if-none-match'] === D.etiqueta) { c.res.writeHead(304, SEC); return c.res.end(); } return send(c, 200, D.escaneables, 'application/json; charset=utf-8'); },
  '/metodo': (c) => V.method(c),
  '/entrar': (c) => (c.user ? redirect(c, '/coleccion') : V.login(c, {})),
  '/registro': (c) => (c.user ? redirect(c, '/coleccion') : V.register(c, {})),
  '/cuenta': (c) => (c.user ? V.account(c) : redirect(c, '/entrar')),
  '/coleccion.csv': (c) => {
    if (!c.user) return redirect(c, '/entrar');
    c.res.setHeader('content-disposition', 'attachment; filename="inazumatracker.csv"');
    return send(c, 200, V.csv(D.summary(db.itemsOf(c.user.id))), 'text/csv; charset=utf-8');
  },
  '/api/coleccion': (c) => json(c, { items: db.itemsOf(need(c).id) }),
  '/robots.txt': (c) => send(c, 200, 'User-agent: *\nDisallow: /api/\nDisallow: /cuenta\nDisallow: /*parcial=\n', 'text/plain; charset=utf-8'),
};
const need = (c) => { if (!c.user) throw new Bad(401, 'Entra en tu cuenta para guardar esto.'); return c.user; };
const NAME = /^[\p{L}\p{N}_.-]{3,20}$/u;

const post = {
  '/entrar': async (c) => {
    const b = await body(c.req, 5000); const name = str(b.nombre).trim(); const pass = str(b.clave).slice(0, 200);
    limit(`l:${c.ip}`, 20, 6e5); limit(`l:${name.toLowerCase()}`, 8, 6e5);
    const u = await db.checkLogin(name, pass);
    if (!u) return V.login(c, { name, error: 'El nombre o la contraseña no coinciden.' }, 401);
    cookie(c, db.openSession(u.id)); return redirect(c, '/coleccion?fusionar=1');
  },
  '/registro': async (c) => {
    const b = await body(c.req, 5000); const name = str(b.nombre).trim(); const pass = str(b.clave);
    limit(`r:${c.ip}`, 10, 36e5);
    const err = {};
    if (!NAME.test(name)) err.nombre = 'Usa de 3 a 20 letras, números, puntos o guiones.';
    if (pass.length < 10 || pass.length > 200) err.clave = 'Pon al menos 10 caracteres.';
    if (Object.keys(err).length) return V.register(c, { name, err }, 422);
    const u = await db.createUser(name, pass);
    if (!u) return V.register(c, { name, err: { nombre: 'Ese nombre ya está cogido. Prueba con otro.' } }, 422);
    cookie(c, db.openSession(u.id)); return redirect(c, '/coleccion?fusionar=1');
  },
  '/salir': (c) => { db.closeSession(c.token); cookie(c, { token: '', maxAge: 0 }); return redirect(c, '/'); },
  '/cuenta/publica': async (c) => { const b = await body(c.req, 1000); db.setPublic(need(c).id, str(b.publica) === '1'); return redirect(c, '/cuenta'); },
  '/cuenta/borrar': async (c) => {
    const u = need(c); const b = await body(c.req, 1000);
    if (str(b.confirmar).trim().toLowerCase() !== u.name.toLowerCase()) return V.account(c, { error: 'Escribe tu nombre de usuario tal cual para borrar la cuenta.' }, 422);
    db.deleteUser(u.id); cookie(c, { token: '', maxAge: 0 }); return redirect(c, '/');
  },
  '/parcial/cartas': async (c) => {
    const { valid: i } = cleanItems((await body(c.req)).items); c.mine = new Map(i.map((x) => [x.card, x.qty]));
    return V.results(c, D.search(c.q, c.mine), Math.max(1, Number(c.q.get('p')) || 1));
  },
  '/parcial/resumen': async (c) => send(c, 200, V.mini(D.summary(cleanItems((await body(c.req)).items).valid))),
  '/parcial/coleccion': async (c) => { const b = await body(c.req, MAX_COLLECTION_BODY); return send(c, 200, V.collectionBody(c, D.summary(cleanItems(b.items).valid))); },
  '/api/coleccion': async (c) => {
    const u = need(c); const b = await body(c.req, 5000);
    if (typeof b.card !== 'string' || !D.cardById.has(b.card)) throw new Bad(400, 'Esa carta no existe.');
    const cur = db.itemOf(u.id, b.card);
    const i = cleanItem({ ...(cur ?? {}), ...b });
    db.putItem(u.id, i.card, i);
    return json(c, { ok: true });
  },
  '/api/coleccion/fusionar': async (c) => {
    const u = need(c); const b = await body(c.req, MAX_COLLECTION_BODY);
    const { valid, rejected } = cleanItems(b.items);
    const merged = db.mergeItems(u.id, valid);
    return json(c, { items: db.itemsOf(u.id), merged, rejected });
  },
  '/api/precio': async (c) => {
    const u = need(c); const b = await body(c.req, 5000); const card = D.cardById.get(str(b.card)); if (!card) throw new Bad(400, 'Esa carta no existe.');
    const precio = str(b.precio), tipo = str(b.tipo), sitio = str(b.sitio), fecha = str(b.fecha), enlace = str(b.enlace);
    const back = (error) => V.card(c, card, { error, form: { precio, tipo, sitio, fecha, enlace } }, 422);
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
    if (db.reportsToday(u.id) >= 30) return back('Has llegado al máximo de 30 precios al día.');
    db.addReport(u.id, { card: card.id, cents, kind: tipo, source: sitio, url, seen: fecha });
    return redirect(c, `/carta/${card.id}#precios`);
  },
  '/api/precio/borrar': async (c) => { const u = need(c); const b = await body(c.req, 1000); db.deleteReport(Number(str(b.id)) || 0, u.id); const k = D.cardById.get(str(b.card)); return redirect(c, k ? `/carta/${k.id}#precios` : '/'); },
};

function send(c, code, text, type = 'text/html; charset=utf-8') {
  const h = { ...SEC, 'content-type': type, 'cache-control': 'private, no-cache', vary: 'accept-encoding, cookie' };
  let b = Buffer.from(text);
  if (b.length > 1200 && /\bgzip\b/.test(c.req.headers['accept-encoding'] ?? '')) { b = gzipSync(b, { level: 5 }); h['content-encoding'] = 'gzip'; }
  c.res.writeHead(code, h); c.res.end(c.req.method === 'HEAD' ? undefined : b);
}
const json = (c, o, code = 200) => send(c, code, JSON.stringify(o), 'application/json; charset=utf-8');
const redirect = (c, to) => { c.res.writeHead(303, { ...SEC, location: to, 'cache-control': 'no-store' }); c.res.end(); };
const cookie = (c, { token, maxAge }) => c.res.setHeader('set-cookie', `s=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${PROD ? '; Secure' : ''}`);
V.wire(send, db);

function serveFile(c, p) {
  const b = fs.readFileSync(p); const type = MIME[path.extname(p)] ?? 'application/octet-stream';
  const h = { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': c.url.searchParams.has('v') || p.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding' };
  if (/css|javascript|svg/.test(type) && /\bgzip\b/.test(c.req.headers['accept-encoding'] ?? '')) { h['content-encoding'] = 'gzip'; c.res.writeHead(200, h); return c.res.end(gzipSync(b)); }
  c.res.writeHead(200, h); c.res.end(b);
}

export const server = http.createServer(async (req, res) => {
  const c = { req, res, ip: req.socket.remoteAddress };
  try {
    c.url = new URL(req.url, 'http://x'); c.q = c.url.searchParams;
    const p = decodeURIComponent(c.url.pathname);
    if (files.has(p)) return serveFile(c, files.get(p));
    c.token = /(?:^|;\s*)s=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    c.user = db.sessionUser(c.token);
    c.items = c.user ? db.itemsOf(c.user.id) : [];
    c.mine = new Map(c.items.map((i) => [i.card, i.qty]));
    if (req.method === 'POST') {
      const o = req.headers.origin; // sin Origin propio no se acepta ningún cambio (CSRF)
      if (!o || URL.parse(o)?.host !== req.headers.host) throw new Bad(403, 'Petición de otro sitio.');
      if (!post[p]) throw new Bad(404, 'No existe.');
      return await post[p](c);
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new Bad(405, 'Método no permitido.');
    if (get[p]) return await get[p](c);
    let m;
    if ((m = /^\/carta\/([\w-]+)$/.exec(p)) && D.cardById.has(m[1])) return V.card(c, D.cardById.get(m[1]), {});
    if ((m = /^\/set\/([\w-]+)$/.exec(p)) && D.setByCode.has(m[1])) return V.set(c, D.setByCode.get(m[1]));
    if ((m = /^\/u\/([^/]+)$/.exec(p))) { const u = db.userByName(m[1]); if (u?.public) return V.profile(c, u, D.summary(db.itemsOf(u.id))); }
    throw new Bad(404, 'Esta página no existe.');
  } catch (e) {
    if (res.headersSent) return res.end();
    if (!req.complete) res.setHeader('connection', 'close');
    const code = e instanceof Bad ? e.code : e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 500;
    if (code === 500) console.error(e);
    const msg = code === 500 ? 'Algo ha fallado en el servidor. Vuelve a intentarlo.' : code === 400 && !(e instanceof Bad) ? 'Dirección no válida.' : e.message;
    c.q ??= new URLSearchParams(); c.mine ??= new Map(); c.items ??= [];
    if (c.url?.pathname.startsWith('/api/')) return json(c, { error: msg }, code);
    V.error(c, code, msg);
  }
});
if (import.meta.main) server.listen(PORT, () => console.log(`InazumaTracker en http://localhost:${PORT}`));
