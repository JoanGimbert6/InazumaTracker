import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUpdater, huellaLecturas, isAutoEnabled, recogeMercari, validateCandidate } from '../lib/actualiza.js';
import * as D from '../lib/data.js';

function makeDataDir(updated = '2026-12-01') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-auto-'));
  const app = path.join(dir, 'app');
  fs.mkdirSync(app, { recursive: true });
  const prices = {
    '1-1-001': { k: 'v', v: 10.0, n: 1, obs: [{ k: 'venta', eur: 10.0, orig: 10.0, cur: 'EUR', src: 'eBay', url: 'https://e/1', d: '2026-12-01', seen: '2026-12-01', t: '' }] },
    '1-1-002': { k: 'o', v: 2.0, n: 1, obs: [] },
    '1-1-003': { k: 'r', v: 0.35, lo: 0.15, hi: 0.5, n: 6 },
  };
  const stats = { updated, jpy: 173.21, usd: 1.0695, gbp: 0.83, cards: 3, kinds: { v: 1, o: 1, r: 1 } };
  fs.writeFileSync(path.join(app, 'prices.json'), JSON.stringify(prices));
  fs.writeFileSync(path.join(app, 'stats.json'), JSON.stringify(stats));
  return { dir, app, prices, stats };
}

test('PRECIOS_AUTO=0 y entorno de test desactivan el arranque automático', () => {
  assert.equal(isAutoEnabled({ PRECIOS_AUTO: '0' }, []), false);
  assert.equal(isAutoEnabled({ NODE_ENV: 'test' }, []), false);
  assert.equal(isAutoEnabled({ NODE_TEST_CONTEXT: 'child' }, []), false);
  assert.equal(isAutoEnabled({}, ['--test']), false);
  // Durante node --test por defecto debe estar desactivado
  assert.equal(isAutoEnabled(), false);
  // Con entorno normal sin flags de test debe estar activado
  assert.equal(isAutoEnabled({}, []), true);
});

