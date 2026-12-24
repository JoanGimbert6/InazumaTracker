// Escáner: cámara o foto -> código impreso -> carta del catálogo -> colección
import { indice, leerZona, confianza } from './lector.js';
import { setQty, qty, say, whenSaved } from './app.js';
import { carta3d } from './carta3d.js';

const $ = (s, el = document) => el.querySelector(s);
const caja = $('[data-escaner]'), video = $('video', caja), guia = $('.guia', caja), aviso = $('.esc-aviso', caja), hoja = $('.esc-hoja', caja);
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const IMG = 'https://static.wikia.nocookie.net/inazuma-eleven/images';
const CLASE = { v: 'vendida', o: 'en venta', l: 'estimado por lote', r: 'orientativo' };

/* ---------- motor ---------- */
let cartas = new Map(), idx = [], pend = new Map(), n = 0;
const w = new Worker(caja.dataset.worker, { type: 'module' });
w.onmessage = ({ data }) => { const p = pend.get(data.id); pend.delete(data.id); if (data.error) p?.no(new Error(data.error)); else p?.ok(data.ps); };
w.onerror = () => { for (const p of pend.values()) p.no(new Error('worker')); pend.clear(); };
const pide = (m) => new Promise((ok, no) => { const id = ++n; pend.set(id, { ok, no }); w.postMessage({ id, ...m }); });
const ver = (lineas) => pide({ lineas });
const listo = Promise.all([
  fetch(caja.dataset.cartas).then((r) => r.json()).then((l) => { // [id, set, num, total, nombre, rareza, variante, valor, clase, ruta, version, ancho, alto]
    cartas = new Map(l.map((c) => [c[0], c])); idx = indice(l);
  }), pide({ url: caja.dataset.red }),
]);

/* Prueba todas las zonas de una vez; la buena gana por mucho */
const ZONAS = { v: ['clasica', 'go', 'playca'], h: ['clasicaH', 'playcaS', 'playca'] };
export async function identifica(src, marco) {
  const o = marco.w > marco.h ? 'h' : 'v', nota = new Map(), textos = [];
  for (const z of ZONAS[o]) {
    const r = await leerZona(src, marco, z, idx, ver); textos.push(...r.textos);
    for (const c of r.orden) if ((nota.get(c.clave)?.lp ?? -99) < c.lp) nota.set(c.clave, c);
    if (r.orden[0]?.lp > -1) break; // lectura perfecta: no hace falta mirar más
  }
  return { orden: confianza([...nota.values()].sort((a, b) => b.lp - a.lp).slice(0, 8)), textos };
}

/* ---------- cámara ---------- */
let stream, vivo = false, votos = new Map(), desde = 0, apaisada = false, ultima = '';
const estado = (e) => { caja.dataset.estado = e; };
const di = (t) => { if (aviso.textContent !== t) aviso.textContent = t; };
async function abre() {
  if (!navigator.mediaDevices?.getUserMedia) return estado('foto');
  estado('abriendo'); di('Abriendo la cámara');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    video.srcObject = stream; await video.play(); await listo;
    const cap = stream.getVideoTracks()[0].getCapabilities?.() ?? {}; if (cap.focusMode?.includes('continuous')) stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    $('[data-luz]', caja).hidden = !cap.torch; sigue();
  } catch (e) {
    estado('foto'); say(e.name === 'NotAllowedError' ? 'No has dado permiso a la cámara. Puedes hacer una foto.' : 'No se ha podido abrir la cámara. Puedes hacer una foto.');
  }
}
function cierra() { vivo = false; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; }
function sigue() { votos = new Map(); desde = performance.now(); estado('buscando'); di('Encaja la carta en el marco'); if (!vivo) { vivo = true; bucle(); } }

// De la guía en pantalla a píxeles del vídeo (object-fit: cover)
function marcoVideo() {
  const v = video.getBoundingClientRect(), g = guia.getBoundingClientRect(), k = Math.max(v.width / video.videoWidth, v.height / video.videoHeight);
  const ox = (video.videoWidth * k - v.width) / 2, oy = (video.videoHeight * k - v.height) / 2;
  return { x: (g.x - v.x + ox) / k, y: (g.y - v.y + oy) / k, w: g.width / k, h: g.height / k };
}
async function bucle() {
  while (vivo) {
    const t = performance.now();
    if (caja.dataset.estado === 'buscando' && video.videoWidth && !document.hidden) {
      try { cuenta((await identifica(video, marcoVideo())).orden); } catch (e) { console.warn(e); }
    }
    await new Promise((r) => setTimeout(r, Math.max(60, 260 - (performance.now() - t))));
  }
}
// Varias lecturas seguidas suman; una sola tiene que ser muy clara
function cuenta(orden) {
  if (caja.dataset.estado !== 'buscando') return;
  for (const [k, v] of votos) votos.set(k, { ...v, s: v.s * .75 });
  for (const o of orden) if (o.p > .08) { const v = votos.get(o.clave); votos.set(o.clave, { o, s: (v?.s ?? 0) + o.p * (o.lp > -2.5 ? 1 : .6) }); }
  const top = [...votos.values()].sort((a, b) => b.s - a.s), va = performance.now() - desde;
  if (!top.length || top[0].s < .1) ultima = '';
  if (top[0]?.s > 1.35 && top[0].s > (top[1]?.s ?? 0) * 2.2 && top[0].o.clave !== ultima) return encontrada(top[0].o.ids);
  if (top[0]?.o.clave === ultima) return di('Pasa a la siguiente');
  if (va > 6000) { di('Acércala un poco y evita los reflejos'); if (top.length && va > 9000) { const ids = top.slice(0, 3).flatMap((x) => x.o.ids); desde = performance.now(); return duda(ids); } }
}

