// Ve la carta entera: busca sus cuatro esquinas, la endereza y compara su dibujo con los de las cartas conocidas.
// Sin DOM: recibe píxeles RGBA {d, w, h}. Entrenado en entrena/ojo.py, que usa los mismos tamaños y la misma forma de recortar.
import { abre, pasa } from './red.js';
const LM = 128, AH = 96, HH = 128;

/** huellas.bin: {d, c: [códigos de cada una, separados por espacios si varias cartas llevan el mismo dibujo]} y 8 bits por número */
export function abreHuellas(b) {
  const n = new DataView(b).getUint32(0, true), { d, c } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), q = new Int8Array(b, 4 + n, d * c.length), v = new Float32Array(q.length);
  for (let i = 0; i < c.length; i++) { let s = 0; for (let k = 0; k < d; k++) s += q[i * d + k] ** 2; s = Math.sqrt(s) || 1; for (let k = 0; k < d; k++) v[i * d + k] = q[i * d + k] / s; }
  return { d, claves: c, v };
}
export async function cargaOjo(base) { const [m, h, g] = await Promise.all(['marco', 'huella', 'huellas'].map(async (f) => { const r = await fetch(base[f]); if (!r.ok) throw new Error(`${f} ${r.status}`); return r.arrayBuffer(); })); const conocidas = abreHuellas(g); return { marco: abre(m), huella: abre(h), conocidas, sabidas: new Set(conocidas.claves.flatMap((c) => c.split(' '))) }; }

/** Homografía que lleva los puntos a[i] a b[i] (cuatro y cuatro) */
export function homografia(a, b) {
  const M = []; for (let i = 0; i < 4; i++) { const [x, y] = a[i], [u, v] = b[i]; M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
  for (let i = 0; i < 8; i++) { let p = i; for (let r = i; r < 8; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; if (Math.abs(M[i][i]) < 1e-12) return null; for (let r = 0; r < 8; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 9; c++) M[r][c] -= f * M[i][c]; } }
  return [...M.map((r, i) => r[8] / r[i]), 1];
}
export const lleva = (h, x, y) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; };
/** Busca y compara. Si el dibujo no convence, puede ser que haya encajado mal la carta: se empieza otra vez desde más cerca. partes: desde dónde empezar */
const PARTES = [1, .72, .52];
export function reconoce(im, ojo, { giro, intento = 0, todas = false } = {}) {
  let mejor = null;
  for (const k of todas ? [0, 1, 2] : [intento % 3]) {
    const { q, p } = localiza(im, ojo.marco, PARTES[k]); if (p < .5) { mejor ??= { p, orden: [] }; continue; }
    let c = compara(im, q, ojo, giro == null ? undefined : [giro]); if (giro != null && c.orden[0].s < .6) c = compara(im, q, ojo);
    if (c.orden[0].s < .6) { const e = compara(im, q, ojo, [4, 5, 6, 7]); if (e.orden[0].s > .62) c = e; } // hay cámaras que dan la imagen en espejo
    if (!mejor?.orden.length || c.orden[0].s > mejor.orden[0].s) mejor = { p, ...c }; if (c.orden[0].s > .7) break;
  }
  return mejor;
}
/** Copia deformada de w x h, en tres planos de -0,5 a 0,5. Cada punto promedia las muestras que le tocan si se reduce. */
function deforma({ d, w: W, h: H }, f, w, h, reduce) {
  const n = Math.max(1, Math.min(6, Math.round(reduce))), o = new Float32Array(3 * w * h), k = 1 / (n * n * 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let a = 0; a < n; a++) for (let c = 0; c < n; c++) {
      let [X, Y] = f(x + (c + .5) / n, y + (a + .5) / n); X = Math.max(0, Math.min(W - 1.001, X - .5)); Y = Math.max(0, Math.min(H - 1.001, Y - .5));
      const i = X | 0, j = Y | 0, u = X - i, v = Y - j, p = 4 * (j * W + i), q = p + 4 * W, s = (1 - u) * (1 - v), t = u * (1 - v), m = (1 - u) * v, z = u * v;
      r += s * d[p] + t * d[p + 4] + m * d[q] + z * d[q + 4]; g += s * d[p + 1] + t * d[p + 5] + m * d[q + 1] + z * d[q + 5]; b += s * d[p + 2] + t * d[p + 6] + m * d[q + 2] + z * d[q + 6];
    }
    const i = y * w + x; o[i] = r * k - .5; o[i + w * h] = g * k - .5; o[i + 2 * w * h] = b * k - .5;
  }
  return o;
}
const media = (q) => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const caja = (q) => Math.max(...[0, 1].map((k) => Math.max(...q.map((p) => p[k])) - Math.min(...q.map((p) => p[k]))));
/** Esquinas de la carta en píxeles de la imagen y hasta qué punto se ve una (de 0 a 1). Primero mira la imagen entera (o solo
 *  una parte del centro: de 0 a 1) y luego de cerca. */
