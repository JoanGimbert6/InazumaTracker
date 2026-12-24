// Lee el código impreso en una carta. Sin DOM salvo canvas: lo usan el escáner y las pruebas.
// Todas las medidas van en anchos de carta (W = lado corto de la carta dentro de la imagen).

// Dónde imprime el código cada familia: [x0, x1] a lo ancho, [y0, y1] desde el borde de abajo, alto de letra.
export const ZONAS = {
  clasica: { x: [.6, 1.02], y: [-.03, .15], h: .0118 },          // serie original y europea: abajo a la derecha
  go: { x: [.45, .76], y: [-.02, .13], h: .0125 },               // GO: dos líneas a la izquierda de BCP
  playca: { x: [0, .5], y: [-.02, .13], h: .0175 },              // Playca: abajo a la izquierda
  clasicaH: { x: [.95, 1.43], y: [-.03, .13], h: .0118 },        // porteros y otras apaisadas
  playcaS: { x: [.95, 1.43], y: [-.03, .13], h: .0175 },         // Playca de mazo especial, apaisadas
};
import { ALTO as HR, ANCHO, directa, probabilidad } from './red.js';
const ALTO = 26; // alto de letra al que se lleva el recorte

function lienzo(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

// Blanco sobre color: el mínimo de los tres canales lo separa de cualquier fondo saturado. Negro sobre color: el máximo.
function contraste(src, x, y, w, h, esc, modo) {
  const c = lienzo(w * esc, h * esc), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data, n = W * H, L = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) L[i] = modo ? 255 - Math.max(d[k], d[k + 1], d[k + 2]) : Math.min(d[k], d[k + 1], d[k + 2]);
  const R = Math.round(ALTO * 1.35), T = W + 1, I = new Float64Array(T * (H + 1)), Q = new Float64Array(T * (H + 1));
  for (let yy = 0; yy < H; yy++) for (let xx = 0, s = 0, q = 0; xx < W; xx++) { const v = L[yy * W + xx]; s += v; q += v * v; I[(yy + 1) * T + xx + 1] = I[yy * T + xx + 1] + s; Q[(yy + 1) * T + xx + 1] = Q[yy * T + xx + 1] + q; }
  const out = new Uint8Array(n);
  for (let yy = 0; yy < H; yy++) {
    const a = Math.max(0, yy - R) * T, b = Math.min(H, yy + R + 1) * T, dy = (b - a) / T;
    for (let xx = 0; xx < W; xx++) {
      const l = Math.max(0, xx - R), r = Math.min(W, xx + R + 1), m = (r - l) * dy;
      const mu = (I[b + r] - I[a + r] - I[b + l] + I[a + l]) / m, sd = Math.sqrt(Math.max(0, (Q[b + r] - Q[a + r] - Q[b + l] + Q[a + l]) / m - mu * mu));
      out[yy * W + xx] = Math.max(0, Math.min(255, ((L[yy * W + xx] - mu) / (sd + 7) - .15) * 170)); // tinta: 255
    }
  }
  return { d: out, W, H };
}

// Manchas de tinta con el tamaño de una letra, un guion o una barra
function manchas({ d, W, H }) {
  const id = new Int32Array(W * H), pila = new Int32Array(W * H), res = [];
  for (let s = 0; s < W * H; s++) {
    if (d[s] < 118 || id[s]) continue;
    let p = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; pila[p++] = s; id[s] = 1;
    while (p) {
      const k = pila[--p], x = k % W, y = (k - x) / W; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = Y * W + X; if (!id[q] && d[q] >= 118) { id[q] = 1; pila[p++] = q; } }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const letra = h > ALTO * .62 && h < ALTO * 1.5 && w < ALTO * 8 && w > 2; // las letras que se tocan salen como una sola mancha
    const guion = h >= 2 && h <= ALTO * .4 && w > ALTO * .18 && w < ALTO * .8 && w > h * 1.1;
    if ((letra || guion) && n > 8) res.push({ x0, x1, y0, y1, w, h, cy: (y0 + y1) / 2, letra });
  }
  return res;
}

// Une manchas vecinas en renglones y devuelve los que pueden ser un código
function renglones(ms) {
  const L = ms.filter((m) => m.letra).sort((a, b) => a.x0 - b.x0), usados = new Set(), out = [];
  for (const m of L) {
    if (usados.has(m)) continue;
    const r = [m]; usados.add(m); let u = m;
    for (;;) {
      const s = L.find((q) => !usados.has(q) && q.x0 > u.x0 && q.x0 - u.x1 < ALTO * 1.45 && Math.abs(q.cy - u.cy) < ALTO * .34 && Math.abs(q.h - u.h) < ALTO * .5);
      if (!s) break; r.push(s); usados.add(s); u = s;
    }
    const x0 = r[0].x0, x1 = r.at(-1).x1, w = x1 - x0;
    if (w < ALTO * 1.3 || w > ALTO * 13) continue;
    // recta por los centros: endereza la inclinación de la mano
    const n = r.length, mx = r.reduce((s, q) => s + (q.x0 + q.x1) / 2, 0) / n, my = r.reduce((s, q) => s + q.cy, 0) / n;
    let sx = 0, sy = 0; for (const q of r) { const X = (q.x0 + q.x1) / 2 - mx; sx += X * X; sy += X * (q.cy - my); }
    const m1 = n > 2 && sx ? Math.max(-.15, Math.min(.15, sy / sx)) : 0, hs = r.map((q) => q.h).sort((a, b) => a - b);
    out.push({ x0, x1, mx, my, pend: m1, h: hs[hs.length >> 1], n });
  }
  return out;
}

