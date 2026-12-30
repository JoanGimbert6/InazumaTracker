import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { cambiado, ponImagenes } from './imagenes.js';

const dir = path.join(import.meta.dirname, '..', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'app', f), 'utf8'));

export const stats = read('stats.json');
export const prices = read('prices.json');
export const sets = read('sets.json');
export const setByCode = new Map(sets.map((s) => [s.code, s]));
export const cards = read('cards.json');
export const cardById = new Map(cards.map((c) => [c.id, c]));

const dict = (o) => Object.assign(Object.create(null), o);
/** Orden y nombre de cada serie en toda la app. La edición europea (FF y S1) va siempre la primera como sección propia. */
export const SERIES_ORDEN = [
  { id: 'eu', name: 'Edición europea', corta: 'Edición europea' },
  { id: 'ie', name: 'Inazuma Eleven', corta: 'Inazuma Eleven' },
  { id: 'go', name: 'Inazuma Eleven GO', corta: 'GO' },
  { id: 'ep', name: 'Eleven Playca', corta: 'Playca' },
  { id: 'el', name: 'Eleven License', corta: 'Eleven License' },
];
/** Sección a la que pertenece una expansión: 'eu' para la edición europea y, si no, su serie. */
export const serieDe = (s) => (s.eu ? 'eu' : s.serie);
export const SERIES = dict(Object.fromEntries(SERIES_ORDEN.map((x) => [x.id, x.name])));
export const RARITY = dict({
  C: 'Común', U: 'Infrecuente', R: 'Rara', FR: 'Rara Inicial', SR: 'Superrara', DR: 'Dream Rare', XR: 'Crossover Rare',
  VS: 'Miraculous VS Rare', '11R': 'Best Eleven Rare', LR: 'Rara Inazuma', P: 'Promo', A: 'Promo A',
  '★1': '1 estrella', '★2': '2 estrellas', '★3': '3 estrellas', '★4': '4 estrellas', '★5': '5 estrellas', '★6': '6 estrellas (Secreta)',
});
/** Los cuatro primeros, como en el reglamento español. El rayo no salió aquí: se le llama Inazuma. */
export const ATTR = dict({ F: 'Potencia', V: 'Velocidad', E: 'Trabajo en equipo', T: 'Táctica', R: 'Inazuma' });
/** «FR» -> «Potencia e Inazuma». */
export const atributos = (a) => [...a].map((x) => ATTR[x]).filter(Boolean).join(' y ').replace(' y Inazuma', ' e Inazuma');
export const KIND = dict({ sobre: 'Sobres', mazo: 'Mazos', pack: 'Packs', promo: 'Promos' });
const collator = new Intl.Collator('es');
export const TYPES = [...new Set(cards.map((c) => c.type).filter(Boolean))].sort(collator.compare);

export const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFKC').toLowerCase();
const setOrder = new Map(sets.map((s, i) => [s.code, i]));
const seriePos = new Map(SERIES_ORDEN.map((x, i) => [x.id, i]));
for (const c of cards) {
  const s = setByCode.get(c.set);
  c.rank = (seriePos.get(serieDe(s)) ?? 9) * 1e7 + setOrder.get(c.set) * 1e4 + Number(c.num); // la edición europea va siempre la primera
  const n = Number(c.num);
  c.hay = fold([c.name, c.romaji, c.jp, c.jp.replace(/\s/g, ''), c.eu, c.team, s.name, s.antes ?? '', c.id, `${c.set} ${c.num}`, `${c.set}-${n}`, `${c.set} ${n}/`, `${n}/${s.n}`, `${c.num}/${s.n}`, s.prod].join(' '));
  c.who = c.romaji || c.name;
}
export const cardsOf = Map.groupBy(cards, (c) => c.set);
export const byWho = Map.groupBy(cards, (c) => c.who);

