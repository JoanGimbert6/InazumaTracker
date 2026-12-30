import * as D from './data.js';
import * as R from './reto.js';
import { dorsoDe, dorsoTipo, foto, hayPropios, juego } from './imagenes.js';
import { recogeMercari } from './actualiza.js';
import { ATTR, KIND, RARITY, SERIES, SERIES_ORDEN, SORTS, PAGE, serieDe, setByCode, stats } from './data.js';

let send; export let asset = (u) => u;
export const wire = (s) => { send = s; };
export const setAssets = (f) => { asset = f; };

export const SOURCES = ['eBay', 'Vinted', 'Wallapop', 'Cardmarket', 'Todocolección', 'Mercari Japón', 'Tienda física', 'En persona'];
export const HOSTS = /(^|\.)(ebay\.(es|com|co\.uk|de|fr|it)|vinted\.(es|fr|it|pt|de|com)|wallapop\.com|cardmarket\.com|todocoleccion\.net|mercari\.com)$/;

/* ---------- plantillas: todo se escapa salvo lo que venga de `h` o `raw` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const val = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Safe ? v.s : esc(v));
export const h = (st, ...v) => raw(st.reduce((a, s, i) => a + s + (i < v.length ? val(v[i]) : ''), ''));

/** Se calcula una vez y se repite solo si cambian los precios (el servidor puede recargarlos sin reiniciar). */
const alDia = (f) => { let e, v; return () => { if (e !== D.etiqueta) { v = f(); e = D.etiqueta; } return v; }; };
const nf = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const int = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const df = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const eur = (n) => nf.format(n);
const day = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s ?? '') : df.format(d); };
const mesL = (m, o = { month: 'long', year: 'numeric' }) => new Intl.DateTimeFormat('es-ES', { ...o, timeZone: 'UTC' }).format(new Date(`${m}-15`));
const pl = (n, one, many) => `${int.format(n)} ${n === 1 ? one : many}`;

/** Cuánto puede crecer una carta en pantalla sin verse borrosa, por el lado corto de su escaneo: p, m o g. Los tamaños están en app.css. */
const talla = (im) => { const n = Math.min(im[2], im[3]); return n < 350 ? 'p' : n < 600 ? 'm' : 'g'; };
/** Imagen de una carta que se ve a `w` píxeles de CSS. Toda imagen de carta sale de aquí o de foto() y juego().
 * `sizes`: cuánto mide si cambia con la pantalla. `cola`: no se pide al abrir la página; app.js la pide cuando toca. `baja`: visible, pero no es lo primero. */
