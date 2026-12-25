// Red que lee un renglón de código impreso en la carta. Entrenada en entrena/, pesa unos 90 KB y corre en el propio móvil.
export const ABC = '0123456789-/IGSEPRYFTABD';

export function abre(b) { // ArrayBuffer de lector.bin -> capas
  const n = new DataView(b).getUint32(0, true), cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))); let p = 4 + n;
  return cab.map((l) => {
    if (l.t !== 'conv') return l;
    const [o, i, kh, kw] = l.k, tam = o * i * kh * kw, q = new Int8Array(b, p, tam), w = new Float32Array(tam); p += tam;
    for (let c = 0, j = 0; c < o; c++) for (let e = 0; e < tam / o; e++, j++) w[j] = q[j] * l.esc[c];
    return { ...l, w, b: Float32Array.from(l.b) };
  });
}
export const cargar = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`lector ${r.status}`); return abre(await r.arrayBuffer()); };

function conv(x, l) { // x: {d, c, h, w}
  const [o, ni, kh, kw] = l.k, [ph, pw] = l.p, S = l.s ?? 1, hp = x.h + 2 * ph, wp = x.w + 2 * pw, H = ((hp - kh) / S | 0) + 1, W = ((wp - kw) / S | 0) + 1, out = new Float32Array(o * H * W);
  let e = x.d;
  if (ph || pw) { e = new Float32Array(ni * hp * wp); for (let c = 0; c < ni; c++) for (let y = 0; y < x.h; y++) e.set(x.d.subarray((c * x.h + y) * x.w, (c * x.h + y + 1) * x.w), (c * hp + y + ph) * wp + pw); }
  if (S > 1 || (H === 1 && W === 1)) return salto(e, l, hp, wp, H, W, S, out);
  const w = l.w, F = kh * kw, P = hp * wp;
  for (let c = 0; c < o; c++) {
    const O = c * H * W; let i = 0, j = c * ni * F;
    if (kw === 3) for (; i + 1 < ni; i += 2, j += 2 * F) for (let a = 0; a < kh; a++) { // dos canales a la vez y ventana que se desliza: es lo que más pesa
      const k = j + a * 3, w0 = w[k], w1 = w[k + 1], w2 = w[k + 2], v0 = w[k + F], v1 = w[k + F + 1], v2 = w[k + F + 2];
      for (let y = 0; y < H; y++) { const s = i * P + (y + a) * wp, u = s + P, t = O + y * W; let x0 = e[s], x1 = e[s + 1], z0 = e[u], z1 = e[u + 1]; for (let q = 0; q < W; q++) { const x2 = e[s + q + 2], z2 = e[u + q + 2]; out[t + q] += w0 * x0 + w1 * x1 + w2 * x2 + v0 * z0 + v1 * z1 + v2 * z2; x0 = x1; x1 = x2; z0 = z1; z1 = z2; } }
    }
    for (; i < ni; i++, j += F) for (let a = 0; a < kh; a++) for (let y = 0; y < H; y++) {
      const s = (i * hp + y + a) * wp, t = O + y * W, k = j + a * kw;
      if (kw === 5) { const w0 = w[k], w1 = w[k + 1], w2 = w[k + 2], w3 = w[k + 3], w4 = w[k + 4]; for (let q = 0; q < W; q++) out[t + q] += w0 * e[s + q] + w1 * e[s + q + 1] + w2 * e[s + q + 2] + w3 * e[s + q + 3] + w4 * e[s + q + 4]; }
      else for (let b = 0; b < kw; b++) { const u = w[k + b]; for (let q = 0; q < W; q++) out[t + q] += u * e[s + q + b]; }
    }
    const sesgo = l.b[c]; for (let q = O; q < O + H * W; q++) { const v = out[q] + sesgo; out[q] = l.relu && v < 0 ? 0 : v; }
  }
  return { d: out, c: o, h: H, w: W };
}
// Con paso mayor que 1 (o una sola posición) se suma ventana a ventana
function salto(e, l, hp, wp, H, W, S, out) {
  const [o, ni, kh, kw] = l.k, w = l.w, P = hp * wp;
  for (let c = 0, j = 0; c < o; c++) {
    const O = c * H * W;
    for (let i = 0; i < ni; i++) for (let a = 0; a < kh; a++, j += kw) for (let y = 0; y < H; y++) {
      const s = i * P + (y * S + a) * wp, t = O + y * W;
      if (kw === 3) { const u = w[j], v = w[j + 1], z = w[j + 2]; for (let q = 0, k = s; q < W; q++, k += S) out[t + q] += u * e[k] + v * e[k + 1] + z * e[k + 2]; }
      else for (let q = 0, k = s; q < W; q++, k += S) { let v = 0; for (let b = 0; b < kw; b++) v += w[j + b] * e[k + b]; out[t + q] += v; }
    }
    const b = l.b[c]; for (let q = O; q < O + H * W; q++) { const v = out[q] + b; out[q] = l.relu && v < 0 ? 0 : v; }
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

/** Pasa x = {d, c, h, w} por todas las capas */
export const pasa = (red, x) => { for (const l of red) x = l.t === 'conv' ? conv(x, l) : maximo(x, l.k); return x; };

// linea: Float32Array de 32 x ancho, tinta = 1. Devuelve la probabilidad de cada letra en cada columna: {T, C, d}
export function leer(red, linea, ancho) {
  const x = pasa(red, { d: linea, c: 1, h: 32, w: ancho });
  const T = x.w, C = x.c, d = new Float32Array(T * C);
  for (let t = 0; t < T; t++) {
    let m = -Infinity, s = 0; for (let c = 0; c < C; c++) m = Math.max(m, x.d[c * T + t]);
    for (let c = 0; c < C; c++) s += d[t * C + c] = Math.exp(x.d[c * T + t] - m);
    for (let c = 0; c < C; c++) d[t * C + c] /= s;
  }
  return { T, C, d };
}

// Lectura directa, sin saber qué códigos existen
export function directa({ T, C, d }) {
  let s = '', u = 0;
  for (let t = 0; t < T; t++) { let m = 0; for (let c = 1; c < C; c++) if (d[t * C + c] > d[t * C + m]) m = c; if (m && m !== u) s += ABC[m - 1]; u = m; }
  return s;
}

// ---- Buscar en el catálogo ----
/** Árbol con todos los textos posibles. pares: [[texto, dato], …] */
export function arbol(pares) {
  const r = { c: 0, h: [], f: [] };
  for (const [t, dato] of pares) { let k = r; for (const l of t) { const c = ABC.indexOf(l) + 1; if (!c) { k = null; break; } let s = k.h.find((x) => x.c === c); if (!s) k.h.push(s = { c, h: [], f: [] }); k = s; } k?.f.push(dato); }
  return r;
}
/** Los textos del árbol que pueden estar escritos en el renglón: [[dato, log de su probabilidad (CTC)], …], de más a menos */
export function posibles({ T, C, d }, raiz, haz = 48) {
  let v = [[raiz, 1, 0]], lp = 0; // [nudo, acaba en hueco, acaba en letra]
  for (let t = 0; t < T; t++) {
    const k = t * C, n = new Map(), en = (x) => { let y = n.get(x); if (!y) n.set(x, y = [x, 0, 0]); return y; };
    for (const [x, h, l] of v) {
      const y = en(x); y[1] += (h + l) * d[k]; if (x.c) y[2] += l * d[k + x.c];
      for (const s of x.h) { const q = d[k + s.c]; if (q > 1e-7) en(s)[2] += (s.c === x.c ? h : h + l) * q; }
    }
    v = [...n.values()].sort((a, b) => b[1] + b[2] - a[1] - a[2]); if (v.length > haz) v.length = haz;
    const z = v[0][1] + v[0][2]; if (!z) return []; lp += Math.log(z); v = v.filter((x) => x[1] + x[2] > z * 1e-9); for (const x of v) { x[1] /= z; x[2] /= z; }
  }
  return v.flatMap(([x, h, l]) => x.f.map((f) => [f, lp + Math.log(h + l)]));
}