export const arte = read('arte.json');
export const spain = read('espana.json');
/** Con la forma de una carta (o carné apaisado de Eleven License), y no un recorte. */
const entera = (c) => { const [, , w, h] = c.img[0] ?? []; const r = Math.max(w, h) / Math.min(w, h); return r > 1.25 && r < 1.65; };
const tumbada = (c) => c.img[0][2] > c.img[0][3];
/** Las cartas que representan a cada expansión en grande: la primera, la más especial, de pie o apaisada; detrás, las siguientes, solo de pie. */
export const elenco = new Map();
/** Las cinco que salen enteras en la página de su expansión: las mismas, pero primero las que tienen escaneo propio con detalle, que además no dependen de la wiki. */
export const enCampo = new Map();
const JUEGAN = new Set(['Jugador', 'Inicial', 'Reserva', 'Portero']);
/** Un jugador, y no una técnica, un espíritu o una carta sin tipo conocido. */
export const esJugador = (c) => JUEGAN.has(c.type);
/** Lo especial que es una carta por su rareza: 3 las doradas y de edición limitada, 2 las superraras, 1 las raras, 0 el resto o sin dato. */
export const especial = (c) => ({ LR: 3, XR: 3, DR: 3, VS: 3, '11R': 3, '★6': 3, SR: 2, '★5': 2, FR: 1, R: 1, '★4': 1 }[c.rar] ?? 0);
/** Lo que vale según ventas o anuncios suyos. Las estimaciones no cuentan. */
export const fiable = (c) => (c.price && (c.price.k === 'v' || c.price.k === 'o') ? c.price.v : 0);
/** Precio que se puede enseñar en la portada: con una venta real o, si no, con dos vendedores distintos (`n`, que ya los cuenta una vez). */
export const contrastada = (c) => fiable(c) > 0 && (c.obs.some((o) => o.k === 'venta' && usableObs(o)) || (c.price.n ?? new Set(c.obs.filter((o) => o.k === 'oferta' && usableObs(o)).map((o) => o.url)).size) > 1);
/** Las cartas que alguien ha puesto en "cartas" de data/arte_manual.json. Solo mandan dentro de su rareza y si son especiales. */
const amano = (() => { try { return new Set(Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'arte_manual.json'), 'utf8'))).flatMap((x) => x.cartas ?? [])); } catch { return new Set(); } })();
/** Si su escaneo aguanta verse en grande. Desempata. */
const nitida = (c) => !c.sinFoto && Math.min(c.img[0][2], c.img[0][3]) >= 600;
const porEspecial = (a, b) => especial(b) - especial(a) || (especial(b) >= 2 && amano.has(b.id)) - (especial(a) >= 2 && amano.has(a.id)) || fiable(b) - fiable(a) || esJugador(b) - esJugador(a) || nitida(b) - nitida(a) || tumbada(a) - tumbada(b) || a.rank - b.rank;
/** Lo que necesita el escáner de cada carta: [id, expansión, número, total, nombre, rareza, variante, valor, clase de precio, ruta, versión, ancho, alto] */
export let escaneables = '[]';
export let etiqueta = '""';
export const topSold = [];
/** El valor sale de una venta. Si lo limita un anuncio más barato (`tope_oferta`), es el precio de ese anuncio y no cuenta. */
export const vendida = (c) => c.price?.k === 'v' && !c.price.tope_oferta;
/** Si una venta concreta todavía dice lo que vale la carta: ni más del doble ni menos de la mitad. */
export const representa = (c, o) => c.value > 0 && Math.max(o.eur / c.value, c.value / o.eur) <= 2;
/** Últimas ventas con fecha, una por carta, de la más nueva a la más antigua. */
export const lastSold = [];
/** id -> [[fecha, valor, tipo, última lectura]], por fecha. El formato antiguo solo guardaba el valor. */
export const history = new Map();
/** Meses seguidos desde la primera medición hasta la última, tengan datos o no: ['2026-12', '2027-01', ...] */
export const meses = [];
const mesSiguiente = (m) => { const [a, b] = m.split('-').map(Number); return b === 12 ? `${a + 1}-01` : `${a}-${String(b + 1).padStart(2, '0')}`; };
export function rango(de, a) { const l = []; for (let m = de; m <= a && l.length < 600; m = mesSiguiente(m)) l.push(m); return l; }
/** Una medición por mes: la última de cada uno. Un mes sin medición no aparece. */
export function porMes(snaps) {
  const r = new Map();
  for (const [d, v, k, l] of [...snaps].sort((a, b) => a[0].localeCompare(b[0]))) if (v > 0) r.set(d.slice(0, 7), { m: d.slice(0, 7), d, v, k: k ?? null, l: l ?? null });
  return [...r.values()];
}
/** Qué ha pasado entre el mes anterior y el último: null si no hay con qué comparar. */
export function variacion(med) {
  const u = med.at(-1), p = med.at(-2); if (!u) return null;
  const antes = rango('2000-01', u.m).at(-2);
  if (!p) return { caso: 'primero', desde: u.m };
  if (p.m !== antes) return { caso: 'hueco', mes: antes };
  if (p.k && u.k && p.k !== u.k) return { caso: 'tipo', de: p.k, a: u.k, mes: p.m };
  if (u.l && u.l === p.l) return { caso: 'igual', mes: p.m, lectura: u.l, repite: Math.abs(u.v - p.v) < 0.005 };
  return { caso: 'compara', mes: p.m, eur: Math.round((u.v - p.v) * 100) / 100, pct: ((u.v - p.v) / p.v) * 100 };
}
/** Valor mes a mes de unas cartas, con las cantidades de hoy. Solo suma las que tienen precio medido en todos los meses con datos, para que añadir o perder una medición no parezca una subida. */
export function evolucion(items, hist = history) {
  const todas = items.filter((i) => cardById.has(i.card)).map((i) => ({ q: i.qty, med: new Map(porMes(hist.get(i.card) ?? []).map((x) => [x.m, x])) })).filter((x) => x.med.size);
  const con = [...new Set(todas.flatMap((x) => [...x.med.keys()]))].sort();
  const fijas = todas.filter((x) => con.every((m) => x.med.has(m)));
  return { puntos: fijas.length ? con.map((m) => { const q = fijas.map((x) => x.med.get(m)); return { m, d: q[0].d, v: fijas.reduce((a, x) => a + x.med.get(m).v * x.q, 0), k: null, l: q.every((y) => y.l) ? q.map((y) => y.l).sort().at(-1) : null }; }) : [], cuentan: fijas.length, medidas: todas.length };
}