/* ---------- foto ---------- */
// Busca la carta: el fondo es lo que se parece al borde de la foto
export function busca(img, W, H) {
  const k = 220 / Math.max(W, H), w1 = Math.round(W * k), h1 = Math.round(H * k), c = document.createElement('canvas'); c.width = w1; c.height = h1;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w1, h1); const d = g.getImageData(0, 0, w1, h1).data;
  const visto = new Uint8Array(w1 * h1), pila = []; for (let x = 0; x < w1; x++) pila.push(x, (h1 - 1) * w1 + x); for (let y = 0; y < h1; y++) pila.push(y * w1, y * w1 + w1 - 1);
  for (const p of pila) visto[p] = 1;
  while (pila.length) { const p = pila.pop(), x = p % w1; for (const q of [x ? p - 1 : -1, x < w1 - 1 ? p + 1 : -1, p - w1, p + w1]) if (q >= 0 && q < w1 * h1 && !visto[q] && Math.abs(d[4 * p] - d[4 * q]) + Math.abs(d[4 * p + 1] - d[4 * q + 1]) + Math.abs(d[4 * p + 2] - d[4 * q + 2]) < 26) { visto[q] = 1; pila.push(q); } }
  const col = Array(w1).fill(0), fil = Array(h1).fill(0); for (let p = 0; p < w1 * h1; p++) if (!visto[p]) { col[p % w1]++; fil[(p / w1) | 0]++; }
  const lim = (a, m) => { let i = 0, j = a.length - 1; while (i < j && a[i] < m) i++; while (j > i && a[j] < m) j--; return [i, j + 1]; };
  const [x0, x1] = lim(col, h1 * .25), [y0, y1] = lim(fil, w1 * .25), r = (x1 - x0) / (y1 - y0);
  return (r > .62 && r < .84) || (r > 1.2 && r < 1.62) ? { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k } : null;
}
export async function deFoto(img, W, H) {
  await listo; const m = [], b = busca(img, W, H); if (b) m.push(b);
  for (const f of [1, .9, .8, .7]) for (const r of [63 / 88, 88 / 63]) { let w2 = W * f, h2 = w2 / r; if (h2 > H * f) { h2 = H * f; w2 = h2 * r; } m.push({ x: (W - w2) / 2, y: (H - h2) / 2, w: w2, h: h2 }); }
  let top = []; for (const x of m) { const { orden } = await identifica(img, x); if ((orden[0]?.lp ?? -99) > (top[0]?.lp ?? -99)) top = orden; if (top[0]?.lp > -1.5 && top[0].p > .9) break; }
  return top;
}
async function foto(file) {
  estado('leyendo'); di('Leyendo la foto');
  try {
    const b = await createImageBitmap(file); let top = await deFoto(b, b.width, b.height);
    if (!top.length || top[0].lp < -9) return nada();
    if (top[0].p > .8 && top[0].lp > -5) encontrada(top[0].ids); else duda(top.slice(0, 3).flatMap((o) => o.ids));
  } catch { nada(); }
}
function nada() { estado('foto'); say('No he podido leer el código. Haz la foto más cerca, con la carta recta y sin brillos.'); }

