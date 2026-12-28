import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazumatracker-'));
process.env.DB_PATH = path.join(dir, 't.db');
const { server, resetLimits, hitsSize, MAX_HITS } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');
const { csv, collectionBody } = await import('../lib/views.js');
/** Los escaneos no están en git: en una copia recién bajada no se puede comprobar qué cartas tienen imagen. */
const CON_ESCANEOS = fs.existsSync(path.join(import.meta.dirname, '..', 'data', 'escaneos'));
let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = (u, cookie) => fetch(base + u, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const form = (u, data, { cookie, origin = base } = {}) => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin && { origin }), ...(cookie && { cookie }) }, body: new URLSearchParams(data) });
const api = (u, data, cookie, origin = base) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(cookie && { cookie }) }, body: JSON.stringify(data) });
const signup = async (nombre) => { const r = await form('/registro', { nombre, clave: 'contrasena-larga' }); assert.equal(r.status, 303); return r.headers.get('set-cookie').split(';')[0]; };

test('todas las páginas responden y no dejan huecos en la plantilla', async () => {
  const urls = ['/', '/cartas', '/sets', '/coleccion', '/metodo', '/entrar', '/registro', ...D.sets.map((s) => `/set/${s.code}`), ...D.cards.filter((c, i) => (i % 40 === 0 || c.price?.k === "l")).map((c) => `/carta/${c.id}`)];
  for (const u of urls) { const r = await get(u); const t = await r.text(); assert.equal(r.status, 200, u); assert.doesNotMatch(t.replace(/<script[\s\S]*?<\/script>/g, ''), /undefined|\[object|NaN|>null</, u); }
  assert.equal((await get('/carta/nada')).status, 404); assert.equal((await get('/%E0%A4%A')).status, 400);
});
test('búsqueda por nombre español, japonés, sin acentos y por código impreso', () => {
  const s = (q) => D.search(new URLSearchParams(q)).found.map((c) => c.id);
  assert.ok(s('q=mark evans').includes('1-1-001')); assert.ok(s('q=円堂').includes('1-1-001')); assert.ok(s('q=ade kebe').includes('IGS-05-008'));
  assert.deepEqual(s('q=IG-15 043/080'), ['IG-15-043']); assert.ok(s('q=IG-15 043').includes('IG-15-043')); assert.ok(s('q=001/100').includes('1-1-001'));
  const caras = D.search(new URLSearchParams('orden=caras&precio=real')).found; assert.ok(caras[0].value >= caras[1].value); assert.ok(caras.every((c) => c.price.k !== 'r'));
});
test('la entrada del usuario se escapa', async () => {
  const t = await (await get('/cartas?q=%22%3E%3Cscript%3Ealert(1)%3C/script%3E')).text(); assert.doesNotMatch(t, /<script>alert/);
});
test('cuenta: alta, guardado, cambio parcial, fusión, CSV y privacidad', async () => {
  assert.equal((await form('/registro', { nombre: 'a', clave: 'corta' })).status, 422);
  const ck = await signup('Endou'); assert.equal((await form('/registro', { nombre: 'endou', clave: 'contrasena-larga' })).status, 422);
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 2, cond: 'NM', paid: 350, note: '=HYPERLINK("x")' }, ck)).status, 200);
  await api('/api/coleccion', { card: '1-1-001', qty: 3 }, ck);
  let { items } = await (await get('/api/coleccion', ck)).json();
  assert.deepEqual({ ...items[0] }, { card: '1-1-001', qty: 3, cond: 'NM', paid: 350, note: '=HYPERLINK("x")' });
  const f = await (await api('/api/coleccion/fusionar', { items: [{ card: '1-1-001', qty: 9, cond: 'PL', paid: 100, note: 'otra' }, { card: '1-1-002', qty: 1 }, { card: 'falsa', qty: 1 }] }, ck)).json();
  assert.equal(f.merged, 2); assert.equal(f.rejected, 1);
  assert.deepEqual(Object.fromEntries(f.items.map((i) => [i.card, i.qty])), { '1-1-001': 9, '1-1-002': 1 });
  assert.deepEqual({ ...f.items.find((i) => i.card === '1-1-001') }, { card: '1-1-001', qty: 9, cond: 'NM', paid: 350, note: '=HYPERLINK("x")' });
  assert.match(await (await get('/coleccion.csv', ck)).text(), /'=HYPERLINK/);
  assert.equal((await get('/u/Endou')).status, 404); await form('/cuenta/publica', { publica: '1' }, { cookie: ck });
  const pub = await (await get('/u/Endou')).text(); assert.match(pub, /Mark Evans/); assert.doesNotMatch(pub, /3,50|HYPERLINK/);
  assert.match(await (await get('/cartas?tengo=repe', ck)).text(), />1 carta</);
  for (const bad of [{ card: 'x', qty: 1 }, { card: '1-1-001', qty: -1 }, { card: '1-1-001', qty: 1.5 }, { card: '1-1-001', qty: 1, paid: 'x' }]) assert.equal((await api('/api/coleccion', bad, ck)).status, 400);
  await api('/api/coleccion', { card: '1-1-002', qty: 0 }, ck); assert.equal((await (await get('/api/coleccion', ck)).json()).items.length, 1);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'otro', clave: 'contrasena-larga' }, { cookie: ck })).status, 422);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'Endou', clave: 'incorrecta' }, { cookie: ck })).status, 422);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'Endou' }, { cookie: ck })).status, 422);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'Endou', clave: 'contrasena-larga' }, { cookie: ck })).status, 303); assert.equal((await get('/api/coleccion', ck)).status, 401);
  assert.equal(db.prepare('SELECT count(*) n FROM items').get().n, 0);
});
test('no se aceptan cambios desde otra web ni sin sesión', async () => {
  const ck = await signup('Gouenji');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck, 'https://malo.example')).status, 403);
  assert.equal((await form('/salir', {}, { cookie: ck, origin: null })).status, 403);
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 })).status, 401);
  for (let i = 0; i < 8; i++) assert.equal((await form('/entrar', { nombre: 'Gouenji', clave: 'mal' })).status, 401);
  assert.equal((await form('/entrar', { nombre: 'Gouenji', clave: 'contrasena-larga' })).status, 429);
});
test('precios de usuarios: validación, enlace y borrado propio', async () => {
  const ck = await signup('Kidou'); const ok = { card: 'FF-001', precio: '12,50', tipo: 'venta', sitio: 'Wallapop', fecha: '2026-01-10', enlace: 'https://es.wallapop.com/item/x' };
  assert.ok(D.cardById.has('FF-001'));
  for (const bad of [{ precio: 'x' }, { precio: '0' }, { fecha: '2999-01-01' }, { sitio: 'Otra' }, { enlace: 'https://wallapop.com.malo.example/' }, { enlace: 'javascript:alert(1)' }]) assert.equal((await form('/api/precio', { ...ok, ...bad }, { cookie: ck })).status, 422, JSON.stringify(bad));
  assert.equal((await form('/api/precio', ok, { cookie: ck })).status, 303);
  assert.match(await (await get('/carta/FF-001')).text(), /12,50\u00a0€[\s\S]*visto por Kidou/);
  const { id } = db.prepare('SELECT id FROM reports').get(); const otro = await signup('Fubuki');
  const rOther = await form('/api/precio/borrar', { id, card: 'FF-001' }, { cookie: otro });
  assert.equal(rOther.status, 404); assert.match(rOther.headers.get('content-type'), /text\/html/);
  assert.equal(db.prepare('SELECT count(*) n FROM reports').get().n, 1);
  await form('/api/precio/borrar', { id, card: 'FF-001' }, { cookie: ck }); assert.equal(db.prepare('SELECT count(*) n FROM reports').get().n, 0);
});
test('invitados: la colección se dibuja con lo que manda el navegador', async () => {
  const items = [{ card: '1-1-001', qty: 2 }, { card: 'IG-08-005', qty: 1 }]; const c = (id) => D.cardById.get(id).value;
  const t = await (await api('/parcial/coleccion', { items })).text(); assert.ok(t.includes(new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(c('1-1-001') * 2 + c('IG-08-005'))));
  assert.match(await (await api('/parcial/cartas?tengo=sile', { items })).text(), />2 cartas</);
});
test('datos: ids únicos, sets conocidos y precios coherentes', () => {
  assert.equal(new Set(D.cards.map((c) => c.id)).size, D.cards.length);
  for (const c of D.cards) { assert.ok(D.setByCode.has(c.set)); assert.ok(c.img.length, c.id); if (c.price) assert.ok(c.value > 0 && ['v', 'o', 'l', 'r'].includes(c.price.k)); }
});
test('las estimaciones no parecen ventas: llevan ~ y su etiqueta', async () => {
  for (const [k, tag, est] of [['v', 'vendida', false], ['o', 'en venta', false], ['l', 'estimado por lote', true], ['r', 'orientativo', true]]) {
    const c = D.cards.find((x) => x.price?.k === k && !x.price.tope_oferta); const t = await (await get(`/carta/${c.id}`)).text(); const box = t.slice(t.indexOf('<p class="value'), t.indexOf('</p>', t.indexOf('<p class="value')));
    assert.match(box, new RegExp(`pk-${k}">${tag}<`)); assert.equal(box.includes('~'), est, c.id);
  }
});
test('la portada y la ficha llevan la carta en 3D y ya no hay retratos', async () => {
  for (const u of ['/', '/carta/1-1-001', '/sets', '/set/1-1']) { const t = await (await get(u)).text(); assert.doesNotMatch(t, /sprite|transparent/); if (!u.startsWith('/set')) assert.match(t, /class="c3d /); }
  assert.match(await (await get('/carta/2-4-01')).text(), /data-dorso="(?:https:|\/img\/carta\/2-4-01-1-)/); // con dos caras escaneadas, detras va la segunda
  for (const s of ['ie', 'go', 'ep']) assert.equal((await get(`/img/dorso-${s}.svg`)).status, 200);
});
test('fechas imposibles en /api/precio dan 422 y day() protege fechas malas guardadas', async () => {
  const ck = await signup('FechasUser');
  const ok = { card: 'FF-002', precio: '9,00', tipo: 'venta', sitio: 'eBay', fecha: '2025-02-30' };
  for (const fecha of ['2025-02-30', '2025-99-99', '2023-02-29', '2025-04-31']) {
    assert.equal((await form('/api/precio', { ...ok, fecha }, { cookie: ck })).status, 422, fecha);
  }
  const u = db.prepare('SELECT id FROM users WHERE name = ?').get('FechasUser');
  db.prepare('INSERT INTO reports(user_id, card, cents, kind, source, seen) VALUES(?, ?, ?, ?, ?, ?)').run(u.id, 'FF-002', 500, 'venta', 'eBay', '2025-99-99');
  const r = await get('/carta/FF-002');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /2025-99-99/);
});
test('guardados solapados en /api/coleccion no pierden campos', async () => {
  const ck = await signup('SolapaUser');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck)).status, 200);
  const { port } = server.address();
  const slow = (payload, ms) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/coleccion', method: 'POST', headers: { 'content-type': 'application/json', cookie: ck, origin: base } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.write(payload.slice(0, 6));
    setTimeout(() => req.end(payload.slice(6)), ms);
  });
  const codes = await Promise.all([
    slow(JSON.stringify({ card: '1-1-001', qty: 1, cond: 'NM' }), 20),
    slow(JSON.stringify({ card: '1-1-001', qty: 1, note: 'conservada' }), 70),
  ]);
  assert.deepEqual(codes, [200, 200]);
  const { items } = await (await get('/api/coleccion', ck)).json();
  assert.deepEqual({ ...items[0] }, { card: '1-1-001', qty: 1, cond: 'NM', paid: null, note: 'conservada' });
});
test('fusión conserva mayor cantidad, rellena vacíos, no pisa llenos y acepta hasta 2 MB', async () => {
  const ck = await signup('FusionUser');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 4, cond: 'EX', paid: null, note: '' }, ck)).status, 200);
  const res = await (await api('/api/coleccion/fusionar', {
    items: [
      { card: '1-1-001', qty: 2, cond: 'PL', paid: 250, note: 'rellenada' },
      { card: '1-1-002', qty: 3, cond: 'NM', paid: 0, note: 'nueva' },
      { card: 'inexistente', qty: 1 },
    ],
  }, ck)).json();
  assert.equal(res.merged, 2); assert.equal(res.rejected, 1);
  assert.deepEqual({ ...res.items.find((i) => i.card === '1-1-001') }, { card: '1-1-001', qty: 4, cond: 'EX', paid: 250, note: 'rellenada' });
  assert.deepEqual({ ...res.items.find((i) => i.card === '1-1-002') }, { card: '1-1-002', qty: 3, cond: 'NM', paid: 0, note: 'nueva' });
  const big = D.cards.slice(0, 2600).map((c) => ({ card: c.id, qty: 1, cond: 'NM', paid: 100, note: 'x'.repeat(180) }));
  const payload = JSON.stringify({ items: big });
  assert.ok(payload.length > 500_000 && payload.length < 2 * 1024 * 1024);
  const rParcial = await fetch(base + '/parcial/coleccion', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: payload });
  assert.equal(rParcial.status, 200);
  const rMerge = await fetch(base + '/api/coleccion/fusionar', { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie: ck }, body: payload });
  assert.equal(rMerge.status, 200);
  const rResumen = await fetch(base + '/parcial/resumen', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: payload });
  assert.equal(rResumen.status, 200);
  const rTope = await fetch(base + '/parcial/resumen', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ items: [], relleno: 'x'.repeat(2 * 1024 * 1024) }) }); assert.equal(rTope.status, 413, 'por encima de 2 MB se sigue rechazando');
});
test('CSV neutraliza fórmulas con espacios o \\r, entrecomilla \\r y limpia saltos de nota', async () => {
  resetLimits();
  const ck = await signup('CsvUser');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1, note: ' =1+1\r\nsegunda' }, ck)).status, 200);
  const { items } = await (await get('/api/coleccion', ck)).json();
  assert.equal(items[0].note, ' =1+1 segunda');
  const text = await (await get('/coleccion.csv', ck)).text();
  assert.match(text, /;' =1\+1 segunda/);
  const rawCsv = csv({ rows: [{ c: { ...D.cardById.get('1-1-001'), name: 'A\rB' }, qty: 1, cond: '', paid: null, note: '\r=CMD()' }] });
  assert.match(rawCsv, /"A\rB"/);
  assert.match(rawCsv, /;' =CMD\(\)/);
});
test('JSON null, no objeto, tipos incorrectos y qty:"" dan 400 sin modificar nada', async () => {
  const ck = await signup('JsonUser');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 2, cond: 'NM', paid: 300, note: 'ok' }, ck)).status, 200);
  const rawPost = (u, body) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie: ck }, body });
  for (const raw of ['null', '[]', '123', '"texto"', 'true']) {
    assert.equal((await rawPost('/api/coleccion', raw)).status, 400, raw);
    assert.equal((await rawPost('/parcial/coleccion', raw)).status, 400, raw);
    assert.equal((await rawPost('/api/coleccion/fusionar', raw)).status, 400, raw);
  }
  for (const bad of [
    { card: '1-1-001', qty: '' },
    { card: '1-1-001', qty: null },
    { card: '1-1-001', qty: false },
    { card: '1-1-001', qty: '2' },
    { card: '1-1-001', qty: 2, cond: 123 },
    { card: '1-1-001', qty: 2, cond: 'MALA' },
    { card: '1-1-001', qty: 2, paid: '' },
    { card: '1-1-001', qty: 2, paid: false },
    { card: '1-1-001', qty: 2, note: { a: 1 } },
  ]) {
    assert.equal((await api('/api/coleccion', bad, ck)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await api('/parcial/coleccion', { items: 'no-array' }, ck)).status, 400);
  const { items } = await (await get('/api/coleccion', ck)).json();
  assert.deepEqual({ ...items[0] }, { card: '1-1-001', qty: 2, cond: 'NM', paid: 300, note: 'ok' });
});
test('CSRF exige Host, Origin válido y mismo esquema; HSTS solo en producción', async () => {
  resetLimits();
  const ck = await signup('CsrfUser');
  const { port } = server.address();
  // HTTP localhost y Wi-Fi funcionan en dev
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck, base)).status, 200);
  const wifiRes = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/coleccion', method: 'POST', headers: { host: '192.168.1.50:4311', origin: 'http://192.168.1.50:4311', 'content-type': 'application/json', cookie: ck } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end(JSON.stringify({ card: '1-1-001', qty: 1 }));
  });
  assert.equal(wifiRes, 200);
  // Esquema distinto, Origin null o inválido -> 403
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck, `https://127.0.0.1:${port}`)).status, 403);
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck, 'null')).status, 403);
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 1 }, ck, `${base}/extra`)).status, 403);
  // Sin cabecera Host (HTTP/1.0 crudo con Origin inválido, antes saltaba CSRF por undefined === undefined) -> 403
  const noHost = await new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1', () => s.end('POST /salir HTTP/1.0\r\nOrigin: no-es-url\r\nContent-Length: 0\r\n\r\n'));
    let raw = ''; s.on('data', (d) => { raw += d; }); s.on('end', () => resolve(Number(raw.split(' ')[1]))); s.on('error', reject);
  });
  assert.equal(noHost, 403);
  // Detrás de proxy HTTPS con TRUST_PROXY=1
  process.env.TRUST_PROXY = '1';
  try {
    const proxyOk = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/coleccion', method: 'POST', headers: { host: 'inazuma.example', origin: 'https://inazuma.example', 'x-forwarded-proto': 'https', 'content-type': 'application/json', cookie: ck } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end(JSON.stringify({ card: '1-1-001', qty: 1 }));
    });
    assert.equal(proxyOk, 200);
    const proxyHttpBad = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/coleccion', method: 'POST', headers: { host: 'inazuma.example', origin: 'http://inazuma.example', 'x-forwarded-proto': 'https', 'content-type': 'application/json', cookie: ck } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end(JSON.stringify({ card: '1-1-001', qty: 1 }));
    });
    assert.equal(proxyHttpBad, 403);
  } finally { delete process.env.TRUST_PROXY; }
  // HSTS solo en producción
  assert.equal((await get('/')).headers.get('strict-transport-security'), null);
  process.env.NODE_ENV = 'production';
  try {
    assert.match((await get('/')).headers.get('strict-transport-security') ?? '', /max-age=/);
    assert.match((await get('/icon.svg')).headers.get('strict-transport-security') ?? '', /max-age=/);
  } finally { delete process.env.NODE_ENV; }
});
test('límite de intentos por IP+nombre, TRUST_PROXY=1, mapa acotado y /parcial/*', async () => {
  resetLimits();
  await signup('LimiteUser');
  const postLogin = (ip, clave) => fetch(base + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: new URLSearchParams({ nombre: 'LimiteUser', clave }) });
  // Sin TRUST_PROXY=1, X-Forwarded-For se ignora
  for (let i = 0; i < 8; i++) assert.equal((await postLogin(`10.0.0.${i}`, 'mal')).status, 401);
  assert.equal((await postLogin('10.0.0.99', 'contrasena-larga')).status, 429);
  // Con TRUST_PROXY=1, 8 fallos de una IP no bloquean a otra IP
  resetLimits();
  process.env.TRUST_PROXY = '1';
  try {
    for (let i = 0; i < 8; i++) assert.equal((await postLogin('203.0.113.1', 'mal')).status, 401);
    assert.equal((await postLogin('203.0.113.1', 'contrasena-larga')).status, 429);
    assert.equal((await postLogin('203.0.113.2', 'contrasena-larga')).status, 303);
    // Tope global más alto por nombre (40 intentos repartidos en varias IPs)
    resetLimits();
    for (let ip = 1; ip <= 5; ip++) {
      for (let k = 0; k < 8; k++) assert.equal((await postLogin(`198.51.100.${ip}`, 'mal')).status, 401);
    }
    assert.equal((await postLogin('198.51.100.99', 'contrasena-larga')).status, 429);
  } finally { delete process.env.TRUST_PROXY; }
  // /parcial/* limitado
  resetLimits();
  for (let i = 0; i < 60; i++) assert.equal((await api('/parcial/resumen', { items: [] })).status, 200);
  assert.equal((await api('/parcial/resumen', { items: [] })).status, 429);
  assert.ok(hitsSize() <= MAX_HITS);
  resetLimits();
});
test('sesiones: entrar revoca cookie previa y cerrar todas las sesiones', async () => {
  resetLimits();
  const ck1 = await signup('SesUser');
  const r2 = await form('/entrar', { nombre: 'SesUser', clave: 'contrasena-larga' });
  assert.equal(r2.status, 303);
  const ck2 = r2.headers.get('set-cookie').split(';')[0];
  // Re-entrar enviando ck1 revoca ck1 pero mantiene ck2
  const r3 = await form('/entrar', { nombre: 'SesUser', clave: 'contrasena-larga' }, { cookie: ck1 });
  assert.equal(r3.status, 303);
  const ck3 = r3.headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/coleccion', ck1)).status, 401);
  assert.equal((await get('/api/coleccion', ck2)).status, 200);
  assert.equal((await get('/api/coleccion', ck3)).status, 200);
  // Cerrar todas las sesiones revoca ck2 y ck3
  assert.equal((await form('/cuenta/salir-todas', {}, { cookie: ck3 })).status, 303);
  assert.equal((await get('/api/coleccion', ck2)).status, 401);
  assert.equal((await get('/api/coleccion', ck3)).status, 401);
});
test('SQLite: busy_timeout, índice items(user_id, updated) y cierre limpio', async () => {
  const bt = db.prepare('PRAGMA busy_timeout').get();
  assert.ok(bt.timeout >= 5000);
  const idxs = db.prepare('PRAGMA index_list(items)').all();
  assert.ok(idxs.some((i) => i.name === 'items_user_updated'));
  const cols = db.prepare('PRAGMA index_info(items_user_updated)').all().map((c) => c.name);
  assert.deepEqual(cols, ['user_id', 'updated']);
  // Arranque y cierre limpio en proceso hijo con DB temporal
  const subDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-sig-'));
  try {
    const child = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'server.js')], {
      env: { ...process.env, PORT: '0', DB_PATH: path.join(subDir, 'sig.db') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => { if (String(d).includes('InazumaTracker')) resolve(); });
      child.once('error', reject);
      child.once('exit', (c) => reject(new Error(`Salió antes: ${c}`)));
    });
    child.kill('SIGTERM');
    const code = await new Promise((resolve) => child.once('exit', (c, sig) => resolve(c ?? sig)));
    assert.ok(code === 0 || code === 'SIGTERM');
  } finally { fs.rmSync(subDir, { recursive: true, force: true }); }
});
test('estáticos: solo GET/HEAD, HEAD sin cuerpo, gzip y tablas sin prototipo', async () => {
  assert.equal((await fetch(base + '/icon.svg', { method: 'POST' })).status, 405);
  assert.equal((await fetch(base + '/icon.svg', { method: 'DELETE' })).status, 405);
  const { port } = server.address();
  const head = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/css/app.css', method: 'HEAD', headers: { 'accept-encoding': 'gzip' } }, (res) => {
      let bytes = 0; res.on('data', (d) => { bytes += d.length; });
      res.on('end', () => resolve({ status: res.statusCode, bytes, ce: res.headers['content-encoding'], cl: Number(res.headers['content-length']) }));
    });
    req.on('error', reject); req.end();
  });
  assert.equal(head.status, 200); assert.equal(head.bytes, 0); assert.equal(head.ce, 'gzip'); assert.ok(head.cl > 0);
  // Prototipos en rutas y filtros
  assert.equal((await get('/toString')).status, 404);
  assert.equal((await get('/constructor')).status, 404);
  assert.equal((await get('/cartas?orden=constructor&tengo=toString&serie=__proto__')).status, 200);
  // Ordenación por nombre con Collator
  const byName = D.search(new URLSearchParams('orden=nombre')).found;
  assert.equal(byName.length, D.cards.length);
  // Lazy items: /metodo con sesión no incrusta data-mine
  resetLimits();
  const ck = await signup('PerfUser');
  assert.equal((await api('/api/coleccion', { card: '1-1-001', qty: 2 }, ck)).status, 200);
  const metHtml = await (await get('/metodo', ck)).text();
  assert.match(metHtml, /data-user="PerfUser"/);
  assert.doesNotMatch(metHtml, /data-mine=/);
});
test('formularios /api/precio* devuelven HTML en errores y 404 al borrar aviso ajeno', async () => {
  const noAuth = await form('/api/precio', { card: 'FF-001' });
  assert.equal(noAuth.status, 401); assert.match(noAuth.headers.get('content-type'), /text\/html/);
  const noAuthDel = await form('/api/precio/borrar', { id: '999', card: 'FF-001' });
  assert.equal(noAuthDel.status, 401); assert.match(noAuthDel.headers.get('content-type'), /text\/html/);
  resetLimits();
  const ck = await signup('PrecioHtmlUser');
  const badCard = await form('/api/precio', { card: 'inexistente' }, { cookie: ck });
  assert.equal(badCard.status, 400); assert.match(badCard.headers.get('content-type'), /text\/html/);
  const notFoundDel = await form('/api/precio/borrar', { id: '999999', card: 'FF-001' }, { cookie: ck });
  assert.equal(notFoundDel.status, 404); assert.match(notFoundDel.headers.get('content-type'), /text\/html/);
});
test('paginación decimal, sets con variantes, Valen ahora, Mercari en /metodo y Ángel/ángel', async () => {
  // Paginación decimal
  const pHtml = await (await get('/cartas?p=1.5')).text();
  assert.doesNotMatch(pHtml, /Página 1\.5|p=0\.5|p=2\.5/);
  assert.match(pHtml, /aria-current="page" aria-label="Página 1"/);
  // Sets con variantes (IG-08 tiene 78 cartas: 68 base + 10 variantes)
  const ig08 = D.cardsOf.get('IG-08').map((c) => ({ card: c.id, qty: 1, cond: '', paid: null, note: '' }));
  const colVar = collectionBody({ user: null, items: [], mine: new Map() }, D.summary(ig08), { orden: 'set' });
  assert.doesNotMatch(colVar, /78<\/b> de 68/);
  assert.match(colVar, /<b data-have>68<\/b> de 68 y 10 variantes/); assert.match(colVar, /class="pagina is-full"/);
  // Valen ahora no cuenta cartas pagadas sin precio
  const unpricedId = D.cards.find((c) => c.value == null).id;
  const pricedCard = D.cards.find((c) => c.value != null);
  const sumOnlyUnpriced = D.summary([{ card: unpricedId, qty: 1, cond: '', paid: 1000, note: '' }]);
  assert.equal(sumOnlyUnpriced.paidOn, 1); assert.equal(sumOnlyUnpriced.paidPriced, 0);
  const htmlOnlyUnpriced = collectionBody({ user: null, items: [], mine: new Map() }, sumOnlyUnpriced);
  assert.doesNotMatch(htmlOnlyUnpriced, /Valen ahora/);
  const sumMixed = D.summary([
    { card: unpricedId, qty: 1, cond: '', paid: 1000, note: '' },
    { card: pricedCard.id, qty: 1, cond: '', paid: 500, note: '' },
  ]);
  assert.equal(sumMixed.paidOn, 2); assert.equal(sumMixed.paidPriced, 1); assert.equal(sumMixed.paidValue, pricedCard.value);
  const htmlMixed = collectionBody({ user: null, items: [], mine: new Map() }, sumMixed);
  assert.match(htmlMixed, /Valen ahora \(1 con precio\)/);
  // Mercari Japón aparece una sola vez en /metodo
  const mHtml = await (await get('/metodo')).text();
  assert.equal((mHtml.match(/<th scope="row">Mercari Japón<\/th>/g) ?? []).length, 1);
  // Nombres con mayúsculas acentuadas (Ángel / ángel)
  resetLimits();
  assert.equal((await form('/registro', { nombre: 'Ángel', clave: 'contrasena-larga' })).status, 303);
  assert.equal((await form('/registro', { nombre: 'ángel', clave: 'contrasena-larga' })).status, 422);
  assert.equal((await form('/registro', { nombre: 'A\u0301ngel', clave: 'contrasena-larga' })).status, 422);
  assert.equal((await form('/entrar', { nombre: 'ángel', clave: 'contrasena-larga' })).status, 303);
});
test('migración segura de base de datos creada con el esquema antiguo y variable HOST', async () => {
  const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-mig-'));
  const migDbPath = path.join(migDir, 'old.db');
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const oldDb = new DatabaseSync(migDbPath);
    oldDb.exec(`
      CREATE TABLE users(
        id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL,
        public INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
      CREATE TABLE items(
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
        qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 999), cond TEXT NOT NULL DEFAULT '', paid INTEGER, note TEXT NOT NULL DEFAULT '',
        updated TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(user_id, card));
      CREATE TABLE reports(
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000), kind TEXT NOT NULL CHECK(kind IN ('venta','oferta')),
        source TEXT NOT NULL, url TEXT, seen TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now')));
    `);
    oldDb.prepare('INSERT INTO users(name, pass) VALUES(?, ?)').run('Ángel', 'dummy.hash');
    oldDb.prepare('INSERT INTO items(user_id, card, qty) VALUES(1, ?, 2)').run('1-1-001');
    oldDb.close();

    // Abrir la BD antigua con el código nuevo en un proceso limpio (con HOST=127.0.0.1)
    const child = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'server.js')], {
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DB_PATH: migDbPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = await new Promise((resolve, reject) => {
      let buf = '';
      child.stdout.on('data', (d) => { buf += d; if (buf.includes('InazumaTracker')) resolve(buf); });
      child.stderr.on('data', (d) => { buf += d; });
      child.once('error', reject);
      child.once('exit', (c) => reject(new Error(`Salió con ${c}: ${buf}`)));
    });
    assert.match(out, /http:\/\/127\.0\.0\.1:\d+/);
    const portMatch = /:(\d+)/.exec(out);
    const childBase = `http://127.0.0.1:${portMatch[1]}`;
    const rDup = await fetch(childBase + '/registro', {
      method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: childBase },
      body: new URLSearchParams({ nombre: 'ángel', clave: 'contrasena-larga' }),
    });
    assert.equal(rDup.status, 422);
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));

    const checkDb = new DatabaseSync(migDbPath);
    assert.equal(checkDb.prepare('SELECT name_key FROM users WHERE name = ?').get('Ángel').name_key, 'ángel');
    assert.equal(checkDb.prepare('SELECT qty FROM items WHERE user_id = 1 AND card = ?').get('1-1-001').qty, 2);
    assert.ok(checkDb.prepare('PRAGMA index_list(items)').all().some((i) => i.name === 'items_user_updated'));
    checkDb.close();
  } finally { fs.rmSync(migDir, { recursive: true, force: true }); }
});
test('PWA: manifest, iconos PNG 192/512/maskable, sw.js versionado y offline.html con CSP estricta', async () => {
  // Manifest
  const rm = await get('/manifest.webmanifest');
  assert.equal(rm.status, 200);
  assert.match(rm.headers.get('content-type'), /application\/manifest\+json/);
  const manifest = await rm.json();
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  // Validar PNG reales (firma + dimensiones IHDR)
  for (const ic of manifest.icons) {
    const r = await get(ic.src);
    assert.equal(r.status, 200, ic.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
    const buf = Buffer.from(await r.arrayBuffer());
    assert.deepEqual(buf.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ic.src);
    const [w, h] = ic.sizes.split('x').map(Number);
    assert.equal(buf.readUInt32BE(16), w, `${ic.src} width`);
    assert.equal(buf.readUInt32BE(20), h, `${ic.src} height`);
  }
  // Service Worker versionado, lista dinámica desde public/ y no-cache + ETag
  const rsw = await get('/sw.js');
  assert.equal(rsw.status, 200);
  assert.match(rsw.headers.get('content-type'), /text\/javascript/);
  assert.equal(rsw.headers.get('cache-control'), 'no-cache');
  const swEtag = rsw.headers.get('etag');
  assert.ok(swEtag);
  assert.equal((await fetch(base + '/sw.js', { headers: { 'if-none-match': swEtag } })).status, 304);
  const swText = await rsw.text();
  assert.doesNotMatch(swText, /__SW_VERSION__|__SW_SHELL__/);
  assert.match(swText, /inazuma-shell-/);
  assert.match(swText, /SKIP_WAITING/);
  const shellMatch = /const SHELL_URLS = (\[.*?\]);/.exec(swText);
  assert.ok(shellMatch, 'SHELL_URLS debe generarse desde public/');
  const shellUrls = JSON.parse(shellMatch[1]);
  for (const needed of ['/offline.html', '/manifest.webmanifest', '/js/app.js', '/js/pwa.js', '/js/offline.js', '/js/escaner.js', '/js/lector.js', '/js/red.js', '/js/lector-worker.js', '/css/app.css', '/fonts/archivo.woff2']) {
    assert.ok(shellUrls.includes(needed), `Falta ${needed} en SHELL_URLS`);
  }
  assert.ok(!shellUrls.includes('/sw.js'));
  assert.ok(shellUrls.every((u) => !u.includes('?v=')), 'SHELL_URLS no debe incluir ?v=');
  assert.equal((await fetch(base + '/sw.js', { method: 'POST' })).status, 405);
  // Estáticos sin ?v= llevan ETag + no-cache + 304; immutable solo con ?v= correcta
  const rApp = await get('/js/app.js');
  assert.equal(rApp.status, 200);
  assert.equal(rApp.headers.get('cache-control'), 'no-cache');
  const appEtag = rApp.headers.get('etag');
  assert.ok(appEtag && /^"[0-9a-f]{8}"$/.test(appEtag));
  assert.equal((await fetch(base + '/js/app.js', { headers: { 'if-none-match': appEtag } })).status, 304);
  const appHash = appEtag.slice(1, -1);
  const rWrongV = await get('/js/app.js?v=incorrecta');
  assert.equal(rWrongV.status, 200);
  assert.equal(rWrongV.headers.get('cache-control'), 'no-cache');
  const rGoodV = await get(`/js/app.js?v=${appHash}`);
  assert.equal(rGoodV.status, 200);
  assert.equal(rGoodV.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const rFont = await get('/fonts/archivo.woff2');
  assert.equal(rFont.status, 200);
  assert.equal(rFont.headers.get('cache-control'), 'no-cache');
  assert.ok(rFont.headers.get('etag'));
  // El escáner también tiene que estar entero en la carcasa: página, estilos y pesos de la red
  assert.equal((await get('/escanear')).status, 200);
  for (const u of ['/css/escaner.css', '/datos/lector.bin', '/js/carta3d.js']) assert.ok(shellUrls.includes(u), `Falta ${u} en SHELL_URLS`);
  // Página sin conexión con CSP estricta y sin scripts inline
  const roff = await get('/offline.html');
  assert.equal(roff.status, 200);
  assert.match(roff.headers.get('content-security-policy') ?? '', /script-src 'self'/);
  const offHtml = await roff.text();
  assert.doesNotMatch(offHtml, /<script(?![^>]*\bsrc=)/i);
  assert.match(offHtml, /\/js\/offline\.js/);
  // La portada enlaza manifest y carga /js/app.js y /js/pwa.js SIN ?v=, CSS con ?v= correcta
  const homeHtml = await (await get('/')).text();
  assert.match(homeHtml, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(homeHtml, /<script src="\/js\/app\.js" type="module"><\/script>/);
  assert.match(homeHtml, /<script src="\/js\/pwa\.js" type="module" fetchpriority="low"><\/script>/);
  assert.doesNotMatch(homeHtml, /\/js\/app\.js\?v=/);
  assert.match(homeHtml, /\/css\/app\.css\?v=[0-9a-f]{8}/);
  assert.doesNotMatch(homeHtml, /<script(?![^>]*\bsrc=)/i);
  // Recarga en modo dev de archivos estáticos al cambiar en disco (usando SW_VERSION)
  process.env.SW_VERSION = 'test-v2';
  try {
    const sw2 = await (await get('/sw.js')).text();
    assert.match(sw2, /const VERSION = 'test-v2'/);
  } finally { delete process.env.SW_VERSION; }
});
test('una venta limitada por un anuncio suma como anuncio', () => {
  const c = D.cards.find((x) => x.price?.tope_oferta); if (!c) return;
  const r = D.summary([{ card: c.id, qty: 2, cond: '', paid: null, note: '' }]);
  assert.equal(r.by.v, 0); assert.equal(r.by.o, c.value * 2); assert.equal(r.count.o, 1);
});

test('la app dice de cuándo es la última lectura y que Mercari no se lee solo', async () => {
  const f = await (await get('/carta/1-1-001')).text(); assert.match(f, /Última lectura de sus anuncios: 24 dic 2026/); assert.match(f, /Última lectura de precios: \d+ \w+ \d{4}/);
  const m = await (await get('/metodo')).text(); assert.match(m, /con un programa que ahora está apagado/); assert.match(m, /la app no entra sola en ninguna/); assert.match(m, /una vez al mes y cuando hay lecturas nuevas/);
  process.env.PRECIOS_AUTO = '1'; try { const on = await (await get('/metodo')).text(); assert.match(on, /se lee con programa y a mano/); assert.doesNotMatch(on, /no entra sola/); } finally { delete process.env.PRECIOS_AUTO; }
});

test('la portada enseña europeas especiales delante y cada expansión su carta más especial', async () => {
  const t = await (await get('/')).text(); const ids = [...t.matchAll(/data-vit="([^"]+)"/g)].map((m) => JSON.parse(m[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))).id);
  assert.ok(ids.length >= 5); assert.ok(D.setByCode.get(D.cardById.get(ids[0]).set).eu, 'la portada abre con una europea');
  for (const id of ids) { const c = D.cardById.get(id); const eu = D.setByCode.get(c.set).eu; assert.ok(D.esJugador(c) && D.especial(c) >= (eu ? 2 : 3) && D.fiable(c) > 0, id); }
  const casa = [...t.slice(t.indexOf('data-casa>')).matchAll(/data-set="([^"]+)"/g)].map((m) => m[1]); assert.deepEqual(casa.slice(0, 2), ['FF', 'S1']);
  for (const s of D.sets) { const l = D.elenco.get(s.code); assert.ok(l.length >= 1 && l.length <= 5, s.code); 
    const forma = (c) => Math.max(c.img[0][2], c.img[0][3]) / Math.min(c.img[0][2], c.img[0][3]); const posibles = D.cardsOf.get(s.code).filter((c) => !c.var && !c.sinFoto && forma(c) > 1.25 && forma(c) < 1.55); assert.ok(l.slice(1).every((c) => !posibles.includes(c) || c.img[0][3] > c.img[0][2]), `${s.code}: detrás, solo de pie`); if (!posibles.length) continue; const tope = Math.max(...posibles.map(D.especial)); assert.equal(D.especial(l[0]), tope, `${s.code} ${l[0].id}`);
    if (posibles.length) assert.equal(D.fiable(l[0]), Math.max(...posibles.filter((c) => D.especial(c) === tope).map(D.fiable)), `${s.code}: de esa rareza, la de más valor`); assert.equal(new Set(l.map((c) => c.who)).size, l.length); }
  assert.equal(D.elenco.get('IG-08')[0].id, 'IG-08-005'); // un escaneo de 200 px no la quita de delante
  assert.ok(D.sets.some((s) => { const im = D.elenco.get(s.code)[0].img[0]; return im[2] > im[3]; }), 'una apaisada también puede ser la principal'); // sin fijar cuáles: depende de los precios del día
  assert.doesNotMatch(t.slice(t.indexOf('<nav class="top-nav"'), t.indexOf('</nav>')), /metodo/, 'los precios ya no tienen apartado'); assert.match(t, /<a href="\/metodo" data-precios>/); assert.match(t, /data-panel/);
});

test('las expansiones salen una vez, en orden de serie con la europea primero', async () => {
  assert.deepEqual(D.SERIES_ORDEN.map((x) => x.id), ['eu', 'ie', 'go', 'ep', 'el']);
  const t = await (await get('/sets')).text(); const codes = [...t.matchAll(/<li class="exp [^>]*data-set="([^"]+)"/g)].map((m) => m[1]); assert.equal(codes.length, D.sets.length); assert.equal(new Set(codes).size, D.sets.length);
  const fams = [...t.matchAll(/<section class="familia" id="(\w+)"/g)].map((m) => m[1]); assert.deepEqual(fams, ['eu', 'ie', 'go', 'ep', 'el']);
  const eu = t.slice(t.indexOf('id="eu"'), t.indexOf('</section>', t.indexOf('id="eu"')));
  assert.deepEqual([...eu.matchAll(/data-set="([^"]+)"/g)].map((m) => m[1]).sort(), D.sets.filter((s) => s.eu).map((s) => s.code).sort());
});

test('la colección se pide por partes: orden, búsqueda, repes, más cartas, álbum y solo el valor', async () => {
  resetLimits(); const items = D.cardsOf.get('1-1').slice(0, 90).map((c, i) => ({ card: c.id, qty: i < 5 ? 2 : 1 })); const pide = async (ver) => (await api('/parcial/coleccion', { items, ver })).text(); const n = (t, re) => (t.match(re) ?? []).length;
  const entera = await pide({}); assert.ok(entera.indexOf('data-valor') < entera.indexOf('data-mias')); assert.equal(n(entera, /class="tile mia"/g), 60); assert.match(entera, /data-desde="60"/);
  const resto = await pide({ solo: 'cartas', desde: 60 }); assert.equal(n(resto, /class="tile mia"/g), 30); assert.doesNotMatch(resto, /data-desde|data-valor/);
  assert.equal(n(await pide({ solo: 'cartas', repes: '1' }), /class="tile mia"/g), 5); assert.match(await pide({ solo: 'cartas', q: 'zzzz' }), /Ninguna de tus cartas coincide/); assert.ok(n(await pide({ solo: 'cartas', q: 'mark evans' }), /class="tile mia"/g) >= 1);
  const set = await pide({ solo: 'cartas', orden: 'set' }); assert.match(set, /<b data-have>90<\/b> de 100/); assert.match(set, /faltan 10/); assert.ok(n(set, /data-cae/g) >= 3);
  const album = await pide({ album: '1-1' }); assert.equal(n(album, /<li class="ranura/g), D.cardsOf.get('1-1').length); assert.equal(n(album, /data-cae/g), D.cardsOf.get('1-1').length - 90);
  const valor = await pide({ solo: 'valor' }); assert.match(valor, /90 cartas, 95 copias/); assert.doesNotMatch(valor, /class="tile/);
  assert.equal((await api('/parcial/coleccion', { items, ver: { orden: 'x', desde: -5, album: '__proto__', solo: 'todo' } })).status, 200);
});

test('una colección pública no enseña botones para añadir ni quitar', async () => {
  resetLimits(); const ck = await signup('Escaparate'); await api('/api/coleccion', { card: '1-1-001', qty: 2 }, ck); await form('/cuenta/publica', { publica: '1' }, { cookie: ck });
  for (const u of ['/u/Escaparate', '/u/Escaparate?orden=set']) { const t = await (await get(u)).text(); assert.match(t, /×2/); assert.doesNotMatch(t, /data-step|data-cae|data-album=/); }
});

test('una colección de 4.000 cartas con notas cabe en la portada y en los filtros', async () => {
  resetLimits(); const items = D.cards.slice(0, 4000).map((c) => ({ card: c.id, qty: 1, cond: 'NM', paid: 350, note: 'x'.repeat(60) })); assert.ok(JSON.stringify({ items }).length > 400_000);
  const r = await api('/parcial/resumen', { items }); assert.equal(r.status, 200); assert.match(await r.text(), /4\.000 cartas, 4\.000 copias/);
  const c = await api('/parcial/cartas?tengo=sile', { items }); assert.equal(c.status, 200); assert.match(await c.text(), />4\.000 cartas</);
});

test('«vendidas» son solo las que valen lo que se ha pagado, no las limitadas por un anuncio', async () => {
  const tope = D.cards.filter((c) => c.price?.k === 'v' && c.price.tope_oferta); assert.ok(tope.length); for (const c of tope) assert.ok(!D.vendida(c) && !D.topSold.includes(c), c.id);
  const home = await (await get('/')).text(); const ver = /href="(\/cartas\?precio=venta[^"]+)"/.exec(home)[1].replaceAll('&amp;', '&').replaceAll('&#38;', '&');
  const t = await (await get(ver)).text(); const k = [...t.slice(t.indexOf('data-results')).matchAll(/class="pk pk-(\w)"/g)].map((m) => m[1]); assert.ok(k.length > 20); assert.ok(k.slice(0, 40).every((x) => x === 'v')); assert.match(t, new RegExp(D.topSold[0].name));
});

test('gráficos y textos: eje entero si no hay variación, tramos sin saltos y rangos con sentido', async () => {
  const p4 = await (await get('/carta/IG-P4-003')).text(); assert.match(p4.slice(p4.indexOf('class="chart-y"')), /^[\s\S]{0,900}>0\s€</);
  const hist = await (await get('/carta/IG-00-011')).text(); const tramos = [...hist.slice(hist.indexOf('class="hist"')).matchAll(/<th scope="row">([^<]+)</g)].map((m) => m[1]); const i = tramos.findIndex((x) => x.startsWith('20,00')); assert.ok(i < 0 || tramos[i - 1].startsWith('10,00'), tramos.join(' | '));
  const comun = await (await get('/carta/2-3-02')).text(); assert.doesNotMatch(comun, /entre ([\d,]+)\s€ y \1\s€/); assert.match(comun, /casi todas rondan/);
  const dispar = D.cards.find((c) => c.noPriceReason === 'ventas_dispares' && D.prices[c.id].lo); const d = await (await get(`/carta/${dispar.id}`)).text(); assert.match(d, /value-none">Entre /);
});

test('la colección dice a cuánto sale cada copia, deja cambiarlas en el álbum y permite volver atrás', () => {
  const c = { user: null, items: [], mine: new Map() }; const una = D.cardById.get('1-1-001'); const t = collectionBody(c, D.summary([{ card: '1-1-001', qty: 3 }]), {}); assert.match(t, /data-copias >3 copias a /); assert.ok(t.includes(`data-u="${una.value}"`));
  assert.match(collectionBody(c, D.summary([{ card: '1-1-001', qty: 1 }]), {}), /data-copias hidden>/);
  const set = collectionBody(c, D.summary([{ card: '1-1-001', qty: 2 }]), { orden: 'set' }); const li = set.slice(set.indexOf('class="ranura tile ')); assert.match(li.slice(0, li.indexOf('</li>')), /data-step="-1"[\s\S]*data-step="1"/);
  const r = D.summary(D.cards.slice(0, 130).map((x) => ({ card: x.id, qty: 1 }))); assert.match(collectionBody(c, r, { mine: false, desde: 60, ruta: '/u/X' }), /href="\/u\/X\?orden=valor&amp;desde=0">Anteriores/); assert.doesNotMatch(collectionBody(c, r, { mine: false, ruta: '/u/X' }), /Anteriores/);
});

test('las miniaturas piden lo justo y lo que asoma detrás espera su turno', async () => {
  const t = await (await get('/sets')).text(); const imgs = [...t.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]); const ya = imgs.filter((x) => /(^| )src=/.test(x)); assert.ok(ya.length <= 5, `${ya.length} imágenes de entrada`); // solo la primera expansión, que es la que se ve assert.ok(imgs.filter((x) => x.includes('data-src=')).length > 300); assert.match(ya[0], /fetchpriority="high"/);
  for (const u of ['/sets', '/cartas', '/set/2-1']) for (const x of [...(await (await get(u)).text()).matchAll(/<img ([^>]+)>/g)].map((m) => m[1])) { if (/srcset=/.test(x)) assert.match(x, /sizes=/); for (const [, w] of x.matchAll(/scale-to-width-down\/(\d+)/g)) assert.ok(Number(w) <= 640, `${u}: ${w}`); }
});

test('Cartas: por precio se ordena de verdad, sin poner delante las europeas', async () => {
  const s = (q) => D.search(new URLSearchParams(q)).found, v = (c, sin) => c.value ?? sin, sigue = (l, bien) => l.every((c, i) => !i || bien(l[i - 1], c));
  for (const q of ['', 'precio=venta', 'q=mark evans']) { assert.ok(sigue(s(`${q}&orden=caras`), (a, b) => v(a, -1) >= v(b, -1)), q); assert.ok(sigue(s(`${q}&orden=baratas`), (a, b) => v(a, 1e9) <= v(b, 1e9)), q); }
  for (const orden of ['', 'caras', 'baratas']) assert.equal(s(`q=IG-15 043&orden=${orden}`)[0].id, 'IG-15-043', 'la del código exacto, la primera');
  const pag = async (u) => (await get(u)).text(), pulsado = (t) => /name="orden" value="(\w*)" checked/.exec(t)?.[1];
  const caras = await pag('/cartas?orden=caras'); assert.equal(pulsado(caras), 'caras'); assert.doesNotMatch(caras, /data-edicion=/); assert.equal(pulsado(await pag('/cartas')), undefined);
  assert.match(await pag('/'), /href="\/cartas\?precio=venta&amp;orden=caras"/);
});

test('Cartas: Expansión solo ofrece las de la serie elegida, y una que no encaja se quita', async () => {
  const pag = async (u) => (await get(u)).text(), opciones = (t) => [.../<select id="f-set"[^]*?<\/select>/.exec(t)[0].matchAll(/<option value="([^"]+)"/g)].map((m) => D.serieDe(D.setByCode.get(m[1])));
  const go = await pag('/cartas?serie=go&set=FF'); assert.deepEqual([...new Set(opciones(go))], ['go']); assert.doesNotMatch(go, /Ninguna carta coincide|data-quita="set"|set=FF/); assert.match(go, /data-quita="serie"/);
  assert.equal(new Set(opciones(await pag('/cartas'))).size, new Set(D.sets.map(D.serieDe)).size);
  assert.match(await pag('/cartas?serie=eu&set=FF'), /data-quita="set"/); assert.match(await pag('/cartas?set=FF'), /data-quita="set"/);
  const q = new URLSearchParams('serie=nada&set=FF'); D.cuadraSerie(q); assert.equal(q.get('set'), 'FF', 'una serie que no existe no cuenta');
});

test('Precios de su rareza: si dice que el tramo va marcado, hay uno marcado', async () => {
  const l = D.cards.filter((c) => c.price && c.rar); for (const c of l.filter((x, i) => !(i % Math.ceil(l.length / 25)))) { const t = await (await get(`/carta/${c.id}`)).text(); assert.equal((t.match(/class="is-here"/g) ?? []).length, /va marcado/.test(t) ? 1 : 0, c.id); }
});

test('sin cuenta, el CSV sale igual que con ella, y el panel de la copia solo está para quien no ha entrado', async () => {
  resetLimits(); const ck = await signup('Domon'), items = [{ card: '1-1-001', qty: 2, cond: 'NM', paid: 350, note: '=1+1' }, { card: 'FF-001', qty: 1 }]; await api('/api/coleccion/fusionar', { items }, ck);
  const r = await api('/parcial/csv', { items }); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/csv/); const bytes = async (x) => Buffer.from(await x.arrayBuffer());
  assert.deepEqual(await bytes(r), await bytes(await get('/coleccion.csv', ck)));
  assert.match(await (await get('/coleccion')).text(), /data-copia-abre[^]*data-guarda-copia[^]*data-abre-copia[^]*data-csv/); assert.doesNotMatch(await (await get('/coleccion', ck)).text(), /data-copia-abre|data-csv/);
});

test('cambiar la contraseña: pide la actual, cierra las demás sesiones y tiene tope de intentos', async () => {
  resetLimits(); const ck = await signup('Hijikata'), entra = (clave) => form('/entrar', { nombre: 'Hijikata', clave }), otra = (await entra('contrasena-larga')).headers.get('set-cookie').split(';')[0], ajena = await signup('Tsunami');
  const cambia = (clave, nueva, o = { cookie: ck }) => form('/cuenta/clave', { clave, nueva }, o), dentro = async (c) => (await get('/api/coleccion', c)).status;
  assert.equal((await cambia('contrasena-larga', 'otra-mas-larga', {})).status, 401); assert.equal((await cambia('contrasena-larga', 'otra-mas-larga', { cookie: ck, origin: 'https://malo.example' })).status, 403);
  const mal = await cambia('no-es-esta', 'otra-mas-larga'); assert.equal(mal.status, 422); assert.match(await mal.text(), /id="clave-actual-e"/); const corta = await cambia('contrasena-larga', 'corta'); assert.equal(corta.status, 422); assert.match(await corta.text(), /id="clave-nueva-e"/);
  assert.equal(await dentro(otra), 200, 'un intento fallido no cierra nada');
  const bien = await cambia('contrasena-larga', 'otra-mas-larga'); assert.equal(bien.status, 303); assert.equal(bien.headers.get('location'), '/cuenta?hecho=clave');
  assert.deepEqual([await dentro(ck), await dentro(otra), await dentro(ajena)], [200, 401, 200]); assert.equal((await entra('contrasena-larga')).status, 401); assert.equal((await entra('otra-mas-larga')).status, 303);
  let ultimo; for (let i = 0; i < 9; i++) ultimo = await cambia('no-es-esta', 'otra-mas-larga'); assert.equal(ultimo.status, 429); resetLimits();
  assert.doesNotMatch(await (await get('/cuenta', ck)).text(), /app del ordenador/);
});

test('Cartas: sin elegir orden, y por expansión o nombre, primero las europeas; separadores solo si hay de las dos', async () => {
  const s = (q) => D.search(new URLSearchParams(q)).found;
  const esEu = (c) => D.setByCode.get(c.set).eu;
  const baja = (l) => l.every((c, i) => !i || (l[i - 1].value ?? -1) >= (c.value ?? -1));
  for (const q of ['', 'q=axel blaze', 'serie=go&rareza=SR', 'orden=', 'orden=noexiste']) {
    const l = s(q), eu = l.filter(esEu), jp = l.filter((c) => !esEu(c));
    assert.ok(l.length > 5 && l.slice(0, eu.length).every(esEu) && baja(eu) && baja(jp), q);
  }
  assert.equal(s('').at(-1).value, null);
  for (const orden of ['', 'set', 'nombre']) {
    const l = s(`q=mark evans&orden=${orden}`), eu = l.filter(esEu);
    assert.ok(eu.length > 0 && l.length > eu.length && l.slice(0, eu.length).every(esEu), orden);
  }
  const b = s('orden=baratas&serie=go'); assert.equal(b.at(-1).value, null); assert.ok(b[0].value <= b[1].value);
  assert.ok(s('orden=set').every((c, i, l) => !i || l[i - 1].rank <= c.rank));
  const t = await (await get('/cartas?q=axel')).text();
  assert.doesNotMatch(t, /data-grupo/); assert.match(t, /data-edicion="eu"[\s\S]*Edición europea[\s\S]*data-edicion="jp"[\s\S]*Ediciones japonesas/);
  assert.match(t, /class="price price-[lr]"><b><span class="vh">unos /);
  const soloGo = await (await get('/cartas?serie=go')).text(); assert.doesNotMatch(soloGo, /data-edicion=/);
  const soloEu = await (await get('/cartas?serie=eu')).text(); assert.doesNotMatch(soloEu, /data-edicion=/); assert.match(soloEu, /data-card="FF-/);
  const g = await (await get('/cartas?orden=set')).text(); assert.match(g, /data-grupo="FF"/); assert.match(g, /value="set" checked/); assert.match(g, /data-have/);
  const cat = await (await get('/cartas')).text();
  assert.match(cat, /id="f-serie"[^>]*><option value="">Serie<\/option><option value="eu" >Edición europea/);
  assert.match(cat, /id="f-set"[^>]*><option value="">Expansión<\/option><optgroup label="Edición europea">/);
  // Mi colección: Por expansión pone las europeas delante; Por valor sigue por valor
  const items = [{ card: 'FF-002', qty: 1 }, { card: 'IG-08-005', qty: 1 }, { card: 'IG-08-001', qty: 1 }, { card: 'IG-08-002', qty: 1 }];
  const colSet = collectionBody({ user: null, items: [], mine: new Map() }, D.summary(items), { orden: 'set' });
  assert.ok(colSet.indexOf('data-set="FF"') < colSet.indexOf('data-set="IG-08"'), 'Por expansión pone la europea primero');
  const colVal = collectionBody({ user: null, items: [], mine: new Map() }, D.summary(items), { orden: 'valor' });
  assert.ok(colVal.indexOf('data-card="IG-08-005"') < colVal.indexOf('data-card="FF-002"'), 'Por valor sigue por valor');
});

test('Cartas: los filtros se combinan con la búsqueda y con cualquier orden, y se ven y se quitan', async () => {
  const mine = new Map([['1-1-001', 1]]); for (const orden of ['', 'baratas', 'set', 'nombre']) { const l = D.search(new URLSearchParams({ q: 'mark evans', serie: 'ie', precio: 'real', tengo: 'nole', orden }), mine).found; assert.ok(l.length > 3, orden); for (const c of l) { assert.equal(D.setByCode.get(c.set).serie, 'ie'); assert.ok(c.price && c.price.k !== 'r'); assert.notEqual(c.id, '1-1-001'); assert.match(c.hay, /mark/); } }
  const t = await (await get('/cartas?q=mark&serie=go&rareza=SR&orden=baratas')).text(); const quita = [...t.matchAll(/<a href="([^"]+)" data-quita="(\w+)"/g)].map((m) => [m[2], m[1].replaceAll('&#38;', '&').replaceAll('&amp;', '&')]); assert.deepEqual(quita.map((x) => x[0]), ['serie', 'rareza']); assert.equal(quita[0][1], '/cartas?q=mark&rareza=SR&orden=baratas');
  assert.match(await (await get('/cartas?q=zzzz&serie=go')).text(), /data-quita="serie"/);
});

test('Cartas: se encuentra por nombre español, japonés, romaji y código, y dice cuántas hay de un jugador', async () => {
  const s = (q) => D.search(new URLSearchParams({ q })).found; const axel = (c) => /Axel Blaze/.test(c.name); for (const q of ['axel blaze', 'gouenji', '豪炎寺']) { const l = s(q); assert.ok(l.length > 20 && l.filter(axel).length > l.length * 0.8, q); } assert.ok(s('axel').some(axel));
  for (const q of ['IG-15 043', 'ig-15-043', 'IG-15 043/080']) assert.equal(s(q)[0].id, 'IG-15-043', q); assert.equal(s('1-1 001')[0].id, '1-1-001'); assert.equal(D.search(new URLSearchParams({ q: '1-1 001', orden: 'nombre' })).found[0].id, '1-1-001');
  const [x] = D.quien('gouenji'); assert.equal(x.name, 'Axel Blaze'); assert.deepEqual(D.quien('a'), []); assert.deepEqual(D.quien(''), []); assert.deepEqual(D.quien('IG-15 043'), []);
  resetLimits(); const t = await (await api('/parcial/cartas?q=gouenji', { items: x.cards.slice(0, 3).map((c) => ({ card: c.id, qty: 2 })) })).text(); assert.match(t, new RegExp(`<b>Axel Blaze</b><span>${x.cards.length} cartas suyas`)); assert.match(t, />tienes 3</);
});

test('ninguna página monta direcciones de imagen por su cuenta y el color del hueco sale de la carta', async () => {
  for (const f of ['app.js', 'buzon.js', 'fotos.js', 'vt.js']) assert.doesNotMatch(fs.readFileSync(path.join(import.meta.dirname, '../public/js', f), 'utf8'), /wikia|scale-to-width/, f);
  const raiz = path.join(import.meta.dirname, '..'); for (const f of ['lib/views.js', 'lib/imagenes.js', 'lib/vista-buzon.js', 'public/js/escaner.js', 'public/js/carta3d.js']) assert.doesNotMatch(fs.readFileSync(path.join(raiz, f), 'utf8'), /revision\/latest/, `${f}: solo en public/js/imagen.js`);
  const c = D.cardById.get('1-1-001'); try { c.color = '#c0ffee'; assert.match(await (await get('/cartas?q=1-1 001')).text(), /data-foto="1-1-001" data-tono="#c0ffee"/); c.color = '"><b>'; assert.doesNotMatch(await (await get('/cartas?q=1-1 001')).text(), /data-foto="1-1-001" data-tono/); } finally { delete c.color; }
});
test('la portada enseña europeas con precio delante y japonesas especiales contrastadas después', async () => {
  const t = await (await get('/')).text(); const ids = [...t.matchAll(/data-vit="\{&#34;id&#34;:&#34;([\w-]+)/g)].map((m) => m[1]); assert.ok(ids.length >= 3);
  for (const id of ids) { const c = D.cardById.get(id); if (D.setByCode.get(c.set).eu) { assert.ok(D.especial(c) >= 2 && D.fiable(c) > 0, id); } else { assert.equal(D.especial(c), 3, id); assert.ok(D.contrastada(c), id); } }
  const o = (url, k = 'oferta') => ({ k, url, eur: 1 }); const c = (obs) => ({ price: { k: 'o', v: 100 }, obs }); assert.ok(!D.contrastada(c([o('a')]))); assert.ok(!D.contrastada(c([o('a'), o('a')]))); assert.ok(D.contrastada(c([o('a'), o('b')]))); assert.ok(D.contrastada(c([o('a', 'venta')])));
});

test('expansiones: el nombre no repite el número, el código va siempre al lado y lo de antes se sigue encontrando', async () => {
  const S = (c) => D.setByCode.get(c); assert.equal(S('2-4').name, 'La amenaza invasora'); assert.equal(S('IG-08').name, 'Chrono Stones: más allá del tiempo'); assert.equal(S('IG-00').name, 'Aires nuevos en el Raimon'); assert.equal(S('IG-13').name, 'Inazuma Generation 2');
  for (const s of D.sets) assert.doesNotMatch(s.name, /, parte \d|^Parte \d|, [PA]\d$/, s.code); const s = (q) => new Set(D.search(new URLSearchParams({ q })).found.map((c) => c.set));
  for (const q of ['La amenaza invasora, parte 4', '2-4']) assert.ok(s(q).has('2-4'), q); assert.ok(s('chrono stones 2').has('IG-08')); assert.equal(s('la amenaza invasora').size >= 4, true);
  const t = await (await get('/sets')).text(); for (const x of D.sets) assert.ok(t.includes(`<span class="cod"><span class="vh">código </span>${x.code}</span> ${x.name.replace(/[&']/g, (l) => `&#${l.charCodeAt()};`)}`), x.code); assert.match(t, /data-busca="[^"]*la amenaza invasora, parte 4/);
  const set = await (await get('/set/2-4')).text(); assert.match(set, /<h1><span class="cod">/); assert.match(set, /class="set-jp" lang="ja">脅威/); assert.match(await (await get('/cartas')).text(), /<option value="2-4" >2-4: La amenaza invasora</);
  const pipe = fs.readFileSync(path.join(import.meta.dirname, '../pipeline/build_app_data.py'), 'utf8'); for (const c of ['1-1', '2-4', '3-1', 'IG-08', 'EP-06', 'EPD-03']) assert.ok(pipe.includes(`"${c}": ("${S(c).serie}", "${S(c).name}"`), `el origen dice lo mismo: ${c}`);
});

test('la carta grande tiene un formato fijo, sin depender del escaneo', async () => {
  for (const [id, f] of [['IG-08-005', '0 0 630 880'], ['3-3-01', '0 0 630 880'], ['EP-01-055', '0 0 880 630']]) { const t = await (await get(`/carta/${id}`)).text(); assert.match(t, new RegExp(`class="c3d-talla" viewBox="${f}"`), id); }
  assert.doesNotMatch(fs.readFileSync(path.join(import.meta.dirname, '../public/css/app.css'), 'utf8'), /\.c3d[^{,]*\[data-talla/);
});

const busca = (q, mas = {}) => D.search(new URLSearchParams({ q, ...mas }));
test('Cartas: un código vale escrito de cualquier forma y el de una expansión no se confunde con el de una carta', () => {
  for (const q of ['ig15 43', 'ig15 043', 'IG15-043', 'ig15043', 'IG-15-043/080', 'IG-15 043/080', 'ig 15 43']) assert.deepEqual(busca(q).found.map((c) => c.id), ['IG-15-043'], q);
  for (const [q, id] of [['EP-01 01', 'EP-01-001'], ['ep1 1', 'EP-01-001'], ['p2 5', 'P2-05'], ['P 25', 'P-25'], ['1-1 1', '1-1-001'], ['igp3 11', 'IG-P3-011']]) assert.equal(busca(q).found[0].id, id, q);
  assert.ok(busca('ig15').found.length >= 80); assert.equal(busca('P2').found[0].set, 'P2');
  for (const c of D.cards.filter((x, i) => !x.var && i % 9 === 0)) assert.equal(busca(`${c.set.replace('-', c.set.startsWith('IG') || c.set.startsWith('E') ? '' : '-')} ${Number(c.num)}`).found.slice(0, 3).some((x) => x.id === c.id), true, c.id);
});

test('Cartas: las erratas leves se entienden, solo si no hay nada tal cual, y se avisa', async () => {
  for (const [q, n] of [['Axel Blze', 'Axel Blaze'], ['Axle Blaze', 'Axel Blaze'], ['Goenji', 'Axel Blaze'], ['Mark Evns', 'Mark Evans'], ['Riamon', 'Raimon'], ['amenasa invasora', 'La amenaza invasora']]) { const r = busca(q); assert.equal(r.cerca, n, q); assert.ok(r.found.length > 20, q); }
  for (const q of ['axel blaze', 'gouenji', 'raimon', '']) assert.equal(busca(q).cerca, '', q); for (const q of ['zzzz', 'qwerty', 'IG-15 999']) { const r = busca(q); assert.equal(r.found.length, 0, q); assert.equal(r.cerca, '', q); }
  assert.equal(busca('axel blaze', { set: '1-2', rareza: 'XR' }).cerca, '', 'que un filtro lo deje vacío no es una errata');
  assert.match(await (await get('/cartas?q=Axel+Blze')).text(), /Resultados para <b>Axel Blaze<\/b>/); assert.doesNotMatch(await (await get('/cartas?q=axel+blaze')).text(), /Resultados para/);
});

test('Cartas: en español, romaji o japonés salen todas las cartas del jugador', async () => {
  const ids = (q) => busca(q).found.map((c) => c.id).sort(); const axel = ids('axel blaze'); assert.ok(axel.length > 100); for (const q of ['gouenji shuuya', 'Gouenji', '豪炎寺', '豪炎寺 修也', '豪炎寺修也', 'ishido shuuji']) assert.deepEqual(ids(q), axel, q);
  for (const id of ['FF-016', 'FF-017', 'S1-02', 'IG-05-040', 'IG-11-092']) assert.ok(axel.includes(id), id);
  const otros = new Map(); for (const c of D.cards.filter(D.esJugador)) { const [n, r, j] = [c.name, c.romaji, c.jp].map((x) => (x ? x.split(' / ') : [])); n.forEach((k, i) => { if (!otros.has(k)) otros.set(k, { suyas: [], alias: new Set([k]) }); const o = otros.get(k); o.suyas.push(c.id); for (const l of [r, j]) if (l.length === n.length && l[i]) o.alias.add(l[i]); }); }
  for (const [k, o] of otros) for (const a of o.alias) { const s = new Set(ids(a)); assert.deepEqual(o.suyas.filter((x) => !s.has(x)), [], `${k} buscado como ${a}`); }
  assert.match(await (await get('/carta/IG-13-071')).text(), /href="\/cartas\?q=Axel%20Blaze">Verlas todas/);
});

test('Cartas: la cabecera con el nombre solo sale si se busca a esa persona', async () => {
  for (const q of ['Raimon', 'Aire']) assert.doesNotMatch(await (await get(`/cartas?q=${q}`)).text(), /class="gente"/, q);
  for (const [q, n] of [['endou', 'Mark Evans'], ['kidou', 'Jude Sharp'], ['axel', 'Axel Blaze']]) assert.match(await (await get(`/cartas?q=${q}`)).text(), new RegExp(`class="gente"><b>${n}`), q);
});

test('Cartas y expansión: solo se piden de entrada las primeras imágenes, y desde la página 3 se puede volver', async () => {
  for (const [u, max] of [['/cartas', 4], ['/set/2-1', 6]]) { const t = await (await get(u)).text(); const i = [...t.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]).filter((x) => /scale-to|revision|\/img\/carta\//.test(x)); assert.ok(i.filter((x) => /(^| )src=/.test(x)).length <= max, u); if (CON_ESCANEOS) assert.ok(i.filter((x) => /data-src=/.test(x)).length > 40, u); }
  assert.match(await (await get('/cartas?p=3')).text(), /href="\/cartas\?p=2">Ver las anteriores/); assert.doesNotMatch(await (await get('/cartas')).text(), /Ver las anteriores/);
});

test('las imágenes pequeñas y las apaisadas no piden de más', async () => {
  const t = await (await get('/set/2-1')).text(); const peek = t.slice(t.indexOf('data-peek')); assert.match(peek.slice(0, 2500), /max-width: 640px\) 48px, 210px/); assert.match(t, /class="cell"[^>]+data-ss="[^"]+160w/);
  assert.match(await (await get('/carta/3-1-01')).text(), /sizes="\(max-width: 640px\) and \(min-resolution: 2\.5dppx\) calc\(92vw \* 0\.66\), \(max-width: 640px\) 92vw, 532px"/);
});

test('la mejor carta de la portada es la de más valor, con cualquier escaneo, y lo orientativo no pasa por delante de un precio real', async () => {
  { resetLimits(); const ids = D.cardsOf.get('FF').filter((c) => c.value != null && !c.sinFoto).slice(0, 9).map((c) => c.id), t = await (await api('/parcial/resumen', { items: ids.map((card) => ({ card, qty: 1 })) })).text(); assert.equal([...t.matchAll(/data-vit=/g)].length, 6, 'la vitrina lleva seis de las suyas'); }
  const mejor = async (ids) => { resetLimits(); const t = await (await api('/parcial/resumen', { items: ids.map((card) => ({ card, qty: 1 })) })).text(); return JSON.parse(/data-vit="([^"]+)"/.exec(t)[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))).id; };
  const orden = (k) => D.cards.filter((c) => c.price && !c.sinFoto && (k === 'r') === (c.price.k === 'r')).sort((a, b) => b.value - a.value); const caras = orden('v'), r = orden('r')[0], barata = caras.at(-1); assert.ok(r.value > barata.value);
  assert.equal(await mejor([r.id, barata.id]), barata.id); assert.equal(await mejor([r.id]), r.id); assert.equal(await mejor(['1-1-001', caras[0].id, r.id]), caras[0].id);
  const [ancha, menos] = [caras.find((c) => c.img[0][2] > c.img[0][3]), barata]; assert.equal(await mejor([menos.id, ancha.id]), ancha.id, 'apaisada');
});

test('las barras de progreso se distinguen de su fondo: 3:1', () => {
  const css = fs.readFileSync(path.join(import.meta.dirname, '../public/css/tokens.css'), 'utf8'); const luz = (v) => { const [r, g, b] = /#([0-9a-f]{6})/.exec(css.slice(css.indexOf(`${v}:`)))[1].match(/../g).map((x) => { const c = parseInt(x, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const k = (luz('--color-paper-2') + 0.05) / (luz('--color-progreso') + 0.05); assert.ok(k >= 3, k.toFixed(2)); assert.match(fs.readFileSync(path.join(import.meta.dirname, '../public/css/app.css'), 'utf8'), /progress::-webkit-progress-bar \{ background: var\(--color-paper-2\)/);
});

test('una expansión enseña primero todas las cartas con foto y deja abajo marcar por número', async () => {
  const t = await (await get('/set/R2')).text();
  const iCartas = t.indexOf('<h2>Todas las cartas</h2>');
  const iSalto = t.indexOf('href="#marcar">Marcar por número</a>');
  const iBoard = t.indexOf('id="marcar"><h2>Toca los números que tengas</h2>');
  assert.ok(iCartas > 0 && iSalto > iCartas && iBoard > iSalto);
  assert.equal((t.match(/class="tile" data-card="/g) ?? []).length, D.cardsOf.get('R2').length);
});

test('marcar todas: añade las que faltan sin pisar las que ya estaban, y deshacer solo quita esas', async () => {
  const ck = await signup('TodasUser'); const items = async () => Object.fromEntries((await (await get('/api/coleccion', ck)).json()).items.map((i) => [i.card, i]));
  await api('/api/coleccion', { card: 'GC-001', qty: 3, note: 'mía' }, ck);
  assert.equal((await (await api('/api/coleccion/varias', { cartas: ['GC-001', 'GC-002', 'GC-002', 'GC-003'], tener: true }, ck)).json()).cambiadas, 2);
  let t = await items(); assert.deepEqual([t['GC-001'].qty, t['GC-001'].note, t['GC-002'].qty], [3, 'mía', 1]);
  await api('/api/coleccion/varias', { cartas: ['GC-002', 'GC-003'], tener: false }, ck); t = await items(); assert.deepEqual(Object.keys(t), ['GC-001']);
  for (const mal of [{}, { cartas: [], tener: true }, { cartas: ['nada'], tener: true }, { cartas: ['GC-002'], tener: 'sí' }]) assert.equal((await api('/api/coleccion/varias', mal, ck)).status, 400);
  assert.equal((await api('/api/coleccion/varias', { cartas: ['GC-002'], tener: true })).status, 401);
  assert.match(await (await get('/set/GC')).text(), /data-todas="GC"/);
});

test('las tres expansiones francesas están completas, con precio, y se encuentran por su nombre impreso', async () => {
  for (const [s, v] of [['UTC', 0], ['FI', 0], ['GC', 33]]) { const l = D.cardsOf.get(s); assert.equal(l.filter((c) => !c.var).length, 102, s); assert.equal(l.filter((c) => c.var).length, v, s); assert.ok(l.every((c) => c.price), s); }
  assert.ok(D.search(new URLSearchParams({ q: 'poing de la justice' })).found.some((c) => c.id === 'FI-101')); assert.ok(D.search(new URLSearchParams({ q: 'GC 055/100' })).found.some((c) => c.id === 'GC-055'));
  if (CON_ESCANEOS) for (const s of ['UTC', 'FI', 'GC', 'S2']) assert.ok(D.cardsOf.get(s).every((c) => c.var || c.set === 'GC' || !c.sinFoto), `${s}: todas con foto`); assert.equal(D.cardsOf.get('S2').length, 35); if (CON_ESCANEOS) assert.ok([...D.cardsOf.get('ELR'), ...D.cardsOf.get('ELX')].every((c) => !c.sinFoto), 'licencias sin código: todas con imagen');
  if (CON_ESCANEOS) { assert.match(await (await get('/carta/ELR-07')).text(), /está reconstruido/); assert.match(await (await get('/carta/GC-028-secreta')).text(), /versión normal/); } for (const id of ['GC-028', 'ELR-04']) assert.doesNotMatch(await (await get(`/carta/${id}`)).text(), /nota-foto/);
  const t = await (await get('/set/UTC')).text(); assert.match(t, /Solo salió en francés/); assert.match(await (await get('/carta/FI-101')).text(), /lang="fr">Poing de la Justice/);
});

test('perfil: correo para entrar, foto propia y nada de eso a la vista de otros', async () => {
  resetLimits(); const alta = await form('/registro', { nombre: 'Kabeyama', correo: ' Kabe@Ejemplo.com ', clave: 'contrasena-larga' }); assert.equal(alta.status, 303); const ck = alta.headers.get('set-cookie').split(';')[0];
  assert.equal((await form('/entrar', { nombre: 'KABE@ejemplo.com', clave: 'contrasena-larga' })).status, 303); assert.equal((await form('/entrar', { nombre: 'kabe@ejemplo.com', clave: 'otra-distinta' })).status, 401);
  assert.equal((await form('/registro', { nombre: 'Copion', correo: 'kabe@ejemplo.com', clave: 'contrasena-larga' })).status, 422); assert.equal((await form('/registro', { nombre: 'Copion', correo: 'nada', clave: 'contrasena-larga' })).status, 422);
  const otro = await signup('Kurimatsu'); assert.equal((await form('/cuenta/correo', { correo: 'kabe@ejemplo.com', clave: 'contrasena-larga' }, { cookie: otro })).status, 422); assert.equal((await form('/cuenta/correo', { correo: 'kuri@ejemplo.com', clave: 'mal' }, { cookie: otro })).status, 422);
  assert.equal((await form('/cuenta/correo', { correo: 'kuri@ejemplo.com', clave: 'contrasena-larga' }, { cookie: otro })).status, 303); assert.equal((await form('/cuenta/correo', { correo: '', clave: 'contrasena-larga' }, { cookie: otro })).status, 303); assert.equal((await form('/entrar', { nombre: 'kuri@ejemplo.com', clave: 'contrasena-larga' })).status, 401);
  const sube = (b, cookie) => fetch(`${base}/cuenta/foto`, { method: 'POST', headers: { origin: base, 'content-type': 'image/jpeg', ...(cookie ? { cookie } : {}) }, body: b });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 224, 1, 224, 3, ...Array(60).fill(0)]);
  assert.equal((await sube(jpg)).status, 401); assert.equal((await sube(Buffer.from('<svg onload=alert(1)>'.padEnd(90)), ck)).status, 422); assert.equal((await sube(Buffer.concat([jpg, Buffer.alloc(500_000)]), ck)).status, 413);
  assert.equal((await get('/cuenta/foto', ck)).status, 404); assert.equal((await sube(jpg, ck)).status, 200); const f = await get('/cuenta/foto', ck); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/jpeg'); assert.match(f.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await get('/u/Kabeyama/foto')).status, 404); await form('/cuenta/publica', { publica: '1' }, { cookie: ck }); assert.equal((await get('/u/Kabeyama/foto')).status, 200); assert.doesNotMatch(await (await get('/u/Kabeyama')).text(), /kabe@ejemplo/i);
  assert.match(await (await get('/cuenta', ck)).text(), /kabe@ejemplo\.com/); await form('/cuenta/foto/quitar', {}, { cookie: ck }); assert.equal((await get('/cuenta/foto', ck)).status, 404);
});

test('el carné del Raimon en blanco: sin número, con sus dos caras y sin entrar en el lector', async () => {
  const c = D.cardById.get('IG-P4-000'); assert.equal(c.name, 'Carné del Raimon en blanco');
  const t = await (await get('/carta/IG-P4-000')).text(); assert.match(t, /sin número/); assert.match(t, /No lleva/); assert.doesNotMatch(t, /000 de 32/);
  const { impreso } = await import('../public/js/lector.js'); assert.deepEqual(impreso('IG-P4', '000', 32), []); assert.equal(impreso('IG-P4', '001', 32)[0], 'P4-001');
});

/* ---------- precios: de dónde salen y cómo se explican ---------- */
/** Pone otro precio a una carta mientras dura la prueba, para no depender de los del día. */
async function conPrecio(id, precio, obs, prueba) {
  const c = D.cardById.get(id), antes = { price: c.price, value: c.value, obs: c.obs, noPriceReason: c.noPriceReason }, copia = D.prices[id];
  Object.assign(c, { price: precio, value: precio.v, obs, noPriceReason: null }); D.prices[id] = { ...precio, obs };
  try { await prueba(await (await get(`/carta/${id}`)).text(), c); } finally { Object.assign(c, antes); D.prices[id] = copia; }
}
const obsDe = (x) => ({ k: 'oferta', eur: 1, orig: 1, cur: 'EUR', src: 'Vinted', url: 'https://www.vinted.es/items/1', d: null, seen: '2026-12-24', t: '', ...x });
const llano = (t) => t.replace(/<[^>]+>/g, ' ').replace(/[\s ]+/g, ' ');

test('lo que pide un solo vendedor y lo que estima un coleccionista se explican y no pasan por venta', async () => {
  await conPrecio('FF-001', { k: 'r', v: 22, lo: 14, hi: 40, n: 1, pide: 40, cmp: [['edicion', 22, 'francesa'], ['tienda', 14, '2015']] }, [obsDe({ eur: 40 })], (t) => {
    assert.match(t, /pk-r">orientativo</); assert.match(llano(t), /un vendedor, que pide 40,00 €\. Es más del doble de lo comparable: 22,00 € en edición francesa y 14,00 € en una tienda en 2015/); assert.match(llano(t), /entre 14,00 € y 40,00 €/);
  });
  await conPrecio('FF-001', { k: 'r', v: 20, est: { d: '2026-12-27', nota: 'según ventas pasadas en Wallapop' }, pide: 40, cmp: [['tienda', 14, '2015']] }, [obsDe({ eur: 40 })], (t, c) => {
    assert.match(t, /pk-r">estimado</); assert.match(llano(t), /Lo estima un coleccionista, según ventas pasadas en Wallapop\. Apuntado el 27 dic 2026; no es una venta comprobada\. Ahora se pide desde 40,00 €/); assert.ok(!D.vendida(c) && !D.fiable(c));
    assert.match(t.slice(t.indexOf('class="obs"')), /40,00 €/, 'el anuncio se sigue viendo');
  });
});

test('la media de ventas dice la verdad sobre el peso de cada fecha', async () => {
  const v = (d) => obsDe({ k: 'venta', eur: 10, d }); const p = { k: 'v', v: 10, n: 2 };
  await conPrecio('1-1-001', p, [v('2026-03-05'), v(null)], (t) => { assert.doesNotMatch(t, /más peso para la reciente/); assert.match(t, /La que no tiene fecha cuenta como de hace un año/); });
  await conPrecio('1-1-001', p, [v('2026-03-05'), v('2025-01-01')], (t) => assert.match(t, /con más peso para la reciente/));
  await conPrecio('1-1-001', { ...p, n: 3 }, [v(null), v(null), v(null)], (t) => assert.match(t, /Mediana de 3 ventas en Vinted, sin fecha/));
});

test('un anuncio que no cuenta lo dice y no sale en su mercado', async () => {
  await conPrecio('1-1-001', { k: 'v', v: 70, n: 1 }, [obsDe({ k: 'venta', eur: 70 }), obsDe({ eur: 5, aparte: 'dudosa', url: 'https://www.vinted.es/items/2' }), obsDe({ k: 'lote', eur: 3, lote: [10, 12], aparte: 'lote', url: 'https://www.vinted.es/items/3' })], (t, c) => {
    assert.match(t, /sin el código a la vista, no cuenta/); assert.match(t, /12 cartas\. Ya tiene precio propio, no cuenta/); assert.match(t, /Ver 2 anuncios que no cuentan/); assert.match(llano(t), /10,00 € [^€]*lote 12 cartas/, 'un lote que no se usa enseña su precio'); assert.equal(D.byMarket(c).find((m) => m.name === 'Europa').nAsk, 0);
  });
});

test('una promo sin rareza confirmada no dice que se compara con las de su rareza', async () => {
  await conPrecio('P-13', { k: 'r', v: 4.62, lo: 2.42, hi: 7.68, n: 41, grupo: 'promo' }, [], (t) => { assert.match(t, /mediana de 41 promos de su serie;/); assert.doesNotMatch(t, /41 cartas de su serie y rareza/); });
});

test('toda fuente cae en un mercado, también una nueva', () => {
  const en = (o) => D.byMarket({ obs: [obsDe(o)] }).find((m) => m.nAsk)?.name;
  for (const src of ['Yahoo! Subastas', 'Yahoo! Segunda mano', 'Rakuten', 'Kakaku', 'Suruga-ya', 'Hatatoy']) assert.equal(en({ src }), 'Japón', src);
  assert.equal(en({ src: 'Leboncoin' }), 'Europa'); assert.equal(en({ src: 'eBay', cur: 'JPY' }), 'eBay');
  assert.equal(en({ src: 'Una nueva', cur: 'JPY' }), 'Japón'); assert.equal(en({ src: 'Una nueva', url: 'https://tienda.co.jp/1' }), 'Japón'); assert.equal(en({ src: 'Una nueva' }), 'Europa');
});

test('últimas ventas: todas las que tienen fecha, de la más nueva a la más antigua, debajo de las más caras', async () => {
  assert.ok(D.representa({ value: 10 }, { eur: 20 }) && D.representa({ value: 10 }, { eur: 5 })); assert.ok(!D.representa({ value: 3.06 }, { eur: 39.09 }) && !D.representa({ value: null }, { eur: 5 }));
  const l = D.lastSold.map((x) => x.o.d); assert.ok(l.length); assert.deepEqual(l, [...l].sort().reverse());
  const conFecha = D.cards.filter((c) => c.obs.some((o) => o.k === 'venta' && o.d && !o.subasta && !o.danada && !o.espejo_de && !o.otra_edicion && o.seguridad !== 'baja')); assert.equal(l.length, conFecha.length);
  const casa = await (await get('/')).text(); assert.ok(casa.indexOf('Las más caras vendidas') < casa.indexOf('Últimas ventas')); assert.deepEqual([...casa.matchAll(/class="venta-f" datetime="([^"]+)"/g)].map((m) => m[1]), l.slice(0, 14));
});

test('/metodo: pocas fuentes, con nombre limpio, y una sola versión sobre los lotes', async () => {
  const t = await (await get('/metodo')).text(); const tabla = t.slice(t.indexOf('Precios leídos</th>'), t.indexOf('</table>')); const webs = [...tabla.matchAll(/<th scope="row">([^<]+)</g)].map((m) => m[1]);
  assert.ok(webs.length >= 8 && webs.length <= 12, webs.join(', ')); assert.equal(new Set(webs).size, webs.length); for (const w of webs) assert.doesNotMatch(w, /[()぀-ヿ一-龯]|\.(?:com|jp|nl|shop|store)/, w);
  assert.doesNotMatch(t, /los lotes, los mazos y los sobres se descartan/); assert.match(t, /Los lotes solo se usan si la carta no se ha visto suelta/);
});
test('colecciones: solo sale quien lo elige, se ordena por valor y por expansiones y no enseña lo privado', async () => {
  resetLimits(); const caras = D.cards.filter((x) => x.value != null).sort((a, b) => b.value - a.value), corta = D.sets.filter((s) => !s.incompleta && s.main).sort((a, b) => a.total - b.total)[0];
  const rica = await signup('CopaUno'), llena = await signup('CopaDos'), sola = await signup('CopaTres'), enlace = await signup('CopaCuatro');
  await api('/api/coleccion', { card: caras[0].id, qty: 3, paid: 12345, note: 'secreto' }, rica); await api('/api/coleccion/varias', { cartas: D.cardsOf.get(corta.code).filter((x) => !x.var).map((x) => x.id), tener: true }, llena);
  for (const ck of [sola, enlace]) await api('/api/coleccion', { card: caras[1].id, qty: 1 }, ck);
  const lee = async (u, ck) => { const r = await get(u, ck); assert.equal(r.status, 200); return r.text(); }, orden = (t) => [...t.matchAll(/class="puesto [^"]*"><a href="\/u\/([^"]+)"/g)].map((m) => m[1]);
  assert.match(await lee('/colecciones', rica), /Añadir la mía/); await form('/cuenta/publica', { publica: '1' }, { cookie: enlace });
  const r = await form('/cuenta/publica', { publica: '2', volver: 'colecciones' }, { cookie: rica }); assert.equal(r.headers.get('location'), '/colecciones'); await form('/cuenta/publica', { publica: '2' }, { cookie: llena });
  let t = await lee('/colecciones'); assert.deepEqual(orden(t), ['CopaUno', 'CopaDos']); assert.doesNotMatch(t, /123,45|secreto|CopaTres|CopaCuatro/);
  assert.deepEqual(orden(await lee('/colecciones?orden=expansiones')), ['CopaDos', 'CopaUno']); assert.match(await lee('/colecciones', llena), /Vas en el puesto 2 de 2/);
  assert.equal((await get('/u/CopaUno')).status, 200); assert.equal((await get('/u/CopaCuatro')).status, 200); assert.equal((await get('/u/CopaTres')).status, 404);
  assert.equal((await form('/cuenta/publica', { publica: '7' }, { cookie: rica })).status, 400);
  await form('/cuenta/publica', { publica: '0' }, { cookie: rica }); t = await lee('/colecciones'); assert.deepEqual(orden(t), ['CopaDos']); assert.equal((await get('/u/CopaUno')).status, 404);
});