const usableObs = (x) => !x.aparte && !x.subasta &&!x.danada && !x.espejo_de && !x.otra_edicion && !x.agotado && x.seguridad !== 'baja' && x.tipo !== 'compra' && x.tipo !== 'historico';

function replaceObj(target, next) {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, next);
}

function hydrate(dataDir = dir) {
  ponImagenes(cards);
  for (const c of cards) {
    const p = prices[c.id];
    c.price = p?.k ? p : null;
    c.value = c.price?.v ?? null;
    c.obs = p?.obs ?? [];
    c.noPriceReason = p && !p.k ? (p.motivo ?? null) : null;
  }
  for (const s of sets) {
    const list = (cardsOf.get(s.code) ?? []).filter((c) => !c.var);
    s.main = list.length;
    s.total = list.reduce((a, c) => a + (c.value ?? 0), 0);
    s.priced = list.filter((c) => c.value != null).length;
  }
  elenco.clear(); enCampo.clear();
  for (const s of sets) {
    const all = cardsOf.get(s.code) ?? [];
    const todasTumbadas = all.length > 0 && all.every(tumbada);
    const l = all.filter((c) => entera(c) && !c.var && !c.sinFoto).sort(porEspecial); const cinco = (de) => { const vistas = new Set(); return de.filter((c, i) => (!i || todasTumbadas || !tumbada(c)) && !vistas.has(c.who) && vistas.add(c.who)).slice(0, 5); }; // una por personaje
    elenco.set(s.code, cinco(l.length ? l : all)); enCampo.set(s.code, l.length ? cinco([...l].sort((a, b) => b.fina - a.fina)) : elenco.get(s.code));
  }
  escaneables = JSON.stringify(cards.map((c) => [c.id, c.set, c.num, setByCode.get(c.set).n, c.name, c.rar, c.var, c.value, c.price?.tope_oferta ? 'o' : c.price?.k ?? '', ...c.img[0]]));
  etiqueta = `"${createHash('sha1').update(escaneables).digest('hex').slice(0, 12)}"`;
  topSold.splice(0, topSold.length, ...cards.filter(vendida).sort((a, b) => b.value - a.value));
  lastSold.splice(0, lastSold.length, ...cards.flatMap((c) => {
    const o = (c.obs ?? []).filter((x) => x.k === 'venta' && x.d && usableObs(x)).sort((a, b) => b.d.localeCompare(a.d))[0];
    return o ? [{ c, o }] : [];
  }).sort((a, b) => b.o.d.localeCompare(a.o.d) || b.o.eur - a.o.eur));

  history.clear();
  const hist = path.join(dataDir, 'historial'); const fechas = [];
  for (const f of fs.existsSync(hist) ? fs.readdirSync(hist).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : []) {
    let dia; try { dia = JSON.parse(fs.readFileSync(path.join(hist, f), 'utf8')); } catch (e) { console.warn(`[historial] ${f} no se puede leer y se salta: ${e.message}`); continue; }
    const mes = f.slice(0, 7);
    // Vale la última medición del mes: si una carta ya no tiene precio medido (pasa a orientativa), no se queda con el de días antes
    if (fechas.at(-1) === mes) for (const [id, l] of history) if (l.at(-1)[0].startsWith(mes) && !(id in dia)) { l.splice(l.findIndex((x) => x[0].startsWith(mes))); if (!l.length) history.delete(id); }
    fechas.push(mes);
    for (const [id, x] of Object.entries(dia)) {
      const [v, k, l] = Array.isArray(x) ? x : [x];
      if (!history.has(id)) history.set(id, []);
      history.get(id).push([f.slice(0, 10), v, k, l]);
    }
  }
  meses.splice(0, meses.length, ...(fechas.length ? rango(fechas[0], fechas.at(-1)) : []));
}

