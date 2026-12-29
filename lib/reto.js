/**
 * «La carta del día» (/reto): fecha en Europe/Madrid, selección determinista de la carta en data/app/reto.json,
 * catálogo de jugadores, pistas, estadísticas y entrega de la imagen sin delatar qué carta es.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as D from './data.js';
import { CARPETA, FOTOS } from './imagenes.js';
import { anchosDe } from '../public/js/imagen.js';

const RAIZ = path.join(import.meta.dirname, '..', 'data', 'app');
export const INICIO = '2026-12-29';
export const MAX_INTENTOS = 6;
const DIA_MS = 86_400_000;

const FMT_MADRID = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const partesMadrid = (d) => Object.fromEntries(FMT_MADRID.formatToParts(d).map((x) => [x.type, x.value]));
const aUtc = (dia) => {
  const [a, m, d] = dia.split('-').map(Number);
  return Date.UTC(a, m - 1, d);
};
const deUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Fecha ISO (YYYY-MM-DD) actual en Europe/Madrid, respetando invierno y verano. */
export function diaMadrid(ahora = new Date()) {
  const p = partesMadrid(ahora);
  return `${p.year}-${p.month}-${p.day}`;
}
export const diaSiguiente = (dia) => deUtc(aUtc(dia) + DIA_MS);
export const diaAnterior = (dia) => deUtc(aUtc(dia) - DIA_MS);
/** Reto número 1 = 2026-12-29. */
export const numeroReto = (dia) => Math.round((aUtc(dia) - aUtc(INICIO)) / DIA_MS) + 1;
/** Instante UTC (ms) de la próxima medianoche en Europe/Madrid tras `dia`. */
export function proximaMedianoche(dia) {
  const manana = diaSiguiente(dia);
  const base = aUtc(manana);
  for (const offMin of [120, 60, 0]) {
    const t = base - offMin * 60_000;
    const p = partesMadrid(new Date(t));
    if (`${p.year}-${p.month}-${p.day}` === manana && p.hour === '00' && p.minute === '00') return t;
  }
  return base - 60 * 60_000;
}

export const listaReto = JSON.parse(fs.readFileSync(path.join(RAIZ, 'reto.json'), 'utf8'));
const escaneosIndice = JSON.parse(fs.readFileSync(path.join(RAIZ, 'escaneos.json'), 'utf8'));

/** Carta correspondiente a `dia`. Si un id desapareciera del catálogo, salta al siguiente válido; al acabar vuelve a empezar. */
export function cartaDeDia(dia, lista = listaReto, byId = D.cardById) {
  if (!lista.length) return null;
  const idx = numeroReto(dia) - 1;
  const inicio = ((idx % lista.length) + lista.length) % lista.length;
  for (let k = 0; k < lista.length; k++) {
    const c = byId.get(lista[(inicio + k) % lista.length]);
    if (c) return c;
  }
  return null;
}

/** Punto de encuadre inicial determinista (normalizado 0..1) dentro del dibujo, sin enseñar nunca la franja del nombre. */
export function encuadre(id) {
  const h = createHash('sha256').update(`encuadre:${id}`).digest();
  const u = h.readUInt32BE(0) / 0x100000000;
  const v = h.readUInt32BE(4) / 0x100000000;
  return {
    cx: Math.round((0.24 + u * 0.52) * 1000) / 1000, // 24%..76% del ancho
    cy: Math.round((0.27 + v * 0.19) * 1000) / 1000, // 27%..46% del alto (con zoom 5.5x queda entre 18% y 55%)
  };
}

/* ---------- catálogo de jugadores para responder y autocompletar ---------- */
const collator = new Intl.Collator('es');
const { jugadores, porNombre, porRomaji } = (() => {
  const m = new Map();
  for (const c of D.cards) {
    const ns = c.name.split(' / '), rs = c.romaji ? c.romaji.split(' / ') : [];
    for (let i = 0; i < ns.length; i++) {
      const name = ns[i].trim();
      const key = D.fold(name);
      if (!m.has(key)) m.set(key, { key, name, romajis: new Set(), juega: false, n: 0 });
      const p = m.get(key);
      p.n++;
      if (D.esJugador(c)) p.juega = true;
      const r = rs.length === ns.length ? rs[i]?.trim() : (!c.name.includes('/') && c.romaji ? c.romaji.trim() : '');
      if (r && D.fold(r) !== key) p.romajis.add(r);
    }
  }
  const lista = [...m.values()]
    .filter((p) => p.juega)
    .map((p) => ({ key: p.key, name: p.name, romajis: [...p.romajis], n: p.n }))
    .sort((a, b) => collator.compare(a.name, b.name));
  const byN = new Map(), byR = new Map();
  for (const p of lista) {
    byN.set(p.key, p);
    for (const r of p.romajis) {
      const rk = D.fold(r);
      if (!byR.has(rk)) byR.set(rk, p);
    }
  }
  return { jugadores: lista, porNombre: byN, porRomaji: byR };
})();

export { jugadores };
/** Lista fija y pública de todos los jugadores del catálogo para las sugerencias (no delata el reto del día). */
export const jugadoresJson = JSON.stringify(jugadores.map((p) => [p.name, ...p.romajis]));
export const jugadoresEtag = `"${createHash('sha1').update(jugadoresJson).digest('hex').slice(0, 12)}"`;

