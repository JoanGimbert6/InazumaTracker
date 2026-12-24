import * as D from './data.js';
import { ATTR, KIND, RARITY, SERIES, SORTS, PAGE, setByCode, stats } from './data.js';

let send, db, asset = (u) => u;
export const wire = (s, d) => { send = s; db = d; };
export const setAssets = (f) => { asset = f; };

export const SOURCES = ['eBay', 'Vinted', 'Wallapop', 'Cardmarket', 'Todocolección', 'Mercari Japón', 'Tienda física', 'En persona'];
export const HOSTS = /(^|\.)(ebay\.(es|com|co\.uk|de|fr|it)|vinted\.(es|fr|it|pt|de|com)|wallapop\.com|cardmarket\.com|todocoleccion\.net|mercari\.com)$/;

/* ---------- plantillas: todo se escapa salvo lo que venga de `h` o `raw` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Safe(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const val = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Safe ? v.s : esc(v));
const h = (st, ...v) => raw(st.reduce((a, s, i) => a + s + (i < v.length ? val(v[i]) : ''), ''));

const nf = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const int = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const df = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const eur = (n) => nf.format(n);
const day = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s ?? '') : df.format(d); };
const pl = (n, one, many) => `${int.format(n)} ${n === 1 ? one : many}`;

const IMG = 'https://static.wikia.nocookie.net/inazuma-eleven/images';
const scan = (c, w, { face = 0, lazy = true, alt } = {}) => {
  const [p, cb, iw, ih] = c.img[face];
  const k = Math.min(1, w / iw);
  return h`<img src="${IMG}/${p}/revision/latest/scale-to-width-down/${w}?cb=${cb}" width="${Math.round(iw * k)}" height="${Math.round(ih * k)}" alt="${alt ?? `Carta ${c.name}, ${label(c)}`}" ${lazy ? raw('loading="lazy"') : raw('fetchpriority="high"')} decoding="async" referrerpolicy="no-referrer">`;
};
const wide = (c) => c.img[0][2] > c.img[0][3];
const label = (c) => `${c.set} ${c.num}${c.var ? ` ${c.var}` : ''}`;
const rar = (c) => RARITY[c.rar] ?? '';

const icon = {
  search: raw('<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
  plus: raw('<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
  bolt: raw('<svg class="bolt" viewBox="0 0 60 100" aria-hidden="true"><path d="M38 0 2 56h22L12 100 58 40H34L50 0z"/></svg>'),
  minus: raw('<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
};

/* ---------- piezas ---------- */
const PRICE_KIND = { v: 'vendida', o: 'en venta', l: 'estimado por lote', r: 'orientativo' };
const price = (c) => (c.price ? h`<p class="price price-${c.price.k}"><b>${eur(c.value)}</b> <span>${PRICE_KIND[c.price.k]}</span></p>` : h`<p class="price price-none"><span>Sin precio aún</span></p>`);
const state = (n) => (n ? `Tienes ${n}` : 'Te falta');
const stepper = (c, n) => h`<div class="step" data-qty="${n}">
<button type="button" data-step="-1" aria-label="Quitar una: ${c.name}, ${label(c)}" ${n ? '' : raw('disabled')}>${icon.minus}</button><output>${state(n)}</output><button type="button" data-step="1" aria-label="Añadir una: ${c.name}, ${label(c)}">${icon.plus}</button></div>`;
const tile = (c, n) => h`<li class="tile" data-card="${c.id}" data-qty="${n}">
<a class="scan ${wide(c) ? 'is-wide' : ''}" href="/carta/${c.id}" tabindex="-1" aria-hidden="true">${scan(c, 300, { alt: '' })}</a>
<h3><a href="/carta/${c.id}">${c.name}</a></h3><p class="where">${label(c)}${c.rar ? h`<abbr title="${rar(c)}">${c.rar}</abbr>` : ''}</p>${price(c)}${stepper(c, n)}</li>`;
const field = (id, name, input, err) => h`<div class="field"><label for="${id}">${name}</label>${input}${err ? h`<p class="err" id="${id}-e">${err}</p>` : ''}</div>`;
const opts = (list, cur) => list.map(([v, t]) => h`<option value="${v}" ${String(v) === String(cur ?? '') ? raw('selected') : ''}>${t}</option>`);
const bar = (n, max, name) => h`<progress value="${n}" max="${max}" aria-label="${name}">${n} de ${max}</progress>`;

/** Dibujos sin fondo del wiki: [ruta, versión, ancho, alto] */
const sprite = ([path, cb, iw, ih], w, lazy = true) => { const k = Math.min(1, w / iw); return h`<img src="${IMG}/${path}/revision/latest/scale-to-width-down/${w}?cb=${cb}" width="${Math.round(iw * k)}" height="${Math.round(ih * k)}" alt="" ${lazy ? raw('loading="lazy"') : ''} decoding="async" referrerpolicy="no-referrer">`; };
const tone = (code) => `tone-${D.arte[code]?.t ?? 'azul'}`;
/** Escena de una expansión: tres jugadores y dos cartas suyas. Se cambia en data/arte_manual.json */
const art = (code, { w = 200, lazy = true, cards = true } = {}) => {
  const a = D.arte[code]; const full = a.j[0]?.[2] !== a.j[0]?.[3];
  return h`<div class="art ${full ? 'art-full' : ''} ${tone(code)}" aria-hidden="true">${icon.bolt}${cards ? h`<div class="art-cards">${a.c.map((id) => h`<span class="scan">${scan(D.cardById.get(id), w, { alt: '', lazy })}</span>`)}</div>` : ''}<div class="art-team">${a.j.map((x) => sprite(x, full ? 400 : 256, lazy))}</div></div>`;
};
const pack = (c, s) => {
  const list = (D.cardsOf.get(s.code) ?? []).filter((x) => !x.var); const have = list.filter((x) => c.mine.get(x.id)).length;
  return h`<li class="pack ${have === list.length ? 'is-full' : ''}" data-set="${s.code}"><a href="/set/${s.code}">${art(s.code)}<div class="pack-txt"><h3>${s.name}</h3><p class="pack-meta"><span>${s.code}</span><span>${s.date ? month(s.date) : KIND[s.kind]}</span></p>
<p class="pack-num"><span><b data-have>${have}</b> de ${list.length}</span><span>${full(s)}</span></p>${bar(have, list.length, `Cartas que tienes de ${s.name}`)}</div></a></li>`;
};
/** Coste de una copia de cada carta; «desde» si más de una de cada diez no tiene precio. */
const full = (s) => (s.priced < s.main * 0.1 ? 'Sin precios' : `${s.priced < s.main * 0.9 ? 'Desde ' : ''}${eur(s.total)}`);
const mf = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const month = (d) => mf.format(new Date(d));
export const mini = (r) => (r.cards ? h`<a class="mini" href="/coleccion"><span>Tu colección</span><b>${eur(r.total)}</b><span>${pl(r.cards, 'carta distinta', 'cartas distintas')}</span></a>`.s : '');