hydrate();
/** Si se han añadido o quitado escaneos propios, vuelve a decidir qué imagen enseña cada carta. */
export const repasaEscaneos = () => cambiado() && (hydrate(), true);

/** Recarga precios, estadísticas e historial desde disco sin reiniciar el servidor. */
export function reload(dataDir = dir) {
  const appDir = path.join(dataDir, 'app');
  const nextStats = JSON.parse(fs.readFileSync(path.join(appDir, 'stats.json'), 'utf8'));
  const nextPrices = JSON.parse(fs.readFileSync(path.join(appDir, 'prices.json'), 'utf8'));
  const spainPath = path.join(appDir, 'espana.json');
  if (fs.existsSync(spainPath)) replaceObj(spain, JSON.parse(fs.readFileSync(spainPath, 'utf8')));
  replaceObj(stats, nextStats);
  replaceObj(prices, nextPrices);
  hydrate(dataDir);
  return { updated: stats.updated, priced: cards.filter((c) => c.value != null).length, cards: cards.length };
}

/** Las webs de cada mercado, con el nombre que les pone FUENTES en pipeline/build_prices.py. */
export const MARKETS = [
  ['Japón', ['Mercari Japón', 'Buyee', 'Suruga-ya', 'magi', 'Yahoo! Subastas', 'Yahoo! Segunda mano', 'Yahoo! Tiendas', 'Rakuma', 'Rakuten', 'Kakaku', 'au PAY Market', 'Amazon Japón', 'Hatatoy', 'Card Shop Avalon', 'Torecaneko', 'Price Base', 'Gertoner']],
  ['eBay', ['eBay']],
  ['Europa', ['Vinted', 'Wallapop', 'Todocolección', 'Cardmarket', 'Milanuncios', 'Leboncoin', 'Subito', 'Kleinanzeigen', 'Marktplaats', 'Inazuma Cards', 'UltraJeux', 'Tienda física', 'En persona']],
];
const mercadoDeWeb = new Map(MARKETS.flatMap(([m, l]) => l.map((w) => [w, m])));
/** El mercado de un anuncio. El de una web que aún no está en la lista se sabe por su dirección o su moneda. */
export const mercado = (o) => mercadoDeWeb.get(o.src) ?? (o.cur === 'JPY' || /^https?:\/\/[^/]+\.jp(?:\/|$)/.test(o.url ?? '') ? 'Japón' : 'Europa');
/** Lo que se ha visto de una carta en cada mercado. */
export function byMarket(c) {
  const obs = c.obs ?? c.price?.obs ?? [];
  return MARKETS.map(([name]) => {
    const o = obs.filter((x) => mercado(x) === name && usableObs(x));
    const sold = o.filter((x) => x.k === 'venta').sort((a, b) => (b.d ?? '').localeCompare(a.d ?? ''));
    const ask = o.filter((x) => x.k === 'oferta').sort((a, b) => a.eur - b.eur);
    return { name, sold: sold[0] ?? null, nSold: sold.length, ask: ask[0] ?? null, nAsk: ask.length };
  });
}