/* ---------- resultado ---------- */
const precio = (c) => (c[7] == null ? 'Sin precio aún' : eur.format(c[7]));
const codigo = (c) => `${c[1]} ${c[2]}${c[6] ? ` ${c[6]}` : ''}`;
const src = (c, a) => `${IMG}/${c[9]}/revision/latest/scale-to-width-down/${a}?cb=${c[10]}`;
const el = (t, p = {}, ...h) => { const e = Object.assign(document.createElement(t), p); e.append(...h); return e; };
let sesion = [];
function suma(id, extra) {
  const c = cartas.get(id); setQty(id, qty(id) + 1, extra); sesion.push(id); ultima = `${c[1]}|${c[2]}`; navigator.vibrate?.(30); pintaSesion();
}
function pintaSesion() {
  const v = sesion.reduce((a, id) => a + (cartas.get(id)[7] ?? 0), 0); const b = $('[data-sesion]', caja); b.hidden = !sesion.length;
  b.replaceChildren(el('b', { textContent: sesion.length === 1 ? '1 carta' : `${sesion.length} cartas` }), ` ${eur.format(v)}`);
}
function encontrada(ids) {
  if (ids.length > 1) return duda(ids, 'Esta carta tiene varias versiones. ¿Cuál es la tuya?');
  const c = cartas.get(ids[0]); navigator.vibrate?.(20);
  if ($('[data-directo]', caja)?.checked) { suma(c[0]); say(`${c[4]}, ${codigo(c)}: añadida.`, () => { setQty(c[0], qty(c[0]) - 1); sesion.splice(sesion.lastIndexOf(c[0]), 1); pintaSesion(); }); votos = new Map(); desde = performance.now(); if (!stream) estado('foto'); return; }
  estado('hallada'); const t = qty(c[0]);
  const mas = el('button', { type: 'button', className: 'btn btn-bolt', textContent: t ? 'Añadir otra' : 'Añadir a mi colección' }), no = el('button', { type: 'button', className: 'btn btn-quiet', textContent: 'No es esta' });
  mas.onclick = () => { suma(c[0]); say(`${c[4]}: tienes ${qty(c[0])}.`); vuelve(); }; no.onclick = () => { ultima = `${c[1]}|${c[2]}`; a_mano(); };
  const v = carta3d({ src: src(c, 480), w: c[11], h: c[12], rar: c[5], alt: `Carta ${c[4]}`, entra: true });
  hoja.replaceChildren(v, el('div', { className: 'esc-datos' }, el('h2', { tabIndex: -1 }, el('a', { href: `/carta/${c[0]}`, textContent: c[4] })), el('p', { className: 'where', textContent: codigo(c) }),
    el('p', { className: 'price' }, el('b', { textContent: precio(c) }), ' ', el('span', { textContent: CLASE[c[8]] ?? '' })), el('p', { className: 'esc-tengo', textContent: t ? `Ya tienes ${t}` : 'No la tenías' }), el('div', { className: 'esc-act' }, mas, no)));
  $('h2', hoja).focus({ preventScroll: true });
}
function duda(ids, titulo = '¿Es alguna de estas?') {
  estado('duda');
  const l = el('ul', { className: 'esc-op' }, ...ids.slice(0, 4).map((id) => { const c = cartas.get(id), b = el('button', { type: 'button' }, el('img', { src: src(c, 200), alt: '', referrerPolicy: 'no-referrer' }), el('b', { textContent: c[4] }), el('span', { textContent: codigo(c) })); b.onclick = () => encontrada([id]); return el('li', {}, b); }));
  const no = el('button', { type: 'button', className: 'btn btn-quiet', textContent: 'Ninguna' }); no.onclick = a_mano;
  hoja.replaceChildren(el('div', { className: 'esc-datos' }, el('h2', { tabIndex: -1, textContent: titulo }), l, el('div', { className: 'esc-act' }, no))); $('h2', hoja).focus({ preventScroll: true });
}
function a_mano() {
  estado('mano'); const q = el('input', { type: 'search', id: 'esc-q', autocomplete: 'off', placeholder: '3-1 42, IG-06 025, Mark' }), l = el('ul', { className: 'esc-op' }), otra = el('button', { type: 'button', className: 'btn btn-quiet', textContent: 'Volver a escanear' });
  const pl = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); otra.onclick = vuelve;
  q.oninput = () => { const p = pl(q.value).split(' ').filter(Boolean); const r = p.length ? [...cartas.values()].filter((c) => { const t = ` ${pl(`${c[1]} ${c[2]} ${c[4]}`)}`; return p.every((x) => t.includes(` ${x}`) || t.includes(` 0${x}`)); }).slice(0, 4) : [];
    l.replaceChildren(...r.map((c) => { const b = el('button', { type: 'button' }, el('img', { src: src(c, 200), alt: '', referrerPolicy: 'no-referrer' }), el('b', { textContent: c[4] }), el('span', { textContent: codigo(c) })); b.onclick = () => encontrada([c[0]]); return el('li', {}, b); })); };
  hoja.replaceChildren(el('div', { className: 'esc-datos' }, el('h2', { textContent: 'Escribe el código o el nombre' }), el('label', { htmlFor: 'esc-q', className: 'vh', textContent: 'Código o nombre' }), q, l, el('div', { className: 'esc-act' }, otra))); q.focus();
}
function vuelve() { hoja.replaceChildren(); if (stream) sigue(); else estado('foto'); }

/* ---------- botones ---------- */
caja.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if ('abrir' in b.dataset) abre();
  if ('girar' in b.dataset) { apaisada = !apaisada; caja.classList.toggle('es-h', apaisada); b.setAttribute('aria-pressed', apaisada); votos = new Map(); desde = performance.now(); }
  if ('luz' in b.dataset) { const on = b.getAttribute('aria-pressed') !== 'true'; stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => b.setAttribute('aria-pressed', on)).catch(() => {}); }
  if ('mano' in b.dataset) a_mano();
});
for (const f of caja.querySelectorAll('input[type=file]')) f.onchange = () => { if (f.files[0]) foto(f.files[0]); f.value = ''; };
addEventListener('pagehide', cierra);
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { cierra(); estado('pausa'); } });
if (!navigator.mediaDevices?.getUserMedia) estado('foto');
window.escaner = { deFoto, listo }; // para las pruebas