test('no ejecuta si el mes está medido y no hay lecturas nuevas', async () => {
  const { dir } = makeDataDir('2026-12-20');
  fs.mkdirSync(path.join(dir, 'historial')); fs.writeFileSync(path.join(dir, 'historial', '2026-12-20.json'), '{"1-1-001":[10,"v"]}'); // diciembre ya está medido
  let called = 0;
  try {
    const up = createUpdater({
      dataDir: dir,
      now: () => new Date('2026-12-24T12:00:00Z'),
      runner: async () => { called++; return { ok: true }; },
    });
    const res = await up.runOnce();
    assert.equal(res.ran, false);
    assert.equal(res.reason, 'fresh');
    assert.equal(called, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('un solo trabajo a la vez, límite de tiempo y reintento espaciado', async () => {
  const { dir, app } = makeDataDir('2026-12-01');
  let now = Date.parse('2026-12-24T12:00:00Z');
  let releaseSlow;
  let runs = 0;
  try {
    const up = createUpdater({
      dataDir: dir,
      now: () => new Date(now),
      timeoutMs: 120,
      retryBaseMs: 60_000,
      runner: async () => {
        runs++;
        await new Promise((r) => { releaseSlow = r; });
        return { ok: true };
      },
    });
    const p1 = up.runOnce();
    await new Promise((r) => setTimeout(r, 15));
    // Segundo intento simultáneo bloqueado
    const p2 = await up.runOnce();
    assert.equal(p2.ran, false);
    assert.equal(p2.reason, 'already_running');

    // El primero agota el límite de tiempo
    const r1 = await p1;
    releaseSlow?.();
    assert.equal(r1.ran, true);
    assert.equal(r1.ok, false);
    assert.match(r1.reason, /Tiempo agotado/);
    assert.equal(runs, 1);

    // El estado guarda el error y bloquea reintento inmediato
    const st = up.readState();
    assert.equal(st.lastStatus, 'error');
    assert.equal(st.failures, 1);
    const p3 = await up.runOnce();
    assert.equal(p3.ran, false);
    assert.equal(p3.reason, 'retry_backoff');

    // Los precios antiguos siguen intactos
    assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'stats.json'), 'utf8')).updated, '2026-12-01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validación rechaza caídas raras o JSON incompleto y conserva los precios viejos', async () => {
  const { dir, app, prices, stats } = makeDataDir('2026-12-01');
  try {
    // Validación directa: caída de cobertura
    const vDrop = validateCandidate(prices, stats, { '1-1-001': prices['1-1-001'] }, { ...stats, updated: '2026-12-24' });
    assert.equal(vDrop.ok, false);
    assert.match(vDrop.reason, /cobertura/i);

    // Validación directa: caída rara del total
    const lowTotal = {
      '1-1-001': { k: 'v', v: 0.5, n: 1 },
      '1-1-002': { k: 'o', v: 0.5, n: 1 },
      '1-1-003': { k: 'r', v: 0.35, n: 6 },
    };
    const vTot = validateCandidate(prices, stats, lowTotal, { ...stats, updated: '2026-12-24' });
    assert.equal(vTot.ok, false);
    assert.match(vTot.reason, /total/i);

    // JSON roto en staging no toca los archivos buenos
    const up = createUpdater({
      dataDir: dir,
      now: () => new Date('2026-12-24T12:00:00Z'),
      runner: async (staging) => {
        fs.writeFileSync(path.join(staging, 'prices.json'), '{"roto":');
        fs.writeFileSync(path.join(staging, 'stats.json'), JSON.stringify({ ...stats, updated: '2026-12-24' }));
        return { ok: true };
      },
    });
    const res = await up.runOnce();
    assert.equal(res.ok, false);
    assert.match(res.reason, /JSON/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'stats.json'), 'utf8')).updated, '2026-12-01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('actualización válida sustituye atómicamente y recarga lib/data.js sin reiniciar', async () => {
  const { dir, app, prices, stats } = makeDataDir('2026-12-01');
  let reloadedDir = null;
  try {
    const nextPrices = {
      ...prices,
      '1-1-001': { ...prices['1-1-001'], v: 11.5 },
    };
    const nextStats = { ...stats, updated: '2026-12-24' };
    const up = createUpdater({
      dataDir: dir,
      now: () => new Date('2026-12-24T12:00:00Z'),
      reload: (d) => { reloadedDir = d; },
      runner: async (staging) => {
        fs.writeFileSync(path.join(staging, 'prices.json'), JSON.stringify(nextPrices));
        fs.writeFileSync(path.join(staging, 'stats.json'), JSON.stringify(nextStats));
        fs.mkdirSync(path.join(staging, 'historial'), { recursive: true });
        fs.writeFileSync(path.join(staging, 'historial', '2026-12-24.json'), JSON.stringify({ '1-1-001': 11.5 }));
        return { ok: true };
      },
    });
    const res = await up.runOnce();
    assert.equal(res.ran, true);
    assert.equal(res.ok, true);
    assert.equal(reloadedDir, dir);
    assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'prices.json'), 'utf8'))['1-1-001'].v, 11.5);
    assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'stats.json'), 'utf8')).updated, '2026-12-24');
    assert.equal(up.readState().lastStatus, 'ok');
    assert.ok(fs.existsSync(path.join(dir, 'historial', '2026-12-24.json')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('D.reload() actualiza precios, sets y escaneables en caliente sin reiniciar', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-reload-'));
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app, { recursive: true });
  const origVal = D.cardById.get('1-1-001').value;
  const origTag = D.etiqueta;
  const origUpdated = D.stats.updated;
  try {
    const pCopy = structuredClone(D.prices);
    const sCopy = structuredClone(D.stats);
    pCopy['1-1-001'] = { k: 'v', v: 99.99, n: 1, obs: [] };
    sCopy.updated = '2026-12-31';
    fs.writeFileSync(path.join(app, 'prices.json'), JSON.stringify(pCopy));
    fs.writeFileSync(path.join(app, 'stats.json'), JSON.stringify(sCopy));

    D.reload(tmp);
    assert.equal(D.cardById.get('1-1-001').value, 99.99);
    assert.equal(D.stats.updated, '2026-12-31');
    assert.notEqual(D.etiqueta, origTag);
  } finally {
    D.reload(); // restaura datos reales del proyecto
    assert.equal(D.cardById.get('1-1-001').value, origVal);
    assert.equal(D.stats.updated, origUpdated);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('cartas sin precio conservan sus anuncios en c.obs', () => {
  for (const [motivo, minimo] of [['solo_ebay', 1], ['ventas_dispares', 2]]) {
    const lista = D.cards.filter((c) => c.noPriceReason === motivo);
    assert.ok(lista.length, motivo);
    for (const c of lista) { assert.equal(c.price, null, c.id); assert.equal(c.value, null, c.id); assert.ok(c.obs.length >= minimo, c.id); }
  }
});

/* ---------- recogida apagada por defecto ---------- */
const CARTAS = ['1-1-001', '1-1-002'];
/** Un proyecto de mentira: scripts que solo apuntan que los han llamado y copian los precios que ya había. */
function proyecto() {
  const { dir: raiz } = makeDataDir(); fs.rmSync(path.join(raiz, 'app'), { recursive: true }); const pipe = path.join(raiz, 'pipeline'), data = path.join(raiz, 'data');
  for (const d of [pipe, path.join(data, 'app'), path.join(data, 'lecturas'), path.join(data, 'historial')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(pipe, 'collect_mercari.py'), "import pathlib\nopen(pathlib.Path(__file__).parent / 'llamadas.txt', 'a').write('mercari\\n')\n");
  fs.writeFileSync(path.join(pipe, 'build_prices.py'), `import json, pathlib, sys
a = sys.argv; d, o = (pathlib.Path(a[a.index(x) + 1]) for x in ('--data-dir', '--out-dir'))
open(pathlib.Path(__file__).parent / 'llamadas.txt', 'a').write('calculo offline\\n' if '--offline' in a else 'calculo\\n')
for f in ('prices.json', 'stats.json'): (o / f).write_text((d / 'app' / f).read_text(encoding='utf8'), encoding='utf8')
`);
  fs.writeFileSync(path.join(data, 'app', 'prices.json'), JSON.stringify(Object.fromEntries(CARTAS.map((c) => [c, { k: 'v', v: 5, n: 1 }]))));
  fs.writeFileSync(path.join(data, 'lecturas', 'japon.json'), '{"lecturas":[]}');
  fs.writeFileSync(path.join(data, 'app', 'stats.json'), JSON.stringify({ updated: '2026-12-20', cards: 2, listings: 100, lecturas: huellaLecturas(data) }));
  fs.writeFileSync(path.join(data, 'historial', '2026-12-20.json'), '{"1-1-001":[5,"v","2026-12-20"]}');
  const lee = () => { const f = path.join(pipe, 'llamadas.txt'); const t = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split(/\r?\n/) : []; fs.rmSync(f, { force: true }); return t; };
  return { raiz, data, lee, borra: () => fs.rmSync(raiz, { recursive: true, force: true }) };
}

test('la recogida de Mercari está apagada salvo con PRECIOS_AUTO=1', () => {
  for (const v of [undefined, '', '0', 'false', 'true', 'si']) assert.equal(recogeMercari({ PRECIOS_AUTO: v }), false, String(v));
  assert.equal(recogeMercari({ PRECIOS_AUTO: '1' }), true);
});

test('sin PRECIOS_AUTO recalcula en local: cada mes, con lecturas nuevas y con precios apuntados, sin tocar Mercari', async () => {
  const p = proyecto(); let hoy = '2026-12-31', avisos = '';
  try {
    const up = createUpdater({ rootDir: p.raiz, dataDir: p.data, env: { ...process.env, PRECIOS_AUTO: '' }, avisos: () => avisos, now: () => new Date(`${hoy}T12:00:00Z`) });
    assert.equal((await up.runOnce()).reason, 'fresh', 'once días sin recogida no obligan a nada'); assert.deepEqual(p.lee(), []);
    hoy = '2027-01-02'; assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['calculo offline'], 'mes nuevo sin lecturas: ni Mercari ni divisas'); assert.equal(up.readState().motivo, 'mes');
    assert.equal((await up.runOnce()).reason, 'fresh');
    fs.writeFileSync(path.join(p.data, 'lecturas', 'buzon.json'), '{"lecturas":[1]}'); assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['calculo']); assert.equal(up.readState().motivo, 'lecturas');
    assert.equal((await up.runOnce()).reason, 'fresh', 'la misma lectura no cuenta dos veces');
    avisos = '1:1'; assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['calculo']); assert.equal((await up.runOnce()).reason, 'fresh');
  } finally { p.borra(); }
});

test('con PRECIOS_AUTO=1 recoge cada siete días, y un recálculo local no lo mueve', async () => {
  const p = proyecto(); let hoy = '2026-12-24';
  try {
    const up = createUpdater({ rootDir: p.raiz, dataDir: p.data, env: { ...process.env, PRECIOS_AUTO: '1' }, now: () => new Date(`${hoy}T12:00:00Z`) });
    assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['mercari', 'calculo']);
    hoy = '2026-12-29'; assert.equal((await up.runOnce()).reason, 'fresh');
    fs.writeFileSync(path.join(p.data, 'lecturas', 'buzon.json'), '{"lecturas":[1]}'); assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['calculo'], 'solo recalcula');
    hoy = '2027-01-01'; assert.equal((await up.runOnce()).ok, true); assert.deepEqual(p.lee(), ['mercari', 'calculo']);
  } finally { p.borra(); }
});