const SORT = dict({
  set: (a, b) => a.rank - b.rank,
  caras: (a, b) => (b.value ?? -1) - (a.value ?? -1) || a.rank - b.rank,
  baratas: (a, b) => (a.value ?? 1e9) - (b.value ?? 1e9) || a.rank - b.rank,
  nombre: (a, b) => collator.compare(a.name, b.name) || a.rank - b.rank,
});
const OWN = dict({ sile: (n) => n > 0, nole: (n) => !n, repe: (n) => n > 1 });
/** Sin pedir ninguno van las europeas primero y, dentro, de más a menos valor. */
export const SORTS = dict({ caras: 'Más caras', baratas: 'Más baratas', set: 'Expansión y número', nombre: 'Nombre' });
export const PAGE = 60;

/** Un código escrito de cualquier forma, sin el total: `partes` separa letras y números y quita los ceros («IG-15 043/080», «ig15 43» -> ig|15|43); `llano` lo deja todo junto. */
const sinTotal = (s) => fold(s).replace(/\/\s*\d+\s*$/, '');
const llano = (s) => sinTotal(s).replace(/[^a-z0-9]/g, '');
const partes = (s) => (sinTotal(s).match(/[a-z]+|\d+/g) ?? []).map((x) => (/\d/.test(x) ? String(Number(x)) : x)).join('|').replace(/([a-z])\|(?=[a-z])/g, '$1');
const porPartes = Map.groupBy(cards, (c) => partes(`${c.set}-${c.num}`));
const juntos = Map.groupBy(cards.flatMap((c) => [...new Set([c.num, Number(c.num)])].map((n) => [llano(`${c.set}${n}`), c])), ([k]) => k);
const setsLlanos = new Set(sets.map((s) => llano(s.code)));
/** Las cartas que tienen ese código. El de una expansión sola («P2») no es el de una carta. */
function porCodigo(texto) {
  const t = texto.trim(); if (!/\d/.test(t) || (!/[\s-]/.test(t) && setsLlanos.has(llano(t)))) return [];
  return porPartes.get(partes(t)) ?? (/[a-z]/i.test(t) || /\d-\d/.test(t) ? (juntos.get(llano(t)) ?? []).map(([, c]) => c) : []);
}
/** Los personajes, con todas sus cartas, también las que comparten con otro. De paso, cada carta aprende todos los nombres de los suyos: así da igual buscar en español, romaji o japonés. */
const personas = (() => {
  const m = new Map(); for (const c of cards) { const n = c.name.split(' / '), j = c.jp.split(' / '); c.who.split(' / ').forEach((w, i) => { const k = fold(n[i] ?? n[0]); if (!m.has(k)) m.set(k, { name: n[i] ?? n[0], cards: [], juega: false, hay: '' }); const x = m.get(k); if (x.cards.at(-1) !== c) x.cards.push(c); x.juega ||= esJugador(c); const h = fold([n[i] ?? '', w, j[i] ?? '', (j[i] ?? '').replace(/\s/g, '')].join(' ')); if (!x.hay.includes(h)) x.hay += ` ${h}`; }); }
  const alias = new Map(); const trozos = (c) => [c.name, c.romaji, c.jp].map((x) => (x ? x.split(' / ') : []));
  for (const c of cards) { const [n, r, j] = trozos(c); n.forEach((x, i) => { const k = fold(x); if (!alias.has(k)) alias.set(k, new Set()); for (const l of [r, j]) if (l.length === n.length) alias.get(k).add(fold(l[i])).add(fold(l[i]).replace(/\s/g, '')); }); }
  for (const c of cards) for (const x of trozos(c)[0]) for (const a of alias.get(fold(x))) if (a && !c.hay.includes(a)) c.hay += ` ${a}`;
  for (const c of cards) { const s = llano(c.set); if (/[a-z]/.test(s)) c.hay += ` ${s} ${s.replace(/^([a-z]+)0+/, '$1')}`; }
  return [...m.values()].filter((x) => x.juega);
})();
/** Quién se está buscando. Si hay muchos posibles solo se dice cuando uno destaca, y nunca si sus cartas son menos de la mitad de las `n` que salen: entonces se busca otra cosa, como un equipo. */
export function quien(q, n = 0) {
  const w = fold(q.slice(0, 80)).split(/\s+/).filter(Boolean); if (!w.length || /\d/.test(q)) return [];
  let l = personas.filter((x) => w.every((p) => x.hay.includes(p))).sort((a, b) => b.cards.length - a.cards.length); const suma = l.reduce((a, x) => a + x.cards.length, 0);
  if (l.length > 3) l = l[0].cards.length * 2 >= suma ? [l[0]] : [];
  return l.reduce((a, x) => a + x.cards.length, 0) * 2 >= n ? l : [];
}

