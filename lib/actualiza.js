/**
 * Recálculo de precios en segundo plano desde el propio servidor.
 *
 * - Por defecto NO entra en ninguna web. Recalcula con los datos que ya hay (pipeline/build_prices.py) cuando:
 *     a) el mes en curso todavía no tiene medición, o
 *     b) hay lecturas nuevas: cambia data/lecturas/ (por ejemplo, por el buzón) o data/vistos_eu.txt, o alguien apunta un precio.
 *   Si no hay lecturas nuevas tampoco se consulta el cambio de divisa, y la medición del mes repite los valores.
 * - PRECIOS_AUTO=1 activa además la recogida de Mercari (pipeline/collect_mercari.py), cada 7 días desde la última. No está claro que sus
 *   normas la permitan, así que es decisión de quien lo active. eBay, Vinted, Wallapop, Suruga-ya, magi y Yahoo! no se automatizan nunca.
 * - pipeline/ebay_browse.py (API oficial) solo se usa si el usuario puso sus claves en .env.
 *   No ponerlas ahí: el contrato de la API de eBay prohíbe usar sus anuncios para calcular precios.
 * - Valida el resultado nuevo (JSON íntegro, cobertura y total sin caídas anómalas) antes de sustituir
 *   los archivos reales con escritura atómica (rename).
 * - Si falla o excede el límite de tiempo, conserva los precios antiguos, guarda el motivo y espacia el reintento.
 * - Guarda en data/historial/ una medición por día de actualización, [valor, tipo, última lectura] por carta. Si el mes en curso
 *   todavía no tiene ninguna, se recalcula aunque los precios sean recientes. Un mes con la app apagada queda como hueco.
 * - Un solo trabajo a la vez (bloqueo en memoria y fichero).
 * - `npm run precios` (node lib/actualiza.js) hace una pasada a mano con las mismas comprobaciones.
 * - PRECIOS_AUTO=0 lo apaga todo, también el recálculo local. Nunca arranca durante los tests.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const ROOT = path.join(import.meta.dirname, '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_KINDS = new Set(['v', 'o', 'l', 'r']);

export const DEFAULTS = {
  maxAgeDays: 7,
  checkEveryMs: 6 * 60 * 60 * 1000,
  timeoutMs: 25 * 60 * 1000,
  retryBaseMs: 6 * 60 * 60 * 1000,
  retryMaxMs: 24 * 60 * 60 * 1000,
  minCoverageRatio: 0.85,
  minListingsRatio: 0.85,
  minSoldRatio: 0.80,
  minTotalRatio: 0.50,
  maxTotalRatio: 2.00,
};

export function isAutoEnabled(env = process.env, execArgv = process.execArgv) {
  if (env.PRECIOS_AUTO === '0' || env.PRECIOS_AUTO === 'false') return false;
  if (env.NODE_ENV === 'test' || env.NODE_TEST_CONTEXT) return false;
  if (execArgv.some((a) => a === '--test' || a.startsWith('--test-'))) return false;
  return true;
}

/** Recoger anuncios de Mercari con un programa: apagado salvo que se pida expresamente con PRECIOS_AUTO=1. */
export const recogeMercari = (env = process.env) => env.PRECIOS_AUTO === '1';

/** Huella de las lecturas locales. Es la misma cuenta que huella_lecturas() en pipeline/build_prices.py. */
export function huellaLecturas(dataDir) {
  const dir = path.join(dataDir, 'lecturas'); const h = createHash('sha1'); let n = 0;
  const lista = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort((a, b) => (a < b ? -1 : 1)).map((f) => path.join(dir, f)) : [];
  for (const f of [path.join(dataDir, 'vistos_eu.txt'), ...lista]) {
    if (!fs.existsSync(f)) continue;
    h.update(`${path.basename(f)}\0`); h.update(Buffer.from(fs.readFileSync(f, 'latin1').replaceAll('\r\n', '\n'), 'latin1')); h.update('\0'); n++;
  }
  return n ? h.digest('hex') : null;
}

export function atomicWriteFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

export function daysSinceUpdate(stats, now = new Date()) {
  if (!stats?.updated || !/^\d{4}-\d\d-\d\d$/.test(stats.updated)) return Infinity;
  const t = Date.parse(`${stats.updated}T00:00:00Z`);
  if (!Number.isFinite(t)) return Infinity;
  return (now.getTime() - t) / DAY_MS;
}