const scan = (c, w, { face = 0, lazy = true, alt, sizes, cola = false, baja = false } = {}) => {
  const im = c.img[face]; const tope = Math.max(w * 1.8, w < 100 ? 160 : 320); const p = cola ? 'data-' : ''; const varias = juego(im, tope); const base = foto(im, w);
  return h`<img ${raw(p)}src="${base}" ${varias.includes(',') ? h`${raw(p)}srcset="${varias}" sizes="${sizes ?? `${w}px`}"` : ''} width="${im[2]}" height="${im[3]}" alt="${alt ?? `Carta ${c.name}, ${label(c)}`}" ${cola ? '' : lazy ? raw('loading="lazy"') : baja ? '' : raw('fetchpriority="high"')} decoding="async">`;
};
/** Cuánto ocupa una carta en cada sitio, en CSS: [móvil, resto]. En pantallas de 3x se pide como en 2x: en una miniatura no se nota y son la mitad de píxeles. */
const SITIO = { ficha: ['45vw', 190], fila: ['50px', 50], tira: ['56px', 60], letrero: ['120px', 150], venta: ['208px', 270], cima: ['190px', 210], peek: ['48px', 210], frente: ['50vw', 280], asoma: ['34vw', 200], frenteP: ['34vw', 180], asomaP: ['26vw', 140], casa: ['50vw', 390], ranura: ['31vw', 130] };
const en = (c, sitio, o = {}) => { const [m, d] = SITIO[sitio]; return scan(c, d, { ...o, sizes: `(max-width: 640px) and (min-resolution: 2.5dppx) calc(${m} * 0.68), (max-width: 640px) ${m}, ${d}px` }); };
/** El color medio de la carta, si se conoce, para el hueco mientras llega la imagen. Es `color` ('#rrggbb') en la carta. */
const tono = (c) => (/^#[0-9a-f]{6}$/i.test(c.color ?? '') ? h`data-tono="${c.color}"` : '');
const wide = (c) => c.img[0][2] > c.img[0][3];
const licencia = (c) => setByCode.get(c.set).serie === 'el';
/** El código impreso de una expansión, siempre con el mismo distintivo. */
const cod = (s) => h`<span class="cod"><span class="vh">código </span>${s.code ?? s}</span>`;
/** Código de una carta con el de su expansión como distintivo. */
const codCarta = (c) => h`${cod(c.set)} ${c.sinNumero ? 'sin número' : c.num}${c.var ? ` ${c.var}` : ''}`;
const label = (c) => `${c.set} ${c.sinNumero ? 'sin número' : c.num}${c.var ? ` ${c.var}` : ''}`;
const rar = (c) => RARITY[c.rar] ?? '';
/** Hueco de una carta: reserva el sitio y, si la foto no carga, enseña su nombre y su código. */
const hueco = (c, sitio, { lazy, href, cola, baja } = {}) => { const cls = `scan ${wide(c) ? 'is-wide' : ''} ${licencia(c) ? 'is-el' : ''} ${talla(c.img[0]) === 'p' ? 'is-peq' : ''} ${c.sinFoto ? 'is-sin' : ''}`;
  return href ? h`<a class="${cls}" href="/carta/${c.id}" tabindex="-1" aria-hidden="true" data-cod="${label(c)}" data-nom="${c.name}" data-foto="${c.id}" ${tono(c)}>${en(c, sitio, { alt: '', lazy, cola, baja })}</a>` : h`<span class="${cls}" data-cod="${label(c)}" data-nom="${c.name}" data-foto="${c.id}" ${tono(c)}>${en(c, sitio, { alt: '', lazy, cola, baja })}</span>`; };
/** Brillo holográfico, solo en rarezas altas y versiones brillantes: 0, 1 o 2. Igual que en carta3d.js. */
const brillo = (c) => (['LR', 'DR', 'XR', 'VS', '11R', '★6'].includes(c.rar) ? 2 : c.rar === 'SR' || c.rar === '★5' || /kira|parallel|kakugen/i.test(c.var) ? 1 : 0);
/** Cuánto mide la carta en 3D. En móviles de 3x se pide como en 2x. */
const mide3d = (c) => { const [m, d, hasta] = wide(c) ? ['92vw', 532, 640] : ['264px', 380, 960]; return `(max-width: 640px) and (min-resolution: 2.5dppx) calc(${m} * 0.66), (max-width: ${hasta}px) ${m}, ${d}px`; };
/** Lo que hay detrás de una carta: su segunda cara o el dorso de su serie. `gira`: el dorso va de pie y la carta, tumbada. Vacío: el dibujo de respaldo. */
const detras = (c) => { const d = dorsoDe(c, setByCode.get(c.set)); return c.img[1] ? [foto(c.img[1], 960), false] : d ? [foto(d, 960), wide(c)] : ['', wide(c)]; };
const c3d = (c, { reposo = false } = {}) => {
  const im = c.img[0]; const [, , w, alto] = im;
  return h`<div class="c3d ${wide(c) ? 'is-wide' : ''}${Math.min(w, alto) < 150 ? ' is-mini' : ''}" tabindex="0" role="group" aria-label="Carta ${c.name}, ${label(c)}. Flechas izquierda y derecha para girarla, Intro para ampliarla." data-brillo="${brillo(c)}" data-serie="${setByCode.get(c.set).serie}" data-talla="${talla(im)}" data-px="${Math.min(w, alto)}" data-foto="${c.id}" ${detras(c)[0] ? h`data-dorso="${detras(c)[0]}"` : ''} ${detras(c)[1] ? raw('data-gira') : ''} data-ampliar ${reposo ? raw('data-reposo') : ''}><span class="c3d-suelo"></span><div class="c3d-carta"><svg class="c3d-talla" viewBox="${wide(c) ? (licencia(c) ? '0 0 860 540' : '0 0 880 630') : '0 0 630 880'}" aria-hidden="true"></svg><div class="c3d-cara c3d-frente"><span class="c3d-sin" aria-hidden="true"><b>${c.name}</b><span>${label(c)}</span></span><img src="${foto(im, 720)}" srcset="${juego(im)}" sizes="${mide3d(c)}" alt="Carta ${c.name}, ${label(c)}" fetchpriority="high" decoding="async"></div></div></div>`;
};
const mandos = (reposo, extra = '') => h`<div class="mandos"><button type="button" class="mando" data-c3d-mando="girar" hidden>${icon.girar}<span>Girar</span></button><button type="button" class="mando" data-c3d-mando="ampliar" hidden>${icon.ampliar}<span>Ampliar</span></button>${reposo ? h`<button type="button" class="mando" data-c3d-mando="pausa" aria-pressed="false" hidden>${icon.pausa}<span>Parar</span></button>` : ''}${extra}</div>`;

const ic = (d) => raw(`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const icon = {
  search: raw('<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
  plus: raw('<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
  marca: raw('<svg class="simbolo" viewBox="4 4 56 56" width="34" height="34" aria-hidden="true"><clipPath id="rayo-s"><path d="M24 5h26a6 6 0 0 1 6 6V30H18V11a6 6 0 0 1 6-6z"/></clipPath><clipPath id="rayo-i"><path d="M8 34H46V53a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z"/></clipPath><path d="M24 5h26a6 6 0 0 1 6 6V30H18V11a6 6 0 0 1 6-6zM8 34H46V53a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z"/><path class="rayo" clip-path="url(#rayo-s)" d="M46 8.5L23 36.5L34.5 36.5L28 55.5L51 27.5L39.5 27.5z"/><path class="rayo" clip-path="url(#rayo-i)" d="M36 8.5L13 36.5L24.5 36.5L18 55.5L41 27.5L29.5 27.5z"/></svg>'),
  twitter: raw('<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M22.5 5.6c-.8.4-1.6.6-2.5.7.9-.5 1.6-1.4 1.9-2.4-.8.5-1.8.9-2.7 1.1a4.3 4.3 0 0 0-7.4 3.9A12.200 12.200 0 0 1 2.900 4.400a4.300 4.300 0 0 0 1.300 5.800c-.7 0-1.400-.2-2-.5v.1c0 2.100 1.500 3.800 3.500 4.200-.6.2-1.300.2-2 .1.6 1.700 2.200 3 4.100 3A8.700 8.700 0 0 1 1.500 18.900 12.200 12.200 0 0 0 8.100 20.800c8 0 12.300-6.600 12.300-12.300v-.6c.8-.6 1.600-1.400 2.100-2.300z"/></svg>'),
  precio: ic('<path d="M3.500 12.500V4.500h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.500"/>'),
  camara: ic('<path d="M4 7.5h3.5l1.5-2.5h6l1.5 2.5H20V19H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  girar: ic('<path d="M4 9a8 4.6 0 0 1 16 0c0 2.5-3.6 4.6-8 4.6"/><path d="m14.5 10.5-3 3.1 3 3.1"/><path d="M4 9v5.5c0 1.9 1.7 3.5 4.5 4.3"/>'),
  ampliar: ic('<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>'),
  pausa: ic('<path d="M8.5 5v14M15.5 5v14"/>'),
  inicio: ic('<path d="M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4z"/>'),
  cartas: ic('<rect x="9" y="3.5" width="11" height="15.5" rx="1.5"/><path d="M6.5 6 4 6.8l3.6 13 5.4-1"/>'),
  escanear: ic('<path d="M3.5 8.5v-5h5M15.5 3.5h5v5M20.5 15.5v5h-5M8.5 20.5h-5v-5"/><path d="M7 12h10"/>'),
  reto: ic('<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M9.6 9.4a2.4 2.4 0 0 1 4.7.7c0 1.4-2.3 1.9-2.3 3.4"/><path d="M12 16.8h.01"/>'),
  sobres: ic('<path d="M5 6.5h14V20H5z"/><path d="m5 6.5 1.75-3 1.75 3 1.75-3 1.75 3 1.75-3 1.75 3 1.75-3 1.75 3"/><path d="M8.5 12.5h7M8.5 16h4"/>'),
  album: ic('<path d="M4 4h16v16H4zM12 4v16M6.8 8h2.4M6.8 12h2.4M14.8 8h2.4M14.8 12h2.4"/>'),
  persona: ic('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4 3.7-6 7.5-6s6.9 2 7.5 6"/>'),
  equis: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
  rejilla: ic('<rect x="4" y="4" width="6.5" height="7" rx="1"/><rect x="13.5" y="4" width="6.5" height="7" rx="1"/><rect x="4" y="13.5" width="6.5" height="7" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="7" rx="1"/>'),
  lista: ic('<path d="M9.5 6H20M9.5 12H20M9.5 18H20M4 6h1.5M4 12h1.5M4 18h1.5"/>'),
  atras: ic('<path d="m14.5 5-7 7 7 7"/>'),
  sigue: ic('<path d="m9.5 5 7 7-7 7"/>'),
  baja: ic('<path d="m6 9.5 6 6 6-6"/>'),
  hecho: ic('<path d="m5 12.5 4.5 4.5L19 7"/>'),
  minus: raw('<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'),
};

/* ---------- piezas ---------- */
/* Cuanto más seguro es el precio, más pesa: vendida (relleno), en venta (contorno), estimado (~ y rayas), orientativo (~ y puntos). */
export const PRICE_KIND = { v: 'vendida', o: 'en venta', l: 'estimado por lote', r: 'orientativo' };
const chapa = (k) => h`<span class="pk pk-${k}">${PRICE_KIND[k]}</span>`;
/** Va junto a cada precio importante: abre el panel corto y, sin JavaScript, lleva a la explicación entera. */
const deDonde = h`<a class="menuda" href="/metodo" data-precios>De dónde sale</a>`;
/** Los importes que no salen de un anuncio de esa carta llevan ~ delante. */
const aprox = (v, si = true) => (si ? h`<span class="vh">unos </span><span aria-hidden="true">~</span>${eur(v)}` : eur(v));
const flojo = (k) => k === 'l' || k === 'r';
/** Un valor limitado por un anuncio más barato es el del anuncio: no se enseña como vendido. */
const clase = (p) => (p.tope_oferta ? 'o' : p.k);
/** Cómo se llama un precio. El que estima un coleccionista es orientativo, pero se dice de dónde sale. */
const nombreP = (p) => (p.est ? 'estimado' : PRICE_KIND[clase(p)]);
const chapaP = (p) => h`<span class="pk pk-${clase(p)}">${nombreP(p)}</span>`;
/** Solo la vende uno: es lo que alguien pide, sin nada con que compararlo. */
const unSolo = (p) => p.k === 'o' && p.n === 1;
const price = (c) => (c.price ? h`<p class="price price-${clase(c.price)}"><b>${aprox(c.value, flojo(c.price.k))}</b> ${unSolo(c.price) ? h`<span class="pk pk-o">un vendedor</span>` : chapaP(c.price)}</p>` : h`<p class="price price-none"><span>Sin precio aún</span></p>`);
const state = (n) => h`<span>${n ? 'Tienes ' : 'Te falta'}</span>${n || ''}`;
const stepper = (c, n) => h`<div class="step" data-qty="${n}">
<button type="button" data-step="-1" aria-label="Quitar una: ${c.name}, ${label(c)}" ${n ? '' : raw('disabled')}>${icon.minus}</button><output>${state(n)}</output><button type="button" data-step="1" aria-label="Añadir una: ${c.name}, ${label(c)}">${icon.plus}<span class="step-add">Añadir a mi colección</span></button></div>`;
const tile = (c, n, pronto = false) => h`<li class="tile" data-card="${c.id}" data-qty="${n}">
<div class="tile-img">${hueco(c, 'ficha', { href: true, lazy: false, cola: !pronto })}${stepper(c, n)}</div>
<h3><a href="/carta/${c.id}">${c.name}</a></h3><p class="where"><span>${codCarta(c)}</span>${c.rar ? h`<abbr title="${rar(c)}">${c.rar}</abbr>` : ''}</p>${price(c)}</li>`;
/** Filtro en una pastilla: el nombre va dentro, como primera opción. */
const pastilla = (id, name, opciones) => h`<label class="pastilla"><span class="vh">${name}</span><select id="f-${id}" name="${id}"><option value="">${name}</option>${opciones}</select></label>`;
const field = (id, name, input, err) => h`<div class="field"><label for="${id}">${name}</label>${input}${err ? h`<p class="err" id="${id}-e">${err}</p>` : ''}</div>`;
const opts = (list, cur) => list.map(([v, t]) => h`<option value="${v}" ${String(v) === String(cur ?? '') ? raw('selected') : ''}>${t}</option>`);
const bar = (n, max, name) => h`<progress value="${n}" max="${max}" aria-label="${name}">${n} de ${max}</progress>`;

/** Tres cartas boca abajo, para las pantallas donde todavía no hay nada que enseñar. */
const dorsos = () => h`<div class="abanico" aria-hidden="true">${[['ie', 'europeo'], ['go', 'go'], ['ep', 'playca']].map(([x, t]) => h`<span class="scan"><img src="${dorsoTipo(t) ? foto(dorsoTipo(t), 320) : `/img/dorso-${x}.svg`}" width="630" height="880" alt=""></span>`)}</div>`;
/** Lo que necesita app.js para celebrar que se ha completado una expansión. */
const completa = (s) => JSON.stringify({ c: s.code, n: s.name, m: s.main, k: D.elenco.get(s.code).map((x) => [foto(x.img[0], 480), x.img[0][2], x.img[0][3]]) });
/** Las cartas de una expansión asomando por encima de su línea. Con escaneos pequeños van más cartas y más juntas, como la foto de un equipo, en vez de una ampliada. */
/** El atributo de la carta que manda en la expansión: da el color a su fondo. Si no lleva, se reparten los cuatro. */
const elemento = (s) => { const a = D.elenco.get(s.code)[0].attr[0]; return Object.hasOwn(ATTR, a ?? '') ? a : Object.keys(ATTR)[D.sets.indexOf(s) % Object.keys(ATTR).length]; };
const FORMAS = ['abanico', 'izquierda', 'derecha'];
const escena = (s, { lazy = true, cara = '', campo = false } = {}) => { const l = (campo ? D.enCampo : D.elenco).get(s.code); const t = talla(l[0].img[0]); const apaisadas = l.length > 1 && l.every(wide);
  return h`<div class="escena ${campo ? 'en-campo' : ''} ${apaisadas ? 'is-apaisadas' : ''}" data-el="${elemento(s)}" data-talla="${t}" data-forma="${campo ? 'abanico' : t === 'p' ? 'equipo' : FORMAS[D.sets.indexOf(s) % 3]}" data-lado="${FORMAS[D.sets.indexOf(s) % 3]}" aria-hidden="true">${l.map((x, i) => hueco(x, campo || cara === 'grande' ? (i ? 'asoma' : 'casa') : cara === 'chica' ? (i ? 'asomaP' : 'frenteP') : i ? 'asoma' : 'frente', { lazy, cola: lazy, baja: i > 0 }))}</div>`; };
const ANIO = (s) => (s.date ? `, ${mesL(s.date.slice(0, 7))}` : '');
const sello = h`<span class="sello">${icon.hecho}Completa</span>`;
/** Una expansión en grande: sus cartas, el nombre y por dónde vas. */
const expo = (s, n, max, { cara = '', lazy = true } = {}) => h`<li class="exp ${cara && cara !== 'chica' ? `exp-${cara}` : ''} ${n >= max ? 'is-full' : ''}" data-set="${s.code}" data-busca="${D.fold(`${s.name} ${s.antes ?? ''} ${s.code} ${s.jp} ${KIND[s.kind]}`)}"><a href="/set/${s.code}">${escena(s, { lazy, cara })}${bar(Math.min(n, max), max, `Cartas que tienes de ${s.name}`)}<div class="exp-txt"><h3>${cod(s)} ${s.name}</h3><p class="exp-n"><b data-have>${n}</b> de ${max}</p>${sello}<p class="exp-d">${KIND[s.kind]}${ANIO(s)}. ${s.incompleta ? 'Lista incompleta. ' : ''}${s.priced < s.main * 0.1 ? 'Sin precios todavía' : h`Entera, ${s.priced < s.main * 0.9 ? 'desde ' : ''}${aprox(s.total, reales().get(s.code) < s.priced)}`}</p></div></a></li>`;
/** Una expansión en una línea: una carta suya, el nombre, cuántas tienes y la barra debajo. La misma en toda la app. */
const filaSet = (s, n, max, extra = '') => h`<li data-set="${s.code}" data-completa="${completa(s)}" class="${n >= max ? 'is-full' : ''}"><a href="/set/${s.code}">${hueco(D.elenco.get(s.code)[0], 'fila')}<span class="setbar-txt"><b>${cod(s)} ${s.name}</b><span><span><span data-have>${n}</span> de ${max}</span>${extra ? h`<span>${extra}</span>` : ''}</span></span></a>${bar(Math.min(n, max), max, `Cartas que tienes de ${s.name}`)}</li>`;
const base = (c, s) => { const l = (D.cardsOf.get(s.code) ?? []).filter((x) => !x.var); return [l.filter((x) => c.mine.get(x.id)).length, l.length]; };
/** Coste de una copia de cada carta; «desde» si más de una de cada diez no tiene precio, ~ si alguna es estimada. */
const reales = alDia(() => new Map(D.sets.map((s) => [s.code, (D.cardsOf.get(s.code) ?? []).filter((c) => !c.var && c.price && !flojo(c.price.k)).length])));
const full = (s) => (s.priced < s.main * 0.1 ? 'Sin precios' : h`${s.priced < s.main * 0.9 ? 'Desde ' : ''}${aprox(s.total, reales().get(s.code) < s.priced)}`);
const mf = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const month = (d) => mf.format(new Date(d));
const PARTES = [['v', 'Ventas reales'], ['o', 'Anuncios abiertos'], ['l', 'Estimado por lote'], ['r', 'Orientativo']];
/** De qué está hecho un total. Cada parte lleva color y trama, y su importe escrito. */
function franja(r) {
  const kinds = PARTES.filter(([k]) => r.count[k]); let x = 0;
  return h`<svg class="split" width="100%" height="16" aria-hidden="true"><defs><pattern id="t-l" width="8" height="16" patternUnits="userSpaceOnUse"><path class="trama" d="M4 0v16"/></pattern><pattern id="t-r" width="8" height="8" patternUnits="userSpaceOnUse"><circle class="trama-p" cx="4" cy="4" r="1.5"/></pattern></defs>${kinds.map(([k]) => { const w = (r.by[k] / (r.total || 1)) * 100; const at = x; x += w; return h`<rect class="split-${k}" x="${at.toFixed(2)}%" width="${w.toFixed(2)}%" height="16"/>`; })}</svg>`;
}
const leyenda = (r) => { const kinds = PARTES.filter(([k]) => r.count[k]); return h`<ul class="legend">${kinds.map(([k, t]) => h`<li class="legend-${k}"><span>${t}</span> <b>${aprox(r.by[k], flojo(k))}</b></li>`)}</ul>`; };
const reparto = (r) => h`${franja(r)}${leyenda(r)}`;
/** Sin ninguna venta ni anuncio detrás, el total va en trazo fino, como cualquier estimación. */
const total = (r, extra = '') => h`<p class="value ${r.count.v + r.count.o ? '' : 'value-r'}"><span class="cifra ${eur(r.total).length + (r.count.l + r.count.r > 0) > 10 ? 'is-larga' : ''}" data-cifra>${aprox(r.total, r.count.l + r.count.r > 0)}</span>${extra}</p>`;
/** El menú de la portada: una franja por sección, cada una con la cara de un jugador. El encuadre de cada carta está en estadio.css (.arte-…).
 * La de /reto no puede estar en data/app/reto.json: algún día sería la respuesta. */
const retoSub = (reto) => (reto?.acabado ? (reto.racha > 0 ? `Hecha hoy, racha de ${reto.racha}` : 'Hecha hoy') : reto?.racha > 0 ? `Adivina el jugador, racha de ${reto.racha}` : 'Adivina el jugador');
const menu = (r, reto = null) => h`<nav class="menu" aria-label="Secciones de la app">${[['/escanear', 'Escanear', 'Con la cámara o una foto', 'escanear', 'FF-001'], ['/reto', 'Carta del día', retoSub(reto), 'reto', 'S2-14'], ['/coleccion', 'Mi colección', r.cards ? `${pl(r.cards, 'carta', 'cartas')}, ${pl(r.copies, 'copia', 'copias')}` : 'Márcalas y mira cuánto valen', 'album', 'FF-017'], ['/sets', 'Expansiones', `${D.sets.length}, de Europa y Japón`, 'sobres', 'GC-027'], ['/cartas', 'Todas las cartas', `${int.format(D.cards.length)}, con su precio`, 'cartas', 'S1-03'], ...(SIN_CUENTAS ? [] : [['/colecciones', 'Colecciones', 'Las de otros coleccionistas', 'persona', 'IG-08-026']])].map(([u, t, d, i, k]) => { const c = D.cardById.get(k); const esReto = u === '/reto'; return h`<a href="${u}" ${esReto ? raw('data-reto-menu') : ''}>${icon[i]}<span><b>${t}</b><small ${esReto ? h`data-reto-estado data-reto-dia="${R.diaMadrid()}"` : ''}>${d}</small></span><span class="menu-arte arte-${k}">${c ? scan(c, 220, { alt: '', sizes: '(max-width: 960px) 150px, 200px' }) : ''}</span></a>`; })}</nav>`;
/** Portada de quien ya tiene cartas: lo que valen y sus seis mejores para la vitrina. */
export const mini = (r, reto = null) => {
  if (!r.cards) return '';
  // La de más valor, tenga el escaneo que tenga. Un precio orientativo solo cuenta si no hay otra cosa
  const visto = (c) => c.price.k !== 'r'; const mejores = r.rows.filter((i) => i.v != null && !i.c.sinFoto).map((i) => i.c).sort((a, b) => visto(b) - visto(a) || b.value - a.value).slice(0, 6);
  const cerca = [...r.sets.keys()].map((code) => { const s = setByCode.get(code); return { s, n: r.rows.filter((i) => i.c.set === code && !i.c.var).length }; }).filter((x) => x.n && x.n < x.s.main).sort((a, b) => b.n / b.s.main - a.n / a.s.main).slice(0, 3);
  return h`<div class="vit-txt vit-suma"><h1>Tu colección</h1>${total(r)}</div><div class="vit-act">${menu(r, reto)}</div>${mejores.length ? h`<template data-mejor>${mejores.map((k) => opcion(k, 'De tu colección: '))}</template>` : ''}${cerca.length === 3 ? h`<template data-cerca>${cerca.map(({ s, n }, i) => expo(s, n, s.main, { cara: i ? '' : 'grande' }))}</template>` : ''}`.s;
};

/** Cartón de un set: un botón por número. */
function board(c, s) {
  const list = (D.cardsOf.get(s.code) ?? []).filter((x) => !x.var);
  const have = list.filter((x) => c.mine.get(x.id)).length;
  const first = [...list].sort((a, b) => (b.price?.k === 'v') - (a.price?.k === 'v') || (b.value ?? 0) - (a.value ?? 0))[0];
  const miss = list.filter((x) => !c.mine.get(x.id));
  return h`<div class="board" data-board="${s.name} (${s.code})" data-completa="${completa(s)}">
<div class="board-main">
<div class="board-head"><p class="board-count"><b data-have>${have}</b> de ${list.length}</p>${bar(have, list.length, `Cartas que tienes de ${s.name}`)}</div>
<div class="cells" role="group" aria-label="Cartas de ${s.name}">${list.map((x) => {
    const n = c.mine.get(x.id) ?? 0;
    return h`<button type="button" class="cell" data-card="${x.id}" data-qty="${n}" data-toggle aria-pressed="${n > 0 ? 'true' : 'false'}" data-name="${x.name}" data-rar="${rar(x)}" data-img="${foto(x.img[0], 320)}" data-ss="${juego(x.img[0], 320)}" data-ancha="${wide(x) ? (licencia(x) ? '2' : '1') : ''}" data-v="${x.value ?? ''}" data-c="${x.price ? clase(x.price) : ''}" data-k="${x.price ? nombreP(x.price) : ''}" aria-label="${Number(x.num)}, ${x.name}"><span>${Number(x.num)}</span></button>`;
  })}</div>
<p class="board-cost" data-cost aria-live="polite">${cost(miss)}</p><button type="button" class="btn btn-quiet" data-copy hidden>Copiar faltas y repes</button></div>
<div class="peek" data-peek><a href="/carta/${first.id}" class="scan ${wide(first) ? 'is-wide' : ''} ${licencia(first) ? 'is-el' : ''}" data-cod="${label(first)}" tabindex="-1" aria-hidden="true">${en(first, 'peek', { alt: '', lazy: true })}</a>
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
/** La explicación corta de los precios. Se abre desde el enlace que acompaña a cada precio; el detalle sigue en /metodo. */
const panelPrecios = h`<dialog class="panel" data-panel aria-labelledby="panel-t"><h2 id="panel-t">De dónde sale el precio</h2><dl><div><dt>${chapa('v')}</dt><dd>Lo que se ha pagado por esa carta. Es el más fiable.</dd></div><div><dt>${chapa('o')}</dt><dd>El anuncio abierto más barato, si no hay ventas.</dd></div><div><dt>${chapa('l')}</dt><dd>Su parte de un lote. Es un cálculo.</dd></div><div><dt>${chapa('r')}</dt><dd>Lo que valen cartas parecidas, cuando esta no se ha visto o solo la vende uno, y cara.</dd></div></dl><p class="why">Sin envío ni aduanas. No se tiene en cuenta el estado de la carta.</p><p class="vit-btns"><button type="button" class="btn" data-cierra>Entendido</button><a class="btn btn-quiet" href="/metodo">Ver el detalle</a></p></dialog>`;
/** La barra del móvil. No sale en la portada, que ya tiene el menú grande; a la portada se vuelve con el logo. */
const TABS = [['/cartas', 'Cartas', 'cartas'], ['/escanear', 'Escanear', 'escanear'], ['/sets', 'Expansiones', 'sobres'], ['/coleccion', 'Colección', 'album']];
/** Cuántas cartas tiene cada expansión, para saber en el navegador cuáles están completas (public/js/estadio.js). */
const porExpansion = alDia(() => JSON.stringify(Object.fromEntries(D.sets.filter((s) => !s.incompleta).map((s) => [s.code, s.main]))));
/** En qué estadio se juega y cuánto falta para el siguiente. Lo rellena public/js/estadio.js. */
const barraEstadio = h`<div class="campo-barra" data-estadio-barra hidden><img src="/img/campo-0-s.webp" width="320" height="180" alt=""><div><p>Juegas en <b data-nombre></b></p><progress value="0" max="1" aria-label="Hasta el siguiente estadio"></progress><p class="why" data-falta></p></div><button type="button" class="btn btn-quiet" data-estadio-abre>Ver estadios</button></div>`;
/** La versión publicada no tiene buzón, y cuentas solo si hay una base de datos en la nube: nada que lleve a lo que falte. */
export const SIN_BUZON = process.env.SIN_CUENTAS === '1';
export const SIN_CUENTAS = SIN_BUZON && !process.env.TURSO_DATABASE_URL;
/** Armazón común. `css` y `js` son archivos propios de una página, por ejemplo ['/css/escaner.css']. */
/** `cab` es lo que va sobre el estadio, normalmente el título; `main`, lo de la hoja blanca. Con `suelta`, la página pone la hoja donde le toca. */
export function page(c, code, { title, desc, main, cab = '', suelta = false, cls = '', here = '', find = true, css = [], js = [] }) {
  const nav = [['/sets', 'Expansiones'], ['/cartas', 'Cartas'], ['/coleccion', 'Mi colección']];
  const mine = c.user && c.items ? Object.fromEntries(c.items.map((i) => [i.card, i.qty])) : null; const now = (u) => (here === u ? raw('aria-current="page"') : '');
  return send(c, code, h`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title ? `${title} | InazumaTracker` : 'InazumaTracker, tu colección de Inazuma Eleven TCG y lo que vale'}</title>
<meta name="description" content="${desc ?? 'Registra tu colección de cartas de Inazuma Eleven TCG, mira las que te faltan y por cuánto se venden.'}">
<meta name="theme-color" content="#0d1b5e"><link rel="icon" href="${asset('/icon.svg')}" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-maskable-192.png">
<link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/exo.woff2" as="font" type="font/woff2" crossorigin><link rel="${hayPropios() ? 'dns-prefetch' : 'preconnect'}" href="https://static.wikia.nocookie.net">
${['/css/app.css', ...css].map((u) => h`<link rel="stylesheet" href="${asset(u)}">`)}
<script src="${asset('/js/vt.js')}"></script>
${['/js/app.js', ...(SIN_CUENTAS ? ['/js/perfil.js'] : []), ...js].map((u) => h`<script src="${u}" type="module"></script>`)}</head>
<body class="${cls}" data-exp="${porExpansion()}" ${c.user ? raw(`data-user="${esc(c.user.name)}"${mine ? ` data-mine="${esc(JSON.stringify(mine))}"` : ''}`) : ''}>
<div class="campo" aria-hidden="true"></div><a class="skip" href="#main">Saltar al contenido</a>
<header class="top"><div class="wrap top-in"><a class="mark" href="/" aria-label="InazumaTracker, inicio">${icon.marca}<span><b>Inazuma</b>Tracker</span></a>
<nav class="top-nav" aria-label="Principal">${nav.map(([u, t]) => h`<a href="${u}" ${now(u)}>${t}</a>`)}</nav>
${find ? h`<form class="find" id="top-find" action="/cartas" role="search"><label class="vh" for="top-q">Buscar carta</label><input id="top-q" name="q" type="search" placeholder="Endou, 円堂, IG-15 043" autocomplete="off"><button aria-label="Buscar">${icon.search}</button></form>
<button type="button" class="ico lupa" data-lupa aria-expanded="false" aria-controls="top-find" aria-label="Buscar carta">${icon.search}</button>` : ''}
<a class="btn btn-rayo top-esc" href="/escanear" ${now('/escanear')}>${icon.escanear}Escanear</a>
${SIN_CUENTAS ? h`<a class="who ${find ? '' : 'who-solo'}" href="/perfil" data-perfil-boton ${now('/perfil')}>${icon.persona}<span>Tu perfil</span></a>` : h`<a class="who ${find ? '' : 'who-solo'}" href="${c.user ? '/cuenta' : '/entrar'}" ${now('/cuenta')}>${c.user?.foto ? h`<img src="/cuenta/foto?v=${c.user.foto}" width="44" height="42" alt="">` : icon.persona}<span>${c.user ? c.user.name : 'Entrar'}</span></a>`}</div></header>
<main id="main" tabindex="-1">${suelta ? main : h`${cab ? h`<div class="cab"><div class="wrap">${cab}</div></div>` : ''}<div class="hoja">${main}</div>`}</main>
<footer class="foot"><div class="wrap"><ul class="foot-l">${[['https://x.com/JoaGfx', 'Creado por Joa', 'Twitter: JoaGfx', 'twitter'], ['https://inazumaelevencartas.com', 'Escaneos', 'inazumaelevencartas.com', 'cartas'], ['https://inazuma-eleven.fandom.com/wiki/Inazuma_Eleven_TCG', 'Datos', 'Inazuma Eleven Wiki, CC BY-SA', 'album'], ['/metodo', 'Precios', `Última lectura de precios: ${day(stats.read ?? stats.updated)}`, 'precio']].map(([u, t, d, i]) => h`<li><a href="${u}" ${u[0] === '/' ? raw('data-precios') : raw('target="_blank" rel="noopener"')}>${icon[i]}<span><b>${t}</b><small>${d}</small></span></a></li>`)}</ul>
<p>Proyecto por y para esquizos del TCG de Inazuma, sin relación con Level-5 ni Takara Tomy.</p></div></footer>
${here === '/' ? '' : h`<nav class="tabs" aria-label="Secciones">${TABS.map(([u, t, i]) => h`<a href="${u}" ${u === '/escanear' ? raw('class="tab-esc"') : ''} ${now(u)}>${icon[i]}<span>${t}</span></a>`)}</nav>`}
${panelPrecios}<p class="live vh" role="status"></p><div class="toast" role="status" aria-live="polite" hidden></div>
<script src="/js/pwa.js" type="module" fetchpriority="low"></script></body></html>`.s);
}

/* ---------- páginas ---------- */
/** Tira que se arrastra con el ratón o con el dedo. */
const mandosTira = (id) => h`<div class="tira-mandos" data-con-raton hidden><button type="button" class="ico" data-corre="-1" aria-controls="${id}" aria-label="Anteriores">${icon.atras}</button><button type="button" class="ico" data-corre="1" aria-controls="${id}" aria-label="Siguientes">${icon.sigue}</button></div>`;
/** Últimas ventas: la fecha arriba, y si la carta vale ahora otra cosa, se dice. */
const ultimas = (l) => h`<ul class="ventas" id="ventas" data-arrastra>${l.map(({ c: k, o }, i) => h`<li class="venta"><a href="/carta/${k.id}" draggable="false"><time class="venta-f" datetime="${o.d}">${day(o.d)}</time>${hueco(k, 'venta', { cola: i > 1 })}<b class="venta-p">${eur(o.eur)}</b><span class="venta-n">${k.name}</span><span class="venta-d">${label(k)}, ${o.src.replace(' Japón', '')}</span>${k.value && !D.representa(k, o) ? h`<span class="venta-d">Ahora vale ${eur(k.value)}</span>` : ''}</a></li>`)}</ul>`;
/** Las más caras: cuelgan de la misma línea y van de mayor a menor. */
const cima = (l) => h`<ol class="cima" id="cima" data-arrastra>${l.map((k, i) => h`<li><a href="/carta/${k.id}" draggable="false">${hueco(k, 'cima', { cola: i > 1 })}<b class="cima-p">${eur(k.value)}</b><span class="venta-n"><span class="cima-n">${i + 1}</span>${k.name}</span><span class="venta-d">${label(k)}, ${pl(k.price.n, 'venta', 'ventas')}</span></a></li>`)}</ol>`;

/** Cartas de la vitrina: abre con europeas especiales con buen escaneo y precio, seguidas de las japonesas más buscadas. */
const vitrina = alDia(() => {
  const vistas = new Set();
  const jug = (k) => D.esJugador(k) && !k.var && !k.name.includes('/') && k.img[0][3] > k.img[0][2];
  const eu = D.cards.filter((k) => setByCode.get(k.set).eu && jug(k) && D.especial(k) >= 2 && D.fiable(k) > 0)
    .sort((a, b) => (talla(b.img[0]) === 'g') - (talla(a.img[0]) === 'g') || D.fiable(b) - D.fiable(a))
    .filter((k) => !vistas.has(k.who) && vistas.add(k.who)).slice(0, 3);
  const jp = D.cards.filter((k) => !setByCode.get(k.set).eu && jug(k) && D.especial(k) === 3 && D.contrastada(k))
    .sort((a, b) => D.fiable(b) - D.fiable(a))
    .filter((k) => !vistas.has(k.who) && vistas.add(k.who));
  let peq = 0; return [...eu, ...jp.filter((k) => talla(k.img[0]) === 'g' || peq++ < 2)].slice(0, 6);
});
/** Botón de la tira: lleva todo lo que hace falta para cambiar la carta grande sin volver a pedir la página. */
const opcion = (k, antes = '', on = false) => { const im = k.img[0];
  return h`<button type="button" class="vit-op" data-vit="${JSON.stringify({ id: k.id, n: k.name, c: label(k), r: rar(k), s: foto(im, 720), ss: juego(im), z: mide3d(k), w: im[2], h: im[3], b: brillo(k), t: talla(im), e: setByCode.get(k.set).serie, p: eur(k.value), k: clase(k.price), kt: nombreP(k.price), d: detras(k)[0], dg: detras(k)[1] ? 1 : 0 })}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${antes}${k.name}, ${label(k)}">${hueco(k, 'tira', { lazy: false, baja: true })}</button>`; };
export function home(c) {
  const sum = D.summary(c.items); const [k] = vitrina();
  return page(c, 200, { cls: 'is-home', here: '/', suelta: true, main: h`
<section class="vitrina" data-vitrina data-c3d-zona><div class="wrap vit-in">
<div class="vit-mini" data-mini>${sum.cards ? raw(mini(sum, c.reto)) : h`<div class="vit-txt"><h1>¿Cuánto vale tu colección de Inazuma?</h1></div>
<div class="vit-act">${menu(sum, c.reto)}</div>`}</div>
<div class="vit-escena">${c3d(k, { reposo: true })}${mandos(true)}</div>
<div class="vit-pie" data-vit-pie aria-live="polite"><p class="vit-nom"><a href="/carta/${k.id}">${k.name}</a><span>${[label(k), rar(k)].filter(Boolean).join(", ")}</span></p>${price(k)}</div>
<div class="vit-tira" role="group" aria-label="Otras cartas para la vitrina">${vitrina().map((x, i) => opcion(x, '', !i))}</div></div></section>
<div class="hoja"><div class="wrap">${barraEstadio}</div><section class="block"><div class="wrap head"><h2>Las más caras vendidas</h2><a href="/cartas?precio=venta&amp;orden=caras">Ver todas</a></div>${cima(D.topSold.slice(0, 7))}</section>
<section class="block"><div class="wrap head"><h2>Últimas ventas</h2><p class="why">Lo que se pagó, de la más nueva a la más antigua. Solo las que tienen fecha.</p>${mandosTira('ventas')}</div>${ultimas(D.lastSold.slice(0, 14))}</section>
<section class="wrap block"><div class="head"><h2 data-casa-t>${pl(D.sets.length, 'expansión', 'expansiones')}, ${int.format(D.cards.length)} cartas</h2><a href="/sets">Ver todas</a></div>
<ul class="exps exps-casa" data-casa>${['FF', 'S1', 'IG-08'].map((x, i) => { const s = setByCode.get(x); return expo(s, ...base(c, s), { cara: i ? '' : 'grande' }); })}</ul></section></div>` });
}

/** Lo que hay ahora en eBay de una carta. Va aparte: no cuenta para el valor (ver lib/ebay.js). */
export const enEbay = (c, l) => send(c, 200, !l.length ? '' : h`<h2>Ahora en eBay</h2><div class="scroll"><table class="obs"><thead><tr><th scope="col">Precio</th><th scope="col">Situación</th><th scope="col">Anuncio</th></tr></thead><tbody>${l.slice(0, 5).map((o) => h`<tr><td><b>${eur(o.eur)}</b><span>${o.envio == null ? 'más el envío' : o.envio ? `+ ${eur(o.envio)} de envío` : 'envío gratis'}</span></td><td>${o.subasta ? 'Subasta' : 'En venta'}</td><td><a href="${o.url}" rel="nofollow noopener" target="_blank">${o.titulo}</a></td></tr>`)}</tbody></table></div><p class="why">${l.length > 5 ? `Los 5 más baratos de ${l.length}. ` : ''}Anuncios de este momento. No cuentan para el valor de la carta.</p>`.s);
export function results(c, r, p) { return send(c, 200, resultsHtml(c, r, p).s); }
const tuyasTxt = (n) => (n ? `tienes ${n}` : 'no tienes ninguna');
function resultsHtml(c, r, p) {
  const n = r.found.length; const pages = Math.max(1, Math.ceil(n / PAGE)); p = Math.min(p, pages);
  const url = (k) => { const q = new URLSearchParams(c.q); q.delete('parcial'); q.delete('p'); if (k > 1) q.set('p', k); return `/cartas?${q}`; };
  const g = (k) => c.q.get(k); const sin = (k) => { const q = new URLSearchParams(c.q); for (const x of ['parcial', 'p', k]) q.delete(x); return `/cartas${q.size ? `?${q}` : ''}`; };
  const puestos = [['tengo', { sile: 'Las que tengo', nole: 'Las que me faltan', repe: 'Repes' }], ['serie', SERIES], ['set', { [g('set')]: setByCode.has(g('set')) && `${g('set')}: ${setByCode.get(g('set')).name}` }], ['rareza', RARITY], ['precio', { venta: 'Con alguna venta', real: 'Con ventas o anuncios' }], ['tipo', { [g('tipo')]: D.TYPES.includes(g('tipo')) && g('tipo') }], ['atributo', ATTR]].map(([k, v]) => [k, g(k) && v[g(k)]]).filter(([, t]) => t);
  const fichas = puestos.length ? h`<p class="puestos"><span class="vh">Filtros puestos:</span>${puestos.map(([k, t]) => h`<a href="${sin(k)}" data-quita="${k}" aria-label="Quitar el filtro ${t}">${t}${icon.equis}</a>`)}</p>` : '';
  if (!n) return h`<div class="empty"><h2 tabindex="-1">Ninguna carta coincide</h2><p>${c.q.get('q') ? 'Prueba con el nombre español, el japonés o el código impreso en la carta, por ejemplo IG-15 043.' : 'Quita algún filtro para ver más cartas.'}</p>${fichas}<p><a class="btn btn-quiet" href="/cartas">Quitar todos los filtros</a></p></div>`;
  const near = [...new Set([1, p - 1, p, p + 1, pages])].filter((x) => x >= 1 && x <= pages);
  const hoja = r.found.slice((p - 1) * PAGE, p * PAGE); const rejilla = (l, g = 0) => h`<ul class="tiles">${l.map((x, i) => tile(x, c.mine.get(x.id) ?? 0, !g && i < 4))}</ul>`;
  const bloques = (l, g0 = 0) => (r.sort === 'set' ? [...Map.groupBy(l, (x) => x.set)].map(([code, sub], g) => { const s = setByCode.get(code); return h`<section class="grupo" data-grupo="${code}"><ul class="setbars setbars-1">${filaSet(s, ...base(c, s))}</ul>${rejilla(sub, g0 + g)}</section>`; }) : rejilla(l, g0));
  const hayEu = r.found.some((x) => setByCode.get(x.set).eu), hayJp = r.found.some((x) => !setByCode.get(x.set).eu);
  const tramosEd = hayEu && hayJp && !r.porPrecio ? hoja.reduce((acc, x) => { const k = setByCode.get(x.set).eu ? 'eu' : 'jp'; if (acc.at(-1)?.[0] === k) acc.at(-1)[1].push(x); else acc.push([k, [x]]); return acc; }, []) : [];
  const aviso = r.cerca ? h`<p class="cerca">No hay nada con «${g('q').trim()}». Resultados para <b>${r.cerca}</b>.</p>` : '';
  const gente = p === 1 ? D.quien(r.cerca || (g('q') ?? ''), r.salen).map((x) => h`<p class="gente"><b>${x.name}</b><span>${pl(x.cards.length, 'carta suya', 'cartas suyas')} en el catálogo, <span data-tuyas="${JSON.stringify(x.cards.map((k) => k.id))}">${tuyasTxt(x.cards.filter((k) => c.mine.get(k.id)).length)}</span></span></p>`) : '';
  return h`${aviso}${gente}<div class="cuenta"><h2 class="count" tabindex="-1" data-n="${n}">${pl(n, 'carta', 'cartas')}</h2>${fichas}</div>${p > 1 ? h`<p class="previas"><a class="btn btn-quiet" href="${url(p - 1)}">Ver las anteriores</a></p>` : ''}${tramosEd.length ? tramosEd.map(([k, l], idx) => h`<section class="edicion" data-edicion="${k}"><h3 class="edicion-t">${k === 'eu' ? 'Edición europea' : 'Ediciones japonesas'}</h3>${bloques(l, idx)}</section>`) : bloques(hoja)}
${pages > 1 ? h`<nav class="pager" aria-label="Páginas" data-pag="${p}" data-por="${PAGE}">${p > 1 ? h`<a rel="prev" href="${url(p - 1)}">Anterior</a>` : ''}${near.map((x, i) => h`${i && x - near[i - 1] > 1 ? h`<span aria-hidden="true">…</span>` : ''}<a href="${url(x)}" ${x === p ? raw('aria-current="page"') : ''} aria-label="Página ${x}">${x}</a>`)}${p < pages ? h`<a rel="next" href="${url(p + 1)}">Siguiente</a>` : ''}</nav>` : ''}`;
}
export function catalog(c, r, p) {
  const g = (k) => c.q.get(k) ?? '';
  const active = ['serie', 'set', 'rareza', 'tipo', 'atributo', 'tengo', 'precio'].some((k) => g(k)); const sel = (id, name, list) => pastilla(id, name, opts(list, g(id)));
  const seriesActivas = SERIES_ORDEN.filter((x) => D.sets.some((s) => serieDe(s) === x.id)), elegida = seriesActivas.filter((x) => x.id === g('serie'));
  const grupos = (l) => l.map((x) => h`<optgroup label="${x.name}">${opts(D.sets.filter((s) => serieDe(s) === x.id).map((s) => [s.code, `${s.code}: ${s.name}`]), g('set'))}</optgroup>`);
  return page(c, 200, { title: 'Cartas', here: '/cartas', find: false, cab: h`<h1>Cartas</h1>`, main: h`<div class="wrap">
<form class="filters" action="/cartas" data-filters><div class="filters-top"><div class="find find-big find-page"><label class="vh" for="f-q">Buscar por nombre, código o equipo</label><input id="f-q" name="q" type="search" value="${g('q')}" placeholder="Nombre, código o equipo" autocomplete="off"><button aria-label="Buscar">${icon.search}</button></div>
</div>
<fieldset class="seg orden-seg"><legend class="vh">Ordenar</legend>${Object.entries(SORTS).map(([k, t]) => h`<label><input type="radio" name="orden" value="${k}" ${r.sort === k ? raw('checked') : ''}><span>${k === 'set' ? h`Expansión<i> y número</i>` : t}</span></label>`)}</fieldset>
<div class="pastillas-caja"><div class="pastillas" id="filtros" role="group" aria-label="Filtros">${sel('tengo', 'Mi colección', [['sile', 'Las que tengo'], ['nole', 'Las que me faltan'], ['repe', 'Repes']])}${sel('serie', 'Serie', seriesActivas.map((x) => [x.id, x.name]))}
${pastilla('set', 'Expansión', grupos(elegida.length ? elegida : seriesActivas))}${elegida.length ? h`<template data-todos-sets>${grupos(seriesActivas)}</template>` : ''}
${sel('rareza', 'Rareza', Object.entries(RARITY).map(([k, n]) => [k, `${n} (${k})`]))}${sel('precio', 'Precio', [['venta', 'Con alguna venta'], ['real', 'Con ventas o anuncios']])}${sel('tipo', 'Tipo', D.TYPES.map((t) => [t, t]))}${sel('atributo', 'Atributo', Object.entries(ATTR))}
<a class="limpia" href="/cartas" data-limpia ${active ? '' : raw('hidden')}>Quitar filtros</a><noscript><button class="btn">Filtrar</button></noscript></div><button type="button" class="ico" data-mas-filtros data-corre="1" aria-controls="filtros" aria-label="Ver más filtros" hidden>${icon.sigue}</button></div></form>
<div data-results aria-busy="false">${resultsHtml(c, r, p)}</div></div>` });
}

export function setsPage(c) {
  const familias = SERIES_ORDEN.map((x) => ({ ...x, list: D.sets.filter((s) => serieDe(s) === x.id) })).filter((x) => x.list.length);
  return page(c, 200, { title: 'Expansiones', here: '/sets', find: false, cab: h`<h1>Expansiones</h1>`, main: h`<div class="wrap exp-pag" data-expansiones><div class="exp-cab"><form class="find find-big" role="search" data-exp-busca><label class="vh" for="e-q">Buscar una expansión</label><input id="e-q" type="search" placeholder="Nombre o código" autocomplete="off"><button aria-label="Buscar">${icon.search}</button></form></div>
<nav class="familias" aria-label="Series">${familias.map(({ id, corta, list }, i) => h`<a href="#${id}" data-familia="${id}" ${!i ? raw('aria-current="true"') : ''}>${corta} <span>${list.length}</span></a>`)}<button type="button" data-empezadas aria-pressed="false" hidden>Empezadas <span></span></button></nav>
<p class="lead" data-exp-nada hidden>Ninguna expansión coincide.</p>
${familias.map(({ id, name, list }, f) => { const sobres = list.filter((s) => s.kind === 'sobre' || s.eu), otras = list.filter((s) => !sobres.includes(s)); const prin = sobres.length ? sobres : otras, resto = sobres.length ? otras : [];
    return h`<section class="familia" id="${id}" data-fam="${id}"><h2>${name}</h2><ul class="exps exps-2">${prin.map((s, i) => expo(s, ...base(c, s), { cara: prin.length > 2 && (!i || (i === prin.length - 1 && i % 2)) ? 'primera' : '', lazy: f + i > 0 }))}</ul>${resto.length ? h`<h3 class="familia-t">Mazos, packs y promos</h3><ul class="exps exps-3">${resto.map((s) => expo(s, ...base(c, s), { cara: 'chica' }))}</ul>` : ''}</section>`; })}</div>` });
}

export function set(c, s) {
  const list = D.cardsOf.get(s.code) ?? []; const i = D.sets.indexOf(s); const near = [D.sets[i - 1], D.sets[i + 1]].filter(Boolean); const extra = list.length - s.main;
  const [have] = base(c, s);
  return page(c, 200, { title: `${s.name} (${s.code})`, here: '/sets', suelta: true, main: h`<section class="set-hero"><div class="wrap set-in"><div class="set-txt"><h1>${cod(s)} ${s.name}</h1><div class="placa">
<p>${{ sobre: 'Expansión de sobres', mazo: 'Mazo', pack: 'Pack', promo: 'Colección de promos' }[s.kind]} de ${s.eu ? 'la edición europea' : SERIES[serieDe(s)]}. ${s.idioma === 'fr' ? 'Solo salió en francés. ' : ''}${s.date ? `Salió el ${new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(s.date))}.` : s.salida ? `Salió en ${s.salida}.` : 'Fecha de salida sin confirmar.'}${s.incompleta ? ' Lista incompleta.' : ''}</p>${s.jp ? h`<p class="set-jp" lang="ja">${s.jp}</p>` : ''}
<dl class="set-figs"><div><dt>Cartas</dt><dd>${s.main}${extra ? h` <small>y ${pl(extra, 'variante', 'variantes')}</small>` : ''}</dd></div><div><dt>Completarla</dt><dd>${full(s)}</dd></div></dl>
${s.priced ? h`<p class="set-real">${reales().get(s.code) ? `${reales().get(s.code)} de ${s.main} cartas tienen un precio visto en ventas o anuncios.` : 'Ninguna carta suelta vista a la venta: el importe entero es estimado.'}</p>` : ''}</div></div>${escena(s, { lazy: false, campo: true })}</div></section>
<div class="hoja"><section class="wrap block"><div class="head set-head"><h2>Todas las cartas</h2><a class="set-salto" href="#marcar">Marcar por número</a></div>
<div class="set-prog ${have >= s.main ? 'is-full' : ''}" data-set="${s.code}"><p class="board-count"><b data-have>${have}</b> de ${s.main}</p>${bar(Math.min(have, s.main), s.main, `Cartas que tienes de ${s.name}`)}${sello}<button type="button" class="btn btn-quiet" data-todas="${s.code}" ${have >= s.main ? raw('hidden') : ''}>Marcar todas</button></div>
<ul class="tiles set-tiles">${list.map((x) => tile(x, c.mine.get(x.id) ?? 0))}</ul></section>
<section class="wrap block" id="marcar"><h2>Toca los números que tengas</h2>${board(c, s)}</section>
<nav class="wrap block" aria-label="Otras expansiones"><h2>Sigue con</h2><ul class="exps exps-2">${near.map((x) => expo(x, ...base(c, x)))}</ul></nav></div>` });
}

const BINS = [[0, 1.8], [1.8, 3], [3, 5], [5, 10], [10, 20], [20, 50], [50, Infinity]];
const binName = ([a, b]) => (a === 0 ? `Hasta ${eur(b)}` : b === Infinity ? `Más de ${a} €` : `${eur(a)} a ${eur(b)}`);
const pools = alDia(() => Map.groupBy(D.cards.filter((x) => x.price && x.price.k !== 'r' && x.rar), (x) => `${serieDe(setByCode.get(x.set))} ${x.rar}`));
function peers(card) {
  const s = setByCode.get(card.set); const list = card.rar ? pools().get(`${serieDe(s)} ${card.rar}`) ?? [] : [];
  if (list.length < 8) return '';
  const counts = BINS.map(([a, b]) => list.filter((x) => x.value >= a && x.value < b).length); const max = Math.max(...counts);
  const mineBin = card.price && card.price.k !== 'r' ? BINS.findIndex(([a, b]) => card.value >= a && card.value < b) : -1;
  return h`<section class="block"><h2>Precios de su rareza</h2><p class="lead">${pl(list.length, 'carta', 'cartas')} de rareza ${rar(card)} de ${SERIES[serieDe(s)]} con precio real.${mineBin >= 0 ? ' El tramo de esta carta va marcado.' : ''}</p>
<table class="hist"><thead class="vh"><tr><th>Precio</th><th>Cartas</th></tr></thead><tbody>${BINS.map((b, i) => (i <= Math.max(3, counts.findLastIndex(Boolean)) ? h`<tr ${i === mineBin ? raw('class="is-here"') : ''}><th scope="row">${binName(b)}${i === mineBin ? h`<span class="vh"> (esta carta)</span>` : ''}</th><td><svg width="100%" height="20" aria-hidden="true"><rect width="${(counts[i] / max) * 100}%" height="20" rx="3"/></svg><span>${counts[i]}</span></td></tr>` : ''))}</tbody></table></section>`;
}

/* ---------- evolución mensual ---------- */
const pasos = [0.1, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000];
/** El mes no trajo ninguna lectura nueva de la carta: el punto repite lo último que se leyó. */
const repite = (q) => !!q.l && q.l.slice(0, 7) < q.m;
const signo = (n) => (n > 0 ? '+' : n < 0 ? '−' : ''); const cambio = (v) => `${signo(v.eur)}${eur(Math.abs(v.eur))}${Math.abs(v.pct) < 0.05 ? '' : ` (${signo(v.eur)}${Math.abs(v.pct).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %)`}`;
/** Los precios de hace años (`viejos`) van en su propio tramo, a la izquierda y fuera de la escala de meses.
 * Dibujo común: un punto por mes medido, línea solo entre meses seguidos y del mismo tipo de precio, y las ventas con fecha aparte. */
function plano(med, ventas, { alto = 220, nombre, ejes = 3, viejos = [] }) {
  const M = D.rango([med[0].m, ...ventas.map((o) => o.d.slice(0, 7))].sort()[0], [med.at(-1).m, ...ventas.map((o) => o.d.slice(0, 7))].sort().at(-1)); const N = M.length;
  const vs = [...med.map((x) => x.v), ...ventas.map((o) => o.eur), ...viejos.map((o) => o.eur)]; const top = Math.max(...vs), lo = Math.min(...vs);
  // Con varios puntos parecidos el eje no baja hasta cero, para que se vea el movimiento; el importe y el porcentaje van escritos encima
  const cerca = top - lo > 0.005 && lo > top * 0.6; const aire = Math.max(top - lo, top * 0.12) * 0.5; const abajo = cerca ? lo - aire : 0; const paso = pasos.find((q) => (top + (cerca ? aire : 0) - abajo) / q <= ejes) ?? 100000; const min = Math.max(0, Math.floor(abajo / paso)) * paso; const max = Math.max(min + paso, Math.ceil((top * 1.005) / paso) * paso);
  const T = 10, B = 40; const y = (v) => (T + (1 - (v - min) / (max - min)) * (alto - T - B)).toFixed(1); const izq = viejos.length ? Math.min(40, viejos.length * 14) : 0; const x = (i) => `${(izq + (i / N) * (100 - izq)).toFixed(2)}%`; const en = new Map(med.map((q) => [q.m, q])); const cx = (i) => x(i + 0.5);
  const cada = N <= 6 ? 1 : N <= 12 ? 2 : 3; const marcas = Array.from({ length: Math.round((max - min) / paso) + 1 }, (_, i) => min + i * paso);
  const tramos = M.flatMap((m, i) => { const a = en.get(m), b = en.get(M[i + 1]); return a && b ? [a.k === b.k || !a.k || !b.k ? h`<line class="line" x1="${cx(i)}" y1="${y(a.v)}" x2="${cx(i + 1)}" y2="${y(b.v)}"/>` : h`<line class="corte" x1="${x(i + 1)}" x2="${x(i + 1)}" y1="${T}" y2="${alto - B}"/>`] : []; });
  return h`<div class="chart-in"><svg class="chart-y" width="${max >= 1000 ? 70 : 52}" height="${alto}" aria-hidden="true">${marcas.map((v) => h`<text x="${max >= 1000 ? 62 : 44}" y="${Number(y(v)) + 4}" text-anchor="end">${eur(v).replace(/,00(?=\D)/, '')}</text>`)}</svg><svg class="chart-p" width="100%" height="${alto}" role="group" aria-label="${nombre}">
${marcas.map((v) => h`<line class="grid" x1="0" x2="100%" y1="${y(v)}" y2="${y(v)}"/>`)}${M.map((m, i) => (i % cada === 0 ? h`<text x="${cx(i)}" y="${alto - 20}" text-anchor="middle">${mesL(m, { month: 'short' })}</text>${i === 0 || m.endsWith('-01') || (cada > 1 && M[i - cada]?.slice(0, 4) !== m.slice(0, 4)) ? h`<text class="ano" x="${cx(i)}" y="${alto - 4}" text-anchor="middle">${m.slice(0, 4)}</text>` : ''}` : ''))}
${viejos.map((o, i) => { const X = `${(((i + 0.5) / viejos.length) * (izq - 5)).toFixed(2)}%`; return h`<text x="${X}" y="${alto - 20}" text-anchor="middle">${mesL(o.d.slice(0, 7), { month: 'short' })}</text><text class="ano" x="${X}" y="${alto - 4}" text-anchor="middle">${o.d.slice(0, 4)}</text><g class="pt pt-antiguo" tabindex="0" role="img" aria-label="Precio antiguo de tienda: ${eur(o.eur)} el ${day(o.d)}" data-tip="${eur(o.eur)}, tarifa de tienda del ${day(o.d)}"><circle class="hit" cx="${X}" cy="${y(o.eur)}" r="22"/><svg x="${X}" y="${y(o.eur)}" overflow="visible"><path d="M-5-5H5V5H-5z"/></svg></g>`; })}${izq ? h`<rect class="salto" x="${(izq - 4).toFixed(2)}%" y="0" width="3%" height="${alto - B + 2}"/>` : ''}
${tramos}${ventas.map((o) => { const i = M.indexOf(o.d.slice(0, 7)) + (Number(o.d.slice(8, 10)) - 0.5) / 31; return h`<g class="pt pt-suelta" tabindex="0" role="img" aria-label="Venta suelta de ${eur(o.eur)} el ${day(o.d)}" data-tip="${eur(o.eur)}, venta del ${day(o.d)}"><circle class="hit" cx="${x(i)}" cy="${y(o.eur)}" r="22"/><svg x="${x(i)}" y="${y(o.eur)}" overflow="visible"><path d="M0-6 6 0 0 6-6 0z"/></svg></g>`; })}
${med.map((q) => h`<g class="pt pt-${q.k ?? 'v'}${repite(q) ? ' pt-repite' : ''}" tabindex="0" role="img" aria-label="${mesL(q.m)}: ${eur(q.v)}${q.k ? `, ${PRICE_KIND[q.k]}` : ''}${repite(q) ? `, con lecturas del ${day(q.l)}` : ''}" data-tip="${eur(q.v)}${q.k ? `, ${PRICE_KIND[q.k]}` : ''}, ${mesL(q.m, repite(q) ? { month: 'short', year: 'numeric' } : undefined)}${repite(q) ? `, leído el ${day(q.l)}` : ''}"><circle class="hit" cx="${cx(M.indexOf(q.m))}" cy="${y(q.v)}" r="22"/><circle cx="${cx(M.indexOf(q.m))}" cy="${y(q.v)}" r="${N > 12 ? 3.5 : 5}"/></g>`)}</svg></div>`;
}
const va = (v) => (v.eur ? h`<span class="va ${v.eur > 0 ? 'va-sube' : 'va-baja'}"><span class="vh">${v.eur > 0 ? 'Sube ' : 'Baja '}</span>${cambio(v)}</span>` : 'Sin cambios');
const frase = (v) => ({ primero: () => `Seguimos este precio desde ${mesL(v.desde)}. Cada mes se añade un punto.`, hueco: () => `No hay medición de ${mesL(v.mes)}, así que no se puede comparar con el mes anterior.`,
  igual: () => `Sin lecturas nuevas desde el ${day(v.lectura)}: ${v.repite ? 'el último punto repite el precio.' : 'la diferencia sale de recalcular, no de un anuncio ni una venta nueva.'}`,
  tipo: () => `En ${mesL(v.mes, { month: 'long' })} era un precio «${PRICE_KIND[v.de]}» y ahora es «${PRICE_KIND[v.a]}». No es una subida ni una bajada real.` }[v?.caso]?.() ?? '');
/** Gráfico mensual de una carta. Las orientativas no tienen historial y no lo llevan. */
export function chart(card, obs, snaps) {
  const med = D.porMes(snaps); if (!med.length) return '';
  const lejos = `${Number(med[0].m.slice(0, 4)) - 2}${med[0].m.slice(4)}`; const viejos = obs.filter((o) => o.tipo === 'historico' && /^\d{4}-\d\d-\d\d$/.test(o.d ?? '') && o.eur > 0).sort((a, b) => a.d.localeCompare(b.d)).slice(-3); const ventas = obs.filter((o) => o.k === 'venta' && !fuera(o) && /^\d{4}-\d\d-\d\d$/.test(o.d ?? '') && !Number.isNaN(Date.parse(o.d)) && o.d.slice(0, 7) >= lejos && o.d.slice(0, 7) <= [med.at(-1).m, D.meses.at(-1) ?? ''].sort().at(-1));
  if (med.length + ventas.length + viejos.length < 2) return ''; // un punto solo no es una evolución
  const v =D.variacion(med); const de = (f) => med.reduce((a, b) => (f(b.v, a.v) ? b : a)); const hi = de((a, b) => a > b), lo = de((a, b) => a < b); const kinds = new Set(med.map((q) => q.k)); const dato = (q) => h`<dd>${eur(q.v)}<span>${mesL(q.m, { month: 'short', year: 'numeric' })}${kinds.size > 1 && q.k ? `, ${PRICE_KIND[q.k]}` : ''}</span></dd>`;
  const viejo = D.meses.length && med.at(-1).m < D.meses.at(-1) ? ` La última medición es de ${mesL(med.at(-1).m)}.` : '';
  return h`<figure class="chart" data-chart>${med.length > 1 ? h`<dl class="chart-n"><div><dt>Desde el mes anterior</dt>${v.caso === 'compara' ? h`<dd>${va(v)}<span>respecto a ${mesL(v.mes, { month: 'long' })}</span></dd>` : h`<dd class="nada">${v.caso === 'igual' ? 'Sin lecturas nuevas' : 'Sin comparar'}</dd>`}</div><div><dt>Máximo</dt>${dato(hi)}</div><div><dt>Mínimo</dt>${dato(lo)}</div></dl>` : ''}
${plano(med, ventas, { viejos, nombre: `Precio de ${card.name} por meses` })}<p class="tip" hidden></p>
<figcaption>${[['v', 'Vendida'], ['o', 'En venta'], ['l', 'Estimado por lote']].filter(([k]) => kinds.has(k)).map(([k, t]) => h`<span class="key key-${k}">${t}, medición del mes</span>`)}${ventas.length ? h`<span class="key key-suelta">Venta suelta con fecha</span>` : ''}${med.some(repite) ? h`<span class="key key-repite">Mes sin lecturas nuevas</span>` : ''}${viejos.length ? h`<span class="key key-antiguo">Tarifa antigua de una tienda${viejos.every((o) => o.otra_edicion && o.edicion) ? `, edición ${viejos[0].edicion}` : ''}: ni venta ni medición</span>` : ''}${med.some((q, i) => i && q.k && med[i - 1].k && q.k !== med[i - 1].k) ? h`<span class="key key-corte">Cambia el tipo de precio: no es una subida ni una bajada</span>` : ''}</figcaption>
${frase(v) || viejo ? h`<p class="why">${frase(v)}${viejo}</p>` : ''}
<details class="chart-t"><summary>Ver los datos</summary><table><thead><tr><th scope="col">Mes</th><th scope="col">Precio</th><th scope="col">Tipo</th><th scope="col">Última lectura</th></tr></thead><tbody>${D.rango(med[0].m, med.at(-1).m).reverse().map((m) => { const q = med.find((z) => z.m === m); return h`<tr><th scope="row">${mesL(m)}</th><td>${q ? eur(q.v) : 'Sin medición'}</td><td>${q?.k ? PRICE_KIND[q.k] : ''}</td><td>${q?.l ? day(q.l) : ''}</td></tr>`; })}</tbody></table></details></figure>`;
}
/** Lo mismo en pequeño para el valor de una colección. */
export function miniEvolucion(items, hist) {
  const e = D.evolucion(items, hist); if (e.puntos.length < 2) return '';
  const v = D.variacion(e.puntos); const parte = `Suma de ${e.cuentan === 1 ? 'la carta' : `las ${e.cuentan} cartas`} con precio medido todos los meses, con las copias de hoy. Las orientativas no cuentan.`;
  return h`<figure class="chart chart-mini" data-chart><h2>Evolución</h2>${v.caso === 'compara' ? h`<p class="mini-n"><b>${va(v)}</b> desde ${mesL(v.mes, { month: 'long' })}</p>` : h`<p class="mini-n">${frase(v)}</p>`}${plano(e.puntos, [], { alto: 148, ejes: 2, nombre: 'Valor de la colección por meses' })}<p class="tip" hidden></p><p class="why">${parte}</p></figure>`;
}

const and = (l) => new Intl.ListFormat('es').format(l);
/** Anuncios que se enseñan pero no cuentan para el valor, y por qué. */
const APARTE = { lote: 'Ya tiene precio propio', barata: 'Muy por debajo de las ventas', dudosa: 'Por debajo de las ventas y sin el código a la vista' };
const fuera = (o) => (APARTE[o.aparte] ? APARTE[o.aparte] : o.subasta ? 'Puja en curso, no es un precio' : o.danada ? 'Dañada' : o.espejo_de ? 'El mismo vendedor en otra web' : o.otra_edicion ? `Edición ${o.edicion ?? 'distinta'}` : o.agotado ? 'Agotada' : o.seguridad === 'baja' ? 'No es seguro que sea esta carta' : o.tipo === 'compra' ? 'Lo que paga la tienda' : o.tipo === 'historico' ? 'Precio antiguo' : '');
const SIN = {
  solo_tienda: 'Solo la tiene una tienda, y pide mucho más de lo normal para su rareza.',
  solo_ebay: 'Solo la hemos visto en eBay y sin vender, y ahí muchas tiendas piden lo mismo por todo.', solo_subasta: 'Solo hay subastas abiertas, y una puja en curso no es un precio.',
  danada: 'Solo la hemos visto dañada.', otra_edicion: 'Solo la hemos visto en otra edición.', seguridad_baja: 'Hay anuncios, pero no es seguro que sean de esta carta.', solo_referencia_externa: 'Solo hay referencias antiguas o de tiendas que compran.',
};
/** Cuando la imagen no es exactamente la de esta carta, se dice. */
function notaFoto(k) {
  if (k.id === 'ELR-07' && !k.sinFoto) return h`<p class="why nota-foto">La imagen oficial tenía tapada la esquina de abajo a la izquierda. Ese trozo está reconstruido.</p>`;
  const otra = D.cardById.get(k.var === 'secreta' ? k.id.replace(/-secreta$/, '') : `${k.id}-secreta`);
  if (!otra || k.sinFoto || otra.img[0][1] !== k.img[0][1]) return '';
  // el índice da la misma versión a las dos: la foto es de una sola. La única secreta con foto propia es la GC-099
  const deSecreta = k.id.startsWith('GC-099'); return deSecreta === (k.var === 'secreta') ? '' : h`<p class="why nota-foto">La foto es de la versión ${deSecreta ? 'secreta' : 'normal'}: el dibujo es el mismo y cambia el brillo.</p>`;
}
/** Con qué se ha comparado lo que pide un vendedor (`cmp` en pipeline/build_prices.py). */
const compara = (p, k) => and(p.cmp.map(([que, v, d]) => ({ edicion: `${eur(v)} en edición ${d}`, tienda: `${eur(v)} en una tienda en ${d}`, agotada: `${eur(v)} en ${d}, agotada` }[que] ?? `unos ${eur(v)} las ${k.rar ? `de rareza ${rar(k)}` : 'demás'}${que === 'expansion' ? ' de su expansión' : ''}`)));
/** Cuánto pesa cada venta según se sepa o no su fecha. */
const pesoFechas = (l) => { const n = l.filter((o) => o.d).length; return !n ? ', sin fecha' : n === l.length ? (new Set(l.map((o) => o.d)).size > 1 ? `, con más peso para ${n === 2 ? 'la reciente' : 'las recientes'}` : '') : `. ${l.length - n > 1 ? 'Las que no tienen fecha cuentan' : 'La que no tiene fecha cuenta'} como de hace un año, y cuanto más antigua, menos pesa`; };
function valueBox(card, s, boton) {
  const propias = (card.obs ?? []).filter((o) => o.seen && !fuera(o)).map((o) => o.seen).sort().at(-1); const leida = propias ? h` Última lectura de sus anuncios: ${day(propias)}.` : stats.read ? h` Última lectura de precios: ${day(stats.read)}.` : '';
  const p = card.price?.k ? card.price : null; const todo = card.obs ?? card.price?.obs ?? []; const obs = todo.filter((o) => !fuera(o));
  if (!p) {
    const q = D.prices[card.id] ?? {}; const m = card.noPriceReason ?? q.motivo;
    return h`<p class="value value-none">${m === 'ventas_dispares' && q.lo ? `Entre ${eur(q.lo)} y ${eur(q.hi)}` : 'Sin precio aún'}</p>${boton}<p class="why">${m === 'ventas_dispares' && q.lo ? 'Son las dos ventas que hemos visto. Se llevan demasiado para fijar un valor, así que en tu colección no suma.' : SIN[m] ?? (s.eu ? `No hemos visto ninguna suelta de esta rareza en edición europea.${SIN_CUENTAS ? '' : ' Si has visto una venta, apúntala abajo.'}` : 'No hemos visto ningún anuncio de esta carta y faltan datos de su rareza para orientar.')}${m ? ' Los anuncios están más abajo.' : ''}${leida}</p>`;
  }
  const one = p.n === 1; const src = (k) => and([...new Set(obs.filter((o) => o.k === k).map((o) => o.src))]);
  const min = obs.find((o) => o.k === 'oferta' && Math.abs(o.eur - p.v) < 0.006)?.src; const ask = obs.filter((o) => o.k === 'oferta').map((o) => o.eur); const vend = obs.filter((o) => o.k === 'venta').map((o) => o.eur);
  const why = p.tope_oferta ? () => `Se ha vendido por ${eur(Math.min(...vend))}${vend.length > 1 ? ' o más' : ''}, pero ahora hay un anuncio más barato${min ? ` en ${min}` : ''}.` : {
    v: () => (one ? `Es la única venta que hemos visto, en ${src('venta')}.` : p.n === 2 ? `Media de 2 ventas en ${src('venta')}${pesoFechas(obs.filter((o) => o.k === 'venta'))}.` : `Mediana de ${p.n} ventas en ${src('venta')}${pesoFechas(obs.filter((o) => o.k === 'venta'))}.`),
    o: () => (one ? `Es lo que pide el único vendedor que hemos visto${min ? `, en ${min}` : ''}. No consta ninguna venta, así que está poco contrastado y puede venderse por menos.${SIN_CUENTAS ? '' : ' Si has visto otro, apúntalo abajo.'}` : `Es lo más barato que piden ${p.n} vendedores${min ? `, en ${min}` : ''}. No consta ninguna venta.`),
    l: () => `Solo la hemos visto en lotes. Es su parte del precio de ${p.n === 1 ? 'un lote' : `${p.n} lotes`} de ${src('lote')}, repartido según lo que vale cada carta. Es una estimación.`,
    r: () => (p.est ? `Lo estima un coleccionista, ${p.est.nota}. Apuntado el ${day(p.est.d)}; no es una venta comprobada.${p.pide ? ` Ahora se pide desde ${eur(p.pide)}.` : ''}${p.cmp?.length ? ` Para comparar: ${compara(p, card)}.` : ''}`
      : p.pide ? `Solo la hemos visto a un vendedor, que pide ${eur(p.pide)}. Es más del doble de lo comparable: ${compara(p, card)}. ${p.paga === p.v ? `Damos lo que paga una tienda por ella, ${eur(p.paga)}` : 'Pedir no es vender, así que el valor queda en medio'}, y es poco seguro: entre ${eur(p.lo)} y ${eur(p.hi)}.`
      : s.serie === 'el' ? `No la hemos visto suelta. Las ${card.set === 'ELR' ? 'del ramo' : card.rar ? `de ${rar(card).toLowerCase()}` : 'como esta'} se piden entre ${eur(p.lo)} y ${eur(p.hi)}.` : p.eu ? `Es lo que piden en Wallapop y Vinted por comunes europeas: de ${eur(p.lo)} a ${eur(p.hi)} cada una, casi siempre en lote.`
      : p.lote_ref ? `Es lo que se pide por comunes como esta en lotes, entre ${eur(p.lo)} y ${eur(p.hi)} cada una.`
      : `${ask.length ? `Solo la hemos visto en eBay, a ${eur(Math.min(...ask))} y sin vender.` : todo.length ? 'Ninguno de sus anuncios sirve para fijar el precio.' : 'No hemos visto anuncios de esta carta.'} El valor es la mediana de ${p.n} ${{ promo: 'promos de su serie', P: 'promos de su serie', mazo: 'cartas de mazo de su serie', pack: 'cartas de mazo de su serie' }[p.grupo] ?? (p.grupo ? `cartas de su serie con la rareza que le dan los anuncios (${p.grupo})` : 'cartas de su serie y rareza')}; ${eur(p.lo) === eur(p.hi) ? `casi todas rondan los ${eur(p.lo)}` : `la mitad está entre ${eur(p.lo)} y ${eur(p.hi)}`}.`),
  }[p.k];
  const suelo = p.suelo ?? (!p.eu && !p.lote_ref && p.k !== 'l' && Math.abs(p.v - stats.floor) < 0.011);
  return h`<p class="value value-${clase(p)}"><span class="cifra">${aprox(p.v, flojo(p.k))}</span> ${chapaP(p)} ${deDonde}</p>${boton}<p class="why">${why()} Sin envío ni aduanas.${suelo ? ' Mercari no deja vender por menos de 300 ¥: suelta puede valer menos.' : ''}${leida}</p>`;
}
const TIENDA = ['Suruga-ya', 'magi', 'Tienda física', 'Hatatoy', 'Inazuma Cards'];
/** Qué es cada fila: venta, anuncio de particular, de tienda, subasta, lote o histórico. */
const situacion = (o) => { const [k, t] = o.subasta ? ['s', 'subasta'] : o.tipo === 'historico' ? ['h', 'histórico'] : o.tipo === 'compra' ? ['h', 'compra tienda'] : o.aparte === 'lote' ? ['h', 'lote'] : o.k === 'lote' ? ['l', PRICE_KIND.l] : o.k === 'venta' ? ['v', PRICE_KIND.v] : o.tipo === 'tienda' || TIENDA.includes(o.src) || /mercari\.com\/shops\//.test(o.url ?? '') ? ['t', 'en tienda'] : ['o', PRICE_KIND.o];
  const nota = [o.aparte === 'lote' ? `${o.lote[1]} cartas${o.vend ? ', vendido' : ''}` : o.k === 'lote' ? `Lote de ${o.lote[1]} a ${eur(o.lote[0])}${o.vend ? ', vendido' : ''}` : '', fuera(o) ? `${fuera(o)}${o.subasta ? '' : ', no cuenta'}` : ''].filter(Boolean).join('. ');
  return h`<span class="pk pk-${k}">${t}</span>${nota ? h`<span>${nota}</span>` : ''}`; };
/** Orden de la tabla: ventas, de la más nueva a la más vieja; luego anuncios y lotes, del más barato al más caro. */
const PESO = { venta: 0, oferta: 1, lote: 2 };
const divisa = (o) => (o.cur === 'JPY' ? `${int.format(o.orig)} ¥` : o.cur && o.cur !== 'EUR' ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: o.cur, currencyDisplay: 'narrowSymbol' }).format(o.orig) : '');
const seen = (o, n) => (o ? h`<b>${eur(o.eur)}</b><span>${n > 1 ? `${n} vistas, ` : ''}${o.d ? month(o.d) : 'sin fecha'}</span>` : h`<span>Nada visto</span>`);
const marketTable = (k) => { const m = D.byMarket(k); return m.some((x) => x.sold || x.ask) ? h`<div class="scroll"><table class="market"><thead><tr><th scope="col">Mercado</th><th scope="col">Última venta</th><th scope="col">En venta desde</th></tr></thead><tbody>${m.map((x) => h`<tr><th scope="row">${x.name}</th><td>${seen(x.sold, x.nSold)}</td><td>${seen(x.ask, x.nAsk)}</td></tr>`)}</tbody></table></div>` : ''; };