/** Cartón de un set: un botón por número. */
function board(c, s, { cover = false, copy = false } = {}) {
  const list = (D.cardsOf.get(s.code) ?? []).filter((x) => !x.var);
  const have = list.filter((x) => c.mine.get(x.id)).length;
  const first = [...list].sort((a, b) => (b.price?.k === 'v') - (a.price?.k === 'v') || (b.value ?? 0) - (a.value ?? 0))[0];
  const miss = list.filter((x) => !c.mine.get(x.id));
  return h`<div class="board ${cover ? 'board-cover' : ''}" data-board="${s.name} (${s.code})">
<div class="board-main">
<div class="board-head"><p class="board-count"><b data-have>${have}</b> de ${list.length}</p>${bar(have, list.length, `Cartas que tienes de ${s.name}`)}</div>
<div class="cells" role="group" aria-label="Cartas de ${s.name}">${list.map((x) => {
    const n = c.mine.get(x.id) ?? 0;
    return h`<button type="button" class="cell" data-card="${x.id}" data-qty="${n}" data-toggle aria-pressed="${n > 0 ? 'true' : 'false'}" data-name="${x.name}" data-rar="${rar(x)}" data-img="${x.img[0][0]}?cb=${x.img[0][1]}" data-v="${x.value ?? ''}" data-k="${x.price ? PRICE_KIND[x.price.k] : ''}" aria-label="${Number(x.num)}, ${x.name}"><span>${Number(x.num)}</span></button>`;
  })}</div>
<p class="board-cost" data-cost aria-live="polite">${cost(miss)}</p>${copy ? h`<button type="button" class="btn btn-bolt" data-copy hidden>Copiar faltas y repes</button>` : ''}</div>
<div class="peek" data-peek><a href="/carta/${first.id}" class="scan">${scan(first, 300, { lazy: false, alt: '' })}</a>
<p class="peek-name"><a href="/carta/${first.id}">${first.name}</a></p><p class="peek-meta">${Number(first.num)}${rar(first) ? `, ${rar(first)}` : ''}</p>${price(first)}</div>
</div>`;
}
const cost = (miss) => {
  if (!miss.length) return 'Set completo.';
  const sin = miss.filter((x) => x.value == null).length; const t = miss.reduce((a, x) => a + (x.value ?? 0), 0);
  if (sin === miss.length) return `Te ${sin === 1 ? 'falta' : 'faltan'} ${sin}. Todavía no hay precios de este set.`;
  return `Te ${miss.length === 1 ? 'falta' : 'faltan'} ${miss.length}: unos ${eur(t)}${sin ? `, sin contar ${pl(sin, 'carta', 'cartas')} sin precio` : ''}.`;
};

