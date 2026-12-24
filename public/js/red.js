// Red que lee una línea de código impresa en la carta. Entrenada en entrena/, pesa unos 60 KB y corre en el propio móvil.
export const ABC = '0123456789-/IGSEPRYFTABD';
export const ALTO = 32, ANCHO = 192;

export async function cargar(url) {
  const b = await (await fetch(url)).arrayBuffer(), n = new DataView(b).getUint32(0, true);
  const cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))); let p = 4 + n;
  return cab.map((l) => {
    if (l.t !== 'conv') return l;
    const [o, i, kh, kw] = l.k, tam = o * i * kh * kw, q = new Int8Array(b, p, tam), w = new Float32Array(tam); p += tam;
    for (let c = 0, j = 0; c < o; c++) for (let e = 0; e < tam / o; e++, j++) w[j] = q[j] * l.esc[c];
    return { ...l, w, b: Float32Array.from(l.b) };
  });
}

function conv(x, l) { // x: {d, c, h, w}
  const [o, , kh, kw] = l.k, [ph, pw] = l.p, H = x.h + 2 * ph - kh + 1, W = x.w + 2 * pw - kw + 1, out = new Float32Array(o * H * W);
  for (let c = 0, j = 0; c < o; c++) {
    const O = c * H * W;
    for (let i = 0; i < x.c; i++) for (let a = 0; a < kh; a++) for (let b = 0; b < kw; b++, j++) {
      const v = l.w[j]; if (!v) continue;
      const x0 = Math.max(0, pw - b), x1 = Math.min(W, x.w + pw - b);
      for (let y = 0; y < H; y++) {
        const yy = y + a - ph; if (yy < 0 || yy >= x.h) continue;
        const s = (i * x.h + yy) * x.w + b - pw, t = O + y * W;
        for (let q = x0; q < x1; q++) out[t + q] += v * x.d[s + q];
      }
    }
    const sesgo = l.b[c]; for (let q = O; q < O + H * W; q++) { const v = out[q] + sesgo; out[q] = l.relu && v < 0 ? 0 : v; }
  }
  return { d: out, c: o, h: H, w: W };
}
function maximo(x, [kh, kw]) {
  const H = (x.h / kh) | 0, W = (x.w / kw) | 0, out = new Float32Array(x.c * H * W);
  for (let c = 0, t = 0; c < x.c; c++) for (let y = 0; y < H; y++) for (let q = 0; q < W; q++, t++) {
    let m = -Infinity; for (let a = 0; a < kh; a++) for (let b = 0; b < kw; b++) { const v = x.d[(c * x.h + y * kh + a) * x.w + q * kw + b]; if (v > m) m = v; }
    out[t] = m;
  }
  return { d: out, c: x.c, h: H, w: W };
}

// linea: Float32Array de 32 x ancho, tinta = 1. Devuelve log-probabilidades por columna: {T, C, d}
export function leer(red, linea, ancho) {
  let x = { d: linea, c: 1, h: ALTO, w: ancho };
  for (const l of red) x = l.t === 'conv' ? conv(x, l) : maximo(x, l.k);
  const T = x.w, C = x.c, d = new Float32Array(T * C);
  for (let t = 0; t < T; t++) {
    let m = -Infinity, s = 0; for (let c = 0; c < C; c++) m = Math.max(m, x.d[c * T + t]);
    for (let c = 0; c < C; c++) s += Math.exp(x.d[c * T + t] - m);
    const z = m + Math.log(s); for (let c = 0; c < C; c++) d[t * C + c] = x.d[c * T + t] - z;
  }
  return { T, C, d };
}

// Lectura directa, sin saber qué códigos existen, y su log-probabilidad
export function directa({ T, C, d }) {
  let s = '', u = 0, lp = 0;
  for (let t = 0; t < T; t++) { let m = 0; for (let c = 1; c < C; c++) if (d[t * C + c] > d[t * C + m]) m = c; lp += d[t * C + m]; if (m && m !== u) s += ABC[m - 1]; u = m; }
  return { s, lp };
}

// log P(texto | línea) con CTC
const suma = (a, b) => a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));
export function probabilidad({ T, C, d }, texto) {
  const y = [...texto].map((c) => ABC.indexOf(c) + 1); if (y.includes(0)) return -Infinity;
  const L = 2 * y.length + 1, e = (i) => (i & 1 ? y[i >> 1] : 0); let a = new Float64Array(L).fill(-Infinity);
  a[0] = d[0]; if (L > 1) a[1] = d[y[0]];
  for (let t = 1; t < T; t++) {
    const b = new Float64Array(L).fill(-Infinity), k = t * C;
    for (let i = Math.max(0, L - 2 * (T - t)); i < Math.min(L, 2 * t + 2); i++) {
      let v = a[i]; if (i) v = suma(v, a[i - 1]); if (i > 1 && i & 1 && y[i >> 1] !== y[(i >> 1) - 1]) v = suma(v, a[i - 2]);
      b[i] = v + d[k + e(i)];
    }
    a = b;
  }
  return L > 1 ? suma(a[L - 1], a[L - 2]) : a[0];
}
