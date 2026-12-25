import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ZONAS, busca, impreso, indice, juzga, leerZona, recuadro, Votos } from '../public/js/lector.js';
import { abre, arbol, posibles, ABC } from '../public/js/red.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-esc-'));
process.env.DB_PATH = path.join(dir, 't.db');
const { server } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');
const pub = (f) => path.join(import.meta.dirname, '../public', f);
let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const cartas = JSON.parse(D.escaneables), idx = indice(cartas);
const bin = fs.readFileSync(pub('datos/lector.bin')), red = abre(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
/** Recortes de cartas reales: JSON con las medidas y detrás los píxeles RGB, todo comprimido */
const recorte = (f) => {
  const b = gunzipSync(fs.readFileSync(path.join(import.meta.dirname, 'recortes', f))), n = b.readUInt32LE(0), m = JSON.parse(b.toString('utf8', 4, 4 + n)), d = new Uint8ClampedArray(m.w * m.h * 4).fill(255);
  for (let i = 0; i < m.w * m.h; i++) for (let k = 0; k < 3; k++) d[4 * i + k] = b[4 + n + 3 * i + k];
  return { ...m, d };
};

test('la página carga el lector y explica cuándo funciona la cámara', async () => {
  const r = await fetch(`${base}/escanear`), t = await r.text(); assert.equal(r.status, 200);
  assert.match(t, /capture="environment"/); assert.match(t, /HTTPS o en este mismo ordenador/); assert.doesNotMatch(t, /style="|onclick=|<script>/);
  assert.match(r.headers.get('content-security-policy'), /worker-src 'self'/); assert.match(r.headers.get('permissions-policy'), /camera=\(self\)/);
  assert.match(await (await fetch(base)).text(), /href="\/escanear"/);
  const l = /data-lector="([^"]+)"/.exec(t)[1]; for (const u of [l, '/js/escaner.js', '/js/lector-worker.js', '/js/lector.js', '/js/red.js', '/css/escaner.css']) assert.equal((await fetch(base + u)).status, 200, u);
  assert.equal((await (await fetch(`${base}/api/cartas.json`)).json()).length, D.cards.length);
});
test('app.js se carga una sola vez: la página y el escáner piden la misma dirección', async () => {
  assert.match(await (await fetch(`${base}/escanear`)).text(), /src="\/js\/app\.js"/); assert.match(fs.readFileSync(pub('js/escaner.js'), 'utf8'), /from '\.\/app\.js'/);
});
test('cada carta tiene su forma impresa y todas se pueden escribir con el alfabeto de la red', () => {
  assert.deepEqual(impreso('1-1', '074', 100), ['1-1074/100', '1-1074A/100']); assert.deepEqual(impreso('IG-06', '025', 68), ['025/068', '025A/068']);
  assert.equal(impreso('EP-05', '042', 60)[0], 'EP-05-042'); assert.equal(impreso('P', '22', 60)[0], 'P-22'); assert.equal(impreso('R2', '081', 171)[0], 'R2-081/171'); assert.equal(impreso('IG-A4', '017', 20)[0], 'A4-017');
  for (const c of idx.codigos) for (const f of c.formas) assert.ok([...f].every((l) => ABC.includes(l)), f);
  assert.equal(idx.codigos.reduce((n, c) => n + c.ids.length, 0), cartas.length);
});
test('la búsqueda en el árbol da la probabilidad exacta y solo textos del catálogo', () => {
  const C = ABC.length + 1, T = 5, d = new Float32Array(T * C), pon = (t, l, p) => { d[t * C + ABC.indexOf(l) + 1] = p; d[t * C] = 1 - p; };
  pon(0, 'P', 1); pon(1, '-', 1); pon(2, '2', .75); d[2 * C] = 0; d[2 * C + ABC.indexOf('7') + 1] = .25; pon(3, '2', 0); pon(4, '2', 1);
  const r = posibles({ T, C, d }, arbol([['P-22', 'a'], ['P-72', 'b'], ['P-2', 'c'], ['P-23', 'd']])); assert.deepEqual(r.map((x) => x[0]), ['a', 'b']); assert.ok(Math.abs(Math.exp(r[0][1]) - .75) < 1e-6);
});
test('lee recortes reales de las tres familias y no se inventa nada donde no hay código', () => {
  for (const f of fs.readdirSync(path.join(import.meta.dirname, 'recortes'))) {
    const px = recorte(f), { orden } = leerZona(px, px.zona, idx, red), j = juzga(orden);
    if (px.id) { assert.ok(orden[0]?.ids.includes(px.id), `${f}: ${orden[0]?.clave}`); assert.equal(j.estado, 'segura', `${f} ${orden[0].lp}`); } else assert.notEqual(j.estado, 'segura', f);
  }
});
test('una lectura dudosa nunca es segura', () => {
  const o = (clave, lp) => ({ clave, ids: [clave], lp });
  assert.equal(juzga([]).estado, 'nada'); assert.equal(juzga([o('a', -20)]).estado, 'nada'); assert.equal(juzga([o('a', -.01)]).estado, 'segura');
  assert.equal(juzga([o('a', -.01), o('b', -1)]).estado, 'duda'); assert.equal(juzga([o('a', -5)]).estado, 'duda');
});
test('hacen falta varios fotogramas de acuerdo, y dos cartas seguras distintas no confirman ninguna', () => {
  const o = (clave, lp = -.01) => [{ clave, ids: [clave], lp }]; let v = new Votos();
  assert.equal(v.suma(o('a')), null); assert.equal(v.suma(o('a')), null); assert.equal(v.suma(o('a'))?.clave, 'a');
  v = new Votos(); v.suma(o('a')); v.suma(o('b')); v.suma(o('a')); assert.equal(v.suma(o('a')), null); assert.deepEqual(v.candidatas().map((x) => x.clave).sort(), ['a', 'b']);
  v = new Votos(); for (let i = 0; i < 9; i++) assert.equal(v.suma(o('a', -4)), null); assert.equal(v.candidatas()[0].clave, 'a');
});
test('el recuadro de cada zona cae dentro de la carta y no pide más píxeles de los que hacen falta', () => {
  for (const z of Object.keys(ZONAS)) for (const W of [400, 900, 3000]) {
    const m = /H$|S$/.test(z) ? { x: 50, y: 80, w: W * 1.4, h: W } : { x: 50, y: 80, w: W, h: W * 1.4 }, r = recuadro(m, z);
    assert.ok(r.x > m.x - W * .1 && r.x + r.w < m.x + m.w + W * .1 && r.y > m.y && r.y + r.h < m.y + m.h + W * .1); assert.ok(r.cw * r.ch < 200000 && r.alto <= 20.001 && r.cw <= Math.ceil(r.w));
  }
});
test('encuentra la carta en una foto con fondo liso y descarta lo que no tiene su forma', () => {
  const w = 150, h = 200, foto = (x0, y0, x1, y1) => { const d = new Uint8ClampedArray(w * h * 4).fill(120); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set([x % 2 ? 200 : 30, 60, 20, 255], 4 * (y * w + x)); return d; };
  assert.deepEqual(busca(foto(30, 40, 102, 140), w, h), { x: 30, y: 40, w: 72, h: 100 }); assert.equal(busca(foto(20, 90, 140, 110), w, h), null); assert.equal(busca(foto(0, 0, 0, 0), w, h), null);
});
test('la foto que se guarda sale enderezada: encuentra los bordes de una carta torcida y respeta su parte de arriba', async () => {
  const { ajustaBordes, esquinasDe } = await import('../public/js/fotos.js'); const m = { x: 60, y: 50, w: 252, h: 352 };
  assert.deepEqual(esquinasDe(m)[0], { x: 60, y: 50 }); assert.deepEqual(esquinasDe(m, 1)[0], { x: 60, y: 402 }); assert.deepEqual(esquinasDe(m, 1)[1], { x: 60, y: 50 }); assert.deepEqual(esquinasDe(m, -1)[0], { x: 312, y: 50 });
  // una carta de borde oscuro, girada 2 grados y algo desplazada, sobre una mesa clara
  const w = 372, h = 452, a = (2 * Math.PI) / 180, cx = 190, cy = 230, real = [[-126, -176], [126, -176], [126, 176], [-126, 176]].map(([x, y]) => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) }));
  for (const borde of [[25, 25, 30, 255], [205, 165, 70, 255]]) { // oscuro, y dorado casi como la mesa
  const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x - cx) * Math.cos(a) + (y - cy) * Math.sin(a), v = -(x - cx) * Math.sin(a) + (y - cy) * Math.cos(a), dentro = Math.abs(u) <= 126 && Math.abs(v) <= 176, marco = Math.abs(u) > 116 || Math.abs(v) > 166; d.set(dentro ? (marco ? borde : [220, 60 + ((x * 7 + y * 3) % 90), 40, 255]) : [186, 160 + ((x + y) % 5), 130, 255], (y * w + x) * 4); }
  const r = ajustaBordes(d, w, h, esquinasDe(m)); assert.ok(r); r.forEach((p, i) => assert.ok(Math.hypot(p.x - real[i].x, p.y - real[i].y) < 3, `esquina ${i}: ${JSON.stringify([p, real[i]])}`)); }
  assert.equal(ajustaBordes(new Uint8ClampedArray(w * h * 4).fill(120), w, h, esquinasDe(m)), null, 'sin bordes claros no se inventa nada');
});
