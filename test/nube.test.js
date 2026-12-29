// La versión publicada con cuentas: el mismo servidor contra una base que habla como Turso (su API HTTP), hecha aquí con SQLite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const mem = new DatabaseSync(':memory:'); let caida = false; const vistas = [];
const de = (v) => (v.type === 'null' ? null : v.type === 'integer' ? Number(v.value) : v.type === 'blob' ? Buffer.from(v.base64, 'base64') : v.value);
const a = (v) => (v == null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : typeof v === 'string' ? { type: 'text', value: v } : { type: 'blob', base64: Buffer.from(v).toString('base64').replace(/=+$/, '') });
const uno = ({ sql, args = [] }) => { vistas.push(sql); const s = mem.prepare(sql), cols = s.columns(), v = args.map(de); if (!cols.length) return { cols: [], rows: [], affected_row_count: Number(s.run(...v).changes) }; const f = s.all(...v); return { cols: cols.map((c) => ({ name: c.name })), rows: f.map((x) => cols.map((c) => a(x[c.name]))), affected_row_count: f.length }; };
const cumple = (c, r) => (!c ? true : c.type === 'ok' ? Boolean(r.step_results[c.step]) : c.type === 'not' ? !cumple(c.cond, r) : c.conds.every((x) => cumple(x, r)));
const falso = http.createServer(async (q, s) => {
  let t = ''; for await (const x of q) t += x; if (caida || q.headers.authorization !== 'Bearer clave' || q.url !== '/v2/pipeline') { s.writeHead(caida ? 503 : 401); return s.end('no'); }
  const [p] = JSON.parse(t).requests; let r;
  try {
    if (p.type === 'execute') r = uno(p.stmt);
    else { r = { step_results: [], step_errors: [] }; for (const x of p.batch.steps) { let bien = null, mal = null; if (cumple(x.condition, r)) try { bien = uno(x.stmt); } catch (e) { mal = { message: e.message }; } r.step_results.push(bien); r.step_errors.push(mal); } }
    s.end(JSON.stringify({ results: [{ type: 'ok', response: { type: p.type, result: r } }, { type: 'ok', response: { type: 'close' } }] }));
  } catch (e) { s.end(JSON.stringify({ results: [{ type: 'error', error: { message: e.message } }] })); }
});
await new Promise((ok) => { falso.listen(0, '127.0.0.1', ok); });
Object.assign(process.env, { SIN_CUENTAS: '1', DB_PATH: ':memory:', TURSO_DATABASE_URL: `http://127.0.0.1:${falso.address().port}`, TURSO_AUTH_TOKEN: 'clave' });
const { server, resetLimits } = await import('../server.js');
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
const base = `http://127.0.0.1:${server.address().port}`;
after(() => { for (const s of [server, falso]) { s.close(); s.closeAllConnections(); } });
const form = (u, d, cookie = '') => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded', cookie }, body: new URLSearchParams(d) });
const api = (u, d, cookie) => fetch(base + u, { method: 'POST', headers: { origin: base, 'content-type': 'application/json', cookie }, body: JSON.stringify(d) });
const ve = async (u, cookie = '') => (await fetch(base + u, { headers: { cookie }, redirect: 'manual' })).text();
const galleta = (r) => r.headers.get('set-cookie').split(';')[0];

