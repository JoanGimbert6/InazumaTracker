// Fotos propias de las cartas. Viven solo en este navegador (IndexedDB) y sustituyen al escaneo del catálogo en toda la app.
//
// Para el escáner:   import { guardaFoto, endereza } from './fotos.js';
//                    await guardaFoto('IG-08-005', await endereza(foto, esquinas));
// Cada registro es   { id, blob, w, h, fecha }   con id = el de la carta en el catálogo.
const BD = 'inazumatracker-fotos', ALMACEN = 'fotos';
let abierta;
const bd = () => (abierta ??= new Promise((ok, no) => {
  const r = indexedDB.open(BD, 1); r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('bloqueada'));
}).catch((e) => { abierta = null; throw e; }));
const pide = async (modo, f) => { const t = (await bd()).transaction(ALMACEN, modo); const r = f(t.objectStore(ALMACEN)); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };

const urls = new Map();
const suelta = (id) => { const u = urls.get(id); if (u) { URL.revokeObjectURL(u.url); urls.delete(id); } };
/** Los ids que tienen foto propia. Vacío si el navegador no deja guardar. */
export const conFoto = () => pide('readonly', (a) => a.getAllKeys()).then((l) => new Set(l)).catch(() => new Set());
/** { url, w, h } de la foto propia de una carta, o null. */
export async function fotoDe(id) {
  if (urls.has(id)) return urls.get(id);
  const f = await pide('readonly', (a) => a.get(id)).catch(() => null); if (!f) return null;
  const u = { url: URL.createObjectURL(f.blob), w: f.w, h: f.h }; urls.set(id, u); return u;
}
/** Guarda la foto de una carta, ya recortada. Acepta un canvas o un blob de imagen. */
export async function guardaFoto(id, foto) {
  const lienzo = foto instanceof Blob ? null : foto; const blob = lienzo ? await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.92)) : foto;
  let w = lienzo?.width, h = lienzo?.height; if (!lienzo) { const b = await createImageBitmap(blob); w = b.width; h = b.height; b.close(); }
  await pide('readwrite', (a) => a.put({ id, blob, w, h, fecha: new Date().toISOString().slice(0, 10) })); suelta(id); avisa(id); return fotoDe(id);
}
export async function quitaFoto(id) { await pide('readwrite', (a) => a.delete(id)); suelta(id); avisa(id); }
const avisa = (id) => document.dispatchEvent(new CustomEvent('foto-propia', { detail: { id } }));

/** Pone las fotos propias en las cartas de `raiz` (cualquier elemento con data-foto="id"). */
export async function pintaFotos(raiz = document) {
  const huecos = [...raiz.querySelectorAll('[data-foto]')]; if (!huecos.length) return; const hay = await conFoto(); if (!hay.size) return;
  await Promise.all(huecos.filter((x) => hay.has(x.dataset.foto)).map(async (x) => { const f = await fotoDe(x.dataset.foto); if (f) pon(x, f); }));
}
export function pon(hueco, f) {
  const img = hueco.querySelector('.c3d-frente img') ?? hueco.querySelector('img'); if (!img) return;
  delete img.dataset.src; delete img.dataset.srcset; img.removeAttribute('srcset'); img.removeAttribute('sizes'); img.hidden = false; hueco.classList.remove('is-broken'); hueco.dataset.mia = ''; img.src = f.url;
  if (hueco.classList.contains('c3d')) { hueco.dataset.talla = 'g'; hueco.querySelector('.c3d-talla').setAttribute('viewBox', `0 0 ${f.w} ${f.h}`); }
}

