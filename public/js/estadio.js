// El estadio de fondo sube con la colección. Aquí están el orden, los puntos y el panel para elegirlo.
// Las imágenes son las de Victory Road de la wiki en español (Lista de Estadios y Campos) y las pide el navegador, como las cartas.
// Si la wiki falla o tarda, se ve una de las nuestras: public/img/campo-N.webp (pipeline/prepara_estadios.py). Es el último dato de cada fila.
// Cada carta distinta vale 1 punto y cada expansión completa, 50 más: con el catálogo entero son unos 9.200. Los últimos cuestan a propósito.
import { politica } from './imagen.js';
export const ESTADIOS = [
  ['La ribera del río', 0, '4/45/Ribera_del_r%C3%ADo_VR.jpg', 20260713120525, 1],
  ['Instituto Raimon', 15, '8/82/Instituto_Raimon_original_VR.jpg', 20260713120058, 0],
  ['Royal Academy', 50, 'b/ba/Estadio_de_la_Royal_Academy_VR.jpg', 20260713115557, 2],
  ['Estadio Zeus', 110, '5/53/Estadio_Zeus_VR.jpg', 20260713120526, 3],
  ['Estadio Fútbol Frontier', 200, '7/74/Estadio_F%C3%BAtbol_Frontier_VR.jpg', 20260713113508, 3],
  ['Estadio Pavo Real', 320, '9/93/Estadio_Pavo_Real_VR.jpg', 20260713180138, 3],
  ['Estadio Gato Montés', 480, '0/06/Estadio_Gato_Mont%C3%A9s_VR.jpg', 20260713182233, 3],
  ['Estadio del Ogro', 700, '6/6d/Estadio_del_Ogro_VR.jpg', 20260713183302, 2],
  ['Estadio Raimon', 950, '6/63/Estadio_Raimon_revolucionario_VR.jpg', 20260713185056, 4],
  ['Estadio Iceberg', 1250, '3/32/Estadio_Iceberg_VR.jpg', 20260713185034, 4],
  ['Camino Imperial', 1650, '9/95/Estadio_Camino_Imperial_VR.jpg', 20260713190516, 4],
  ['Estadio Ragnarok', 2150, 'a/a2/Estadio_Ragnarok_%28IE_HVR%29.jpg', 20251121224353, 4],
  ['Moscú, de noche', 2800, '9/9b/Estadio_Principal_RB_de_Mosc%C3%BA_%28noche%29_VR.png', 20260716070356, 6],
  ['Gran Celesta', 3600, '0/0b/Estadio_Gran_Celesta_VR.jpg', 20260713195211, 7],
  ['Galaxia Perdida', 4800, '1/19/Estadio_Galaxia_Perdida_VR.jpg', 20260713195744, 7],
  ['Estadio del Chrono', 6300, 'a/a8/Estadio_del_Chrono_VR.jpg', 20260716072422, 7],
  ['Victory Road', 8000, '7/7b/Estadio_Victory_Road_VR.jpg', 20260726233756, 5],
].map(([nombre, desde, ruta, ver, propio], n) => ({ n, nombre, desde, ruta, ver, propio }));
const local = (n, chica) => `/img/campo-${ESTADIOS[n].propio}${chica ? '-s' : ''}.webp`;
const wiki = (n, w) => { const { ruta, ver } = ESTADIOS[n]; return `https://static.wikia.nocookie.net/inazuma/images/${ruta}/revision/latest${w < 1900 ? `/scale-to-width-down/${w}` : ''}?cb=${ver}&path-prefix=es`; };
/** Pone un estadio en una imagen, a `w` píxeles de ancho. Si falla lo pide otra vez con la otra política y, si no llega o se queda colgado, usa la copia propia. */
function pon(i, n, w) {
  let k = 0; const url = wiki(n, w), pide = () => { i.referrerPolicy = politica(k); i.src = url; }, copia = () => { i.onerror = null; i.src = local(n, w < 400); };
  i.dataset.estadio = ''; i.onerror = () => (k++ ? copia() : pide()); pide();
  setTimeout(() => { if (i.src === url && !i.complete && (i.loading !== 'lazy' || i.getBoundingClientRect().top < innerHeight)) copia(); }, 5000); return i;
}
export const EXTRA = 50;
/** `ids`: cartas que se tienen. `expansiones`: { código: cuántas cartas tiene, sin variantes }. */
export function puntos(ids, expansiones = {}) {
  const por = {}; let p = 0;
  for (const id of ids) { p++; const m = /^(.+)-(\d+)$/.exec(id); if (m) por[m[1]] = (por[m[1]] ?? 0) + 1; }
  for (const [s, n] of Object.entries(expansiones)) if (n && por[s] >= n) p += EXTRA;
  return p;
}
export const nivel = (p) => ESTADIOS.findLastIndex((e) => p >= e.desde);
const CLAVE = 'inazumatracker:estadio';
/** `visto`: el más alto que ya se ha celebrado. `elegido`: el que se ha puesto a mano; null, siempre el último. */
const VERSION = 3; // si cambia la lista de estadios, lo elegido antes ya no vale
const lee = () => { try { const o = JSON.parse(localStorage.getItem(CLAVE)); return o?.v === VERSION ? o : {}; } catch { return {}; } };
const guarda = (o) => { try { localStorage.setItem(CLAVE, JSON.stringify({ ...o, v: VERSION })); } catch { /* sin permiso para guardar */ } };
const e = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
/** El fondo. No espera a nadie más de segundo y medio: con una imagen atascada en la página, `load` puede no llegar nunca. */
function pinta(n) {
  const c = document.querySelector('.campo'); if (!c || c.dataset.n === String(n)) return; c.dataset.n = n;
  let ya = false, puesta = false; const sigue = () => c.dataset.n === String(n);
  const trae = (src, f, mal, k = 0) => { const i = new Image(); i.alt = ''; i.fetchPriority = 'low'; i.referrerPolicy = politica(k); i.onload = () => { if (sigue()) f(i); }; i.onerror = mal; i.src = src; };
  const repuesto = () => { if (!puesta && sigue()) trae(local(n), (i) => { if (!puesta) c.replaceChildren(i); }); };
  // la wiki rechaza alguna petición suelta: se prueba cuatro veces, con y sin referer, primero reducida y luego entera, antes de tirar de la copia
  const w = Math.max(1280, innerWidth * devicePixelRatio, innerHeight * devicePixelRatio * 1.5) | 0;
  const prueba = (k = 0) => trae(wiki(n, k > 1 ? 1920 : w), (i) => { puesta = true; c.replaceChildren(i); }, () => (k < 3 ? setTimeout(() => sigue() && prueba(k + 1), 300 * 2 ** k) : repuesto()), k);
  const pide = () => { if (ya || !sigue()) return; ya = true; prueba(); setTimeout(repuesto, 3500); };
  // las cartas primero: el fondo se pide cuando ya está lo demás
  if (document.readyState === 'complete') pide(); else { addEventListener('load', pide, { once: true }); setTimeout(pide, 1500); }
}
/** En las páginas que no saben qué cartas hay: el último que se puso. */
export const deAntes = () => pinta(ESTADIOS[lee().puesto] ? lee().puesto : 0);
const pts = (n) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'punto' : 'puntos'}`;

let ahora = { p: 0, n: 0 };
/** Se llama cada vez que cambia la colección. Avisa si se ha subido de estadio. */
export function alDia(ids, expansiones) {
  const p = puntos(ids, expansiones), n = nivel(p), g = lee(), primera = g.visto == null, sube = !primera && n > g.visto; ahora = { p, n };
  if (g.elegido > n || sube) g.elegido = null;
  g.visto = Math.max(n, g.visto ?? 0); g.puesto = g.elegido ?? n; guarda(g); pinta(g.puesto);
  for (const b of document.querySelectorAll('[data-estadio-barra]')) barra(b, g.puesto);
  if (sube) setTimeout(() => celebra(n), 700);
}
function barra(b, puesto) {
  const { p, n } = ahora, sig = ESTADIOS[n + 1]; b.hidden = false; pon(b.querySelector('img'), puesto, 320);
  b.querySelector('[data-nombre]').textContent = ESTADIOS[puesto].nombre;
  b.querySelector('[data-falta]').textContent = sig ? `Te ${sig.desde - p === 1 ? 'falta' : 'faltan'} ${pts(sig.desde - p)} para ${sig.nombre}` : 'Has llegado al último estadio';
  const g = b.querySelector('progress'); g.max = sig ? sig.desde - ESTADIOS[n].desde : 1; g.value = sig ? p - ESTADIOS[n].desde : 1;
}
function caja(cls, titulo) { const d = e('dialog', cls); d.setAttribute('aria-label', titulo); d.addEventListener('close', () => d.remove()); d.addEventListener('click', (x) => { if (x.target === d) d.close(); }); return d; }
const boton = (t, cls, f) => { const b = e('button', `btn ${cls}`, t); b.type = 'button'; b.onclick = f; return b; };
function celebra(n) {
  if (document.querySelector('dialog[open]')) return document.querySelector('dialog[open]').addEventListener('close', () => setTimeout(() => celebra(n), 250), { once: true });
  const d = caja('estreno', `Nuevo estadio: ${ESTADIOS[n].nombre}`), i = pon(new Image(1600, 900), n, 1600); i.alt = ''; const t = e('div', 'estreno-t');
  const act = e('p', 'vit-btns'); act.append(boton('A jugar', 'btn-rayo', () => d.close())); t.append(e('p', 'sello', 'Nuevo estadio'), e('h2', '', ESTADIOS[n].nombre), e('p', '', `Has llegado a ${pts(ahora.p)}.`), act); d.append(i, t); document.body.append(d); d.showModal(); navigator.vibrate?.([30, 60, 30]);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) i.animate([{ transform: 'scale(1.35)', filter: 'brightness(2.2)' }, { transform: 'none', filter: 'none' }], { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
}
export function elige() {
  const d = caja('panel estadios', 'Estadios'), l = e('ul'); d.append(e('h2', '', 'Estadios'), e('p', 'why', `Tienes ${pts(ahora.p)}. Cada carta distinta suma 1 y cada expansión completa, ${EXTRA} más.`), l);
  for (const x of ESTADIOS) {
    const abierto = x.n <= ahora.n, b = e('button', 'estadio'), i = new Image(320, 180); b.type = 'button'; b.disabled = !abierto; b.setAttribute('aria-pressed', String(lee().puesto === x.n)); i.loading = 'lazy'; pon(i, x.n, 320); i.alt = '';
    b.append(i, e('b', '', x.nombre), e('span', '', abierto ? (x.n === ahora.n ? 'El último que has abierto' : 'Abierto') : `Con ${pts(x.desde)}`));
    b.onclick = () => { const g = lee(); g.elegido = x.n === ahora.n ? null : x.n; g.puesto = x.n; guarda(g); pinta(x.n); for (const o of l.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b)); for (const c of document.querySelectorAll('[data-estadio-barra]')) barra(c, x.n); };
    const li = e('li'); li.append(b); l.append(li);
  }
  const act = e('p', 'vit-btns'); act.append(boton('Cerrar', 'btn-quiet', () => d.close())); d.append(act); document.body.append(d); d.showModal();
}
document.addEventListener('click', (x) => { if (x.target.closest('[data-estadio-abre]')) elige(); });