test('si falta el archivo con los anuncios de Mercari no se tocan los precios', () => {
  const { dir, prices, stats } = makeDataDir(); fs.rmSync(dir, { recursive: true, force: true }); const viejo = { ...stats, listings: 2714 };
  const r = validateCandidate(prices, viejo, prices, { ...stats, listings: 0 }); assert.equal(r.ok, false); assert.match(r.reason, /raw_mercari\.jsonl/);
  assert.equal(validateCandidate(prices, viejo, prices, viejo).ok, true); assert.equal(validateCandidate(prices, viejo, prices, { ...stats, listings: 900 }, { minListingsRatio: 0 }).ok, true, 'recién recogido sí pueden caducar');
});

test('la huella no depende de los finales de línea y es la que guarda el cálculo de precios', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-huella-')); fs.mkdirSync(path.join(dir, 'lecturas'));
  try {
    assert.equal(huellaLecturas(dir), null, 'sin lecturas no hay nada nuevo');
    for (const n of ['\n', '\r\n']) {
      fs.writeFileSync(path.join(dir, 'vistos_eu.txt'), `eBay|1|2,50${n}円堂${n}`); fs.writeFileSync(path.join(dir, 'lecturas', 'b.json'), `{"b":1}${n}`); fs.writeFileSync(path.join(dir, 'lecturas', 'a.json'), `{"a":"ñ"}${n}`);
      assert.equal(huellaLecturas(dir), 'c7305256f084c5cb5b0f586e3357b6f3919d18a6'); // el mismo valor se comprueba en pipeline/test_build_prices.py
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
