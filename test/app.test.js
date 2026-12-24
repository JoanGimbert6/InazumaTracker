import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazumatracker-'));
process.env.DB_PATH = path.join(dir, 't.db');
const { server } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');
const { chart } = await import('../lib/views.js');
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
  const f = await (await api('/api/coleccion/fusionar', { items: [{ card: '1-1-001', qty: 9 }, { card: '1-1-002', qty: 1 }, { card: 'falsa', qty: 1 }] }, ck)).json();
  assert.deepEqual(Object.fromEntries(f.items.map((i) => [i.card, i.qty])), { '1-1-001': 3, '1-1-002': 1 });
  assert.match(await (await get('/coleccion.csv', ck)).text(), /'=HYPERLINK/);
  assert.equal((await get('/u/Endou')).status, 404); await form('/cuenta/publica', { publica: '1' }, { cookie: ck });
  const pub = await (await get('/u/Endou')).text(); assert.match(pub, /Mark Evans/); assert.doesNotMatch(pub, /3,50|HYPERLINK/);
  assert.match(await (await get('/cartas?tengo=repe', ck)).text(), />1 carta</);
  for (const bad of [{ card: 'x', qty: 1 }, { card: '1-1-001', qty: -1 }, { card: '1-1-001', qty: 1.5 }, { card: '1-1-001', qty: 1, paid: 'x' }]) assert.equal((await api('/api/coleccion', bad, ck)).status, 400);
  await api('/api/coleccion', { card: '1-1-002', qty: 0 }, ck); assert.equal((await (await get('/api/coleccion', ck)).json()).items.length, 1);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'otro' }, { cookie: ck })).status, 422);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'Endou' }, { cookie: ck })).status, 303); assert.equal((await get('/api/coleccion', ck)).status, 401);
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
test('las estimaciones no parecen ventas: llevan ~ y su etiqueta', async () => {
  for (const [k, tag, est] of [['v', 'vendida', false], ['o', 'en venta', false], ['l', 'estimado por lote', true], ['r', 'orientativo', true]]) {
    const c = D.cards.find((x) => x.price?.k === k && !x.price.tope_oferta); const t = await (await get(`/carta/${c.id}`)).text(); const box = t.slice(t.indexOf('<p class="value'), t.indexOf('</p>', t.indexOf('<p class="value')));
    assert.match(box, new RegExp(`pk-${k}">${tag}<`)); assert.equal(box.includes('~'), est, c.id);
  }
});
test('la portada y la ficha llevan la carta en 3D y ya no hay retratos', async () => {
  for (const u of ['/', '/carta/1-1-001', '/sets', '/set/1-1']) { const t = await (await get(u)).text(); assert.doesNotMatch(t, /sprite|transparent/); if (!u.startsWith('/set')) assert.match(t, /class="c3d /); }
  assert.match(await (await get('/carta/2-4-01')).text(), /data-dorso="https:/); // con dos caras escaneadas, detras va la segunda
  for (const s of ['ie', 'go', 'ep']) assert.equal((await get(`/img/dorso-${s}.svg`)).status, 200);
});