/* ---------- armazón ---------- */
function page(c, code, { title, desc, main, cls = '', here = '' }) {
  const nav = [['/sets', 'Expansiones'], ['/cartas', 'Cartas'], ['/coleccion', 'Mi colección'], ['/metodo', 'Precios']];
  const mine = c.user && c.items ? Object.fromEntries(c.items.map((i) => [i.card, i.qty])) : null;
  return send(c, code, h`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} | InazumaTracker` : 'InazumaTracker, tu colección de Inazuma Eleven TCG y lo que vale'}</title>
<meta name="description" content="${desc ?? 'Registra tu colección de cartas de Inazuma Eleven TCG, mira las que te faltan y por cuánto se venden.'}">
<meta name="theme-color" content="#0b1637"><link rel="icon" href="${asset('/icon.svg')}" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-maskable-192.png">
<link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin><link rel="preconnect" href="https://static.wikia.nocookie.net">
<link rel="stylesheet" href="${asset('/css/tokens.css')}"><link rel="stylesheet" href="${asset('/css/app.css')}"><link rel="stylesheet" href="${asset('/css/pwa.css')}"><script src="${asset('/js/app.js')}" type="module"></script><script src="${asset('/js/pwa.js')}" type="module"></script></head>
<body class="${cls}" ${c.user ? raw(`data-user="${esc(c.user.name)}"${mine ? ` data-mine="${esc(JSON.stringify(mine))}"` : ''}`) : ''}>
<a class="skip" href="#main">Saltar al contenido</a>
<header class="top"><div class="wrap top-in"><a class="mark" href="/" aria-label="InazumaTracker, inicio">${icon.bolt}<span>Inazuma<b>Tracker</b></span></a>
<nav aria-label="Principal">${nav.map(([u, t]) => h`<a href="${u}" ${here === u ? raw('aria-current="page"') : ''}>${t}</a>`)}</nav>
<form class="find" action="/cartas" role="search"><label class="vh" for="top-q">Buscar carta</label><input id="top-q" name="q" type="search" placeholder="Endou, 円堂, IG-15 043" autocomplete="off"><button aria-label="Buscar">${icon.search}</button></form>
<a class="who" href="${c.user ? '/cuenta' : '/entrar'}" ${here === '/cuenta' ? raw('aria-current="page"') : ''}>${c.user ? c.user.name : 'Entrar'}</a></div></header>
<main id="main" tabindex="-1">${main}</main>
<footer class="foot"><div class="wrap"><p>InazumaTracker es un proyecto de aficionados, sin relación con Level-5 ni Takara Tomy. Las cartas y sus ilustraciones son de sus dueños.</p>
<p>Datos, escaneos y dibujos: <a href="https://inazuma-eleven.fandom.com/wiki/Inazuma_Eleven_TCG">Inazuma Eleven Wiki</a>, texto con licencia CC BY-SA. Precios del ${day(stats.updated)}. <a href="/metodo">Cómo se calculan</a></p></div></footer>
<p class="live vh" role="status"></p><div class="toast" role="status" aria-live="polite" hidden></div></body></html>`.s);
}

/* ---------- páginas ---------- */
const rank = (rows, title, link) => h`<div class="rank"><div class="head"><h2>${title}</h2>${link}</div><ol>${rows.map(({ c: k, o }) => h`<li><a href="/carta/${k.id}"><span class="scan">${scan(k, 100, { alt: '' })}</span><span class="rank-name"><b>${k.name}</b><span>${label(k)}${k.rar ? `, ${rar(k)}` : ''}</span></span><span class="rank-price"><b>${eur(o.eur)}</b><span>${o.note ?? `${o.src.replace(' Japón', '')}, ${day(o.d)}`}</span></span></a></li>`)}</ol></div>`;
const SAGA = { ie: ['1-1', 'Mark, Axel y Jude'], go: ['IG-15', 'Arion y compañía'], ep: ['EP-04', 'Ares y Orión'] };
export function home(c) {
  const s = setByCode.get('1-1'); const sum = D.summary(c.items);
  const top = D.topSold.slice(0, 7).map((k) => ({ c: k, o: { eur: k.value, note: k.price.n === 1 ? '1 venta' : `${k.price.n} ventas` } }));
  const dear = [...D.sets].sort((a, b) => b.total - a.total).slice(0, 4);
  return page(c, 200, { cls: 'is-home', main: h`
<section class="hero tone-azul"><div class="wrap hero-in"><div class="hero-txt"><h1>¿Cuánto vale tu colección de Inazuma?</h1>
<p>Marca las cartas que tienes y mira cuáles te faltan y por cuánto se venden.</p>
<form class="find find-big" action="/cartas" role="search"><label class="vh" for="home-q">Buscar entre todas las cartas</label><input id="home-q" name="q" type="search" placeholder="Mark Evans, 円堂, 1-1 001" autocomplete="off"><button>Buscar</button></form>
<div class="hero-act" data-mini>${sum.cards ? raw(mini(sum)) : h`<a class="btn btn-quiet" href="/sets">Elegir expansión</a>`}</div></div>
<div class="hero-art" aria-hidden="true">${icon.bolt}${D.arte.portada.j.map((x) => sprite(x, 700, false))}</div></div></section>
<section class="wrap block"><div class="head"><h2>${int.format(D.cards.length)} cartas en ${pl(D.sets.length, 'expansión', 'expansiones')}</h2><a href="/sets">Ver todas</a></div>
<ul class="sagas">${Object.entries(SERIES).map(([k, name]) => {
    const list = D.sets.filter((x) => x.serie === k); const n = list.reduce((a, x) => a + (D.cardsOf.get(x.code)?.length ?? 0), 0);
    const years = list.map((x) => x.date?.slice(0, 4)).filter(Boolean).sort();
    return h`<li class="saga ${tone(SAGA[k][0])}"><a href="/sets#${k}">${art(SAGA[k][0], { cards: false, w: 300 })}<span class="saga-txt"><b>${name}</b><span>${years[0]} a ${years.at(-1)}, ${pl(n, 'carta', 'cartas')}</span></span></a></li>`;
  })}</ul></section>
<section class="wrap block ranks">${rank(top, 'Las más caras', h`<a href="/cartas?precio=real&amp;orden=caras">Ver todas</a>`)}${rank(D.lastSold.slice(0, 7), 'Últimas ventas', h`<a href="/metodo">De dónde salen</a>`)}</section>
<section class="field-navy block"><div class="wrap"><div class="head"><h2>Prueba con el primer sobre</h2><a href="/set/1-1">Football Frontier, parte 1</a></div><p class="cover-hint">Toca los números que tengas. No hace falta cuenta.</p>${board(c, s, { cover: true })}</div></section>
<section class="wrap block"><div class="head"><h2>Las que más cuesta completar</h2><a href="/sets">Ver todas</a></div><ul class="packs packs-4">${dear.map((x) => pack(c, x))}</ul></section>` });
}

export function results(c, r, p) { return send(c, 200, resultsHtml(c, r, p).s); }
function resultsHtml(c, r, p) {
  const n = r.found.length; const pages = Math.max(1, Math.ceil(n / PAGE)); p = Math.min(p, pages);
  const url = (k) => { const q = new URLSearchParams(c.q); q.delete('parcial'); q.delete('p'); if (k > 1) q.set('p', k); return `/cartas?${q}`; };
  if (!n) return h`<div class="empty"><h2>Ninguna carta coincide</h2><p>${c.q.get('q') ? 'Prueba con el nombre español, el japonés o el código impreso en la carta, por ejemplo IG-15 043.' : 'Quita algún filtro para ver más cartas.'}</p><p><a class="btn btn-quiet" href="/cartas">Quitar todos los filtros</a></p></div>`;
  const near = [...new Set([1, p - 1, p, p + 1, pages])].filter((x) => x >= 1 && x <= pages);
  return h`<h2 class="count" tabindex="-1">${pl(n, 'carta', 'cartas')}</h2><ul class="tiles">${r.found.slice((p - 1) * PAGE, p * PAGE).map((x) => tile(x, c.mine.get(x.id) ?? 0))}</ul>
${pages > 1 ? h`<nav class="pager" aria-label="Páginas">${p > 1 ? h`<a rel="prev" href="${url(p - 1)}">Anterior</a>` : ''}${near.map((x, i) => h`${i && x - near[i - 1] > 1 ? h`<span aria-hidden="true">…</span>` : ''}<a href="${url(x)}" ${x === p ? raw('aria-current="page"') : ''} aria-label="Página ${x}">${x}</a>`)}${p < pages ? h`<a rel="next" href="${url(p + 1)}">Siguiente</a>` : ''}</nav>` : ''}`;
}
export function catalog(c, r, p) {
  const g = (k) => c.q.get(k) ?? '';
  const sel = (id, name, all, list) => field(`f-${id}`, name, h`<select id="f-${id}" name="${id}">${opts([['', all], ...list], g(id))}</select>`);
  const active = ['serie', 'set', 'rareza', 'tipo', 'atributo', 'tengo', 'precio'].filter((k) => g(k)).length;
  return page(c, 200, { title: 'Cartas', here: '/cartas', main: h`<div class="wrap"><h1>Cartas</h1>
<form class="filters" action="/cartas" data-filters><div class="filters-top"><div class="find find-page"><label class="vh" for="f-q">Buscar por nombre, código o equipo</label><input id="f-q" name="q" type="search" value="${g('q')}" placeholder="Nombre, código o equipo" autocomplete="off"><button aria-label="Buscar">${icon.search}</button></div>
${sel('orden', 'Orden', 'Expansión y número', Object.entries(SORTS).slice(1))}</div>
<details class="more" ${active ? raw('open') : ''}><summary>Filtros${active ? ` (${active})` : ''}</summary><div class="filters-grid">
${sel('serie', 'Serie', 'Todas', Object.entries(SERIES))}
<div class="field"><label for="f-set">Expansión</label><select id="f-set" name="set"><option value="">Todos</option>${Object.entries(SERIES).map(([k, n]) => h`<optgroup label="${n}">${opts(D.sets.filter((s) => s.serie === k).map((s) => [s.code, `${s.code}, ${s.name}`]), g('set'))}</optgroup>`)}</select></div>
${sel('rareza', 'Rareza', 'Todas', Object.entries(RARITY).map(([k, n]) => [k, `${n} (${k})`]))}${sel('tipo', 'Tipo', 'Todos', D.TYPES.map((t) => [t, t]))}${sel('atributo', 'Atributo', 'Todos', Object.entries(ATTR))}
${sel('tengo', 'Mi colección', 'Todas', [['sile', 'Las que tengo'], ['nole', 'Las que me faltan'], ['repe', 'Repes']])}${sel('precio', 'Precio', 'Todos', [['real', 'Reales']])}
<noscript><button class="btn">Filtrar</button></noscript></div></details></form>
<div data-results aria-busy="false">${resultsHtml(c, r, p)}</div></div>` });
}

export function setsPage(c) {
  return page(c, 200, { title: 'Expansiones', here: '/sets', main: h`<div class="wrap"><div class="head head-top"><div><h1>Expansiones</h1><p class="lead">El precio es lo que costaría, más o menos, una copia de cada carta.</p></div>
<nav class="jump" aria-label="Series">${Object.entries(SERIES).map(([k, name]) => h`<a href="#${k}">${name}</a>`)}</nav></div>
${Object.entries(SERIES).map(([k, name]) => h`<section class="block" id="${k}"><h2>${name}</h2><ul class="packs">${D.sets.filter((s) => s.serie === k).map((s) => pack(c, s))}</ul></section>`)}</div>` });
}

export function set(c, s) {
  const list = D.cardsOf.get(s.code) ?? []; const i = D.sets.indexOf(s); const near = [D.sets[i - 1], D.sets[i + 1]].filter(Boolean);
  return page(c, 200, { title: s.name, here: '/sets', main: h`<section class="set-hero ${tone(s.code)}"><div class="wrap set-in"><div class="set-txt"><h1>${s.name}</h1>
<p>${KIND[s.kind]} de ${SERIES[s.serie]}. ${s.date ? `Salió el ${day(s.date)}.` : 'Fecha de salida sin confirmar.'}</p>${s.jp ? h`<p class="set-jp" lang="ja">${s.jp}</p>` : ''}
<dl class="set-figs"><div><dt>Código</dt><dd>${s.code}</dd></div><div><dt>Cartas</dt><dd>${list.length}</dd></div><div><dt>Completarla</dt><dd>${full(s)}</dd></div></dl></div>${art(s.code, { w: 300, lazy: false })}</div></section>
<section class="field-navy"><div class="wrap">${board(c, s, { copy: true })}</div></section>
<section class="wrap block"><h2>Todas las cartas</h2><ul class="tiles">${list.map((x) => tile(x, c.mine.get(x.id) ?? 0))}</ul></section>
<nav class="wrap block" aria-label="Otras expansiones"><h2>Sigue con</h2><ul class="packs packs-2">${near.map((x) => pack(c, x))}</ul></nav>` });
}

const BINS = [[0, 1.8], [1.8, 3], [3, 5], [5, 10], [10, 20], [20, 50], [50, Infinity]];
const binName = ([a, b]) => (a === 0 ? `Hasta ${eur(b)}` : b === Infinity ? `Más de ${a} €` : `${eur(a)} a ${eur(b)}`);
const pools = Map.groupBy(D.cards.filter((x) => x.price && x.price.k !== 'r' && x.rar), (x) => `${setByCode.get(x.set).serie} ${x.rar}`);
function peers(card) {
  const s = setByCode.get(card.set); const list = card.rar ? pools.get(`${s.serie} ${card.rar}`) ?? [] : [];
  if (list.length < 8) return '';
  const counts = BINS.map(([a, b]) => list.filter((x) => x.value >= a && x.value < b).length); const max = Math.max(...counts);
  const mineBin = card.price && card.price.k !== 'r' ? BINS.findIndex(([a, b]) => card.value >= a && card.value < b) : -1;
  return h`<section class="block"><h2>Precios de su rareza</h2><p class="lead">${pl(list.length, 'carta', 'cartas')} de rareza ${rar(card)} de ${SERIES[s.serie]} con precio real.${mineBin >= 0 ? ' El tramo de esta carta va en amarillo.' : ''}</p>
<table class="hist"><thead class="vh"><tr><th>Precio</th><th>Cartas</th></tr></thead><tbody>${BINS.map((b, i) => (counts[i] || i < 4 ? h`<tr ${i === mineBin ? raw('class="is-here"') : ''}><th scope="row">${binName(b)}</th><td><svg width="100%" height="20" aria-hidden="true"><rect width="${(counts[i] / max) * 100}%" height="20" rx="3"/></svg><span>${counts[i]}</span></td></tr>` : ''))}</tbody></table></section>`;
}

/** Evolución: anuncios con fecha y valores guardados en cada actualización. Solo con tres fechas o más. */
export function chart(card, obs, snaps) {
  if (snaps.length < 2) snaps = [];
  const pts = [...obs.filter((o) => o.d).map((o) => ({ d: o.d, v: o.eur, k: o.k })), ...snaps.map(([d, v]) => ({ d, v, k: 'valor' }))].map((p) => ({ ...p, t: Date.parse(p.d) })).filter((p) => !Number.isNaN(p.t));
  if (new Set(pts.map((p) => p.d)).size < 3) return '';
  const W = 640, H = 240, L = 56, R = 12, T = 12, B = 28;
  const ts = pts.map((p) => p.t); const t0 = Math.min(...ts), t1 = Math.max(...ts); const top = Math.max(...pts.map((p) => p.v));
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => top / s <= 4) ?? 10000; const yMax = Math.ceil((top * 1.05) / step) * step;
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R); const y = (v) => T + (1 - v / yMax) * (H - T - B);
  const line = pts.filter((p) => p.k === 'valor').sort((a, b) => a.t - b.t); const f = (n) => n.toFixed(1);
  return h`<figure class="chart" data-chart><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Precios de ${card.name} entre ${day(new Date(t0).toISOString())} y ${day(new Date(t1).toISOString())}">
${Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => h`<line class="grid" x1="${L}" x2="${W - R}" y1="${f(y(i * step))}" y2="${f(y(i * step))}"/><text x="${L - 8}" y="${f(y(i * step) + 4)}" text-anchor="end">${eur(i * step).replace(',00', '')}</text>`)}
<text x="${L}" y="${H - 6}">${day(new Date(t0).toISOString())}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(new Date(t1).toISOString())}</text>
${line.length > 1 ? h`<polyline class="line" points="${line.map((p) => `${f(x(p.t))},${f(y(p.v))}`).join(' ')}"/>` : ''}
${pts.filter((p) => p.k !== 'valor').map((p) => h`<g class="pt pt-${p.k}" tabindex="0" data-tip="${eur(p.v)}, ${{ venta: 'vendida', oferta: 'en venta', lote: 'parte de un lote', valor: 'valor calculado' }[p.k]} el ${day(p.d)}"><circle class="hit" cx="${f(x(p.t))}" cy="${f(y(p.v))}" r="14"/><circle cx="${f(x(p.t))}" cy="${f(y(p.v))}" r="5"/></g>`)}</svg>
<figcaption><span class="key key-venta">Vendida</span><span class="key key-oferta">En venta</span>${line.length > 1 ? h`<span class="key key-valor">Valor calculado</span>` : ''}</figcaption><p class="tip" hidden></p></figure>`;
}

const and = (l) => new Intl.ListFormat('es').format(l);
function valueBox(card, s) {
  const p = card.price;
  if (!p) return h`<p class="value value-none">Sin precio aún</p><p class="why">${s.eu ? 'No hemos visto ninguna suelta de esta rareza en edición europea. Si has visto una venta, apúntala abajo.' : 'No hemos visto ningún anuncio de esta carta y faltan datos de su rareza para orientar.'}</p>`;
  const one = p.n === 1; const src = (k) => and([...new Set((p.obs ?? []).filter((o) => o.k === k).map((o) => o.src))]);
  const min = p.k === 'o' ? p.obs.find((o) => o.k === 'oferta' && o.eur === p.v)?.src : ''; const ask = (p.obs ?? []).filter((o) => o.k === 'oferta').map((o) => o.eur);
  const why = {
    v: () => (one ? `Es la única venta que hemos visto, en ${src('venta')}.` : p.n === 2 ? `Media de 2 ventas en ${src('venta')}, con más peso para la reciente.` : `Mediana de ${p.n} ventas en ${src('venta')}, con más peso para las recientes.`),
    o: () => (one ? `Es el único anuncio abierto que hemos visto, en ${min}. No consta ninguna venta, así que puede venderse por menos.` : `Es el más barato de ${p.n} anuncios abiertos, en ${min}. No consta ninguna venta.`),
    l: () => `Solo la hemos visto en lotes. Es su parte del precio de ${p.n === 1 ? 'un lote' : `${p.n} lotes`} de ${src('lote')}, repartido según lo que vale cada carta. Es una estimación.`,
    r: () => (p.eu ? `Es lo que piden en Wallapop y Vinted por comunes españolas: de ${eur(p.lo)} a ${eur(p.hi)} cada una, casi siempre en lote.`
      : `${ask.length ? `Solo la hemos visto en eBay, a ${eur(Math.min(...ask))} y sin vender.` : 'No hemos visto anuncios de esta carta.'} El valor es la mediana de ${p.n} cartas de su serie y rareza; la mitad está entre ${eur(p.lo)} y ${eur(p.hi)}.`),
  }[p.k]();
  return h`<p class="value value-${p.k}">${eur(p.v)}<span>${PRICE_KIND[p.k]}</span></p><p class="why">${why} Sin envío ni aduanas.${!p.eu && p.v <= stats.floor + 0.01 ? ' 300 ¥ es el mínimo que admite Mercari: suelta puede valer menos.' : ''}</p>`;
}
const seen = (o, n) => (o ? h`<b>${eur(o.eur)}</b><span>${n > 1 ? `${n} vistas, ` : ''}${o.d ? month(o.d) : 'sin fecha'}</span>` : h`<span>Nada visto</span>`);
const marketTable = (k) => { const m = D.byMarket(k); return m.some((x) => x.sold || x.ask) ? h`<div class="scroll"><table class="market"><thead><tr><th scope="col">Mercado</th><th scope="col">Última venta</th><th scope="col">En venta desde</th></tr></thead><tbody>${m.map((x) => h`<tr><th scope="row">${x.name}</th><td>${seen(x.sold, x.nSold)}</td><td>${seen(x.ask, x.nAsk)}</td></tr>`)}</tbody></table></div>` : ''; };

export function card(c, k, { error, form = {} } = {}, code = 200) {
  const s = setByCode.get(k.set); const obs = k.price?.obs ?? []; const reports = db.reportsOf(k.id);
  const it = c.items.find((i) => i.card === k.id); const n = it?.qty ?? 0; const m = D.markets(k);
  const other = (D.byWho.get(k.who) ?? []).filter((x) => x !== k).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
  const facts = [['Expansión', h`<a href="/set/${s.code}">${s.name}</a>`], ['Número', `${k.num} de ${s.n}`], ['Rareza', rar(k) || 'Sin confirmar'], ['Variante', k.var], ['Tipo', k.type], ['Posición', k.pos.split('/').map((x) => ({ GK: 'Portero', DF: 'Defensa', MF: 'Centrocampista', FW: 'Delantero' }[x] ?? x)).join(' y ')], ['Atributo', [...k.attr].map((a) => ATTR[a]).join(' y ')], ['Equipo', k.team]].filter(([, v]) => v);
  const today = new Date().toISOString().slice(0, 10); const rows = [...obs, ...reports.filter((r) => !obs.some((o) => o.url && o.url === r.url && o.d === r.seen)).map((r) => ({ k: r.kind, eur: r.cents / 100, cur: 'EUR', src: r.source, url: r.url, d: r.seen, by: r.name, id: r.id }))];
  const graph = chart(k, rows, D.history.get(k.id) ?? []);
  return page(c, code, { title: `${k.name}, ${label(k)}`, desc: `${k.name} (${label(k)}) de Inazuma Eleven TCG: precio, ventas vistas y ficha de la carta.`, here: '/cartas', main: h`<div class="wrap card-page" data-card="${k.id}" data-qty="${n}">