export function card(c, k, { error, form = {}, reports = [] } = {}, code = 200) {
  const s = setByCode.get(k.set); const obs = k.obs ?? k.price?.obs ?? [];
  const it = c.items.find((i) => i.card === k.id); const n = it?.qty ?? 0; const m = D.markets(k);
  const other = (D.byWho.get(k.who) ?? []).filter((x) => x !== k).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
  const facts = [['Expansión', h`<a href="/set/${s.code}">${cod(s)} ${s.name}</a>`], ['Número', k.sinNumero ? 'No lleva' : s.incompleta ? `${k.num} (lista incompleta)` : `${k.num} de ${s.n}`], ['Rareza', rar(k) || 'Sin confirmar'], ['Variante', k.var], ['Tipo', k.type], ['Posición', k.pos.split('/').map((x) => ({ GK: 'Portero', DF: 'Defensa', MF: 'Centrocampista', FW: 'Delantero' }[x] ?? x)).join(' y ')], ['Atributo', D.atributos(k.attr)], ['Equipo', k.team]].filter(([, v]) => v);
  const today = new Date().toISOString().slice(0, 10); const rows = [...obs, ...reports.filter((r) => !obs.some((o) => o.url && o.url === r.url && o.d === r.seen)).map((r) => ({ k: r.kind, eur: r.cents / 100, cur: 'EUR', src: r.source, url: r.url, d: r.seen, by: r.name, id: r.id }))].sort((a, b) => !!fuera(a) - !!fuera(b) || PESO[a.k] - PESO[b.k] || (a.k === 'venta' ? (b.d ?? '').localeCompare(a.d ?? '') : a.eur - b.eur));
  const tabla = (l) => h`<div class="scroll"><table class="obs"><thead><tr><th scope="col">Precio</th><th scope="col">Situación</th><th scope="col">Dónde</th><th scope="col">Fecha</th></tr></thead><tbody>${l.map((o) => h`<tr ${fuera(o) ? raw('class="no-cuenta"') : o.k === 'lote' ? raw('class="es-parte"') : ''}><td><b>${o.aparte === 'lote' ? eur(o.lote[0]) : aprox(o.eur, o.k === 'lote')}</b>${divisa(o) ? h`<span>${divisa(o)}</span>` : ''}</td><td>${situacion(o)}</td><td>${o.url ? h`<a href="${o.url}" rel="nofollow noopener" target="_blank">${o.src}</a>` : o.src}${o.by ? h`<span>visto por ${o.by}</span>` : ''}${o.id && c.user?.name === o.by ? h`<form method="post" action="/api/precio/borrar"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="card" value="${k.id}"><button class="link">Borrar</button></form>` : ''}</td><td>${o.d ? day(o.d) : h`<span>${o.seen ? `sin fecha, visto el ${day(o.seen)}` : 'sin fecha'}</span>`}</td></tr>`)}</tbody></table></div>`;
  // Primero lo que cuenta, y como mucho seis; el resto se abre aparte. Lo que apunta la gente se ve siempre.
  const buenas = rows.filter((o) => !fuera(o)); const ver = buenas.length ? buenas.filter((o, i) => i < 6 || o.by) : rows.slice(0, 6); const mas = rows.filter((o) => !ver.includes(o));
  const graph = chart(k, rows, D.history.get(k.id) ?? []);
  return page(c, code, { title: `${k.name}, ${label(k)}`, desc: `${k.name} (${label(k)}) de Inazuma Eleven TCG: precio, ventas vistas y ficha de la carta.`, here: '/cartas', suelta: true, main: h`<div class="card-page" data-card="${k.id}" data-qty="${n}" data-completa="${completa(s)}">
<div class="card-top"><div class="wrap card-in">
<div class="card-scan ${wide(k) ? 'is-wide' : ''}" data-c3d-zona>${c3d(k)}${mandos(false, h`<span class="mifoto" id="mifoto" data-mifoto="${k.id}" data-apaisada="${wide(k) ? '1' : ''}" hidden><label class="mando">${icon.camara}<span data-mifoto-txt>Usar mi foto</span><input type="file" accept="image/*" class="vh"></label><button type="button" class="mando" data-mifoto-quita hidden>Volver al escaneo</button></span>`)}</div>
<div class="card-info"><h1>${k.name}</h1><div class="placa"><p class="alias"><span>${codCarta(k)}${rar(k) ? `, ${rar(k)}` : ''}</span>${k.jp ? h`<span lang="ja">${k.jp}</span>` : ''}${k.romaji && k.romaji !== k.name ? h`<span>${k.romaji}</span>` : ''}${k.eu && setByCode.get(k.set).idioma === 'fr' ? h`<span lang="fr">${k.eu}</span>` : ''}</p>
${valueBox(k, s, h`<div class="own" data-own>${stepper(k, n)}</div>`)}${notaFoto(k)}</div></div></div></div>
<div class="hoja"><div class="wrap card-cols"><div class="card-lado"><form class="own-form" data-item ${n ? '' : raw('hidden')}><h2>Tu copia</h2>
${field('i-cond', 'Estado', h`<select id="i-cond" name="cond">${opts([['', 'Sin indicar'], ['NM', 'Como nueva'], ['EX', 'Muy buena'], ['GD', 'Jugada'], ['PL', 'Dañada']], it?.cond)}</select>`)}
${field('i-paid', 'Pagaste (€)', h`<input id="i-paid" name="paid" inputmode="decimal" placeholder="Por copia" value="${it?.paid != null ? (it.paid / 100).toFixed(2).replace('.', ',') : ''}">`)}
${field('i-note', 'Nota', h`<input id="i-note" name="note" maxlength="200" value="${it?.note ?? ''}">`)}<button class="vh" tabindex="-1">Guardar</button></form>
${marketTable(k) ? h`<section><h2>En cada mercado</h2>${marketTable(k)}</section>` : ''}<section><h2>Ficha</h2><dl class="facts">${facts.map(([a, b]) => h`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></section></div>
<div class="card-more">${graph ? h`<section class="block"><h2>Evolución del precio</h2>${graph}</section>` : ''}<section class="block" id="precios"><h2>Anuncios y ventas</h2>
${ver.length ? tabla(ver) : h`<p class="lead">Todavía ninguno.</p>`}${mas.length ? h`<details class="report"><summary>${mas.every(fuera) ? `Ver ${pl(mas.length, 'anuncio que no cuenta', 'anuncios que no cuentan')}` : `Ver ${pl(mas.length, 'anuncio más', 'anuncios más')}`}</summary>${tabla(mas)}</details>` : ''}
${SIN_CUENTAS ? '' : h`${SIN_BUZON ? '' : h`<p><a class="link" href="/buzon/nuevo?carta=${k.id}">Compartir un anuncio de Vinted o Wallapop con esta carta</a></p>`}
<details class="report" ${error ? raw('open') : ''}><summary>Apuntar un precio que has visto</summary>${c.user ? h`<form method="post" action="/api/precio#precios" class="form-row"><input type="hidden" name="card" value="${k.id}">${error ? h`<p class="err" role="alert">${error}</p>` : ''}
${field('r-p', 'Precio (€)', h`<input id="r-p" name="precio" inputmode="decimal" required value="${form.precio ?? ''}">`)}
${field('r-t', 'Situación', h`<select id="r-t" name="tipo">${opts([['venta', 'Se vendió'], ['oferta', 'Seguía en venta']], form.tipo)}</select>`)}
${field('r-s', 'Dónde', h`<select id="r-s" name="sitio">${opts(SOURCES.map((x) => [x, x]), form.sitio)}</select>`)}
${field('r-d', 'Cuándo', h`<input id="r-d" name="fecha" type="date" max="${today}" min="2008-11-15" value="${form.fecha ?? today}" required>`)}
${field('r-u', 'Enlace (opcional)', h`<input id="r-u" name="enlace" type="url" value="${form.enlace ?? ''}">`)}<button class="btn btn-bolt">Apuntar precio</button></form><p class="why">Se ve al momento con tu nombre y entra en el valor en la siguiente actualización.</p>` : h`<p><a href="/entrar">Entra en tu cuenta</a> para apuntarlo.</p>`}</details>`}</section>
${k.var ? '' : h`<section class="block" data-ebay="${k.id}" hidden></section>`}
<section class="block"><h2>Buscar esta carta</h2><div class="shops"><div><h3>Desde aquí</h3><ul>${m.es.map(([t, u]) => h`<li><a href="${u}" rel="nofollow noopener" target="_blank">${t}</a></li>`)}</ul></div>${m.jp.length ? h`<div><h3>En Japón</h3><ul>${m.jp.map(([t, u]) => h`<li><a href="${u}" rel="nofollow noopener" target="_blank">${t}</a></li>`)}</ul></div>` : ''}</div></section>
${peers(k)}</div></div>
${other.length ? h`<section class="wrap block"><div class="head"><h2>Más cartas de ${k.name}</h2><a href="/cartas?q=${encodeURIComponent(k.name)}">Verlas todas</a></div><ul class="tiles tiles-6">${other.map((x) => tile(x, c.mine.get(x.id) ?? 0))}</ul></section>` : ''}</div></div>` }); // prettier-ignore
}

const ESTADO = { NM: 'Como nueva', EX: 'Muy buena', GD: 'Jugada', PL: 'Dañada' };
const TRAMO = 60, GRUPOS = 8;
/** Una carta de la colección. La misma ficha sirve para la cuadrícula y para la lista; cambia el CSS. */
const mia = ({ c: k, qty, cond, paid, v }, mine) => h`<li class="tile mia" data-card="${k.id}" data-qty="${qty}" ${v != null ? h`data-u="${k.value}" data-flojo="${flojo(k.price.k) ? '1' : ''}"` : ''}><div class="tile-img">${hueco(k, 'ficha', { href: true })}${mine ? stepper(k, qty) : qty > 1 ? h`<span class="copias">×${qty}</span>` : ''}</div>
<h3><a href="/carta/${k.id}">${k.name}</a></h3><p class="where"><span>${codCarta(k)}</span>${k.rar ? h`<abbr title="${rar(k)}">${k.rar}</abbr>` : ''}</p>${v != null ? h`<p class="price price-${clase(k.price)}"><b data-importe>${aprox(v, flojo(k.price.k))}</b> ${chapaP(k.price)}</p><p class="mia-n" data-copias ${qty > 1 ? '' : raw('hidden')}>${qty} copias a ${eur(k.value)}</p>` : price(k)}${mine && (cond || paid != null) ? h`<p class="mia-est">${[ESTADO[cond], paid != null ? `Pagaste ${eur(paid / 100)}` : ''].filter(Boolean).join('. ')}</p>` : ''}</li>`;
/** Un sitio del álbum: la carta con su contador si la tienes y, si no, su hueco, que se toca para añadirla. app.js pasa de uno a otro con los data-. */
const ranura = (k, it, mine) => h`<li class="ranura tile ${it ? '' : 'is-vacia'}" data-card="${k.id}" data-qty="${it?.qty ?? 0}" ${mine ? h`data-src="${foto(k.img[0], 240)}" data-ancha="${wide(k) ? (licencia(k) ? '2' : '1') : ''}" data-nom="${k.name}" data-cod="${label(k)}" data-num="${k.num}"` : ''}>${it ? h`<div class="tile-img"><a class="scan ${wide(k) ? 'is-wide' : ''} ${licencia(k) ? 'is-el' : ''}" href="/carta/${k.id}" data-cod="${label(k)}" data-foto="${k.id}" ${tono(k)}>${en(k, 'ranura')}</a>${mine ? stepper(k, it.qty) : it.qty > 1 ? h`<span class="copias">×${it.qty}</span>` : ''}</div>`
  : mine ? h`<button type="button" data-cae aria-label="Añadir ${k.name}, ${label(k)}"><b>${k.num}</b><span>${k.name}</span></button>` : h`<span class="ranura-n"><b>${k.num}</b><span>${k.name}</span></span>`}</li>`;
const tuyas = (r, code) => new Map(r.rows.filter((i) => i.c.set === code).map((i) => [i.c.id, i]));
/** El álbum entero de una expansión, en orden y con sus huecos. */
export const album = (r, code, { mine = true } = {}) => { const t = tuyas(r, code); return h`${(D.cardsOf.get(code) ?? []).map((k) => ranura(k, t.get(k.id), mine))}`.s; };
/** Las cartas que tienes de una expansión y los primeros huecos. El resto se abre desde ahí. */
function pagina(r, code, filas, mine, filtrado) {
  const s = setByCode.get(code); const todas = D.cardsOf.get(code) ?? []; const t = tuyas(r, code); const n = todas.filter((x) => !x.var && t.has(x.id)).length; const extra = t.size - n;
  const ver = filas.slice().sort((a, b) => a.c.rank - b.c.rank).slice(0, 18); const faltan = filtrado ? [] : todas.filter((x) => !x.var && !t.has(x.id)); const sobra = 6 - (ver.length % 6); const huecos = faltan.slice(0, sobra < 3 ? sobra + 6 : sobra);
  return h`<section class="pagina ${n >= s.main ? 'is-full' : ''}" data-set="${code}" data-completa="${completa(s)}"><div class="pagina-cab"><h3><a href="/set/${code}">${cod(s)} ${s.name}</a></h3><p class="exp-n"><b data-have>${n}</b> de ${s.main}${extra ? ` y ${pl(extra, 'variante', 'variantes')}` : ''}</p>${sello}</div>${bar(n, s.main, `Cartas que tienes de ${s.name}`)}
<ul class="ranuras">${ver.map((i) => ranura(i.c, i, mine))}${huecos.map((k) => ranura(k, null, mine))}</ul>${mine && !filtrado && (ver.length < t.size || huecos.length < faltan.length) ? h`<button type="button" class="btn btn-quiet" data-album="${code}">${faltan.length ? `Abrir el álbum, faltan ${faltan.length}` : 'Abrir el álbum entero'}</button>` : ''}</section>`;
}
/** Las cartas de una colección, por partes: 60 cada vez, u ocho expansiones. `ruta` es la página para seguir sin JavaScript. */
export function misCartas(r, { mine = true, orden = 'valor', q = '', repes = false, desde = 0, ruta = '', solo = '' } = {}) {
  const w = D.fold(q).split(/\s+/).filter(Boolean); const rows = r.rows.filter((i) => (!repes || i.qty > 1) && w.every((x) => i.c.hay.includes(x))); const filtrado = repes || w.length > 0;
  if (!rows.length) return h`<p class="lead mias-nada">${repes && !w.length ? 'No tienes ninguna repetida.' : 'Ninguna de tus cartas coincide.'}</p>`.s;
  const sigue = (n, tope) => (desde + n < tope ? h`<a class="btn btn-quiet mias-mas" data-desde="${desde + n}" href="${ruta}?orden=${orden}&amp;desde=${desde + n}">Ver más</a>` : '');
  const antes = !solo && desde > 0 ? h`<a class="btn btn-quiet mias-antes" href="${ruta}?orden=${orden}&amp;desde=${Math.max(0, desde - (orden === 'set' ? GRUPOS : TRAMO))}">Anteriores</a>` : '';
  if (orden === 'set') {
    const g = [...Map.groupBy(rows, (i) => i.c.set)].map(([code, l]) => ({ code, l, eu: setByCode.get(code).eu ? 1 : 0, p: r.sets.get(code) / setByCode.get(code).main })).sort((a, b) => b.eu - a.eu || b.p - a.p);
    return h`${antes}${g.slice(desde, desde + GRUPOS).map((x) => pagina(r, x.code, x.l, mine, filtrado))}${sigue(GRUPOS, g.length)}`.s;
  }
  return h`${antes}<ul class="tiles mias">${rows.slice(desde, desde + TRAMO).map((i) => mia(i, mine))}</ul>${sigue(TRAMO, rows.length)}`.s;
}
/** La columna del valor. En el móvil se queda en una franja y el resto se despliega. */
export function valorCol(r, { mine = true } = {}) {
  const evo = miniEvolucion(r.rows.map((i) => ({ card: i.c.id, qty: i.qty })));
  return h`<div class="valor-cab"><h2>Valor de la colección</h2>${total(r)}<p class="valor-res">${pl(r.cards, 'carta', 'cartas')}, ${pl(r.copies, 'copia', 'copias')}</p>${franja(r)}<button type="button" class="ico valor-abre" data-valor-abre aria-expanded="false" aria-controls="valor-mas" aria-label="Ver el detalle del valor">${icon.baja}</button></div>
<div class="valor-mas" id="valor-mas">${leyenda(r)}<p class="why">${r.none ? `${pl(r.none, 'carta no tiene', 'cartas no tienen')} precio aún. ` : ''}Sin envío ni aduanas. ${deDonde}</p>${evo}
<dl class="figs"><div><dt>Cartas distintas</dt><dd>${int.format(r.cards)}</dd></div><div><dt>Copias</dt><dd>${int.format(r.copies)}</dd></div><div><dt>Repes</dt><dd>${int.format(r.repes)}</dd></div>${mine && r.paidOn ? h`<div><dt>Pagado en ${pl(r.paidOn, 'carta', 'cartas')}</dt><dd>${eur(r.paid)}</dd></div>${(r.paidPriced ?? r.paidOn) ? h`<div><dt>Valen ahora${r.paidPriced < r.paidOn ? ` (${r.paidPriced} con precio)` : ''}</dt><dd>${eur(r.paidValue)}</dd></div>` : ''}` : ''}</dl></div>`.s;
}
export function collectionBody(c, r, { mine = true, ...ver } = {}) {
  if (!r.cards) return h`<div class="empty con-dorsos"><div><h2>${mine ? 'Aún no has marcado ninguna carta' : 'Esta colección está vacía'}</h2>${mine ? h`<p>Escanéalas con el móvil o abre una expansión y toca los números que tengas. El valor se calcula solo.</p><p class="vit-btns"><a class="btn btn-rayo" href="/escanear">${icon.escanear}Escanear una carta</a><a class="btn btn-quiet" href="/sets">Elegir expansión</a></p>` : ''}</div>${dorsos()}</div>`.s;
  const o = ver.orden === 'set' ? 'set' : 'valor'; const boton = (k, t) => h`<button type="button" data-ordena="${k}" aria-pressed="${o === k ? 'true' : 'false'}">${t}</button>`;
  return h`<div class="colec"><aside class="valor" aria-label="Valor de la colección" data-valor>${raw(valorCol(r, { mine }))}</aside>
<section class="colec-cartas" aria-label="Cartas"><div class="orden"><div class="seg" role="group" aria-label="Agrupar las cartas">${boton('valor', 'Por valor')}${boton('set', 'Por expansión')}</div>${r.cards > 12 ? h`<button type="button" class="ico mia-lupa" data-mia-lupa data-con-js aria-expanded="false" aria-controls="mia-busca" aria-label="Buscar y filtrar" hidden>${icon.search}</button><div class="mia-busca" id="mia-busca"><div class="find" data-con-js hidden><label class="vh" for="mia-q">Buscar en la colección</label><input id="mia-q" type="search" data-mia-q placeholder="Buscar" autocomplete="off" value="${ver.q ?? ''}"></div>${mine && r.repes ? h`<label class="check"><input type="checkbox" data-only-repes> Repes</label>` : ''}</div>` : ''}<div class="seg seg-ico" role="group" aria-label="Vista" data-vistas><button type="button" data-vista="grid" aria-pressed="true" aria-label="Cuadrícula">${icon.rejilla}</button><button type="button" data-vista="lista" aria-pressed="false" aria-label="Lista">${icon.lista}</button></div></div>
<div data-mias>${raw(misCartas(r, { mine, ...ver }))}</div></section></div>`.s;
}
/** Un trozo de la colección, para no volver a pedirla entera: el valor, más cartas o el álbum de una expansión. */
export const collectionPart = (c, r, o) => send(c, 200, o.album ? album(r, o.album) : o.solo === 'valor' ? valorCol(r) : o.solo === 'cartas' ? misCartas(r, { ...o, ruta: '/coleccion' }) : collectionBody(c, r, o));
/** Sin cuenta, la colección también se puede llevar en un archivo (public/js/copia.js). */
const panelCopia = h`<dialog class="panel" data-copia aria-labelledby="copia-t"><h2 id="copia-t">Tu colección en un archivo</h2><p>Con una copia no la pierdes y la puedes pasar a otro móvil, a otro ordenador o a una cuenta. Al recuperarla se junta con lo que ya tengas.</p><div class="vit-btns"><button type="button" class="btn btn-quiet" data-guarda-copia>Guardar una copia</button><label class="btn btn-quiet"><span>Recuperar una copia</span><input type="file" accept=".json,application/json" class="vh" data-abre-copia></label><button type="button" class="btn btn-quiet" data-csv>Descargar en CSV</button></div><p class="err" data-aviso role="status" hidden></p><form method="dialog"><button class="link">Cerrar</button></form></dialog>`;
export function collection(c, o = {}) {
  const merge = c.user && c.q.has('fusionar');
  return page(c, 200, { title: 'Mi colección', here: '/coleccion', js: c.user ? [] : ['/js/copia.js'], cab: h`<div class="head head-top head-col"><h1>Mi colección</h1><p class="head-links">${SIN_BUZON ? '' : h`<a href="/buzon">Buzón de anuncios</a>`}${SIN_CUENTAS ? '' : h`<a href="/colecciones">Ver las de otros</a>`}${c.user ? h`<a href="/coleccion.csv">Descargar en CSV</a>` : h`<button type="button" data-copia-abre aria-haspopup="dialog" hidden>Copia y CSV</button>`}</p></div>`, main: h`<div class="wrap" ${merge ? raw('data-merge') : ''}>${barraEstadio}
<div data-collection>${c.user ? raw(collectionBody(c, D.summary(c.items), { ...o, ruta: '/coleccion' })) : h`<div class="empty" data-skeleton><p>Cargando tu colección…</p><noscript><p>Sin JavaScript hace falta una cuenta para ver la colección.</p></noscript></div>`}</div>
${c.user ? '' : h`<p class="note note-fin">Se guarda solo en este navegador. ${SIN_CUENTAS ? 'Si usas iPhone, añade la app a la pantalla de inicio: Safari puede borrar los datos de una web que lleva días sin abrirse.' : h`<a href="/registro">Crea una cuenta</a> para tenerla en todas partes.`}</p>${panelCopia}`}</div>` });
}
export const profile = (c, u, r, o = {}) => page(c, 200, { title: `Colección de ${u.name}`, cab: carne(u, r, u.foto ? `/u/${encodeURIComponent(u.name)}/foto?v=${u.foto}` : ''), main: h`<div class="wrap" data-ajena>${raw(collectionBody(c, r, { ...o, mine: false, ruta: `/u/${encodeURIComponent(u.name)}` }))}</div>` });
/** Las colecciones de quien ha elegido salir, por valor o por expansiones completas. */
export function colecciones(c, lista, orden) {
  const l = D.ordenaColecciones(lista, orden), yo = c.user ? l.findIndex((x) => x.id === c.user.id) : -1, TOPE = 50;
  const fila = (x, i) => { const u = encodeURIComponent(x.name); return h`<li class="puesto ${i === yo ? 'is-tuya' : ''} ${x.foto ? '' : 'sin-foto'}"><a href="/u/${u}"><b class="puesto-n"><span class="vh">Puesto </span>${i + 1}</b>${x.foto ? h`<span class="puesto-foto"><img src="/u/${u}/foto?v=${x.foto}" width="120" height="120" alt="" loading="lazy"></span>` : ''}
<span class="puesto-txt"><b>${x.name}${i === yo ? h` <span class="tuya">Tú</span>` : ''}</b><span class="puesto-pie"><span>${x.completas ? pl(x.completas, 'expansión completa', 'expansiones completas') : 'Ninguna expansión completa'}</span><span>${pl(x.cartas, 'carta', 'cartas')} de ${pl(x.empezadas, 'expansión', 'expansiones')}</span></span></span>
<span class="puesto-cartas" aria-hidden="true">${x.mejores.map((k) => hueco(k, 'letrero', { lazy: i > 3 }))}</span><span class="puesto-valor"><span class="vh">Valor: </span>${aprox(x.valor, x.aprox)}</span></a></li>`; };
  const entra = !c.user ? h`<p>Para salir en la lista hace falta una cuenta.</p><p class="vit-btns"><a class="btn btn-rayo" href="/registro">Crear cuenta</a><a class="btn btn-quiet" href="/entrar">Entrar</a></p>`
    : c.user.public === 2 ? h`<p>${yo < 0 ? 'Saldrás en la lista en cuanto marques alguna carta.' : `Vas en el puesto ${yo + 1} de ${l.length}.`} <a href="/cuenta#quien">Cambiar quién ve tu colección</a></p>`
      : h`<p>Tu colección no sale en la lista. Si la añades, cualquiera verá tu nombre, tu foto, tus cartas y su valor. Lo que pagaste, el estado, las notas y el correo no se enseñan.</p><form method="post" action="/cuenta/publica"><input type="hidden" name="publica" value="2"><input type="hidden" name="volver" value="colecciones"><button class="btn btn-rayo">Añadir la mía</button></form>`;
  const op = (k, t) => h`<a href="/colecciones${k === 'valor' ? '' : `?orden=${k}`}" ${orden === k ? raw('aria-current="true"') : ''}>${t}</a>`;
  return page(c, 200, { title: 'Colecciones', here: '/colecciones', cab: h`<h1>Colecciones</h1>`, main: h`<div class="wrap">
${l.length ? h`<nav class="seg puestos-orden" aria-label="Ordenar">${op('valor', 'Por valor')}${op('expansiones', 'Por expansiones')}</nav><ol class="ranking">${l.slice(0, TOPE).map(fila)}</ol>` : h`<p class="lead">Todavía no ha salido nadie. Puedes ser la primera colección.</p>`}
<section class="ranking-tuya">${entra}</section></div>` });
}
export const csv = (r) => '\ufeff' + [['set', 'numero', 'variante', 'nombre', 'japones', 'rareza', 'copias', 'estado', 'pagado_eur', 'valor_eur', 'tipo_precio', 'nota'], ...r.rows.map(({ c, qty, cond, paid, note }) => [c.set, c.num, c.var, c.name, c.jp, c.rar, qty, cond, paid != null ? (paid / 100).toFixed(2).replace('.', ',') : '', c.value?.toFixed(2).replace('.', ',') ?? '', c.price ? PRICE_KIND[clase(c.price)] : '', String(note ?? '').replace(/[\r\n]+/g, ' ')])]
  .map((l) => l.map((x) => { let v = String(x ?? ''); if (/^(?:[\t\r]|[\s]*[=+\-@])/.test(v)) v = `'${v}`; return /[;"\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; }).join(';')).join('\r\n');

const auth = (title, lead, form, alt) => h`<div class="wrap con-dorsos auth"><div class="auth-in"><h1>${title}</h1><p class="lead">${lead}</p>${form}<p>${alt}</p></div>${dorsos()}</div>`;
export const login = (c, { name = '', error }, code = 200) => page(c, code, { title: 'Entrar', main: auth('Entrar', 'Lo que hayas marcado en este navegador se añadirá a tu cuenta.', h`<form method="post" action="/entrar" class="form">${error ? h`<p class="err" role="alert">${error}</p>` : ''}
${field('nombre', 'Nombre de usuario o correo', h`<input id="nombre" name="nombre" autocomplete="username" autocapitalize="none" required value="${name}">`)}${field('clave', 'Contraseña', h`<input id="clave" name="clave" type="password" autocomplete="current-password" required>`)}<button class="btn btn-bolt">Entrar</button></form>`, h`¿No tienes cuenta? <a href="/registro">Crea una</a>`) });
export const register = (c, { name = '', correo = '', err = {} }, code = 200) => page(c, code, { title: 'Crear cuenta', main: auth('Crear cuenta', 'Con nombre y contraseña basta. El correo es por si prefieres entrar con él: de momento no enviamos nada, tampoco para recuperar la contraseña, así que guárdala bien. Tu colección solo la ves tú, salvo que la hagas pública, y puedes borrarlo todo cuando quieras.', h`<form method="post" action="/registro" class="form">
${field('nombre', 'Nombre de usuario', h`<input id="nombre" name="nombre" autocomplete="username" required minlength="3" maxlength="20" value="${name}" ${err.nombre ? raw('aria-invalid="true" aria-describedby="nombre-e"') : ''}>`, err.nombre)}${field('correo', 'Correo (opcional)', h`<input id="correo" name="correo" type="email" autocomplete="email" maxlength="200" value="${correo}" ${err.correo ? raw('aria-invalid="true" aria-describedby="correo-e"') : ''}>`, err.correo)}${field('clave', 'Contraseña (10 caracteres o más)', h`<input id="clave" name="clave" type="password" autocomplete="new-password" required minlength="10" ${err.clave ? raw('aria-invalid="true" aria-describedby="clave-e"') : ''}>`, err.clave)}<button class="btn btn-bolt">Crear cuenta</button></form>`, h`¿Ya tienes cuenta? <a href="/entrar">Entra</a>`) });
/** El carné de quien juega, con el aire de una Eleven License. `foto`: la dirección de su foto o ''. */
const carneDatos = (r) => h`<div><dt>Cartas</dt><dd>${int.format(r.cards)}</dd></div><div><dt>Copias</dt><dd>${int.format(r.copies)}</dd></div><div><dt>Expansiones completas</dt><dd>${D.completas(r)}</dd></div><div class="carne-valor"><dt>Valor</dt><dd>${aprox(r.total, r.count.l + r.count.r > 0)}</dd></div>`;
export const perfilDatos = (c, r) => send(c, 200, carneDatos(r).s);
const carne = (u, r, foto, { propio = false } = {}) => h`<section class="carne" aria-label="Carné de ${u.name}"><div class="carne-foto">${foto ? h`<img src="${foto}" width="320" height="320" alt="Foto de ${u.name}">` : icon.persona}</div>
<div class="carne-txt"><h1>${u.name}</h1><p class="carne-club" data-carne-club>${propio ? 'Mi equipo' : 'Colección pública'}</p>
<dl>${carneDatos(r)}</dl></div>${icon.marca}</section>`;
/** El perfil de la versión publicada: vive en el navegador (public/js/perfil.js) y el servidor solo suma la colección. */
export const perfil = (c) => page(c, 200, { title: 'Tu perfil', here: '/perfil', cab: carne({ name: 'Tu nombre' }, D.summary([]), '', { propio: true }), main: h`<div class="wrap" data-perfil><p class="err" data-aviso="carne" role="status" hidden></p>${barraEstadio}<noscript><p>El perfil se guarda en el navegador y necesita JavaScript.</p></noscript>
<div class="ajustes"><section class="block"><h2>Tu nombre</h2><p>Sale en tu carné. Solo lo ves tú.</p><form class="form" data-nombre-form>${field('nombre', 'Nombre', h`<input id="nombre" name="nombre" maxlength="20" autocomplete="nickname">`)}<p class="err" data-aviso="nombre" role="status" hidden></p><button class="btn btn-bolt">Guardar</button></form></section>
<section class="block"><h2>Tu foto</h2><p>Sale en tu carné y en el menú. Se recorta en cuadrado y no sale de este navegador.</p><div class="vit-btns"><label class="btn btn-bolt">${icon.camara}<span data-foto-t>Poner una foto</span><input type="file" accept="image/*" class="vh" data-foto></label><button type="button" class="btn btn-quiet" data-quita hidden>Quitarla</button></div><p class="err" data-aviso="foto" role="status" hidden></p></section>
<section class="block"><h2>Copia de seguridad</h2><p>Tu colección y tu perfil se guardan solo en este navegador. Con una copia no los pierdes y los puedes pasar a otro móvil u ordenador.</p><div class="vit-btns"><button type="button" class="btn btn-bolt" data-guarda-copia>Guardar una copia</button><label class="btn btn-quiet"><span>Recuperar una copia</span><input type="file" accept=".json,application/json" class="vh" data-abre-copia></label></div><p class="err" data-aviso="copia" role="status" hidden></p></section></div></div>` });
export const account = (c, { error, correoError, escrito, actualError, nuevaError } = {}, code = 200) => { const u = c.user;
  return page(c, code, { title: 'Tu perfil', here: '/cuenta', js: ['/js/cuenta.js'], cab: carne(u, D.summary(c.items), u.foto ? `/cuenta/foto?v=${u.foto}` : '', { propio: true }), main: h`<div class="wrap">${c.q.get('hecho') === 'correo' ? h`<p class="aviso-bien" role="status">${u.correo ? `Ya puedes entrar con ${u.correo}.` : 'Correo quitado.'}</p>` : c.q.get('hecho') === 'clave' ? h`<p class="aviso-bien" role="status">Contraseña cambiada. Las demás sesiones se han cerrado.</p>` : ''}${c.q.get('hecho') === 'publica' ? h`<p class="aviso-bien" role="status">Guardado.</p>` : ''}${barraEstadio}
<div class="ajustes"><section class="block"><h2>Tu foto</h2><p>Sale en tu carné y en el menú${u.public ? ', y la ve quien abra tu colección pública' : ''}. Se recorta en cuadrado.</p><div class="vit-btns"><label class="btn btn-bolt" data-con-js hidden>${icon.camara}<span>${u.foto ? 'Cambiar la foto' : 'Poner una foto'}</span><input type="file" accept="image/*" class="vh" data-retrato></label>${u.foto ? h`<form method="post" action="/cuenta/foto/quitar"><button class="btn btn-quiet">Quitarla</button></form>` : ''}</div><p class="err" role="alert" data-retrato-error hidden></p></section>
<section class="block"><h2>Correo</h2><p>${u.correo ? h`Entras con tu nombre o con <b>${u.correo}</b>.` : 'Añádelo para entrar también con él.'} Solo lo ves tú. De momento no enviamos correos, tampoco para recuperar la contraseña.</p><form method="post" action="/cuenta/correo" class="form">${field('correo', 'Correo', h`<input id="correo" name="correo" type="email" autocomplete="email" maxlength="200" value="${escrito ?? u.correo ?? ''}">`)}${field('clave-correo', 'Tu contraseña, para confirmar', h`<input id="clave-correo" name="clave" type="password" autocomplete="current-password" required>`, correoError)}<button class="btn btn-bolt">Guardar</button></form></section>
<section class="block"><h2>Contraseña</h2><p>Al cambiarla se cierran las sesiones que tengas abiertas en otros sitios. Guárdala bien: no se puede recuperar.</p><form method="post" action="/cuenta/clave" class="form">${field('clave-actual', 'Contraseña actual', h`<input id="clave-actual" name="clave" type="password" autocomplete="current-password" required ${actualError ? raw('aria-invalid="true" aria-describedby="clave-actual-e"') : ''}>`, actualError)}${field('clave-nueva', 'Contraseña nueva (10 caracteres o más)', h`<input id="clave-nueva" name="nueva" type="password" autocomplete="new-password" required minlength="10" maxlength="200" ${nuevaError ? raw('aria-invalid="true" aria-describedby="clave-nueva-e"') : ''}>`, nuevaError)}<button class="btn btn-bolt">Cambiar</button></form></section>
<section class="block" id="quien"><h2>Quién ve tu colección</h2><p>Quien la vea verá tu nombre, tu foto, tus cartas, tus copias y su valor. Lo que pagaste, el estado, las notas y el correo no se enseñan nunca.</p>
<form method="post" action="/cuenta/publica" class="form"><fieldset class="quien"><legend class="vh">Quién ve tu colección</legend>${[[0, 'Solo yo', ''], [1, 'Quien tenga el enlace', u.public ? h`<a href="/u/${encodeURIComponent(u.name)}">/u/${u.name}</a>` : 'Para enseñarla o cambiar repes'], [2, 'Todo el mundo', h`Sale en <a href="/colecciones">Colecciones</a>`]].map(([v, t, d]) => h`<label class="check"><input type="radio" name="publica" value="${v}" ${u.public === v ? raw('checked') : ''}><span><b>${t}</b>${d ? h`<small>${d}</small>` : ''}</span></label>`)}</fieldset><button class="btn btn-bolt">Guardar</button></form></section>
<section class="block"><h2>Copia de tu colección</h2><p>Un archivo con tus cartas, para guardarlo o para pasarlas a otra cuenta. Al recuperarla se juntan con las que ya tengas.</p><div class="vit-btns"><a class="btn btn-bolt" href="/cuenta/copia.json" download>Guardar una copia</a><label class="btn btn-quiet" data-con-js hidden><span>Recuperar una copia</span><input type="file" accept=".json,application/json" class="vh" data-abre-copia></label></div><p class="err" role="alert" data-copia-aviso hidden></p></section>
<section class="block"><h2>Sesión</h2><p>Si has entrado en un móvil u ordenador que no es tuyo, ciérralas todas.</p><div class="vit-btns"><form method="post" action="/salir"><button class="btn btn-bolt">Cerrar sesión</button></form><form method="post" action="/cuenta/salir-todas"><button class="btn btn-quiet">Cerrar todas</button></form></div></section></div>
<details class="report borrar" ${error ? raw('open') : ''}><summary>Borrar la cuenta</summary><p>Se borran tu colección, tu foto, tu correo${SIN_BUZON ? ' y los precios que has apuntado' : ', los precios que has apuntado y tu buzón con sus capturas'}. No se puede deshacer.</p><form method="post" action="/cuenta/borrar" class="form">${field('confirmar', `Escribe ${u.name} para confirmar`, h`<input id="confirmar" name="confirmar" autocomplete="off" required>`)}${field('clave-borrar', 'Contraseña', h`<input id="clave-borrar" name="clave" type="password" autocomplete="current-password" required>`, error)}<button class="btn btn-danger">Borrar cuenta</button></form></details></div>` }); };

export function method(c) {
  const k = stats.kinds; const none = stats.cards - (k.v ?? 0) - (k.o ?? 0) - (k.l ?? 0) - (k.r ?? 0); const T = D.spain.tipos;
  const rows = [['v', k.v ?? 0, 'Mediana de las ventas cerradas. Una venta pierde la mitad de su peso cada dos años.'], ['o', k.o ?? 0, 'El anuncio abierto más barato, cuando no hay ventas. Es lo que se pide, no lo que se paga.'], ['l', k.l ?? 0, 'Su parte del precio de los lotes donde aparece, cuando no se ha visto suelta.'], ['r', k.r ?? 0, `Lo que valen cartas de su serie y rareza, cuando no hay anuncios suyos o solo están en eBay.${stats.moderadas ? ` En ${int.format(stats.moderadas)} hay un solo vendedor que pide más del doble de lo comparable, y el valor se queda en medio.` : ''}${stats.estimadas ? ` A ${int.format(stats.estimadas)} ${stats.estimadas === 1 ? 'le' : 'les'} ha puesto valor un coleccionista.` : ''}`], ['', none, 'Ni anuncios ni rareza conocida, o raras de la edición europea.']];
  // Las diez webs con más precios leídos y, en una fila, las demás
  const webs = Object.entries(stats.fuentes ?? {}), resto = webs.slice(10); const src = [...webs.slice(0, 10), ...(resto.length ? [[`Otras ${resto.length} webs`, resto.reduce((a, [, x]) => [a[0] + x[0], a[1] + x[1]], [0, 0])]] : [])];
  const ejemplo = (k2) => D.cards.find((x) => x.price?.k === k2);
  return page(c, 200, { title: 'De dónde salen los precios', cab: h`<h1>De dónde salen los precios</h1>`, main: h`<div class="wrap prose">
<p class="lead">De anuncios y ventas reales, leídos por última vez el ${day(stats.read ?? stats.updated)}. Cada ficha enlaza a los suyos.</p>
<h2>Qué significa cada precio</h2><ul class="clases">${rows.map(([k2, n, t]) => h`<li>${k2 && ejemplo(k2) ? price(ejemplo(k2)) : h`<p class="price price-none"><span>Sin precio aún</span></p>`}<p>${t}</p><p class="clases-n">${pl(n, 'carta', 'cartas')}${k2 && ejemplo(k2) ? h`, por ejemplo <a href="/carta/${ejemplo(k2).id}">${ejemplo(k2).name}</a>` : ''}</p></li>`)}</ul>
<h2>Dónde se han leído</h2>
<div class="scroll"><table class="kinds"><thead><tr><th scope="col">Web</th><th scope="col" class="num">Precios leídos</th><th scope="col" class="num">Ventas</th></tr></thead><tbody>${src.map(([a, [n, v]]) => h`<tr><th scope="row">${a}</th><td class="num">${int.format(n)}</td><td class="num">${int.format(v)}</td></tr>`)}</tbody></table></div>
<p>${recogeMercari() ? 'Mercari Japón se lee con programa y a mano; las demás, a mano. ' : 'Casi todo se ha leído a mano; una parte de Mercari Japón, con un programa que ahora está apagado. '}Hatatoy y Card Shop Avalon, que lo permiten, se repasan cada día. Los de UltraJeux son tarifas de 2012 y 2015: se enseñan y sirven para comparar, pero no fijan el precio.</p>
<p>${recogeMercari() ? `eBay, Vinted y Wallapop no dejan recoger precios con programas, así que lo suyo es una foto del ${day(stats.hand_date)}. ` : 'eBay, Vinted y Wallapop no dejan recoger precios con programas, y no está claro que Mercari lo permita. Por eso la app no entra sola en ninguna de esas webs. '}Los precios se recalculan una vez al mes y cuando hay lecturas nuevas; si no las hay, se repiten.${SIN_CUENTAS ? '' : h` Si ves una venta, puedes apuntarla en la ficha de la carta${SIN_BUZON ? '' : h` o compartir el anuncio en el <a href="/buzon">buzón</a>`} para que cuente.`}</p>
<h2 id="espana">Lo que se pide en España por tipo de carta</h2><p>En Wallapop y Vinted casi nadie pone el código: venden por tipo y eliges tú. Son precios pedidos el ${day(D.spain.visto)}, no ventas.</p>
<div class="scroll"><table class="kinds"><thead><tr><th scope="col">Tipo, como lo llama el anuncio</th><th scope="col" class="num">Precio</th><th scope="col">Anuncio</th></tr></thead><tbody>${T.map((t) => h`<tr><th scope="row">${t.tipo}</th><td class="num">${eur(t.eur)}</td><td><a href="${t.url}" rel="nofollow noopener" target="_blank">${t.src}</a>, ${t.nota}</td></tr>`)}</tbody></table></div>
<p>Las comunes españolas toman de aquí su precio orientativo. Las plateadas y doradas no, porque los anuncios no dicen qué rareza es cada una.</p>
<h2 id="reglas">Qué anuncios cuentan</h2><ul><li>Los que dejan claro qué carta es, por el código (por ejemplo, IG-15 043/080) o por la foto. Los dudosos se enseñan, pero no cuentan.</li><li>El mismo vendedor cuenta una vez, aunque ponga la carta en dos webs.</li><li>Los lotes solo se usan si la carta no se ha visto suelta: se reparte el precio según lo que vale cada una. Si no se sabe cuántas cartas lleva, no se usa.</li><li>Los mazos y sobres cerrados, las cartas dañadas y las pujas en curso no cuentan.</li></ul>
<h2>De quién son las imágenes</h2><p>Escaneos: <a href="https://inazumaelevencartas.com">inazumaelevencartas.com</a>, con permiso de su autor. Los que faltan, y los datos de las cartas, son de la <a href="https://inazuma-eleven.fandom.com/wiki/Inazuma_Eleven_TCG">Inazuma Eleven Wiki</a>. Los estadios son capturas de Victory Road de la <a href="https://inazuma.fandom.com/es/wiki/Lista_de_Estadios_y_Campos">wiki en español</a>.</p>
<h2>Lo que estos precios no saben</h2><ul><li>No incluyen envío, intermediario ni aduanas. Una carta comprada en Japón sale bastante más cara al llegar.</li><li>En eBay varias tiendas piden lo mismo por todas sus cartas. Por eso un anuncio de eBay sin ventas no fija el valor, solo se enseña.</li><li>Mercari no admite anuncios por debajo de 300 ¥ (${eur(stats.floor)}). El ${stats.commons_at_floor} % de las comunes está en ese mínimo: sueltas valen eso o menos.</li><li>Muchas cartas solo las vende una persona, y una venta rara puede desviar el precio.</li><li>No se ajusta por estado de conservación.</li><li>El cambio usado es de ${stats.jpy.toLocaleString('es-ES')} ¥ por euro, del Banco Central Europeo (${day(stats.fx_date)}).</li></ul></div>` });
}
export function reto(c, d) {
  const est = d.estado, acabado = Boolean(est?.acabado);
  const slots = Array.from({ length: R.MAX_INTENTOS }, (_, i) => {
    const cls = est && i < est.dichos.length ? (est.acierto && i === est.dichos.length - 1 ? 'is-bien' : 'is-mal') : '';
    return h`<li class="${cls}" aria-hidden="true"></li>`;
  });
  const payload = JSON.stringify({ dia: d.dia, num: d.num, hasta: d.hasta, encuadre: d.encuadre, cuenta: Boolean(c.user), conCuentas: !SIN_CUENTAS, estado: est });
  return page(c, 200, {
    title: 'Carta del día',
    desc: 'Adivina en 6 intentos qué jugador de Inazuma Eleven TCG es la carta de hoy.',
    here: '/reto',
    suelta: true,
    css: ['/css/reto.css'],
    js: ['/js/reto.js'],
    main: h`<div class="hoja reto-hoja"><section class="wrap reto" data-reto="${payload}">
<header class="reto-cab"><h1>Carta del día</h1><p class="reto-num">N.º ${d.num}</p></header>
<div class="reto-juego">
<div class="reto-carta">
<div class="reto-marco ${acabado ? 'is-fin' : ''}" data-reto-marco><div class="reto-escena" data-reto-escena><img src="/reto/foto?d=${d.dia}" width="1000" height="1400" alt="Carta del reto diario n.º ${d.num}" fetchpriority="high" decoding="async"><span class="reto-tapa" aria-hidden="true"></span></div></div>
<div class="reto-barra"><ol class="reto-marcador" aria-label="Marcador de intentos" data-reto-marcador>${slots}</ol><p class="reto-cuenta" data-reto-cuenta>${est ? `${est.dichos.length}/${R.MAX_INTENTOS}` : `0/${R.MAX_INTENTOS}`}</p></div>
</div>
<div class="reto-panel">
<p class="reto-intro" data-reto-intro ${est?.dichos.length ? raw('hidden') : ''}><b>¿Quién es?</b> Tienes ${R.MAX_INTENTOS} intentos. Con cada fallo se aleja la imagen y sale una pista.</p>
<form class="reto-form" data-reto-form ${acabado ? raw('hidden') : ''} autocomplete="off">
<label class="vh" for="reto-q">Nombre del jugador</label>
<div class="reto-campo"><input id="reto-q" name="nombre" type="text" placeholder="Nombre europeo o japonés" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="reto-sug" aria-haspopup="listbox" autocomplete="off" spellcheck="false" data-reto-input><ul class="reto-sug" id="reto-sug" role="listbox" aria-label="Jugadores" hidden data-reto-sug></ul></div>
<button type="submit" class="btn btn-rayo" data-reto-enviar>Probar</button>
</form>
<p class="err reto-err" role="alert" data-reto-err hidden></p>
<p class="vh" role="status" aria-live="polite" data-reto-vivo></p>
<div class="reto-fin" data-reto-fin ${acabado ? '' : raw('hidden')}></div>
<section class="reto-bloque reto-stats" data-reto-stats hidden></section>
<section class="reto-bloque" data-reto-pistas-wrap hidden><h2>Pistas</h2><dl class="facts reto-pistas" data-reto-pistas></dl></section>
<section class="reto-bloque" data-reto-dichos-wrap hidden><h2>Intentos</h2><ol class="reto-dichos" data-reto-dichos></ol></section>
<noscript><p class="lead">Hace falta JavaScript para jugar a la carta del día.</p></noscript>
</div></div></section></div>`,
  });
}

export const error = (c, code, msg) => page(c, code, { title: code === 404 ? 'No encontrada' : 'Error', main: h`<div class="wrap con-dorsos"><div><h1>${code === 404 ? 'Esta no la tenemos' : 'No ha salido bien'}</h1><p class="lead">${msg}</p><p><a class="btn btn-bolt" href="/cartas">Ir a las cartas</a></p></div>${dorsos()}</div>` });
/* Piezas que usa lib/vista-buzon.js */
export { aprox, chapa, codCarta, day, eur, field, foto, hueco, icon, label, opts, pl, rar };