/** Resuelve un nombre europeo o japonés romanizado (sin mayúsculas ni acentos) al jugador del catálogo, o null si no existe. */
export function resuelveJugador(texto) {
  if (typeof texto !== 'string') return null;
  const q = D.fold(texto.trim().replace(/\s+/g, ' '));
  if (!q) return null;
  return porNombre.get(q) ?? porRomaji.get(q) ?? null;
}

export const esAcierto = (jugador, card) => Boolean(jugador && card && jugador.key === D.fold(card.name));

/* ---------- pistas y revelación ---------- */
const POS = { GK: 'Portero', DF: 'Defensa', MF: 'Centrocampista', FW: 'Delantero' };
const posLarga = (pos) => pos.split('/').map((x) => POS[x] ?? x).join(' y ');
const attrLargo = (attr) => [...attr].map((a) => D.ATTR[a]).filter(Boolean).join(' y ');

/** Las cinco pistas, en orden fijo: posición, atributo (o tipo), equipo, expansión e inicial. */
export function pistasDe(card) {
  const s = D.setByCode.get(card.set);
  const atr = card.attr ? attrLargo(card.attr) : '';
  return [
    { etiqueta: 'Posición', valor: posLarga(card.pos) },
    { etiqueta: atr ? 'Atributo' : 'Tipo', valor: atr || card.type },
    { etiqueta: 'Equipo', valor: card.team },
    { etiqueta: 'Expansión', valor: s ? `${s.name} (${s.code})` : card.set },
    { etiqueta: 'Inicial', valor: card.name[0].toUpperCase() },
  ];
}

/** Datos de la carta que se revelan solo al terminar la partida. */
export function revelaCarta(card) {
  const s = D.setByCode.get(card.set);
  return {
    id: card.id,
    name: card.name,
    romaji: card.romaji || '',
    jp: card.jp || '',
    set: card.set,
    setName: s?.name ?? card.set,
    num: card.num,
    rar: card.rar || '',
    rarName: D.RARITY[card.rar] ?? '',
    team: card.team,
    pos: posLarga(card.pos),
    attr: card.attr ? attrLargo(card.attr) : card.type,
    url: `/carta/${card.id}`,
  };
}

/** Racha actual, mejor racha e histograma de aciertos (1..6). Si hoy aún no se ha jugado, la racha de ayer sigue viva. */
export function estadisticas(partidas, hoy) {
  const acabadas = partidas.filter((p) => p.acierto || (p.dichos?.length ?? p.intentos ?? 0) >= MAX_INTENTOS);
  const histograma = [0, 0, 0, 0, 0, 0];
  const ganados = new Set();
  let perdidoHoy = false;
  for (const p of acabadas) {
    const n = p.dichos ? p.dichos.length : p.intentos;
    if (p.acierto) {
      ganados.add(p.dia);
      if (n >= 1 && n <= MAX_INTENTOS) histograma[n - 1]++;
    } else if (p.dia === hoy) {
      perdidoHoy = true;
    }
  }
  let racha = 0;
  if (!perdidoHoy) {
    let cursor = ganados.has(hoy) ? hoy : diaAnterior(hoy);
    while (ganados.has(cursor)) { racha++; cursor = diaAnterior(cursor); }
  }
  let mejor = 0, actual = 0, prev = '';
  for (const d of [...ganados].sort()) {
    actual = prev && diaSiguiente(prev) === d ? actual + 1 : 1;
    if (actual > mejor) mejor = actual;
    prev = d;
  }
  return { jugadas: acabadas.length, ganadas: ganados.size, racha, mejor, histograma };
}

/* ---------- entrega de la imagen sin revelar id ni nombre ---------- */
/** Archivo de escaneo (ancho 640..960/original) y versión para la carta del reto. */
export function escaneoReto(card, indice = escaneosIndice) {
  const info = indice[card.id]?.[0];
  if (!info) return null;
  const [w, , , ver] = info;
  const ancho = anchosDe(w).find((a) => a >= 960) || w;
  return { archivo: `${card.id}-0-${ancho}.webp`, ver };
}

const etagMatch = (inm, etag) => Boolean(inm && (inm.trim() === '*' || inm.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)));

/**
 * Sirve /reto/foto?d=<día>: lee de data/escaneos en local y, si no está en disco (versión publicada), la trae de FOTOS.
 * Nunca incluye el id de la carta en ninguna cabecera ni en el etag.
 */
export async function sirveFoto(c, dia, { ahora = new Date(), fetchImpl = fetch, carpeta = CARPETA, indice = escaneosIndice } = {}) {
  const hoy = diaMadrid(ahora);
  if (dia !== hoy) return false;
  const card = cartaDeDia(dia);
  if (!card) return false;
  const esc = escaneoReto(card, indice);
  if (!esc) return false;

  const etag = `"${createHash('sha256').update(`${dia}:${esc.ver}`).digest('hex').slice(0, 12)}"`;
  const baseH = {
    'content-type': 'image/webp',
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-cache',
    etag,
  };
  if (etagMatch(c.req.headers['if-none-match'], etag)) {
    c.res.writeHead(304, baseH);
    c.res.end();
    return true;
  }

  let datos = null;
  try {
    datos = await fs.promises.readFile(path.join(carpeta, esc.archivo));
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e;
  }
  if (!datos) {
    const r = await fetchImpl(`${FOTOS}/img/carta/${esc.archivo}?v=${esc.ver}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return false;
    datos = Buffer.from(await r.arrayBuffer());
  }
  c.res.writeHead(200, { ...baseH, 'content-length': datos.length });
  c.res.end(c.req.method === 'HEAD' ? undefined : datos);
  return true;
}
