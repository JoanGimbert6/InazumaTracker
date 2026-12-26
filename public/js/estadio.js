// El estadio de fondo sube con la colección. Aquí están el orden, los puntos y el panel para elegirlo.
// Las imágenes grandes salen de la wiki, como las cartas. Si no llegan, y en los que no tienen, valen las de public/img/campo-N.webp.
// Cada carta distinta vale 1 punto y cada expansión completa, 50 más.
export const ESTADIOS = [
  ['Instituto Raimon', 0, '0/00/%28IE_%28001%29%29_Raimon%27s_Main_Building.png', 20260628144235], ['La ribera del río', 10, 'a/ad/%28IE_%28003%29%29_Riverbank.png', 20260628115214],
  ['Royal Academy', 50], ['Football Frontier', 150, 'e/ec/%28VR%29_Football_Frontier_Stadium.png', 20260709215237],
  ['El Raimon de Ares', 350, '9/9c/Raimon_%28school%29_%28Ares%29.png', 20160728204300], ['Camino Imperial', 700, '9/90/%28CS%29_Holy_Road_Stadium.png', 20230720120828],
  ['Moscú, final del mundial', 1300, '9/94/%28VR%29_Moscow_at_Night_Route_Bay_Main_Stadium.png', 20260708114435], ['Grand Celesta', 2500],
].map(([nombre, desde, ruta, ver], n) => ({ n, nombre, desde, ruta, ver }));
const local = (n, chica) => `/img/campo-${n}${chica ? '-s' : ''}.webp`;
/** Pone un estadio en una imagen, a `w` píxeles de ancho, y si no llega usa la copia propia. */
function pon(i, n, w) {
  const { ruta, ver } = ESTADIOS[n]; i.referrerPolicy = 'no-referrer'; i.onerror = () => { i.onerror = null; i.src = local(n, w < 400); };
  i.src = ruta ? `https://static.wikia.nocookie.net/inazuma-eleven/images/${ruta}/revision/latest/scale-to-width-down/${w}?cb=${ver}` : local(n, w < 400); return i;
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
const lee = () => { try { const o = JSON.parse(localStorage.getItem(CLAVE)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const guarda = (o) => { try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch { /* sin permiso para guardar */ } };
const e = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
/** El fondo: aparece cuando ya está cargado, encima del color de cada estadio. */
function pinta(n) {
  document.documentElement.dataset.estadio = n; const c = document.querySelector('.campo'); if (!c || c.dataset.n === String(n)) return; c.dataset.n = n;
  const i = new Image(); i.alt = ''; i.fetchPriority = 'low'; i.onload = () => { if (c.dataset.n === String(n)) c.replaceChildren(i); }; const w = Math.min(2200, Math.max(1280, innerWidth * Math.min(devicePixelRatio, 1.5))) | 0;
  // las cartas primero: el fondo se pide cuando ya está lo demás
  if (document.readyState === 'complete') pon(i, n, w); else addEventListener('load', () => pon(i, n, w), { once: true });
}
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