/** Última medición guardada en `mes` (AAAA-MM), o null. */
export function medicionDelMes(histDir, mes) {
  try { return fs.readdirSync(histDir).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f) && f.startsWith(mes)).sort().at(-1) ?? null; } catch { return null; }
}
/** Copia las mediciones nuevas sin perder lo que ya hubiera de ese mismo día. Una medición ilegible o vacía no entra. */
export function guardaHistorial(deDir, aDir) {
  const hechas = [];
  for (const f of fs.existsSync(deDir) ? fs.readdirSync(deDir).filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x)) : []) {
    const nueva = readJsonSafe(path.join(deDir, f)); if (!nueva || typeof nueva !== 'object' || Array.isArray(nueva) || !Object.keys(nueva).length) continue;
    atomicWriteFile(path.join(aDir, f), JSON.stringify({ ...readJsonSafe(path.join(aDir, f)), ...nueva })); hechas.push(f);
  }
  return hechas;
}

function summarizePrices(pricesObj) {
  let priced = 0;
  let total = 0;
  let sold = 0;
  for (const [id, p] of Object.entries(pricesObj)) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, reason: `Entrada inválida en prices.json (${id})` };
    if (p.obs != null && !Array.isArray(p.obs)) return { ok: false, reason: `obs no es lista en ${id}` };
    if (p.k != null) {
      if (!VALID_KINDS.has(p.k)) return { ok: false, reason: `Tipo de precio inválido (${p.k}) en ${id}` };
      if (typeof p.v !== 'number' || !Number.isFinite(p.v) || p.v <= 0) return { ok: false, reason: `Valor inválido (${p.v}) en ${id}` };
      priced++;
      total += p.v;
      if (p.k === 'v') sold++;
    }
  }
  return { ok: true, priced, total, sold };
}

export function validateCandidate(oldPrices, oldStats, newPrices, newStats, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  if (!newPrices || typeof newPrices !== 'object' || Array.isArray(newPrices)) {
    return { ok: false, reason: 'prices.json nuevo vacío o mal formado' };
  }
  if (!newStats || typeof newStats !== 'object' || Array.isArray(newStats)) {
    return { ok: false, reason: 'stats.json nuevo vacío o mal formado' };
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(newStats.updated ?? '')) {
    return { ok: false, reason: 'stats.json sin fecha updated válida' };
  }
  if (!Number.isFinite(newStats.cards) || newStats.cards <= 0) {
    return { ok: false, reason: 'stats.json sin total de cartas válido' };
  }
  if (oldStats?.listings && (newStats.listings ?? 0) < Math.floor(oldStats.listings * cfg.minListingsRatio)) {
    return { ok: false, reason: `Faltan anuncios de Mercari ya guardados (${newStats.listings ?? 0} frente a ${oldStats.listings}): comprueba data/raw_mercari.jsonl` };
  }

  const next = summarizePrices(newPrices);
  if (!next.ok) return next;
  if (next.priced === 0) return { ok: false, reason: 'El resultado nuevo no tiene ninguna carta con precio' };

  if (oldPrices && typeof oldPrices === 'object') {
    const prev = summarizePrices(oldPrices);
    if (prev.ok && prev.priced > 0) {
      if (next.priced < Math.floor(prev.priced * cfg.minCoverageRatio)) {
        return { ok: false, reason: `Caída anómala de cobertura: ${next.priced} cartas frente a ${prev.priced}` };
      }
      if (prev.sold >= 20 && next.sold < Math.floor(prev.sold * cfg.minSoldRatio)) {
        return { ok: false, reason: `Caída anómala de ventas cerradas: ${next.sold} frente a ${prev.sold}` };
      }
      if (prev.total > 0) {
        const ratio = next.total / prev.total;
        if (ratio < cfg.minTotalRatio || ratio > cfg.maxTotalRatio) {
          return { ok: false, reason: `Variación anómala del total (${next.total.toFixed(2)} € frente a ${prev.total.toFixed(2)} €, x${ratio.toFixed(2)})` };
        }
      }
    }
  }
  if (oldStats?.cards && newStats.cards < Math.floor(oldStats.cards * 0.95)) {
    return { ok: false, reason: `Faltan cartas en stats.json (${newStats.cards} frente a ${oldStats.cards})` };
  }
  return { ok: true, priced: next.priced, sold: next.sold, total: Number(next.total.toFixed(2)) };
}