/** Letras de diferencia entre dos palabras, contando como una sola cambiar de sitio dos seguidas. */
function distancia(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1; let p2, p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const f = [i]; for (let j = 1; j <= b.length; j++) { const k = a[i - 1] === b[j - 1] ? 0 : 1; f[j] = Math.min(p[j] + 1, f[j - 1] + 1, p[j - 1] + k); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) f[j] = Math.min(f[j], p2[j - 2] + 1); } p2 = p; p = f; }
  return p[b.length];
}
const trozosDe = (t) => [...new Set(fold(t).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2))];
/** Lo que se puede haber querido escribir: personajes, equipos y expansiones. */
const conocidos = [...personas.map((x) => ({ name: x.name, n: x.cards.length, t: trozosDe(x.hay) })), ...[...Map.groupBy(cards.filter((c) => c.team), (c) => c.team)].map(([name, l]) => ({ name, n: l.length, t: trozosDe(name) })), ...sets.map((s) => ({ name: s.name, n: 0, t: trozosDe(s.name) }))];
/** El nombre conocido más cercano a un texto con alguna errata, o ''. Una letra por palabra; dos si es larga. */
function parecido(texto) {
  if (/\d/.test(texto)) return ''; const w = fold(texto).split(/\s+/).filter(Boolean).slice(0, 6); if (!w.some((x) => x.length > 3)) return ''; let mejor, menos = 1e9;
  for (const x of conocidos) {
    let d = 0; for (const p of w) { const max = p.length > 6 ? 2 : p.length > 3 || (p.length === 3 && w.length > 1) ? 1 : 0; let k = max + 1; for (const t of x.t) { if (k === 0) break; k = Math.min(k, t.startsWith(p) ? 0 : distancia(p, t, max)); } if (k > max) { d = 1e9; break; } d += k; }
    if (d < menos || (d === menos && d < 1e9 && x.n > mejor.n)) { menos = d; mejor = x; }
  }
  return mejor?.name ?? '';
}