test('cuentas en la nube: se crean, guardan la colección y entran desde otro sitio', async () => {
  assert.match(await ve('/'), /href="\/entrar"/); assert.doesNotMatch(await ve('/'), /\/buzon|perfil\.js/);
  const r = await form('/registro', { nombre: 'Mamoru', clave: 'contrasena-larga', correo: 'Mamoru@Ejemplo.com' }); assert.equal(r.status, 303); const ck = galleta(r);
  const f = await (await api('/api/coleccion/fusionar', { items: [{ card: 'FF-001', qty: 2, note: 'mía' }, { card: 'GC-055', qty: 1, paid: 250 }] }, ck)).json(); assert.equal(f.merged, 2);
  await api('/api/coleccion/fusionar', { items: [{ card: 'FF-001', qty: 1, note: 'otra' }, { card: 'GC-055', qty: 4 }] }, ck);
  const otra = galleta(await form('/entrar', { nombre: 'mamoru@ejemplo.com', clave: 'contrasena-larga' })); const { items } = await (await fetch(`${base}/api/coleccion`, { headers: { cookie: otra } })).json();
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.card, [i.qty, i.note, i.paid]])), { 'FF-001': [2, 'mía', null], 'GC-055': [4, '', 250] });
  assert.equal((await (await api('/api/coleccion/varias', { cartas: ['FF-001', 'FF-002'], tener: true }, ck)).json()).cambiadas, 1); assert.equal((await (await api('/api/coleccion/varias', { cartas: ['FF-002'], tener: false }, ck)).json()).cambiadas, 1);
  assert.match(await ve('/cuenta', ck), /mamoru@ejemplo\.com/); assert.match(await ve('/coleccion', ck), /GC-055/); assert.doesNotMatch(await ve('/coleccion', ck), /\/buzon/);
  assert.equal((await fetch(`${base}/buzon`, { headers: { cookie: ck } })).status, 404);
  assert.equal(mem.prepare('SELECT pass FROM users').get().pass.includes('contrasena'), false);
});

test('nombre y correo no se repiten, ni con dos altas a la vez, y no queda ninguna a medias', async () => {
  assert.equal((await form('/registro', { nombre: 'mamoru', clave: 'contrasena-larga' })).status, 422);
  const [x, y] = await Promise.all(['Kazemaru', 'Someoka'].map((nombre) => form('/registro', { nombre, clave: 'contrasena-larga', correo: 'uno@ejemplo.com' }))); assert.deepEqual([x.status, y.status].sort(), [303, 422]);
  assert.equal(mem.prepare("SELECT count(*) n FROM users WHERE name IN ('Kazemaru', 'Someoka')").get().n, 1);
});

test('foto sin datos de la cámara, perfil público y precios apuntados', async () => {
  const ck = galleta(await form('/entrar', { nombre: 'Mamoru', clave: 'contrasena-larga' }));
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 12]), Buffer.from('Exif\0\0GPS!')]).subarray(0, 14), sof = Buffer.from([0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const jpg = (medida = sof) => Buffer.concat([Buffer.from([0xff, 0xd8]), exif, medida, Buffer.from([0xff, 0xda, 0, 2]), Buffer.alloc(30, 7), Buffer.from([0xff, 0xd9])]); const sube = (b) => fetch(`${base}/cuenta/foto`, { method: 'POST', headers: { origin: base, 'content-type': 'image/jpeg', cookie: ck }, body: b });
  assert.equal((await sube(jpg())).status, 200); const cero = Buffer.from(sof); cero.fill(0, 5, 9); assert.equal((await sube(jpg(cero))).status, 422);
  assert.match(await ve('/u/Mamoru'), /no existe/i); await form('/cuenta/publica', { publica: '1' }, ck); assert.match(await ve('/u/Mamoru'), /data-ajena/);
  const foto = Buffer.from(await (await fetch(`${base}/u/Mamoru/foto`)).arrayBuffer()); assert.equal(foto.includes('Exif'), false); assert.ok(foto.includes(sof)); assert.equal(foto.length, jpg().length - exif.length);
  const hoy = new Date().toISOString().slice(0, 10); assert.equal((await form('/api/precio', { card: 'FF-001', precio: '33,33', tipo: 'venta', sitio: 'Wallapop', fecha: hoy, enlace: '' }, ck)).status, 303); assert.match(await ve('/carta/FF-001'), /33,33[^]*visto por Mamoru/);
});

test('el tope de intentos se cuenta en la base: vale entre copias del servidor', async () => {
  let ultimo; for (let i = 0; i < 9; i++) { resetLimits(); ultimo = await form('/entrar', { nombre: 'Endou', clave: 'mala-mala-mala' }); } assert.equal(ultimo.status, 429);
  assert.equal(mem.prepare("SELECT count(*) n FROM limites WHERE k LIKE '%127.0%' OR length(k) <> 64").get().n, 0, 'sin direcciones a la vista'); mem.exec('DELETE FROM limites'); resetLimits();
});