// Endereza el renglón y lo deja a 32 de alto, tinta = 1, como en el entrenamiento
function recorte({ d, W, H }, r) {
  const M = Math.round(ALTO * .55), w = Math.round(r.x1 - r.x0 + M * 2.6), h = Math.round(r.h * 1.25 + M * 2), g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    if (Math.abs(y - h / 2) >= r.h * .72) continue;
    for (let x = 0; x < w; x++) {
      const X = Math.round(r.x0 - M * 1.3 + x), Y = Math.round(r.my + r.pend * (X - r.mx) + y - h / 2);
      if (X >= r.x0 - 5 && X <= r.x1 + 5 && X >= 0 && Y >= 0 && X < W && Y < H) g[y * w + x] = d[Y * W + X] / 255;
    }
  }
  const nw = Math.min(ANCHO, Math.max(8, Math.round(w * HR / h))), ancho = Math.min(ANCHO, nw + 8), out = new Float32Array(HR * ancho), ex = w / nw, ey = h / HR;
  const peso = (n, e, tot) => Array.from({ length: n }, (_, i) => { const a = i * e, z = Math.min(tot, a + e), l = []; for (let k = Math.floor(a); k < z; k++) l.push([k, (Math.min(z, k + 1) - Math.max(a, k)) / (z - a)]); return l; });
  const px = peso(nw, ex, w), py = peso(HR, ey, h);
  for (let y = 0; y < HR; y++) for (let x = 0; x < nw; x++) { let s = 0; for (const [j, q] of py[y]) for (const [i, u] of px[x]) s += q * u * g[j * w + i]; out[y * ancho + x] = s; }
  return { linea: out, ancho };
}

// marco: {x, y, w, h} de la carta dentro de src (en píxeles). Devuelve recortes listos para leer.
export function recortes(src, marco, nombre) {
  const z = ZONAS[nombre], W = Math.min(marco.w, marco.h), abajo = marco.y + marco.h, esc = ALTO / (z.h * W), out = [];
  const x = marco.x + z.x[0] * W, w = (z.x[1] - z.x[0]) * W, y = abajo - z.y[1] * W, h = (z.y[1] - z.y[0]) * W;
  for (const modo of [0, 1]) {
    const m = contraste(src, x, y, w, h, esc, modo); m.org = [x, y, esc];
    let rs = renglones(manchas(m)).filter((r) => r.n <= 13 && (r.n > 1 || r.x1 - r.x0 > ALTO * 1.7));
    rs.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)); rs = rs.slice(0, 7);
    if (nombre === 'go') { // las dos líneas van juntas: IG-06 / 025/068
      rs.sort((a, b) => a.my - b.my);
      out.push(...rs.map((r) => ({ modo, r, ...recorte(m, r), org: m.org })));
    } else out.push(...rs.map((r) => ({ modo, r, ...recorte(m, r), org: m.org })));
  }
  return out;
}

// ---- Emparejar lo leído con el catálogo ----
const CONF = { '0O': .15, '0D': .25, '0Q': .2, '1I': .1, '1L': .15, '1/': .5, 'I/': .4, '1T': .5, '1Y': .8, '5S': .15, '8B': .15, '6G': .15, '9G': .4, '2Z': .15, '4A': .4, '3B': .5, '38': .5, '68': .5, '08': .5, '06': .6, '09': .6, '89': .6, '56': .6, '35': .6, '17': .5, '27': .7, 'IT': .4, 'IL': .15, 'PF': .3, 'PR': .4, 'RB': .4, '7/': .5, 'G6': .15, 'GC': .3, 'EF': .3 };
const sub = (a, b) => a === b ? 0 : CONF[a + b] ?? CONF[b + a] ?? 1;
const borra = (a) => a === '-' || a === '/' ? .25 : a === 'A' || a === 'B' ? .4 : .9;
// Coste de encontrar la forma impresa f dentro del texto t (los extremos de t salen casi gratis)
export function coste(f, t) {
  const n = t.length; let ant = new Float64Array(n + 1); for (let j = 1; j <= n; j++) ant[j] = Math.min(ant[j - 1] + .06, .4);
  for (let i = 1; i <= f.length; i++) {
    const a = f[i - 1], act = new Float64Array(n + 1), q = borra(a); act[0] = ant[0] + q;
    for (let j = 1; j <= n; j++) act[j] = Math.min(ant[j - 1] + sub(a, t[j - 1]), ant[j] + q, act[j - 1] + borra(t[j - 1]));
    ant = act;
  }
  let m = Infinity; for (let j = 0; j <= n; j++) m = Math.min(m, ant[j] + Math.min((n - j) * .06, .4));
  return m;
}