/** Quita de los parámetros la expansión que no es de la serie elegida: juntas no darían ninguna carta. */
export function cuadraSerie(q) {
  const series = q.getAll('serie').filter((v) => SERIES[v]); if (!series.length) return;
  const sets = q.getAll('set'), valen = sets.filter((v) => setByCode.has(v) && series.includes(serieDe(setByCode.get(v))));
  if (valen.length < sets.length) { q.delete('set'); for (const v of valen) q.append('set', v); }
}

/** Filtros del catálogo a partir de los parámetros de la URL. `mine` = Map(id -> cantidad) */
export function search(q, mine = new Map()) {
  const texto = (q.get('q') ?? '').slice(0, 80); const words = fold(texto).replace(/\/0+(?=\d)/g, '/').split(/\s+/).filter(Boolean);
  const exactas = new Set(porCodigo(texto)); const con = (w) => cards.filter((c) => exactas.has(c) || w.every((x) => c.hay.includes(x))); let salen = con(words);
  const cerca = salen.length ? '' : parecido(texto); if (cerca) salen = con(fold(cerca).split(/\s+/)); // las erratas, solo si tal cual no hay nada
  const all = (k, ok) => q.getAll(k).filter((v) => v && ok(v));
  const f = {
    serie: all('serie', (v) => SERIES[v]), set: all('set', (v) => setByCode.has(v)), rar: all('rareza', (v) => RARITY[v]),
    type: all('tipo', (v) => TYPES.includes(v)), attr: all('atributo', (v) => ATTR[v]),
  };
  const own = OWN[q.get('tengo')];
  const precio = q.get('precio'), priced = precio === 'real';
  const sort = SORT[q.get('orden')] ? q.get('orden') : ''; // vacío: no se ha pedido ninguno
  const has = (list, v) => !list.length || list.includes(v);
  const found = salen.filter((c) => has(f.serie, serieDe(setByCode.get(c.set))) && has(f.set, c.set)
    && has(f.rar, c.rar) && has(f.type, c.type) && (!f.attr.length || f.attr.some((a) => c.attr.includes(a)))
    && (!own || own(mine.get(c.id) ?? 0)) && (!priced || (c.price && c.price.k !== 'r')) && (precio !== 'venta' || vendida(c)));
  // la del código exacto va la primera de todo; luego las europeas y después las demás, salvo si se pide por precio
  const porPrecio = sort === 'caras' || sort === 'baratas', esEu = (c) => (!porPrecio && setByCode.get(c.set).eu ? 1 : 0);
  return { cerca, salen: salen.length, exactas, found: found.sort((a, b) => exactas.has(b) - exactas.has(a) || esEu(b) - esEu(a) || SORT[sort || 'caras'](a, b)), f, sort, porPrecio, own: own ? q.get('tengo') : '', priced };
}