function runCommand(cmd, args, { cwd, timeoutMs, env }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    let timedOut = false;
    child.stdout.on('data', (d) => { out = (out + d).slice(-4000); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 3000).unref();
    }, timeoutMs);
    timer.unref();
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, timedOut: false, reason: `Error lanzando ${cmd}: ${e.message}`, out, err });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return resolve({ ok: false, code: code ?? -1, timedOut: true, reason: `Tiempo agotado (${Math.round(timeoutMs / 1000)} s)`, out, err });
      if (code !== 0) return resolve({ ok: false, code, timedOut: false, reason: `Código de salida ${code}: ${(err || out).trim().slice(0, 240)}`, out, err });
      resolve({ ok: true, code: 0, timedOut: false, out, err });
    });
  });
}

function hasEbayCredentials(rootDir, env = process.env) {
  if (env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) return true;
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return false;
  const txt = fs.readFileSync(envPath, 'utf8');
  const id = /^\s*EBAY_CLIENT_ID\s*=\s*(.+?)\s*$/m.exec(txt)?.[1]?.replace(/^["']|["']$/g, '');
  const sec = /^\s*EBAY_CLIENT_SECRET\s*=\s*(.+?)\s*$/m.exec(txt)?.[1]?.replace(/^["']|["']$/g, '');
  return Boolean(id && sec);
}

export function createUpdater(options = {}) {
  const rootDir = options.rootDir ?? ROOT;
  const dataDir = options.dataDir ?? path.join(rootDir, 'data');
  const appDir = path.join(dataDir, 'app');
  const statePath = options.statePath ?? path.join(dataDir, 'actualiza_estado.json');
  const lockPath = options.lockPath ?? path.join(dataDir, 'actualiza.lock');
  const maxAgeDays = options.maxAgeDays ?? DEFAULTS.maxAgeDays;
  const checkEveryMs = options.checkEveryMs ?? DEFAULTS.checkEveryMs;
  const timeoutMs = options.timeoutMs ?? DEFAULTS.timeoutMs;
  const retryBaseMs = options.retryBaseMs ?? DEFAULTS.retryBaseMs;
  const retryMaxMs = options.retryMaxMs ?? DEFAULTS.retryMaxMs;
  const python = options.python ?? (process.env.PYTHON || 'python');
  const reload = options.reload ?? (() => {});
  const nowFn = options.now ?? (() => new Date());
  const env = options.env ?? process.env;
  const avisosFn = options.avisos ?? (() => ''); // huella de los precios apuntados por usuarios, que viven en la base de datos
  const validationOpts = options.validation ?? {};

  let running = false;
  let timer = null;

  const readState = () => readJsonSafe(statePath) ?? {
    lastAttempt: null, lastSuccess: null, lastStatus: 'idle', lastReason: null, failures: 0, nextRetryAt: null,
  };
  const writeState = (patch) => {
    const next = { ...readState(), ...patch };
    atomicWriteFile(statePath, `${JSON.stringify(next, null, 1)}\n`);
    return next;
  };

  function acquireLock() {
    if (running) return false;
    try {
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, started: nowFn().toISOString() }), { flag: 'wx' });
      running = true;
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return false;
      // Comprueba si el bloqueo es viejo (más del doble del timeout)
      try {
        const st = fs.statSync(lockPath);
        if (nowFn().getTime() - st.mtimeMs > Math.max(timeoutMs * 2, 60_000)) {
          fs.rmSync(lockPath, { force: true });
          fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, started: nowFn().toISOString() }), { flag: 'wx' });
          running = true;
          return true;
        }
      } catch { /* ignore */ }
      return false;
    }
  }

  function releaseLock() {
    running = false;
    try { fs.rmSync(lockPath, { force: true }); } catch { /* ignore */ }
  }

  function shouldRun(force = false) {
    if (running) return { run: false, reason: 'already_running' };
    const now = nowFn();
    const state = readState();
    if (!force && state.nextRetryAt && now.getTime() < Date.parse(state.nextRetryAt)) {
      return { run: false, reason: 'retry_backoff', nextRetryAt: state.nextRetryAt };
    }
    const stats = readJsonSafe(path.join(appDir, 'stats.json'));
    const age = daysSinceUpdate(stats, now);
    const huella = huellaLecturas(dataDir), avisos = avisosFn();
    const nuevas = (huella != null && huella !== stats?.lecturas && huella !== state.lecturas) || (!!options.avisos && (avisos || '') !== (state.avisos ?? ''));
    const fuentes = recogeMercari(env) || hasEbayCredentials(rootDir, env);
    const mes = now.toISOString().slice(0, 7); const falta = !medicionDelMes(path.join(dataDir, 'historial'), mes) && !state.lastSuccess?.startsWith(mes);
    const ageDays = Number.isFinite(age) ? Number(age.toFixed(2)) : null;
    // Cuenta desde la última recogida: un recálculo local no la retrasa ni la adelanta
    const vieja = fuentes && !(state.recogida && now.getTime() - Date.parse(state.recogida) <= maxAgeDays * DAY_MS);
    if (!force && !falta && !nuevas && !vieja) return { run: false, reason: 'fresh', ageDays };
    return { run: true, motivo: nuevas ? 'lecturas' : vieja ? 'recogida' : falta ? 'mes' : 'forzado', nuevas, recoger: fuentes && (vieja || force), huella, avisos, ageDays };
  }

  async function defaultRunner(stagingDir, remainingMs, { nuevas = false, recoger = false } = {}) {
    const hijo = { ...env, PYTHONUTF8: '1' }; let mercari = false, ebay = false;
    if (recoger && recogeMercari(env)) {
      const r = await recoge(remainingMs, hijo); if (!r.ok) return r; mercari = true;
    }
    if (recoger && hasEbayCredentials(rootDir, env)) {
      const eb = await runCommand(python, ['-X', 'utf8', path.join(rootDir, 'pipeline', 'ebay_browse.py')], { cwd: rootDir, timeoutMs: Math.min(120_000, Math.max(15_000, Math.floor(remainingMs * 0.10))), env: hijo });
      if (eb.ok) ebay = true; else console.warn('[actualiza] aviso eBay Browse:', eb.reason); // es opcional: no bloquea lo demás
    }
    const build = await runCommand(
      python,
      // Sin lecturas nuevas tampoco se mueve el cambio de divisa: el punto del mes repite el valor, no lo inventa
      ['-X', 'utf8', path.join(rootDir, 'pipeline', 'build_prices.py'), '--data-dir', dataDir, '--out-dir', stagingDir, ...(nuevas || mercari || ebay ? [] : ['--offline'])],
      { cwd: rootDir, timeoutMs: Math.max(15_000, Math.floor(remainingMs * 0.25)), env: hijo },
    );
    return build.ok ? { ok: true, mercari } : { ok: false, reason: `Cálculo de precios fallido: ${build.reason}` };
  }

  async function recoge(remainingMs, hijo) {
    const collectMaxSec = Math.max(30, Math.floor((remainingMs * 0.75) / 1000));
    const collect = await runCommand(
      python,
      ['-X', 'utf8', path.join(rootDir, 'pipeline', 'collect_mercari.py'), '--out', path.join(dataDir, 'raw_mercari.jsonl'), '--max-seconds', String(collectMaxSec)],
      { cwd: rootDir, timeoutMs: Math.max(10_000, Math.floor(remainingMs * 0.80)), env: hijo },
    );
    return collect.ok ? { ok: true } : { ok: false, reason: `Recogida Mercari fallida: ${collect.reason}` };
  }

  const runner = options.runner ?? defaultRunner;

  async function runOnce({ force = false } = {}) {
    const check = shouldRun(force);
    if (!check.run) return { ran: false, ...check };
    if (!acquireLock()) return { ran: false, reason: 'locked' };

    const startedAt = nowFn();
    writeState({ lastAttempt: startedAt.toISOString(), lastStatus: 'running', lastReason: null });
    const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-precios-'));

    const fail = (reason) => {
      const prev = readState();
      const failures = (prev.failures ?? 0) + 1;
      const delay = Math.min(retryMaxMs, retryBaseMs * (2 ** Math.min(failures - 1, 3)));
      const nextRetryAt = new Date(nowFn().getTime() + delay).toISOString();
      const durationMs = nowFn().getTime() - startedAt.getTime();
      writeState({ lastStatus: 'error', lastReason: reason, failures, nextRetryAt, durationMs });
      return { ran: true, ok: false, reason, nextRetryAt };
    };

    try {
      let timerHandle;
      const runPromise = Promise.resolve().then(() => runner(stagingDir, timeoutMs, check));
      const timeoutPromise = new Promise((resolve) => {
        timerHandle = setTimeout(() => resolve({ ok: false, reason: `Tiempo agotado (${Math.round(timeoutMs / 1000)} s)` }), timeoutMs);
        timerHandle.unref();
      });
      const res = await Promise.race([runPromise, timeoutPromise]);
      clearTimeout(timerHandle);
      if (!res?.ok) return fail(res?.reason || 'Error desconocido en el pipeline');

      const stagedPricesPath = path.join(stagingDir, 'prices.json');
      const stagedStatsPath = path.join(stagingDir, 'stats.json');
      const newPricesRaw = fs.existsSync(stagedPricesPath) ? fs.readFileSync(stagedPricesPath, 'utf8') : null;
      const newStatsRaw = fs.existsSync(stagedStatsPath) ? fs.readFileSync(stagedStatsPath, 'utf8') : null;
      if (!newPricesRaw || !newStatsRaw) return fail('Faltan prices.json o stats.json en la salida temporal');

      let newPrices;
      let newStats;
      try {
        newPrices = JSON.parse(newPricesRaw);
        newStats = JSON.parse(newStatsRaw);
      } catch (e) {
        return fail(`JSON incompleto o inválido: ${e.message}`);
      }

      const oldPrices = readJsonSafe(path.join(appDir, 'prices.json'));
      const oldStats = readJsonSafe(path.join(appDir, 'stats.json'));
      const verdict = validateCandidate(oldPrices, oldStats, newPrices, newStats, {
        ...validationOpts, ...(res.mercari ? { minListingsRatio: 0 } : {}), // recién recogido, es normal que caduquen anuncios
      });
      if (!verdict.ok) return fail(`Validación rechazada: ${verdict.reason}`);

      // Primero el historial: si algo falla después, la medición del mes ya está a salvo
      guardaHistorial(path.join(stagingDir, 'historial'), path.join(dataDir, 'historial'));
      // Sustitución atómica de prices.json y stats.json
      atomicWriteFile(path.join(appDir, 'prices.json'), newPricesRaw);
      atomicWriteFile(path.join(appDir, 'stats.json'), newStatsRaw);
      const stagedReparto = path.join(stagingDir, 'reparto.json'); // pesos con los que lib/buzon.js reparte los lotes
      if (fs.existsSync(stagedReparto)) atomicWriteFile(path.join(appDir, 'reparto.json'), fs.readFileSync(stagedReparto, 'utf8'));

      await reload(dataDir);
      const finishedAt = nowFn();
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      writeState({
        lastSuccess: finishedAt.toISOString(),
        lastStatus: 'ok',
        lastReason: null,
        failures: 0,
        nextRetryAt: null,
        durationMs,
        motivo: check.motivo,
        lecturas: check.huella,
        ...(options.avisos ? { avisos: check.avisos || '' } : {}),
        ...(check.recoger ? { recogida: startedAt.toISOString() } : {}),
        summary: { priced: verdict.priced, sold: verdict.sold, total: verdict.total },
      });
      return { ran: true, ok: true, summary: verdict };
    } catch (e) {
      return fail(`Excepción en actualización: ${e.message}`);
    } finally {
      releaseLock();
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }

  function start() {
    if (!isAutoEnabled()) return false;
    if (timer) return true;
    // Comprobación inicial diferida unos segundos para no frenar el arranque HTTP
    const boot = setTimeout(() => { runOnce().catch(() => {}); }, options.bootDelayMs ?? 3000);
    boot.unref();
    timer = setInterval(() => { runOnce().catch(() => {}); }, checkEveryMs);
    timer.unref();
    return true;
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  return { start, stop, runOnce, shouldRun, readState, isRunning: () => running };
}

let singleton = null;
export function startAutoUpdate(options = {}) {
  if (!isAutoEnabled()) return null;
  if (!singleton) singleton = createUpdater(options);
  singleton.start();
  return singleton;
}

if (import.meta.main) {
  const r = await createUpdater().runOnce({ force: true });
  if (r.ok) console.log(`Precios recalculados: ${r.summary.priced} cartas con precio, ${r.summary.sold} por venta.`);
  else { console.error(`No se han tocado los precios. ${r.reason}`); process.exitCode = 1; }
}