<div class="card-scan ${tone(k.set)}">${icon.bolt}<div class="scans">${k.img.map((_, i) => h`<div class="scan ${wide(k) ? 'is-wide' : ''}">${scan(k, 480, { face: i, lazy: i > 0, alt: `Carta ${k.name}, ${label(k)}${k.img.length > 1 ? `, cara ${i + 1}` : ''}` })}</div>`)}</div></div>
<div class="card-info"><h1>${k.name}</h1><p class="alias">${k.jp ? h`<span lang="ja">${k.jp}</span>` : ''}${k.romaji && k.romaji !== k.name ? h`<span>${k.romaji}</span>` : ''}</p>
${valueBox(k, s)}${marketTable(k)}
<div class="own" data-own>${stepper(k, n)}<form class="own-form" data-item ${n ? '' : raw('hidden')}>
${field('i-cond', 'Estado', h`<select id="i-cond" name="cond">${opts([['', 'Sin indicar'], ['NM', 'Como nueva'], ['EX', 'Muy buena'], ['GD', 'Jugada'], ['PL', 'Dañada']], it?.cond)}</select>`)}
${field('i-paid', 'Pagaste (€)', h`<input id="i-paid" name="paid" inputmode="decimal" placeholder="Por copia" value="${it?.paid != null ? (it.paid / 100).toFixed(2).replace('.', ',') : ''}">`)}
${field('i-note', 'Nota', h`<input id="i-note" name="note" maxlength="200" value="${it?.note ?? ''}">`)}</form></div>
<dl class="facts">${facts.map(([a, b]) => h`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></div>
<div class="card-more"><section class="block" id="precios"><h2>Anuncios y ventas</h2>${graph}
${rows.length ? h`<div class="scroll"><table class="obs"><thead><tr><th scope="col">Precio</th><th scope="col">Situación</th><th scope="col">Dónde</th><th scope="col">Fecha</th></tr></thead><tbody>${rows.map((o) => h`<tr><td><b>${eur(o.eur)}</b>${o.cur === 'JPY' ? h`<span>${int.format(o.orig)} ¥</span>` : ''}</td><td>${o.k === 'venta' ? 'Vendida' : o.k === 'lote' ? `Lote de ${o.lote[1]} a ${eur(o.lote[0])}${o.vend ? ', vendido' : ''}` : 'En venta'}</td><td>${o.url ? h`<a href="${o.url}" rel="nofollow noopener" target="_blank">${o.src}</a>` : o.src}${o.by ? h`<span>visto por ${o.by}</span>` : ''}${o.id && c.user?.name === o.by ? h`<form method="post" action="/api/precio/borrar"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="card" value="${k.id}"><button class="link">Borrar</button></form>` : ''}</td><td>${o.d ? day(o.d) : h`<span>visto el ${day(o.seen)}</span>`}</td></tr>`)}</tbody></table></div>` : h`<p class="lead">Todavía ninguno.</p>`}
<details class="report" ${error ? raw('open') : ''}><summary>Apuntar un precio que has visto</summary>${c.user ? h`<form method="post" action="/api/precio#precios" class="form-row"><input type="hidden" name="card" value="${k.id}">${error ? h`<p class="err" role="alert">${error}</p>` : ''}
${field('r-p', 'Precio (€)', h`<input id="r-p" name="precio" inputmode="decimal" required value="${form.precio ?? ''}">`)}
${field('r-t', 'Situación', h`<select id="r-t" name="tipo">${opts([['venta', 'Se vendió'], ['oferta', 'Seguía en venta']], form.tipo)}</select>`)}
${field('r-s', 'Dónde', h`<select id="r-s" name="sitio">${opts(SOURCES.map((x) => [x, x]), form.sitio)}</select>`)}
${field('r-d', 'Cuándo', h`<input id="r-d" name="fecha" type="date" max="${today}" min="2008-11-15" value="${form.fecha ?? today}" required>`)}
${field('r-u', 'Enlace (opcional)', h`<input id="r-u" name="enlace" type="url" value="${form.enlace ?? ''}">`)}<button class="btn">Apuntar precio</button></form><p class="why">Se ve al momento con tu nombre y entra en el valor en la siguiente actualización.</p>` : h`<p><a href="/entrar">Entra en tu cuenta</a> para apuntarlo.</p>`}</details></section>
<section class="block"><h2>Buscar esta carta</h2><div class="shops"><div><h3>Desde aquí</h3><ul>${m.es.map(([t, u]) => h`<li><a href="${u}" rel="nofollow noopener" target="_blank">${t}</a></li>`)}</ul></div>${m.jp.length ? h`<div><h3>En Japón</h3><ul>${m.jp.map(([t, u]) => h`<li><a href="${u}" rel="nofollow noopener" target="_blank">${t}</a></li>`)}</ul></div>` : ''}</div></section>
${peers(k)}</div></div>
${other.length ? h`<section class="wrap block"><div class="head"><h2>Más cartas de ${k.name}</h2><a href="/cartas?q=${encodeURIComponent(k.romaji || k.name)}">Verlas todas</a></div><ul class="tiles tiles-6">${other.map((x) => tile(x, c.mine.get(x.id) ?? 0))}</ul></section>` : ''}` }); // prettier-ignore
}