test('cambiar la contraseña en la nube: cierra las demás sesiones, y si falla a medias no cambia nada', async () => {
  const entra = (clave) => form('/entrar', { nombre: 'Mamoru', clave }), ck = galleta(await entra('contrasena-larga')), otra = galleta(await entra('contrasena-larga')), dentro = async (c) => (await fetch(`${base}/api/coleccion`, { headers: { cookie: c } })).status;
  const cambia = (clave, nueva) => form('/cuenta/clave', { clave, nueva }, ck); assert.equal((await cambia('mala-mala-mala', 'otra-mas-larga')).status, 422);
  mem.exec("CREATE TRIGGER falla BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'a medias'); END"); const e = console.error; console.error = () => {};
  try { assert.equal((await cambia('contrasena-larga', 'otra-mas-larga')).status, 500); } finally { mem.exec('DROP TRIGGER falla'); console.error = e; }
  assert.equal((await entra('contrasena-larga')).status, 303); assert.equal(await dentro(otra), 200);
  assert.equal((await cambia('contrasena-larga', 'otra-mas-larga')).status, 303); assert.deepEqual([await dentro(ck), await dentro(otra)], [200, 401]); assert.equal((await entra('contrasena-larga')).status, 401);
  assert.equal((await cambia('otra-mas-larga', 'contrasena-larga')).status, 303);
  let ultimo; for (let i = 0; i < 9; i++) { resetLimits(); ultimo = await cambia('mala-mala-mala', 'otra-mas-larga'); } assert.equal(ultimo.status, 429, 'el tope se cuenta en la base'); mem.exec('DELETE FROM limites'); resetLimits();
});

test('con la base caída se siguen viendo las cartas, y a quien tiene sesión no se le hace pasar por invitado', async () => {
  const ck = galleta(await form('/entrar', { nombre: 'Mamoru', clave: 'contrasena-larga' })); caida = true; const e = console.error; console.error = () => {};
  try { assert.equal((await fetch(`${base}/carta/FF-001`)).status, 200); assert.equal((await fetch(`${base}/cartas`)).status, 200); assert.equal((await fetch(`${base}/coleccion`, { headers: { cookie: ck } })).status, 500); } finally { caida = false; console.error = e; }
});

test('borrar la cuenta no deja nada suyo', async () => {
  const ck = galleta(await form('/entrar', { nombre: 'Mamoru', clave: 'contrasena-larga' })), { id } = mem.prepare("SELECT id FROM users WHERE name = 'Mamoru'").get();
  assert.equal((await form('/cuenta/borrar', { confirmar: 'Mamoru', clave: 'contrasena-larga' }, ck)).status, 303);
  for (const t of ['items', 'sessions', 'reports', 'correos', 'retratos', 'retos']) assert.equal(mem.prepare(`SELECT count(*) n FROM ${t} WHERE user_id = ?`).get(id).n, 0, t);
  assert.equal(mem.prepare('SELECT count(*) n FROM users WHERE id = ?').get(id).n, 0);
});

test('avisos de eBay: contesta al reto y acepta los avisos, solo si hay código', async () => {
  assert.equal((await fetch(`${base}/ebay/avisos?challenge_code=abc`)).status, 404); process.env.EBAY_AVISOS = 'codigo';
  try {
    const r = await fetch(`${base}/ebay/avisos?challenge_code=abc`); assert.match(r.headers.get('content-type'), /^application\/json/);
    assert.equal((await r.json()).challengeResponse, createHash('sha256').update('abccodigohttps://inazumatracker.vercel.app/ebay/avisos').digest('hex'));
    assert.equal((await fetch(`${base}/ebay/avisos`, { method: 'POST', body: '{}' })).status, 204); assert.equal((await fetch(`${base}/ebay/avisos`)).status, 400);
  } finally { delete process.env.EBAY_AVISOS; }
});