export function summary(items) {
  const r = { cards: 0, copies: 0, repes: 0, total: 0, by: { v: 0, o: 0, l: 0, r: 0 }, count: { v: 0, o: 0, l: 0, r: 0 }, none: 0, paid: 0, paidOn: 0, paidPriced: 0, paidValue: 0, rows: [], sets: new Map(), deNumero: new Map() }; // deNumero: por expansión, sin contar variantes
  for (const i of items) {
    const c = cardById.get(i.card);
    if (!c) continue;
    r.cards++; r.copies += i.qty; r.repes += i.qty - 1;
    const v = c.value == null ? null : c.value * i.qty;
    if (v == null) r.none++; else { r.total += v; const k = c.price.tope_oferta ? 'o' : c.price.k; r.by[k] += v; r.count[k]++; }
    if (i.paid != null) { r.paid += (i.paid / 100) * i.qty; r.paidOn++; if (v != null) { r.paidPriced++; r.paidValue += v; } }
    r.sets.set(c.set, (r.sets.get(c.set) ?? 0) + 1); if (!c.var) r.deNumero.set(c.set, (r.deNumero.get(c.set) ?? 0) + 1);
    r.rows.push({ ...i, c, v });
  }
  r.rows.sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || a.c.rank - b.c.rank);
  return r;
}

/** Cuántas expansiones tiene completas una colección, sin contar variantes ni las que aún no están enteras en el catálogo. */
export const completas = (r) => [...r.deNumero].filter(([code, n]) => { const s = setByCode.get(code); return !s.incompleta && n >= s.main; }).length;
/** Lo que se enseña de una colección en la lista de todas. */
export function resumenLista(items) {
  const r = summary(items);
  return { valor: r.total, aprox: r.count.l + r.count.r > 0, cartas: r.cards, completas: completas(r), empezadas: r.sets.size, mejores: r.rows.filter((x) => x.v != null).sort((a, b) => b.c.value - a.c.value).slice(0, 3).map((x) => x.c) };
}
const POR = dict({ valor: (a, b) => b.valor - a.valor || b.cartas - a.cartas, expansiones: (a, b) => b.completas - a.completas || b.cartas - a.cartas || b.valor - a.valor });
/** De la mejor a la peor, por valor o por expansiones completas; a igualdad, quien tenga más cartas. */
export const ordenaColecciones = (l, orden) => [...l].sort((a, b) => POR[orden](a, b) || collator.compare(a.name, b.name));

export function markets(c) {
  const s = setByCode.get(c.set);
  const es = s.serie === 'el' ? `inazuma eleven license ${c.name.split(' / ')[0]}` : `inazuma eleven ${c.name.split(' / ')[0]}`;
  const code = c.set.startsWith('IG') || c.set.startsWith('EP') || s.serie === 'el' ? `${c.set}-${c.num}` : `${c.set} ${c.num}/${String(s.n).padStart(c.num.length, '0')}`;
  const jp = s.serie === 'el' ? `イレブンライセンス ${c.set}-${c.num}` : `イナズマイレブンTCG ${c.jp ? c.jp.split(' / ')[0].split(' ')[0] : code}`;
  const e = encodeURIComponent;
  return {
    es: [
      ['eBay, ya vendidas', `https://www.ebay.es/sch/i.html?_nkw=${e(es)}&LH_Sold=1&LH_Complete=1`],
      ['eBay, en venta', `https://www.ebay.es/sch/i.html?_nkw=${e(es)}`],
      ['Vinted', `https://www.vinted.es/catalog?search_text=${e(es)}`],
      ['Wallapop', `https://es.wallapop.com/search?keywords=${e(es)}`],
    ],
    jp: s.eu ? [] : [
      ['Mercari Japón', `https://jp.mercari.com/search?keyword=${e(jp)}`],
      ['Buyee, subastas de Yahoo!', `https://buyee.jp/item/search/query/${e(jp)}`],
      ['Suruga-ya', `https://www.suruga-ya.jp/search?category=5&search_word=${e(jp)}`],
      ['magi', `https://magi.camp/items/search?forms_search_items%5Bkeyword%5D=${e(jp)}`],
    ],
  };
}