export function localiza(im, marco, parte = 1, cerca = 2) {
  let l = Math.max(im.w, im.h) * parte, x = (im.w - l) / 2, y = (im.h - l) / 2, p = 1, q;
  for (let k = 0; k <= cerca; k++) {
    const e = l / LM, r = pasa(marco, { d: deforma(im, (a, b) => [x + a * e, y + b * e], LM, LM, e), c: 3, h: LM, w: LM }).d; p = Math.min(p, 1 / (1 + Math.exp(-r[8])));
    q = [0, 1, 2, 3].map((i) => [x + r[2 * i] * l, y + r[2 * i + 1] * l]); const [a, b] = media(q); l = Math.max(16, caja(q) * 1.3); x = a - l / 2; y = b - l / 2;
  }
  return { q, p };
}
/** Compara el dibujo con los conocidos en los cuatro giros (del 4 al 7, vistos en un espejo). -> {giro, esq: esquinas desde la de arriba a la izquierda de la carta, orden: [{clave, s}]}, s de -1 a 1 */
export function compara(im, q, { huella, conocidas: { d, claves, v } }, giros = [0, 1, 2, 3], cuantas = 6) {
  let mejor = { giro: 0, orden: [] };
  for (const g of giros) {
    const e = q.map((_, i) => q[g < 4 ? (i + 4 - g) % 4 : (g - i + 5) % 4]), h = homografia([[0, 0], [AH, 0], [AH, HH], [0, HH]], e); if (!h) continue;
    const r = pasa(huella, { d: deforma(im, (x, y) => lleva(h, x, y), AH, HH, dist(e[0], e[1]) / AH), c: 3, h: HH, w: AH }).d; let n = 0; for (const t of r) n += t * t; n = Math.sqrt(n) || 1;
    const nota = new Map(); for (let i = 0; i < claves.length; i++) { let s = 0; for (let k = 0; k < d; k++) s += v[i * d + k] * r[k]; s /= n; if (s > (nota.get(claves[i]) ?? -1)) nota.set(claves[i], s); }
    const o = [...nota].sort((a, b) => b[1] - a[1]).slice(0, cuantas).map(([clave, s]) => ({ clave, s })); if (o[0]?.s > (mejor.orden[0]?.s ?? -2)) mejor = { giro: g, esq: e, orden: o };
  }
  return mejor;
}
/** Cómo se ve la carta: luz media (0 a 255) y parte quemada por un brillo (0 a 1) */
export function estadoDe({ d, w, h }, esq) {
  const m = homografia([[0, 0], [1, 0], [1, 1], [0, 1]], esq); let luz = 0, brillo = 0, n = 0; if (!m) return { luz: 0, brillo: 0 };
  for (let y = 0; y < 40; y++) for (let x = 0; x < 30; x++) { const [X, Y] = lleva(m, (x + .5) / 30, (y + .5) / 40), i = 4 * ((Y | 0) * w + (X | 0)); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; n++; luz += .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]; if (Math.min(d[i], d[i + 1], d[i + 2]) > 250) brillo++; }
  return { luz: luz / (n || 1), brillo: brillo / (n || 1) };
}
