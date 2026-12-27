import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ZONAS, borroso, busca, impreso, indice, junta, juzga, leerZona, recuadro, Votos } from '../public/js/lector.js';
import { abreHuellas, compara, estadoDe, homografia, lleva, localiza, reconoce } from '../public/js/ojo.js';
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
  assert.doesNotMatch(t, /capture=/); assert.doesNotMatch(t, /HTTPS|localhost/); assert.doesNotMatch(t, /style="|onclick=|<script>/);
  assert.match(r.headers.get('content-security-policy'), /worker-src 'self'/); assert.match(r.headers.get('permissions-policy'), /camera=\(self\)/);
  assert.match(await (await fetch(base)).text(), /href="\/escanear"/);
  const l = /data-lector="([^"]+)"/.exec(t)[1]; for (const u of [l, '/js/escaner.js', '/js/lector-worker.js', '/js/lector.js', '/js/red.js', '/js/ojo.js', '/js/mirada.js', '/datos/marco.bin', '/datos/huella.bin', '/datos/huellas.bin', '/css/escaner.css']) assert.equal((await fetch(base + u)).status, 200, u);
  assert.equal((await (await fetch(`${base}/api/cartas.json`)).json()).length, D.cards.length);
});
test('app.js se carga una sola vez: la página y el escáner piden la misma dirección', async () => {
  assert.match(await (await fetch(`${base}/escanear`)).text(), /src="\/js\/app\.js"/); assert.match(fs.readFileSync(pub('js/escaner.js'), 'utf8'), /from '\.\/app\.js'/);
});
test('cada carta tiene su forma impresa y todas se pueden escribir con el alfabeto de la red', () => {
  assert.deepEqual(impreso('1-1', '074', 100), ['1-1074/100', '1-1074A/100']); assert.deepEqual(impreso('IG-06', '025', 68), ['025/068', '025A/068']);
  assert.equal(impreso('EP-05', '042', 60)[0], 'EP-05-042'); assert.ok(impreso('EPS-01', '012', 12).includes('EP5-01-012')); assert.equal(impreso('P', '22', 60)[0], 'P-22'); assert.equal(impreso('R2', '081', 171)[0], 'R2-081/171'); assert.equal(impreso('IG-A4', '017', 20)[0], 'A4-017');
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
    if (px.id) { assert.ok(orden[0]?.ids.includes(px.id), `${f}: ${orden[0]?.clave}`); if (px.zona !== 'go') assert.equal(j.estado, 'segura', `${f} ${orden[0].lp}`); } else assert.notEqual(j.estado, 'segura', f);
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
test('el dibujo solo nunca basta: hace falta que el código diga lo mismo', () => {
  const o = (clave, lp, sabida) => ({ clave, ids: [clave], lp, sabida }), d = (clave, s, mas) => ({ clave, claves: [clave], ids: [clave], s, ...mas });
  assert.notEqual(junta([], [d('a', .97)]).estado, 'segura'); assert.equal(junta([], [d('a', .97)]).dibujo.clave, 'a');
  assert.equal(junta([o('a', -3), o('b', -4)], [d('a', .9), d('c', .4)]).estado, 'segura'); assert.equal(junta([o('b', -2), o('a', -9)], [d('a', .9)]).estado, 'duda');
  assert.equal(junta([o('b', -.01, true)], [d('a', .9)]).estado, 'duda', 'el dibujo desmiente al código si esa carta se conoce'); assert.equal(junta([o('b', -.01, false)], [d('a', .9)]).estado, 'segura', 'si no se conoce, manda el código');
  assert.equal(junta([], [d('a', .9), d('b', .85)]).dibujo, null, 'dos cartas casi iguales'); assert.equal(junta([o('b', -3)], [d('a', .9, { claves: ['a', 'b'] })]).estado, 'segura', 'dos ediciones con el mismo dibujo: decide el código');
  const v = new Votos(); for (let i = 0; i < 12; i++) assert.equal(v.suma([], [d('a', .95)]), null); assert.equal(v.propuesta().clave, 'a'); assert.equal(v.candidatas()[0].clave, 'a');
  const u = new Votos(); u.suma([], [d('a', .9)]); u.suma([], [d('b', .9)]); u.suma([], [d('a', .9)]); assert.equal(u.propuesta(), null);
});
const datos = (f) => { const b = fs.readFileSync(pub(`datos/${f}.bin`)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
test('encuentra una carta torcida, la reconoce entre las conocidas y también vista en un espejo', () => {
  // una carta inventada: borde, título, dibujo y texto. No hay ningún escaneo en el repositorio
  let s = 5; const azar = () => (s = (s * 16807) % 2147483647) / 2147483647, B = Array.from({ length: 48 }, () => [azar() * 230 + 10, azar() * 230 + 10, azar() * 230 + 10]), pinta = (x, y) => (x < .04 || y < .03 || x > .96 || y > .97 ? [25, 22, 24] : y < .11 ? [190, 45, 35] : y > .68 && y < .93 ? (Math.floor(y * 60) % 2 && x > .4 && x < .9 ? [90, 90, 96] : [236, 230, 214]) : y >= .93 ? [40, 120, 60] : Math.hypot(x - .5, (y - .4) * 1.4) < .22 ? [240, 190, 90] : B[Math.min(47, Math.floor(y * 8) * 6 + Math.floor(x * 6))]);
  const w = 480, h = 360, escena = (q) => { const m = homografia(q, [[0, 0], [1, 0], [1, 1], [0, 1]]), d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = lleva(m, x + .5, y + .5); d.set([...(u >= 0 && v >= 0 && u < 1 && v < 1 ? pinta(u, v) : [92 + (x % 3), 84, 78]), 255], 4 * (y * w + x)); } return { d, w, h }; };
  const marco = abre(datos('marco')), huella = abre(datos('huella')), q = [[170, 60], [318, 74], [300, 285], [150, 268]], im = escena(q), r = localiza(im, marco); assert.ok(r.p > .5); const caja = r.q.map((p) => Math.min(...q.map((o) => Math.hypot(p[0] - o[0], p[1] - o[1])))); assert.ok(Math.max(...caja) < 24, caja.join());
  // comparar con 64 cartas que solo tienen un número cada una devuelve la huella tal cual
  const eje = new Float32Array(64 * 64); for (let i = 0; i < 64; i++) eje[i * 65] = 1; const recta = [[130, 20], [360, 20], [360, 341], [130, 341]], suya = compara(escena(recta), recta, { huella, conocidas: { d: 64, claves: Array.from({ length: 64 }, (_, i) => String(i)), v: eje } }, [0], 64).orden;
  const v = new Float32Array(128); for (const o of suya) v[Number(o.clave)] = o.s; for (let i = 0; i < 64; i++) v[64 + i] = v[(i * 7 + 3) % 64]; const conocidas = { d: 64, claves: ['suya', 'otra'], v };
  const c = reconoce(im, { marco, huella, conocidas }, { todas: true }); assert.equal(c.orden[0].clave, 'suya'); assert.ok(c.orden[0].s > .6, String(c.orden[0].s)); c.esq.forEach((p, i) => assert.ok(Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) < 24));
  const espejo = q.map(([x, y]) => [w - x, y]), ve = (giros) => compara(escena(espejo), [1, 0, 3, 2].map((i) => espejo[i]), { huella, conocidas }, giros).orden[0].s;
  assert.ok(ve([4, 5, 6, 7]) > .6 && ve([4, 5, 6, 7]) > ve([0, 1, 2, 3]) + .1, `${ve([4, 5, 6, 7])} ${ve([0, 1, 2, 3])}`);
  const g = abreHuellas(datos('huellas')); assert.ok(g.claves.length > 2500 && g.v.length === g.claves.length * g.d); const claves = new Set(idx.codigos.map((c) => c.clave)); assert.ok(g.claves.every((c) => c.split(' ').every((k) => claves.has(k))));
  const e = estadoDe(im, q); assert.ok(e.luz > 60 && e.luz < 200 && e.brillo < .02); assert.ok(estadoDe({ ...im, d: new Uint8ClampedArray(im.d.length).fill(255) }, q).brillo > .9);
});
test('los pesos caben en pocos cientos de KB', () => { const k = ['lector', 'marco', 'huella', 'huellas'].map((f) => fs.statSync(pub(`datos/${f}.bin`)).size / 1024); assert.ok(k.reduce((a, b) => a + b) < 800, k.map(Math.round).join(' + ')); });
test('siempre dice qué pasa cuando no se lee', async () => {
  globalThis.document ??= { createElement: () => ({ getContext: () => ({}) }) }; const { consejo } = await import('../public/js/mirada.js'); const v = { p: 1, luz: 120, brillo: 0, letra: 9, ancho: 700, borrosa: false }, c = (o, m = false) => consejo(o && { ...v, ...o }, { H: 720, movil: m });
  assert.match(c(null), /No encuentro la carta/); assert.match(c({ p: .2 }), /No encuentro la carta/); assert.match(c({ luz: 20 }), /poca luz/); assert.match(c({ brillo: .2 }), /brillo/); assert.match(c({ letra: 3, ancho: 250 }), /Acércala/);
  assert.match(c({ borrosa: true }), /no enfoca tan cerca/); assert.match(c({ borrosa: true }, true), /Aléjala/); assert.match(c({ letra: 5, ancho: 400 }), /no llega a leer/); assert.ok(c({}).length > 5);
});
test('de una foto que no sale solo dice lo que sabe', async () => {
  globalThis.document ??= { createElement: () => ({ getContext: () => ({}) }) }; const { pistaFoto } = await import('../public/js/mirada.js'), v = { p: 1, luz: 120, borrosa: false };
  assert.equal(pistaFoto(undefined), ''); assert.equal(pistaFoto(v), ''); assert.match(pistaFoto({ p: .1 }), /No veo ninguna carta.*buena luz/); assert.match(pistaFoto({ ...v, luz: 20 }), /muy oscura/); assert.match(pistaFoto({ ...v, borrosa: true }), /borrosa/);
});
test('sabe si el trozo del código está borroso', () => {
  const w = 200, h = 80, haz = (k, n) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 135 + 75 * Math.tanh(k * Math.sin(2 * Math.PI * x / n)); d.set([v, v, v, 255], 4 * (y * w + x)); } return { d, w, h, alto: 16 }; };
  assert.ok(borroso(haz(9, 20)) < .2); assert.ok(borroso(haz(.4, 60)) > .28);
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