/* ---------- recorte ---------- */
const LARGO = 1400, CORTO = Math.round((LARGO * 63) / 88);
// Matriz que lleva el rectángulo w x h a las cuatro esquinas (arriba izquierda, arriba derecha, abajo derecha, abajo izquierda)
function matriz([a, b, c, d], w, h) {
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y, dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y, q = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / q, k = (dx1 * sy - sx * dy1) / q;
  return [(b.x - a.x + g * b.x) / w, (d.x - a.x + k * d.x) / h, a.x, (b.y - a.y + g * b.y) / w, (d.y - a.y + k * d.y) / h, a.y, g / w, k / h];
}
/** Endereza la carta que hay entre cuatro esquinas de una foto (en píxeles de la foto) y la devuelve en un canvas con proporción de carta. */
export async function endereza(foto, esquinas) {
  const [a, b, c, d] = esquinas; const lado = (p, q) => Math.hypot(p.x - q.x, p.y - q.y); const ancho = (lado(a, b) + lado(d, c)) / 2, alto = (lado(a, d) + lado(b, c)) / 2; const tumbada = ancho > alto;
  const k = Math.min(1, Math.max(ancho, alto) / LARGO); const W = Math.round((tumbada ? LARGO : CORTO) * k), H = Math.round((tumbada ? CORTO : LARGO) * k); // sin inventar píxeles que la foto no tiene
  const o = document.createElement('canvas'); o.width = foto.naturalWidth ?? foto.videoWidth ?? foto.width; o.height = foto.naturalHeight ?? foto.videoHeight ?? foto.height; const og = o.getContext('2d', { willReadFrequently: true }); og.drawImage(foto, 0, 0);
  const s = og.getImageData(0, 0, o.width, o.height), src = s.data, sw = o.width, sh = o.height; const r = document.createElement('canvas'); r.width = W; r.height = H; const rg = r.getContext('2d'), out = rg.createImageData(W, H), dst = out.data; const m = matriz(esquinas, W, H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const u = x + 0.5, v = y + 0.5, z = m[6] * u + m[7] * v + 1; let px = (m[0] * u + m[1] * v + m[2]) / z - 0.5, py = (m[3] * u + m[4] * v + m[5]) / z - 0.5;
    px = Math.max(0, Math.min(sw - 1.001, px)); py = Math.max(0, Math.min(sh - 1.001, py)); const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, p = (y0 * sw + x0) * 4, e = p + sw * 4;
    for (let n = 0; n < 3; n++) dst[i + n] = (src[p + n] * (1 - fx) + src[p + 4 + n] * fx) * (1 - fy) + (src[e + n] * (1 - fx) + src[e + 4 + n] * fx) * fy;
    dst[i + 3] = 255;
  }
  rg.putImageData(out, 0, 0); return r;
}

const el = (t, c, p = {}, ...h) => { const e = Object.assign(document.createElement(t), { className: c, ...p }); e.append(...h); return e; };
/** Las esquinas de una carta encerrada en un marco recto, empezando por la de arriba a la izquierda DE LA CARTA.
 * giro: 1 si es apaisada y está de pie con su parte de arriba a la izquierda de la foto, -1 si la tiene a la derecha. */
export function esquinasDe({ x, y, w, h }, giro = 0) { const a = { x, y }, b = { x: x + w, y }, c = { x: x + w, y: y + h }, d = { x, y: y + h }; return giro === 1 ? [d, a, b, c] : giro === -1 ? [b, c, d, a] : [a, b, c, d]; }
/** Acerca unas esquinas aproximadas a los bordes de verdad de la carta. `d` son píxeles RGBA. En cada lado busca el cambio de color
 * más de fuera, traza la recta en la que coinciden más puntos y cruza las cuatro. Si algún lado no se ve claro, null. */
