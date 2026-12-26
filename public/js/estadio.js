// El estadio de fondo sube con la colección. Aquí están el orden, los puntos y el panel para elegirlo.
// Las imágenes son public/img/campo-N.webp (pipeline/prepara_estadios.py). Mientras llega la grande se ve la miniatura, desde el CSS.
// Cada carta distinta vale 1 punto y cada expansión completa, 50 más.
export const ESTADIOS = [['Instituto Raimon', 0], ['La ribera del río', 10], ['Royal Academy', 50], ['Football Frontier', 150], ['El Raimon de Ares', 350], ['Estadio Victory Road', 700], ['Moscú, final del mundial', 1300], ['Grand Celesta', 2500]]
  .map(([nombre, desde], n) => ({ n, nombre, desde }));
const local = (n, chica) => `/img/campo-${n}${chica ? '-s' : ''}.webp`;
/** Pone un estadio en una imagen, a `w` píxeles de ancho. */
function pon(i, n, w) { i.src = local(n, w < 400); return i; }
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
const lee = () => { try { const o = JSON.parse(localStorage.getItem(CLAVE)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const guarda = (o) => { try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch { /* sin permiso para guardar */ } };
const e = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
/** El fondo. No espera a nadie más de segundo y medio: con una imagen atascada en la página, `load` puede no llegar nunca. */
function pinta(n) {
  document.documentElement.dataset.estadio = n; const c = document.querySelector('.campo'); if (!c || c.dataset.n === String(n)) return; c.dataset.n = n;
  let ya = false; const sigue = () => c.dataset.n === String(n);
  const pide = () => { if (ya || !sigue()) return; ya = true; const i = new Image(); i.alt = ''; i.fetchPriority = 'low'; i.onload = () => { if (sigue()) c.replaceChildren(i); }; i.src = local(n); };
  // las cartas primero: el fondo grande se pide cuando ya está lo demás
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
    const abierto = x.n <= ahora.n, b = e('button', 'estadio'), i = new Image(320, 180); b.type = 'button'; b.disabled = !abierto; b.setAttribute('aria-pressed', String(lee().puesto === x.n)); pon(i, x.n, 320); i.alt = '';
    b.append(i, e('b', '', x.nombre), e('span', '', abierto ? (x.n === ahora.n ? 'El último que has abierto' : 'Abierto') : `Con ${pts(x.desde)}`));
    b.onclick = () => { const g = lee(); g.elegido = x.n === ahora.n ? null : x.n; g.puesto = x.n; guarda(g); pinta(x.n); for (const o of l.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b)); for (const c of document.querySelectorAll('[data-estadio-barra]')) barra(c, x.n); };
    const li = e('li'); li.append(b); l.append(li);
  }
  const act = e('p', 'vit-btns'); act.append(boton('Cerrar', 'btn-quiet', () => d.close())); d.append(act); document.body.append(d); d.showModal();
}
document.addEventListener('click', (x) => { if (x.target.closest('[data-estadio-abre]')) elige(); });
