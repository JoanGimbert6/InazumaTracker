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
const { chart, csv } = await import('../lib/views.js');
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
  assert.deepEqual(s('q=IG-15 043/080'), []); assert.ok(s('q=IG-15 043').includes('IG-15-043')); assert.ok(s('q=001/100').includes('1-1-001'));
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
  await form('/api/precio/borrar', { id, card: 'FF-001' }, { cookie: otro }); assert.equal(db.prepare('SELECT count(*) n FROM reports').get().n, 1);
  await form('/api/precio/borrar', { id, card: 'FF-001' }, { cookie: ck }); assert.equal(db.prepare('SELECT count(*) n FROM reports').get().n, 0);
});
test('invitados: la colección se dibuja con lo que manda el navegador', async () => {
  const items = [{ card: '1-1-001', qty: 2 }, { card: 'IG-08-005', qty: 1 }]; const c = (id) => D.cardById.get(id).value;
  const t = await (await api('/parcial/coleccion', { items })).text(); assert.ok(t.includes(new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(c('1-1-001') * 2 + c('IG-08-005'))));
  assert.match(await (await api('/parcial/cartas?tengo=sile', { items })).text(), />2 cartas</);
});
test('el gráfico solo sale con tres fechas o más', () => {
  const k = D.cards[0]; const o = (d, eur) => ({ d, eur, k: 'venta' });
  assert.equal(chart(k, [o('2026-01-01', 3), o('2026-02-01', 4)], []), '');
  assert.match(String(chart(k, [o('2026-01-01', 3)], [['2026-02-01', 4], ['2026-03-01', 5]])), /<polyline class="line" points="56\.0|<polyline/);
});
test('datos: ids únicos, sets conocidos y precios coherentes', () => {
  assert.equal(new Set(D.cards.map((c) => c.id)).size, D.cards.length);
  for (const c of D.cards) { assert.ok(D.setByCode.has(c.set)); assert.ok(c.img.length, c.id); if (c.price) assert.ok(c.value > 0 && ['v', 'o', 'l', 'r'].includes(c.price.k)); }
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
  assert.equal(rResumen.status, 413);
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