export function ajustaBordes(d, w, h, esquinas) {
  const corto = Math.min(...esquinas.map((p, i) => Math.hypot(p.x - esquinas[(i + 1) % 4].x, p.y - esquinas[(i + 1) % 4].y))), R = Math.round(corto * 0.09), cx = esquinas.reduce((a, p) => a + p.x, 0) / 4, cy = esquinas.reduce((a, p) => a + p.y, 0) / 4; const rectas = [];
  const media = (x, y, nx, ny) => { let r = 0, g = 0, b = 0; for (let k = 2; k < 5; k++) { const X = Math.max(0, Math.min(w - 1, Math.round(x + nx * k))), Y = Math.max(0, Math.min(h - 1, Math.round(y + ny * k))), i = (Y * w + X) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; } return [r / 3, g / 3, b / 3]; };
  for (let l = 0; l < 4; l++) {
    const p = esquinas[l], q = esquinas[(l + 1) % 4], L = Math.hypot(q.x - p.x, q.y - p.y); let nx = -(q.y - p.y) / L, ny = (q.x - p.x) / L; if ((cx - p.x) * nx + (cy - p.y) * ny < 0) { nx = -nx; ny = -ny; } // hacia dentro
    const pts = []; for (let i = 0; i < 36; i++) {
      const t = 0.12 + (0.76 * i) / 35, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t, c = [];
      for (let s = -R; s <= R; s++) { const a = media(x + nx * s, y + ny * s, -nx, -ny), b = media(x + nx * s, y + ny * s, nx, ny); c.push(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])); }
      const max = Math.max(...c); if (max < 40) continue; let s = c.findIndex((v) => v > Math.max(40, max * 0.25)); // el borde de fuera, aunque el de dentro contraste más
      while (c[s + 1] > c[s]) s++; pts.push([t * L, s - R]);
    }
    let mejor = []; for (let i = 0; i < pts.length; i++) for (let j = i + 6; j < pts.length; j++) { const m = (pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]); if (Math.abs(m) > 0.2) continue; const n = pts[i][1] - m * pts[i][0], dentro = pts.filter((z) => Math.abs(z[1] - m * z[0] - n) <= 1.3); if (dentro.length > mejor.length) mejor = dentro; }
    if (mejor.length < 18) return null; const N = mejor.length, sx = mejor.reduce((a, z) => a + z[0], 0) / N, sy = mejor.reduce((a, z) => a + z[1], 0) / N, m = mejor.reduce((a, z) => a + (z[0] - sx) * (z[1] - sy), 0) / mejor.reduce((a, z) => a + (z[0] - sx) ** 2, 0), n = sy - m * sx;
    const en = (u) => ({ x: p.x + ((q.x - p.x) / L) * u + nx * (m * u + n), y: p.y + ((q.y - p.y) / L) * u + ny * (m * u + n) }); rectas.push([en(0), en(L)]);
  }
  const cruce = ([a, b], [c, e]) => { const x1 = b.x - a.x, y1 = b.y - a.y, x2 = e.x - c.x, y2 = e.y - c.y, k = ((c.x - a.x) * y2 - (c.y - a.y) * x2) / (x1 * y2 - y1 * x2); return { x: a.x + x1 * k, y: a.y + y1 * k }; };
  const r = [3, 0, 1, 2].map((l, i) => cruce(rectas[l], rectas[i])); return r.every((p, i) => Math.hypot(p.x - esquinas[i].x, p.y - esquinas[i].y) < R * 2) ? r : null;
}
/** Lo mismo sobre un canvas, a tamaño reducido para que sea inmediato. Si no lo ve claro devuelve las esquinas que le dieron. */
export function afina(lienzo, esquinas) {
  const k = Math.min(1, 800 / Math.max(lienzo.width, lienzo.height)), c = document.createElement('canvas'); c.width = Math.round(lienzo.width * k); c.height = Math.round(lienzo.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(lienzo, 0, 0, c.width, c.height);
  return ajustaBordes(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, esquinas.map((p) => ({ x: p.x * k, y: p.y * k })))?.map((p) => ({ x: p.x / k, y: p.y / k })) ?? esquinas;
}
/** Abre una foto para marcar las cuatro esquinas de la carta. `esquinas`, si se sabe por dónde anda, es de donde se parte. Devuelve el canvas enderezado, o null si se cancela. */
export async function recorta(archivo, { apaisada = false, esquinas } = {}) {
  const mapa = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); const k = Math.min(1, 3000 / Math.max(mapa.width, mapa.height));
  const lienzo = el('canvas', 'recorte-foto', { width: Math.round(mapa.width * k), height: Math.round(mapa.height * k) }); lienzo.getContext('2d').drawImage(mapa, 0, 0, lienzo.width, lienzo.height); mapa.close();
  const W = lienzo.width, H = lienzo.height, r = apaisada ? 88 / 63 : 63 / 88; let w = W * 0.8, h = w / r; if (h > H * 0.86) { h = H * 0.86; w = h * r; }
  const P = esquinas ? esquinas.map((p) => ({ x: Math.max(0, Math.min(W, p.x * k)), y: Math.max(0, Math.min(H, p.y * k)) })) : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: W / 2 + (a * w) / 2, y: H / 2 + (b * h) / 2 }));
  const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'recorte-linea'); svg.setAttribute('aria-hidden', 'true'); const sombra = document.createElementNS(NS, 'path'), linea = document.createElementNS(NS, 'path'); sombra.setAttribute('class', 'fuera'); linea.setAttribute('class', 'borde'); svg.append(sombra, linea);
  const asas = ['arriba a la izquierda', 'arriba a la derecha', 'abajo a la derecha', 'abajo a la izquierda'].map((t) => { const b = el('button', 'recorte-asa', { type: 'button' }); b.setAttribute('aria-label', `Esquina ${t}. Se mueve con las flechas.`); return b; });
  const pinta = () => { const d = `M${P.map((p) => `${p.x} ${p.y}`).join('L')}Z`; linea.setAttribute('d', d); sombra.setAttribute('d', `M0 0H${W}V${H}H0Z${d}`); asas.forEach((a, i) => { a.style.left = `${(P[i].x / W) * 100}%`; a.style.top = `${(P[i].y / H) * 100}%`; }); };
  const mueve = (i, x, y) => { P[i] = { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)) }; pinta(); };
  const marco = el('div', 'recorte-marco', {}, lienzo, svg, ...asas); marco.style.aspectRatio = `${W} / ${H}`; marco.style.setProperty('--r', W / H);
  asas.forEach((a, i) => {
    a.addEventListener('pointerdown', (e) => { e.preventDefault(); a.focus(); a.setPointerCapture(e.pointerId); });
    a.addEventListener('pointermove', (e) => { if (!a.hasPointerCapture(e.pointerId)) return; const c = marco.getBoundingClientRect(); mueve(i, ((e.clientX - c.x) / c.width) * W, ((e.clientY - c.y) / c.height) * H); });
    a.addEventListener('keydown', (e) => { const n = (e.shiftKey ? 20 : 4) * (W / 1000); const v = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key]; if (v) { e.preventDefault(); mueve(i, P[i].x + v[0], P[i].y + v[1]); } });
  });
  pinta();
  return new Promise((fin) => {
    const no = el('button', 'btn btn-quiet', { type: 'button', textContent: 'Cancelar' }), si = el('button', 'btn btn-bolt', { type: 'button', textContent: 'Usar esta foto' }); let sale = null;
    const d = el('dialog', 'recorte', {}, el('div', 'recorte-cab', {}, el('h2', '', { textContent: 'Ajusta las cuatro esquinas' }), el('p', '', { textContent: 'Lleva cada punto a una esquina de la carta. La foto se queda en este navegador.' })), el('div', 'recorte-zona', {}, marco), el('div', 'recorte-pie', {}, no, si));
    d.setAttribute('aria-label', 'Recortar la foto'); no.onclick = () => d.close(); si.onclick = async () => { si.disabled = true; si.textContent = 'Preparando'; await new Promise((r2) => setTimeout(r2, 30)); sale = await endereza(lienzo, P); d.close(); };
    d.addEventListener('close', () => { d.remove(); fin(sale); }); document.body.append(d); d.showModal(); asas[0].focus();
  });
}