// Cómo sale impreso cada código. Las apaisadas y las de dos caras llevan una A detrás del número.
export function impreso(set, num, total) {
  const n2 = num.padStart(2, '0'), n3 = num.padStart(3, '0');
  if (/^EP/.test(set)) return [`${set}-${n3}`];
  if (/^IG-[PA]\d/.test(set)) return [`${set.slice(3)}-${n3}`, `${set}-${n3}`];
  if (/^IG/.test(set)) return [`${n3}/${String(total).padStart(3, '0')}`, `${n3}A/${String(total).padStart(3, '0')}`];
  if (/^(Y|P|TE|FFI)/.test(set)) return [`${set}-${n2}`, `${set}-${n2}A`];
  if (total > 99) return [`${set}${set === 'R2' ? '-' : ''}${n3}/${total}`, `${set}${set === 'R2' ? '-' : ''}${n3}A/${total}`];
  return [`${set}${n2}/${total}`, `${set}${n3}/${total}`, `${set}${n2}A/${total}`, `${set}${n3}A/${total}`];
}
const DOS = (s) => /^IG/.test(s) && !/^IG-[PA]/.test(s); // el set va en una línea y el número en otra
export function indice(cartas) { // cartas: [id, set, num, total]
  const m = new Map();
  for (const [id, set, num, total] of cartas) { const k = set + '|' + num; if (!m.has(k)) m.set(k, { clave: k, set, num, ids: [], formas: impreso(set, num, total), dos: DOS(set) }); m.get(k).ids.push(id); }
  return [...m.values()];
}
const FAMILIA = { clasica: (s) => !/^(IG|EP)/.test(s), clasicaH: (s) => !/^(IG|EP)/.test(s), go: (s) => /^IG/.test(s), playca: (s) => /^EP/.test(s), playcaS: (s) => /^EP/.test(s) };
const mejor = (l, formas) => { let m = -Infinity; for (const f of formas) m = Math.max(m, probabilidad(l.p, f)); return m - l.dir.lp; };

// Lee una zona y devuelve los códigos del catálogo que mejor explican lo impreso.
// ver(lista de recortes) -> log-probabilidades de la red para cada uno. lp: 0 es una lectura perfecta.
export async function leerZona(src, marco, zona, idx, ver) {
  const rs = recortes(src, marco, zona); if (!rs.length) return { textos: [], orden: [], rs };
  const ps = await ver(rs.map(({ linea, ancho }) => ({ linea, ancho })));
  rs.forEach((r, i) => { r.p = ps[i]; r.dir = directa(ps[i]); });
  const suyas = idx.filter((c) => FAMILIA[zona](c.set)), nota = new Map(), pon = (c, lp) => { if (lp > (nota.get(c.clave)?.lp ?? -14)) nota.set(c.clave, { clave: c.clave, set: c.set, num: c.num, ids: c.ids, lp }); };
  for (const b of rs) {
    const t = b.dir.s; if (t.length < 3) continue;
    const cerca = (l) => l.map((c) => [c, Math.min(...c.formas.map((f) => coste(f, t)))]).filter((x) => x[1] < 3).sort((x, y) => x[1] - y[1]);
    for (const [c] of cerca(suyas.filter((c) => !c.dos)).slice(0, 40)) pon(c, mejor(b, c.formas));
    if (zona !== 'go') continue;
    const num = cerca(suyas.filter((c) => c.dos)).slice(0, 220), visto = new Map(); // el mismo 025/068 sale en varias series
    const arriba = rs.filter((a) => a !== b && a.modo === b.modo && b.r.my - a.r.my > ALTO * .7 && b.r.my - a.r.my < ALTO * 2.6 && a.r.x0 < b.r.x1 && b.r.x0 < a.r.x1);
    for (const [c] of num) {
      const k = c.formas[0]; if (!visto.has(k)) visto.set(k, mejor(b, c.formas)); if (visto.get(k) < -12) continue;
      let s = -6; for (const a of arriba) s = Math.max(s, mejor(a, [c.set]));
      pon(c, visto.get(k) + s);
    }
  }
  return { textos: rs.map((r) => r.dir.s), orden: [...nota.values()].sort((a, b) => b.lp - a.lp).slice(0, 8), rs };
}

// De log-probabilidades a confianza: reparte entre candidatos y deja sitio a "no es ninguna"
export function confianza(orden, nada = -8) {
  const m = Math.max(nada, ...orden.map((o) => o.lp)), z = Math.exp(nada - m) + orden.reduce((s, o) => s + Math.exp(o.lp - m), 0);
  return orden.map((o) => ({ ...o, p: Math.exp(o.lp - m) / z }));
}