export function collectionBody(c, r, { mine = true } = {}) {
  if (!r.cards) return h`<div class="empty"><h2>${mine ? 'Aún no has marcado ninguna carta' : 'Esta colección está vacía'}</h2>${mine ? h`<p>Abre una expansión y toca los números que tengas. El valor se calcula solo.</p><p><a class="btn" href="/sets">Elegir expansión</a></p>` : ''}</div>`.s;
  const kinds = [['v', 'Ventas reales'], ['o', 'Anuncios abiertos'], ['l', 'Estimado por lote'], ['r', 'Orientativo']].filter(([k]) => r.count[k]); let x = 0;
  const setRows = [...r.sets].map(([code, n]) => ({ s: setByCode.get(code), n, total: (D.cardsOf.get(code) ?? []).length })).sort((a, b) => b.n / b.total - a.n / a.total);
  const best = r.rows.filter((i) => i.v != null && !wide(i.c)).slice(0, 3);
  return h`<div class="folio"><div class="folio-main"><h2>Valor de la colección</h2><p class="value">${eur(r.total)}</p>
<svg class="split" width="100%" height="12" aria-hidden="true">${kinds.map(([k]) => { const w = (r.by[k] / (r.total || 1)) * 100; const at = x; x += w; return h`<rect class="split-${k}" x="${at.toFixed(2)}%" width="${w.toFixed(2)}%" height="12"/>`; })}</svg>
<ul class="legend">${kinds.map(([k, t]) => h`<li class="legend-${k}">${t} <b>${eur(r.by[k])}</b></li>`)}</ul><p class="why">${r.none ? `${pl(r.none, 'carta no tiene', 'cartas no tienen')} precio aún. ` : ''}Sin envío ni aduanas.</p></div>
<div class="folio-best" aria-hidden="true">${icon.bolt}${best.map((i) => h`<span class="scan">${scan(i.c, 300, { alt: '' })}</span>`)}</div>
<dl class="figs"><div><dt>Cartas distintas</dt><dd>${int.format(r.cards)}</dd></div><div><dt>Copias</dt><dd>${int.format(r.copies)}</dd></div><div><dt>Repes</dt><dd>${int.format(r.repes)}</dd></div>${mine && r.paidOn ? h`<div><dt>Pagado en ${pl(r.paidOn, 'carta', 'cartas')}</dt><dd>${eur(r.paid)}</dd></div>${r.paidPriced ? h`<div><dt>Valen ahora${r.paidPriced < r.paidOn ? ` (${r.paidPriced} con precio)` : ''}</dt><dd>${eur(r.paidValue)}</dd></div>` : ''}` : ''}</dl></div>
<section class="block"><h2>Por expansión</h2><ul class="setbars">${setRows.map(({ s, n, total }) => h`<li><a href="/set/${s.code}"><span class="face ${tone(s.code)}">${D.arte[s.code].j[1] || D.arte[s.code].j[0] ? sprite(D.arte[s.code].j[1] ?? D.arte[s.code].j[0], 128) : ''}</span><span class="setbar-txt"><b>${s.name}</b><span>${n} de ${total}</span></span></a>${bar(Math.min(n, total), total, s.name)}</li>`)}</ul></section>
<section class="block"><div class="head"><h2>Cartas</h2>${mine ? h`<label class="check"><input type="checkbox" data-only-repes> Solo repes</label>` : ''}</div><div class="scroll"><table class="mine"><thead><tr><th scope="col">Carta</th><th scope="col">Copias</th>${mine ? h`<th scope="col">Estado</th><th scope="col" class="num">Pagaste</th>` : ''}<th scope="col" class="num">Valor</th></tr></thead><tbody>
${r.rows.map(({ c: k, qty, cond, paid, v }) => h`<tr data-card="${k.id}" data-qty="${qty}"><th scope="row"><a href="/carta/${k.id}" class="scan">${scan(k, 100, { alt: '' })}</a><span class="mine-name"><a href="/carta/${k.id}">${k.name}</a><span>${label(k)}${k.rar ? `, ${rar(k)}` : ''}</span></span></th><td class="c-qty">${mine ? stepper(k, qty) : qty}</td>${mine ? h`<td class="c-cond">${{ NM: 'Como nueva', EX: 'Muy buena', GD: 'Jugada', PL: 'Dañada' }[cond] ?? h`<a href="/carta/${k.id}">Añadir</a>`}</td><td class="num c-paid">${paid != null ? eur(paid / 100) : ''}</td>` : ''}<td class="num c-val">${v != null ? h`<b>${eur(v)}</b><span>${PRICE_KIND[k.price.k]}</span>` : h`<span>Sin precio</span>`}</td></tr>`)}</tbody></table></div></section>`.s;
}
export function collection(c) {
  const merge = c.user && c.q.has('fusionar');
  return page(c, 200, { title: 'Mi colección', here: '/coleccion', main: h`<div class="wrap" ${merge ? raw('data-merge') : ''}><div class="head head-top"><h1>Mi colección</h1>${c.user ? h`<a class="btn btn-quiet" href="/coleccion.csv">Descargar en CSV</a>` : ''}</div>
${c.user ? '' : h`<p class="note">Se guarda solo en este navegador. <a href="/registro">Crea una cuenta</a> para tenerla en todas partes.</p>`}
<div data-collection>${c.user ? raw(collectionBody(c, D.summary(c.items))) : h`<div class="empty" data-skeleton><p>Cargando tu colección…</p><noscript><p>Sin JavaScript hace falta una cuenta para ver la colección.</p></noscript></div>`}</div></div>` });
}
export const profile = (c, u, r) => page(c, 200, { title: `Colección de ${u.name}`, main: h`<div class="wrap"><h1>Colección de ${u.name}</h1>${raw(collectionBody(c, r, { mine: false }))}</div>` });
export const csv = (r) => '\ufeff' + [['set', 'numero', 'variante', 'nombre', 'japones', 'rareza', 'copias', 'estado', 'pagado_eur', 'valor_eur', 'tipo_precio', 'nota'], ...r.rows.map(({ c, qty, cond, paid, note }) => [c.set, c.num, c.var, c.name, c.jp, c.rar, qty, cond, paid != null ? (paid / 100).toFixed(2).replace('.', ',') : '', c.value?.toFixed(2).replace('.', ',') ?? '', c.price ? PRICE_KIND[c.price.k] : '', String(note ?? '').replace(/[\r\n]+/g, ' ')])]
  .map((l) => l.map((x) => { let v = String(x ?? ''); if (/^(?:[\t\r]|[\s]*[=+\-@])/.test(v)) v = `'${v}`; return /[;"\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; }).join(';')).join('\r\n');

const auth = (title, lead, form, alt) => h`<div class="wrap narrow"><h1>${title}</h1><p class="lead">${lead}</p>${form}<p>${alt}</p></div>`;
export const login = (c, { name = '', error }, code = 200) => page(c, code, { title: 'Entrar', main: auth('Entrar', 'Lo que hayas marcado en este navegador se añadirá a tu cuenta.', h`<form method="post" action="/entrar" class="form">${error ? h`<p class="err" role="alert">${error}</p>` : ''}
${field('nombre', 'Nombre de usuario', h`<input id="nombre" name="nombre" autocomplete="username" required value="${name}">`)}${field('clave', 'Contraseña', h`<input id="clave" name="clave" type="password" autocomplete="current-password" required>`)}<button class="btn">Entrar</button></form>`, h`¿No tienes cuenta? <a href="/registro">Crea una</a>`) });
export const register = (c, { name = '', err = {} }, code = 200) => page(c, code, { title: 'Crear cuenta', main: auth('Crear cuenta', 'Solo nombre y contraseña. No pedimos correo, así que no hay forma de recuperar la contraseña si la pierdes.', h`<form method="post" action="/registro" class="form">
${field('nombre', 'Nombre de usuario', h`<input id="nombre" name="nombre" autocomplete="username" required minlength="3" maxlength="20" value="${name}" ${err.nombre ? raw('aria-invalid="true" aria-describedby="nombre-e"') : ''}>`, err.nombre)}${field('clave', 'Contraseña (10 caracteres o más)', h`<input id="clave" name="clave" type="password" autocomplete="new-password" required minlength="10" ${err.clave ? raw('aria-invalid="true" aria-describedby="clave-e"') : ''}>`, err.clave)}<button class="btn">Crear cuenta</button></form>`, h`¿Ya tienes cuenta? <a href="/entrar">Entra</a>`) });
export const account = (c, { error } = {}, code = 200) => page(c, code, { title: 'Tu cuenta', here: '/cuenta', main: h`<div class="wrap narrow"><h1>${c.user.name}</h1>
<section class="block"><h2>Colección pública</h2><p>${c.user.public ? h`Cualquiera con el enlace ve tus cartas, copias y valor: <a href="/u/${encodeURIComponent(c.user.name)}">/u/${c.user.name}</a>. Lo que pagaste, el estado y las notas no se enseñan.` : 'Ahora solo la ves tú. Si la haces pública podrás pasar un enlace para cambiar repes.'}</p>
<form method="post" action="/cuenta/publica"><input type="hidden" name="publica" value="${c.user.public ? '0' : '1'}"><button class="btn btn-quiet">${c.user.public ? 'Hacerla privada' : 'Hacerla pública'}</button></form></section>
<section class="block"><h2>Sesión</h2><form method="post" action="/salir"><button class="btn btn-quiet">Cerrar sesión</button></form><form method="post" action="/cuenta/salir-todas"><button class="btn btn-quiet">Cerrar todas las sesiones</button></form></section>
<section class="block"><h2>Borrar la cuenta</h2><p>Se borran tu colección y los precios que has apuntado. No se puede deshacer.</p><form method="post" action="/cuenta/borrar" class="form">${field('confirmar', `Escribe ${c.user.name} para confirmar`, h`<input id="confirmar" name="confirmar" autocomplete="off" required>`)}${field('clave-borrar', 'Contraseña', h`<input id="clave-borrar" name="clave" type="password" autocomplete="current-password" required>`, error)}<button class="btn btn-danger">Borrar cuenta</button></form></section></div>` });

export function method(c) {
  const k = stats.kinds; const none = stats.cards - (k.v ?? 0) - (k.o ?? 0) - (k.l ?? 0) - (k.r ?? 0); const T = D.spain.tipos;
  const rows = [['Vendida', k.v ?? 0, 'Mediana de las ventas cerradas. Una venta pierde la mitad de su peso cada dos años.'], ['En venta', k.o ?? 0, 'El anuncio abierto más barato, cuando no hay ventas.'], ['Estimado por lote', k.l ?? 0, 'Su parte del precio de los lotes donde aparece, cuando no se ha visto suelta.'], ['Orientativo', k.r ?? 0, 'Mediana de las cartas de su serie y rareza, cuando no hay anuncios suyos o solo están en eBay.'], ['Sin precio', none, 'Ni anuncios ni rareza conocida, o raras de la edición europea.']];
  const handMercari = stats.hand['Mercari Japón'] ?? 0;
  const autoMercari = stats.used - Object.values(stats.hand).reduce((a, x) => a + x, 0);
  const src = [
    ['Mercari Japón', autoMercari + handMercari, stats.sold_by['Mercari Japón'] ?? 0, handMercari ? 'Con un programa y a mano en lotes' : 'Con un programa, cada vez que se actualiza'],
    ...Object.entries(stats.hand).filter(([n]) => n !== 'Mercari Japón').map(([n, x]) => [n, x, stats.sold_by[n] ?? 0, 'A mano, en el navegador']),
  ];
  return page(c, 200, { title: 'Precios', here: '/metodo', main: h`<div class="wrap prose"><h1>De dónde salen los precios</h1>
<p class="lead">De anuncios y ventas reales, leídos por última vez el ${day(stats.updated)}. Cada ficha enlaza a los suyos.</p>
<div class="scroll"><table class="kinds"><thead><tr><th scope="col">Web</th><th scope="col" class="num">Anuncios</th><th scope="col" class="num">Ventas</th><th scope="col">Cómo se leen</th></tr></thead><tbody>${src.map(([a, n, v, t]) => h`<tr><th scope="row">${a}</th><td class="num">${int.format(n)}</td><td class="num">${int.format(v)}</td><td>${t}</td></tr>`)}</tbody></table></div>
<p>eBay, Vinted y Wallapop no dejan recoger precios con programas, así que lo suyo es una foto del ${day(stats.hand_date)} y no se renueva sola. Si ves una venta, puedes apuntarla en la ficha de la carta para que cuente.</p>
<h2>Qué significa cada precio</h2><div class="scroll"><table class="kinds"><thead><tr><th scope="col">Etiqueta</th><th scope="col" class="num">Cartas</th><th scope="col">Cómo se calcula</th></tr></thead><tbody>${rows.map(([a, n, t]) => h`<tr><th scope="row">${a}</th><td class="num">${int.format(n)}</td><td>${t}</td></tr>`)}</tbody></table></div>
<h2 id="espana">Lo que se pide en España por tipo de carta</h2><p>En Wallapop y Vinted casi nadie pone el código: venden por tipo y eliges tú. Son precios pedidos el ${day(D.spain.visto)}, no ventas.</p>
<div class="scroll"><table class="kinds"><thead><tr><th scope="col">Tipo, como lo llama el anuncio</th><th scope="col" class="num">Precio</th><th scope="col">Anuncio</th></tr></thead><tbody>${T.map((t) => h`<tr><th scope="row">${t.tipo}</th><td class="num">${eur(t.eur)}</td><td><a href="${t.url}" rel="nofollow noopener" target="_blank">${t.src}</a>, ${t.nota}</td></tr>`)}</tbody></table></div>
<p>Las comunes españolas toman de aquí su precio orientativo. Las plateadas y doradas no, porque los anuncios no dicen qué rareza es cada una.</p>
<h2>Cómo se identifica una carta</h2><p>Por el código impreso que aparece en el título del anuncio, por ejemplo IG-15 043/080. Los anuncios sin código, los lotes, los mazos y los sobres se descartan. En las promos, cuyo código usan también otros juegos, tiene que coincidir además el nombre.</p>
<h2>Lo que estos precios no saben</h2><ul><li>No incluyen envío, intermediario ni aduanas. Una carta comprada en Japón sale bastante más cara al llegar.</li><li>En eBay varias tiendas piden lo mismo por todas sus cartas. Por eso un anuncio de eBay sin ventas no fija el valor, solo se enseña.</li><li>Mercari no admite anuncios por debajo de 300 ¥ (${eur(stats.floor)}). El ${stats.commons_at_floor} % de las comunes está en ese mínimo: sueltas valen eso o menos.</li><li>Muchas cartas tienen un solo anuncio, y una venta rara puede desviar el precio.</li><li>No se ajusta por estado de conservación.</li><li>El cambio usado es de ${stats.jpy.toLocaleString('es-ES')} ¥ por euro, del Banco Central Europeo (${day(stats.fx_date)}).</li></ul></div>` });
}
export const error = (c, code, msg) => page(c, code, { title: code === 404 ? 'No encontrada' : 'Error', main: h`<div class="wrap narrow"><h1>${code === 404 ? 'Esta no la tenemos' : 'No ha salido bien'}</h1><p class="lead">${msg}</p><p><a class="btn" href="/cartas">Ir a las cartas</a></p></div>` });
