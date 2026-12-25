import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUpdater, isAutoEnabled, validateCandidate } from '../lib/actualiza.js';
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

test('no ejecuta si los precios tienen 7 días o menos', async () => {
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
  const ebayOnly = D.cardById.get('IG-13-071');
  assert.equal(ebayOnly.price, null);
  assert.equal(ebayOnly.value, null);
  assert.equal(ebayOnly.noPriceReason, 'solo_ebay');
  assert.ok(ebayOnly.obs.length >= 1);

  const div = D.cardById.get('IG-13-078');
  assert.equal(div.price, null);
  assert.equal(div.noPriceReason, 'ventas_dispares');
  assert.equal(div.obs.length, 2);
});

