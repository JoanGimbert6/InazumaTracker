// Evolución mensual. Los historiales de aquí son de mentira y no salen de los tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as D from '../lib/data.js';
import { chart, miniEvolucion } from '../lib/views.js';
import { createUpdater, guardaHistorial, medicionDelMes } from '../lib/actualiza.js';

const k = D.cardById.get('1-1-001');
const mes = (i, dia = '20') => `${new Date(Date.UTC(2026, 11 - i, 15)).toISOString().slice(0, 7)}-${dia}`;
/** n meses seguidos hasta diciembre de 2026, del más antiguo al más nuevo */
const serie = (n, f = (i) => [10 + i, 'v']) => Array.from({ length: n }, (_, j) => { const i = n - 1 - j; return [mes(i), ...f(j)]; });
const cuenta = (t, re) => (String(t).match(re) ?? []).length;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-hist-'));

test('un punto por mes: gana la última medición de cada mes', () => {
  const r = D.porMes([['2026-12-24', 9, 'v'], ['2026-12-03', 5, 'o'], ['2026-11-30', 4, 'o'], ['2026-11-02', 7, 'o']]);
  assert.deepEqual(r.map((x) => [x.m, x.d, x.v, x.k]), [['2026-11', '2026-11-30', 4, 'o'], ['2026-12', '2026-12-24', 9, 'v']]);
  assert.deepEqual(D.rango('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('la variación solo compara meses seguidos y del mismo tipo de precio', () => {
  const v = (l) => D.variacion(D.porMes(l));
  assert.equal(v([]), null);
  assert.deepEqual(v([['2026-12-24', 9, 'v']]), { caso: 'primero', desde: '2026-12' });
  assert.deepEqual(v([['2026-10-24', 8, 'v'], ['2026-12-24', 9, 'v']]), { caso: 'hueco', mes: '2026-11' });
  assert.deepEqual(v([['2026-11-24', 8, 'o'], ['2026-12-24', 9, 'v']]), { caso: 'tipo', de: 'o', a: 'v', mes: '2026-11' });
  const c = v([['2025-12-24', 8, 'v'], ['2026-01-24', 10, 'v']]); assert.equal(c.caso, 'compara'); assert.equal(c.eur, 2); assert.equal(c.pct, 25);
});

test('gráfico con 2, 6 y 18 meses, y ninguno con un solo punto', () => {
  assert.equal(chart(k, [], serie(1)), '');
  for (const n of [2, 6, 18]) {
    const t = String(chart(k, [], serie(n)));
    assert.equal(cuenta(t, /class="pt pt-v"/g), n, `${n} puntos`); assert.equal(cuenta(t, /class="line"/g), n - 1, `${n - 1} tramos`); assert.doesNotMatch(t, /NaN|undefined|Infinity/);
    assert.match(t, /\+1,00 €/); assert.match(t, /Máximo/); assert.match(t, /Mínimo/);
  }
  assert.equal(chart(k, [{ k: 'venta', d: '2026-12-01', eur: 3 }], []), '', 'sin mediciones no hay gráfico');
});

test('un mes sin lecturas nuevas repite el valor y dice de cuándo es', () => {
  const l = [['2026-12-24', 10, 'v', '2026-12-24'], ['2027-01-02', 10, 'v', '2026-12-24'], ['2027-02-01', 10, 'v', '2026-12-24']];
  assert.deepEqual(D.variacion(D.porMes(l)), { caso: 'igual', mes: '2027-01', lectura: '2026-12-24', repite: true });
  const t = String(chart(k, [], l)); assert.equal(cuenta(t, /class="pt pt-v pt-repite"/g), 2); assert.equal(cuenta(t, /class="pt pt-v"/g), 1);
  assert.match(t, /Sin lecturas nuevas desde el 24 dic 2026: el último punto repite el precio/); assert.doesNotMatch(t, /Sin cambios/); assert.match(t, /Mes sin lecturas nuevas/);
  const otro = String(chart(k, [], [l[0], ['2027-01-02', 10.4, 'v', '2026-12-24']])); assert.match(otro, /la diferencia sale de recalcular/); assert.doesNotMatch(otro, /repite el precio|\+0,40/);
  const leida = String(chart(k, [], [l[0], ['2027-01-20', 10, 'v', '2027-01-18']])); assert.match(leida, /Sin cambios/); assert.doesNotMatch(leida, /pt-repite/);
  assert.match(String(miniEvolucion([{ card: k.id, qty: 2 }], new Map([[k.id, l]]))), /Sin lecturas nuevas/);
});

test('un mes sin medir queda como hueco y un cambio de tipo no se une ni se compara', () => {
  const hueco = String(chart(k, [], serie(6).filter((x) => !x[0].startsWith('2026-10')))); assert.equal(cuenta(hueco, /class="pt pt-v"/g), 5); assert.equal(cuenta(hueco, /class="line"/g), 3); assert.match(hueco, />oct</); assert.match(hueco, /Sin medición/);
  const tipo = String(chart(k, [], serie(6, (j) => [10, j < 5 ? 'o' : 'v']))); assert.equal(cuenta(tipo, /class="line"/g), 4); assert.equal(cuenta(tipo, /class="corte"/g), 1); assert.match(tipo, /No es una subida ni una bajada real/); assert.match(tipo, /Sin comparar/);
});

test('las ventas con fecha real salen aparte y no se unen a las mediciones', () => {
  const o = (d, eur, x = {}) => ({ k: 'venta', d, eur, ...x });
  const t = String(chart(k, [o('2026-09-10', 12), o(null, 5), o('no-es-fecha', 5), { k: 'oferta', d: '2026-08-01', eur: 9 }], serie(1)));
  assert.match(t, /Seguimos este precio desde diciembre de 2026/); assert.doesNotMatch(t, /Máximo/); assert.equal(cuenta(t, /class="pt pt-suelta"/g), 1); assert.equal(cuenta(t, /class="line"/g), 0); assert.match(t, /Venta suelta con fecha/); assert.match(t, />sept</);
});

test('las tarifas antiguas de tienda van aparte: ni línea, ni variación, ni máximo', () => {
  const v = (d, eur) => ({ k: 'oferta', tipo: 'historico', d, eur, edicion: 'francesa', otra_edicion: true });
  const t = String(chart(k, [v('2012-05-25', 99), v('2015-05-23', 98)], serie(2)));
  assert.equal(cuenta(t, /class="pt pt-antiguo"/g), 2); assert.equal(cuenta(t, /class="line"/g), 1); assert.match(t, /Tarifa antigua de una tienda, edición francesa/); assert.match(t, />2012</); assert.match(t, />2015</);
  assert.doesNotMatch(t.slice(t.indexOf('<dl'), t.indexOf('</dl>')), /99|98/); assert.match(t, /\+1,00/);
  assert.equal(chart(k, [v('2012-05-25', 99)], []), '');
});

test('valor de la colección: solo suma las cartas medidas todos los meses', () => {
  const h = new Map([['1-1-001', serie(3, (j) => [10 + j, 'v'])], ['1-1-002', serie(1, () => [50, 'o'])]]);
  const e = D.evolucion([{ card: '1-1-001', qty: 2 }, { card: '1-1-002', qty: 1 }, { card: '1-1-003', qty: 1 }], h);
  assert.deepEqual(e.puntos.map((p) => p.v), [20, 22, 24]); assert.equal(e.cuentan, 1); assert.equal(e.medidas, 2);
  for (const [n, puntos] of [[1, 0], [2, 2], [6, 6], [18, 18]]) assert.equal(cuenta(miniEvolucion([{ card: '1-1-001', qty: 1 }], new Map([['1-1-001', serie(n)]])), /class="pt pt-/g), puntos);
  assert.equal(miniEvolucion([{ card: '1-1-003', qty: 1 }], new Map()), '');
});

test('el historial real solo tiene mediciones con tipo, sin orientativas', () => {
  for (const [id, l] of D.history) for (const [d, v, t] of l) { assert.match(d, /^\d{4}-\d\d-\d\d$/); assert.ok(v > 0, id); assert.ok(['v', 'o', 'l'].includes(t), id); }
  assert.ok(D.meses.length >= 1);
});

/* ---------- guardado ---------- */
function carpeta(actualizado, historial = {}) {
  const dir = tmp(); for (const d of ['app', 'historial']) fs.mkdirSync(path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'app', 'prices.json'), JSON.stringify({ a: { k: 'v', v: 10, n: 1 }, b: { k: 'o', v: 2, n: 1 } })); fs.writeFileSync(path.join(dir, 'app', 'stats.json'), JSON.stringify({ updated: actualizado, cards: 2 }));
  for (const [f, x] of Object.entries(historial)) fs.writeFileSync(path.join(dir, 'historial', `${f}.json`), typeof x === 'string' ? x : JSON.stringify(x)); return dir;
}
const pasada = (hoy, precios = { a: { k: 'v', v: 11, n: 1 }, b: { k: 'o', v: 2, n: 1 } }) => async (st) => {
  fs.writeFileSync(path.join(st, 'prices.json'), JSON.stringify(precios)); fs.writeFileSync(path.join(st, 'stats.json'), JSON.stringify({ updated: hoy, cards: 2 })); fs.mkdirSync(path.join(st, 'historial'), { recursive: true });
  fs.writeFileSync(path.join(st, 'historial', `${hoy}.json`), JSON.stringify(Object.fromEntries(Object.entries(precios).map(([i, p]) => [i, [p.v, p.k]])))); return { ok: true };
};

test('cada mes tiene su medición aunque los precios sean recientes', async () => {
  const dir = carpeta('2026-12-28', { '2026-12-28': { a: [10, 'v'] } });
  try {
    let hoy = '2026-12-30'; const up = createUpdater({ dataDir: dir, now: () => new Date(`${hoy}T12:00:00Z`), runner: (st) => pasada(hoy)(st) });
    assert.equal((await up.runOnce()).reason, 'fresh', 'diciembre ya tiene');
    hoy = '2027-01-02'; assert.equal((await up.runOnce()).ok, true, 'enero no tiene y solo han pasado 5 días'); assert.equal(medicionDelMes(path.join(dir, 'historial'), '2027-01'), '2027-01-02.json');
    hoy = '2027-01-04'; assert.equal((await up.runOnce()).reason, 'fresh');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('con la app apagada varios meses queda el hueco y se mide al volver', async () => {
  const dir = carpeta('2026-12-24', { '2026-12-24': { a: [10, 'v'] } });
  try {
    const up = createUpdater({ dataDir: dir, now: () => new Date('2027-04-09T12:00:00Z'), runner: pasada('2027-04-09') }); assert.equal((await up.runOnce()).ok, true);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'historial')).sort(), ['2026-12-24.json', '2027-04-09.json']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('una pasada rechazada o una medición rota no tocan el historial', async () => {
  const dir = carpeta('2026-12-01', { '2026-12-01': { a: [10, 'v'] } });
  try {
    const up = createUpdater({ dataDir: dir, now: () => new Date('2027-01-24T12:00:00Z'), runner: pasada('2027-01-24', { a: { k: 'v', v: 9999, n: 1 }, b: { k: 'o', v: 2, n: 1 } }) });
    assert.equal((await up.runOnce()).ok, false); assert.deepEqual(fs.readdirSync(path.join(dir, 'historial')), ['2026-12-01.json']);
    const st = tmp(); fs.writeFileSync(path.join(st, '2026-12-01.json'), '{"b":[2,"o"]}'); fs.writeFileSync(path.join(st, '2026-12-02.json'), '{"a":'); fs.writeFileSync(path.join(st, '2026-12-03.json'), '{}');
    assert.deepEqual(guardaHistorial(st, path.join(dir, 'historial')), ['2026-12-01.json']); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'historial', '2026-12-01.json'))), { a: [10, 'v'], b: [2, 'o'] }, 'repetir el mismo día suma, no borra'); fs.rmSync(st, { recursive: true, force: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('recargar lee el historial de la carpeta indicada, admite el formato antiguo y salta un archivo roto', () => {
  const dir = carpeta('2026-12-31', { '2026-10-05': { '1-1-001': 4 }, '2026-11-05': '{"1-1-001":', '2026-12-31': { '1-1-001': [6, 'v'] } }); const aviso = console.warn; console.warn = () => {};
  try { D.reload(dir); assert.deepEqual(D.history.get('1-1-001').map(([d, v]) => [d, v]), [['2026-10-05', 4], ['2026-12-31', 6]]); assert.deepEqual(D.meses, ['2026-10', '2026-11', '2026-12']); } finally { console.warn = aviso; D.reload(); fs.rmSync(dir, { recursive: true, force: true }); }
  assert.ok(D.history.get('1-1-001').length >= 1);
});
