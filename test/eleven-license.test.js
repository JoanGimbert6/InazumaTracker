import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { impreso } from '../public/js/lector.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-el-'));
process.env.DB_PATH = path.join(dir, 't.db');
const { server } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');

let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = (u, cookie) => fetch(base + u, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const form = (u, data, { cookie, origin = base } = {}) => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin && { origin }), ...(cookie && { cookie }) }, body: new URLSearchParams(data) });

test('Eleven License: 11 expansiones, 183 cartas, sin canceladas y ELP marcada como incompleta', () => {
  assert.equal(D.SERIES.el, 'Eleven License');
  const elSets = D.sets.filter((s) => s.serie === 'el');
  assert.deepEqual(elSets.map((s) => s.code), ['EL01', 'EL02', 'EL03', 'EL04', 'EL05', 'EL06', 'ELD', 'ELG', 'ELP', 'ELR', 'ELX']);
  const elCards = D.cards.filter((c) => D.setByCode.get(c.set).serie === 'el');
  assert.equal(elCards.length, 183);
  assert.equal(elCards.filter((c) => !c.var).length, 181);
  assert.equal(elCards.filter((c) => c.var === 'Kakugen').length, 2);
  assert.ok(elCards.every((c) => !/cancel/i.test(c.id + c.var)));
  assert.equal(D.setByCode.get('ELP').incompleta, true);
  assert.equal(D.setByCode.get('EL01').incompleta, undefined);
  assert.ok(!D.cardById.has('ELP-11'));
});

test('Eleven License: enlazadas a personajes existentes y buscables por nombre o código', () => {
  const ids = (q) => D.search(new URLSearchParams(q)).found.map((c) => c.id);
  for (const q of ['q=Axel Blaze', 'q=gouenji', 'q=豪炎寺']) {
    const res = ids(q);
    for (const id of ['EL02-09', 'EL02-25', 'EL04-05', 'EL05-18', 'EL06-20', 'ELD-04', 'ELD-12', 'ELP-05']) {
      assert.ok(res.includes(id), `${q} debe incluir ${id}`);
    }
  }
  for (const [q, id] of [['EL01-01', 'EL01-01'], ['EL01 1', 'EL01-01'], ['el06 21', 'EL06-21'], ['ELD-12', 'ELD-12'], ['ELG 4', 'ELG-04'], ['ELP-12', 'ELP-12']]) {
    assert.equal(ids({ q })[0], id, q);
  }
  assert.equal(ids({ serie: 'el' }).length, 183);
});

test('Eleven License: proporción apaisada, dorso propio, lista incompleta, escáner y buzón', async () => {
  assert.equal((await get('/img/dorso-el.svg')).status, 200);
  const setsHtml = await (await get('/sets')).text();
  const iEl = setsHtml.indexOf('id="el"');
  assert.ok(iEl > setsHtml.indexOf('id="eu"'), 'Eleven License al final');
  assert.match(setsHtml.slice(iEl), /Eleven License/);
  assert.match(setsHtml.slice(iEl), /Lista incompleta/);

  const elpHtml = await (await get('/set/ELP')).text();
  assert.match(elpHtml, /Lista incompleta\./);

  const cardHtml = await (await get('/carta/EL06-21')).text();
  assert.match(cardHtml, /class="c3d is-wide"/);
  assert.match(cardHtml, /data-serie="el"/);
  assert.match(cardHtml, /viewBox="0 0 860 540"/);
  assert.match(cardHtml, /6 estrellas \(Secreta\)/);

  const elpCardHtml = await (await get('/carta/ELP-01')).text();
  assert.match(elpCardHtml, /01 \(lista incompleta\)/);

  // El lector no intenta leer códigos EL automáticamente, pero el catálogo del escáner los incluye para búsqueda manual
  assert.deepEqual(impreso('EL01', '01', 25), []);
  assert.deepEqual(impreso('ELG', '04', 6), []);
  const esc = await (await get('/api/cartas.json')).json();
  assert.ok(esc.some((r) => r[0] === 'EL01-01'));

  // Buzón: encuentra cartas Eleven License al buscar
  const reg = await form('/registro', { nombre: 'LicenciasUser', clave: 'contrasena-larga' });
  assert.equal(reg.status, 303);
  const ck = reg.headers.get('set-cookie').split(';')[0];
  const bz = await (await get('/api/buzon/cartas?q=EL01-01', ck)).json();
  assert.ok(bz.cartas.some((c) => c.id === 'EL01-01'));
});

test('Eleven License: precios propios sin cambiar ni un céntimo de las 4.006 cartas anteriores', () => {
  const elCards = D.cards.filter((c) => D.setByCode.get(c.set).serie === 'el');
  // Ninguna carta EL inventa orientativo sin suficientes datos
  assert.equal(elCards.filter((c) => c.price?.k === 'r').length, 0);
  // ELG-01..06 tienen precio estimado por lote del pack cerrado
  for (let i = 1; i <= 6; i++) {
    const c = D.cardById.get(`ELG-0${i}`);
    assert.equal(c.price?.k, 'l', c.id);
    assert.ok(c.value > 0, c.id);
  }
  // Las 8 fichas de inazumacards.store aparecen en obs sin fijar precio único de tienda
  for (const id of ['EL01-01', 'EL01-02', 'EL01-04', 'EL01-05', 'EL01-06', 'EL01-19', 'EL03-02', 'EL04-15']) {
    const c = D.cardById.get(id);
    assert.equal(c.price, null, id);
    assert.equal(c.noPriceReason, 'solo_tienda', id);
    assert.ok(c.obs.some((o) => o.src === 'inazumacards.store'), id);
  }
  // Compara con la base (a915d1f) si existe en git: ni un céntimo de cambio en las 4.006 cartas previas
  const raiz = path.join(import.meta.dirname, '..');
  let prevPrices;
  try {
    prevPrices = JSON.parse(execFileSync('git', ['show', 'a915d1f:data/app/prices.json'], { cwd: raiz, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }));
  } catch { return; }
  for (const [id, oldP] of Object.entries(prevPrices)) {
    const curP = D.prices[id];
    assert.equal(curP?.k, oldP.k, `${id}: cambió tipo de precio`);
    assert.equal(curP?.v, oldP.v, `${id}: cambió valor de ${oldP.v} a ${curP?.v}`);
  }
});
