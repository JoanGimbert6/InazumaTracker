// Lee el código impreso en una carta. Sin DOM ni canvas: recibe píxeles, así corre en un worker y en los tests.
// Las medidas van en anchos de carta (W = lado corto). contraste, manchas, renglones y recorte son los mismos que en
// entrena/tira.py: la red ha aprendido con ellos, así que si cambia uno hay que cambiar el otro.
import { arbol, directa, leer, posibles } from './red.js';

const ALTO = 20, HR = 32, ANCHO = 256, MED = 8, GRUESO = .38, SUELO = 6; // letra de trabajo, alto y ancho del recorte, margen
// Dónde imprime el código cada familia: a lo ancho, desde el borde de abajo, alto de letra, borde donde acaba (der) o empieza (izq), altura
export const ZONAS = {
  clasica: { x: [.6, 1.02], y: [-.03, .15], h: .0145, der: [.912], yc: .05 }, // serie original y europea: abajo a la derecha
  go: { x: [.45, .76], y: [-.02, .13], h: .0125, der: [.692], yc: .043 }, // GO: dos líneas a la izquierda de BCP
  goH: { x: [.855, 1.165], y: [-.02, .13], h: .0125, der: [1.097], yc: .043 }, // GO apaisada
  playca: { x: [0, .5], y: [-.02, .13], h: .0165, izq: [.25, .08], yc: .045 }, // Playca: abajo a la izquierda
  clasicaH: { x: [.95, 1.43], y: [-.03, .13], h: .0145, der: [1.3], yc: .05 }, // porteros y otras apaisadas
  playcaS: { x: [.95, 1.43], y: [-.03, .13], h: .0165, der: [1.3], yc: .045 }, // Playca apaisadas
};

// marco: {x, y, w, h} de la carta en la imagen. Qué trozo hay que copiar (x, y, w, h) y a qué tamaño (cw, ch)
export function recuadro(marco, zona) {
  const z = ZONAS[zona], W = Math.min(marco.w, marco.h), e = Math.min(1, ALTO / (z.h * W)), w = (z.x[1] - z.x[0]) * W, h = (z.y[1] - z.y[0]) * W;
  return { x: marco.x + z.x[0] * W, y: marco.y + marco.h - z.y[1] * W, w, h, cw: Math.max(1, Math.round(w * e)), ch: Math.max(1, Math.round(h * e)), alto: z.h * W * e, W: W * e };
}

// Mínimo (o máximo) en ventanas de k píxeles, primero en filas y luego en columnas
function filtro(a, w, h, k, max) {
  const r = k >> 1, s = max ? -1 : 1, b = new Float32Array(a.length), c = new Float32Array(a.length);
  const pasa = (de, en, n, m, dn, dm) => {
    const g = new Float32Array(n + 2 * r), z = new Float32Array(n + 2 * r), v = new Float32Array(n + 2 * r);
    for (let j = 0; j < m; j++) {
      const o = j * dm; v.fill(Infinity); for (let i = 0; i < n; i++) v[i + r] = s * de[o + i * dn];
      for (let i = 0; i < v.length; i++) g[i] = i % k ? Math.min(g[i - 1], v[i]) : v[i];
      for (let i = v.length - 1; i >= 0; i--) z[i] = (i + 1) % k && i < v.length - 1 ? Math.min(z[i + 1], v[i]) : v[i];
      for (let i = 0; i < n; i++) en[o + i * dn] = s * Math.min(z[i], g[i + k - 1]);
    }
  };
  pasa(a, b, w, h, 1, w); pasa(b, c, h, w, w, 1); return c;
}
function amplia(d, w, h, W, H) { // bicúbica, a = -0,75
  const pesos = (n, N) => Array.from({ length: N }, (_, i) => { const f = (i + .5) * n / N - .5, k = Math.floor(f), t = f - k, A = -.75, l = (x) => ((A + 2) * x - (A + 3)) * x * x + 1, u = (x) => ((A * x - 5 * A) * x + 8 * A) * x - 4 * A; return [k, u(t + 1), l(t), l(1 - t), u(2 - t)]; });
  const lim = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v), px = pesos(w, W), py = pesos(h, H), m = new Float32Array(W * h), o = new Float32Array(W * H);
  px.forEach(([k, a, b, c, e], x) => { const p = lim(k - 1, w), q = lim(k, w), r = lim(k + 1, w), s = lim(k + 2, w); for (let y = 0, f = 0; y < h; y++, f += w) m[y * W + x] = a * d[f + p] + b * d[f + q] + c * d[f + r] + e * d[f + s]; });
  py.forEach(([k, a, b, c, e], y) => { const p = lim(k - 1, h) * W, q = lim(k, h) * W, r = lim(k + 1, h) * W, s = lim(k + 2, h) * W; for (let x = 0; x < W; x++) { const v = a * m[p + x] + b * m[q + x] + c * m[r + x] + e * m[s + x]; o[y * W + x] = v < 0 ? 0 : v > 1 ? 1 : v; } });
  return o;
}

// Tinta de 0 a 1 con letras de 20 píxeles. modo 0: letra clara (mínimo de los tres canales); 1: letra oscura.
// Se quita todo lo que sea más grueso que un trazo (fondos, bordes) y se iguala el contraste de cada sitio.
function contraste({ d, w, h, alto }, modo) {
  const n = w * h, L = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) L[i] = modo ? 255 - Math.max(d[k], d[k + 1], d[k + 2]) : Math.min(d[k], d[k + 1], d[k + 2]);
  const k = 2 * Math.max(2, Math.round(alto * GRUESO)) + 1, f = filtro(filtro(L, w, h, k, false), w, h, k, true), R = Math.max(6, Math.round(alto * 1.35)), T = w + 1, Q = new Float64Array(T * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, s = 0; x < w; x++) { const v = L[y * w + x] -= f[y * w + x]; s += v * v; Q[(y + 1) * T + x + 1] = Q[y * T + x + 1] + s; }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1), a = y0 * T, b = y1 * T;
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - R), r = Math.min(w, x + R + 1), q = Math.sqrt(Math.max(0, (Q[b + r] - Q[a + r] - Q[b + l] + Q[a + l]) / ((r - l) * (y1 - y0)))), v = (L[y * w + x] / (q + SUELO) - .35) / 1.7;
      f[y * w + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  const W = Math.round(w * ALTO / alto), H = Math.round(h * ALTO / alto); return { d: amplia(f, w, h, W, H), W, H };
}

// Manchas de tinta con la altura de una letra (las que se tocan salen como una sola)
function manchas({ d, W, H }) {
  const id = new Uint8Array(W * H), pila = new Int32Array(W * H), res = [];
  for (let s = 0; s < W * H; s++) {
    if (d[s] < .46 || id[s]) continue;
    let p = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; pila[p++] = s; id[s] = 1;
    while (p) {
      const k = pila[--p], x = k % W, y = (k - x) / W; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = Y * W + X; if (!id[q] && d[q] >= .46) { id[q] = 1; pila[p++] = q; } }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1; if (h > ALTO * .6 && h < ALTO * 1.55 && w >= 2 && w < ALTO * 14 && n > 6) res.push({ x0, x1, cy: (y0 + y1) / 2, h });
  }
  return res.sort((a, b) => a.x0 - b.x0 || a.cy - b.cy);
}

function recta(r) { // por los centros: endereza la inclinación de la mano
  const n = r.length; let mx = 0, my = 0, s = 0, t = 0; for (const q of r) { mx += (q.x0 + q.x1) / 2 / n; my += q.cy / n; }
  for (const q of r) { const c = (q.x0 + q.x1) / 2 - mx; s += c * c; t += c * (q.cy - my); }
  return { mx, my, pend: n > 2 && s ? Math.max(-.15, Math.min(.15, t / s)) : 0 };
}
// Cadenas de letras a la misma altura; de cada una, todos los tramos de palabras seguidas que podrían ser el código
function renglones(L) {
  const usada = new Set(), out = [];
  for (const m of L) {
    if (usada.has(m)) continue;
    const r = [m]; usada.add(m); let u = m;
    for (;;) {
      const s = L.find((q) => !usada.has(q) && q.x0 > u.x0 && q.x0 - u.x1 < ALTO * 2.6 && Math.abs(q.cy - u.cy) < ALTO * .34 && Math.abs(q.h - u.h) < ALTO * .5);
      if (!s) break; r.push(s); usada.add(s); u = s;
    }
    const cad = recta(r), pal = [[r[0]]];
    for (let i = 1; i < r.length; i++) if (r[i].x0 - r[i - 1].x1 > ALTO * .42) pal.push([r[i]]); else pal.at(-1).push(r[i]);
    for (let a = 0; a < pal.length; a++) for (let b = a, t = []; b < pal.length; b++) {
      t = t.concat(pal[b]); const x0 = t[0].x0, x1 = Math.max(...t.map((q) => q.x1)); if (x1 - x0 > ALTO * 15) break; if (x1 - x0 < ALTO * 1.3) continue;
      const g = recta(t), hs = t.map((q) => q.h).sort((p, q) => p - q); if (t.length < 5 && r.length > 4) g.pend = cad.pend;
      out.push({ x0, x1, ...g, h: hs[hs.length >> 1] });
    }
  }
  return out;
}

// GO: las dos líneas de código casi no destacan, así que se busca su dibujo entero: dos barras de tinta con huecos alrededor.
// Devuelve el borde derecho y el centro de la línea de abajo.
function pareja({ d, W: A, H }, W) {
  const T = A + 1, I = new Float64Array(T * (H + 1)), u = W / 1600, X = .242 * W, Y = H - (.032 + .02) * W, k = (v) => Math.floor(v * u + .5);
  for (let y = 0; y < H; y++) for (let x = 0, s = 0; x < A; x++) { s += d[y * A + x]; I[(y + 1) * T + x + 1] = I[y * T + x + 1] + s; }
  const caja = (a, b, c, e) => { const x0 = k(a), x1 = k(b), y0 = k(c), y1 = k(e), n = (x1 - x0) * (y1 - y0); return (x, y) => (I[(y + y1) * T + x + x1] - I[(y + y0) * T + x + x1] - I[(y + y1) * T + x + x0] + I[(y + y0) * T + x + x0]) / n; };
  const num = caja(-92, 0, -9, 9), serie = caja(-60, 0, -44, -26), huecos = [caja(-92, 0, -21, -14), caja(-92, 0, 14, 21), caja(-60, 0, -56, -49), caja(5, 13, -44, 9), caja(-110, -98, -9, 9)];
  let mejor = .1, r = null;
  for (let y = Math.max(k(58), Math.trunc(Y - .05 * W)); y <= Math.min(H - k(22), Math.trunc(Y + .05 * W)); y += 2) for (let x = Math.max(k(112), Math.trunc(X - .07 * W)); x <= Math.min(A - k(14), Math.trunc(X + .07 * W)); x += 3) {
    const n = num(x, y), s = serie(x, y); let g = 0; for (const f of huecos) g += f(x, y) / 5;
    const v = Math.min(n, s) * .5 + (n + s) * .25 - .9 * g - .05 * (Math.abs(x - X) + Math.abs(y - Y)) / (.05 * W); if (v > mejor) { mejor = v; r = [x, y]; }
  }
  return r;
}

// Los renglones donde es más probable que esté el código, y los sitios donde tendría que estar aunque no destaque
function candidatos(m, zona, W) {
  const Z = ZONAS[zona], lado = Z.izq ? 'x0' : 'x1', bordes = (Z.izq ?? Z.der).map((b) => (b - Z.x[0]) * W), yc = m.H - (Z.yc - Z.y[0]) * W;
  const lejos = (r) => Math.min(...bordes.map((b) => Math.abs(r[lado] - b))), coste = (r) => lejos(r) / ALTO + .7 * Math.abs(r.my - yc) / ALTO - .12 * Math.min(9, (r.x1 - r.x0) / ALTO);
  const R = renglones(manchas(m)).map((r) => [coste(r), r]).sort((a, b) => a[0] - b[0]).slice(0, 3).map((x) => x[1]);
  if (/^go/.test(zona)) { const q = pareja(m, W); if (q) { const [x, y] = q, u = W / 1600, t = { x1: x + 3 * u, mx: x, pend: 0, h: 22 * u }; return [...R.slice(0, 2), { ...t, x0: x - 96 * u, my: y }, { ...t, x0: x - 84 * u, my: y - 35.5 * u }]; } }
  if (!R.length) return R;
  const r = R[0], { h, x0, x1, my } = r, mete = (a, b, y = my) => R.push({ ...r, x0: a, x1: b, my: y });
  if (/^go/.test(zona)) { mete(x1 - 3.4 * h, x1 + .4 * h, my - 1.5 * h); mete(x1 - 4.6 * h, x1 + .4 * h, my + 1.5 * h); mete(x1 - 4.6 * h, x1 + .4 * h); }
  else if (Z.izq) mete(x0, x0 + 9.6 * h);
  else { if (x1 - x0 < 7.4 * h) mete(x1 - 8.6 * h, x1); if (lejos(r) > 1.5 * h) mete(x0 - .3 * h, x0 + 8.3 * h); }
  return R;
}

// Endereza el renglón: 32 de alto, letra de 20, tinta = 1
function recorte({ d, W, H }, r) {
  const e = r.h / ALTO, w = r.x1 - r.x0 + 1, nw = Math.min(ANCHO, Math.round(w / e) + 2 * MED), ex = (w + 2 * MED * e) / nw, ancho = (nw + 9) & ~1, g = new Float32Array(HR * ancho);
  const pt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]); let max = .45;
  for (let i = 0; i < nw; i++) {
    const X = r.x0 - MED * e + (i + .5) * ex - .5, yc = r.my + r.pend * (X - r.mx), a = Math.floor(X), u = X - a;
    for (let y = 0; y < HR; y++) { const Y = yc + (y - HR / 2 + .5) * e, b = Math.floor(Y), v = Y - b, s = (pt(a, b) * (1 - u) + pt(a + 1, b) * u) * (1 - v) + (pt(a, b + 1) * (1 - u) + pt(a + 1, b + 1) * u) * v; g[y * ancho + i] = s; if (s > max) max = s; }
  }
  for (let i = 0; i < g.length; i++) g[i] /= max;
  return { linea: g, ancho };
}
// px: {d: RGBA, w, h, alto, W} del trozo que pide recuadro()
export function recortes(px, zona, modo) { const m = contraste(px, modo); return candidatos(m, zona, px.W * ALTO / px.alto).map((r) => ({ r, ...recorte(m, r) })); }

/** Desenfoque del trozo, en altos de letra: a partir de 0,25 las letras ya no se distinguen. Compara el salto más brusco con el contraste que hay. */
export function borroso({ d, w, h, alto }) {
  const s = [], v = []; for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 2; x++) { const i = 4 * (y * w + x), a = d[i + 1], b = d[i + 5]; s.push(Math.abs(a - b)); if (x % 3 === 0) v.push(a); }
  s.sort((a, b) => a - b); v.sort((a, b) => a - b); const q = (l, p) => l[Math.floor(p * (l.length - 1))], g = q(s, .998), c = q(v, .97) - q(v, .03); return g > 0 && c > 12 ? .4 * c / g / alto : 1;
}

// ---- Emparejar lo leído con el catálogo ----
/** Cómo sale impreso cada código. Las apaisadas y las de dos caras llevan una A detrás del número. */
export function impreso(set, num, total) {
  if (/^(EL|UTC|FI|GC|S2)$/.test(set.replace(/^EL.*/, 'EL'))) return []; // la red no conoce ni la U ni la C, FI se confundiría con FF y S2 con S1
  const n2 = num.padStart(2, '0'), n3 = num.padStart(3, '0'), t = String(total).padStart(3, '0');
  if (/^EP/.test(set)) return set.startsWith('EPS') ? [`${set}-${n3}`, `EP5${set.slice(3)}-${n3}`] : [`${set}-${n3}`]; // en esa letra la S y el 5 son casi iguales, y EP5 no existe
  if (/^IG-[PA]\d/.test(set)) return num === '000' ? [] : [`${set.slice(3)}-${n3}`, `${set}-${n3}`];
  if (/^IG/.test(set)) return [`${n3}/${t}`, `${n3}A/${t}`];
  if (/^(Y|P|TE|FFI)/.test(set)) return [`${set}-${n2}`, `${set}-${n2}A`];
  const g = set === 'R2' ? '-' : '';
  if (total > 99) return [`${set}${g}${n3}/${total}`, `${set}${g}${n3}A/${total}`];
  return [`${set}${n2}/${total}`, `${set}${n2}A/${total}`, `${set}${n3}A/${total}`];
}
const DOS = (s) => /^IG/.test(s) && !/^IG-[PA]/.test(s); // el set va en una línea y el número en otra
/** cartas: [id, set, num, total, apaisada] -> los códigos impresos, con todas las versiones que comparten cada uno, y un árbol por familia para buscarlos */
export function indice(cartas) {
  const m = new Map(), a = { clasica: [], playca: [], go: [], promo: [], series: [] };
  for (const [id, set, num, total, land] of cartas) { const k = `${set}|${num}`; if (!m.has(k)) m.set(k, { clave: k, set, ids: [], land: Boolean(land), formas: impreso(set, num, total) }); m.get(k).ids.push(id); }
  for (const c of m.values()) for (const f of c.formas) a[DOS(c.set) ? 'go' : /^IG/.test(c.set) ? 'promo' : /^EP/.test(c.set) ? 'playca' : 'clasica'].push([f, c]);
  a.series = [...new Set([...m.values()].map((c) => c.set).filter(DOS))].map((s) => [s, s]);
  return { codigos: [...m.values()], ...Object.fromEntries(Object.entries(a).map(([k, l]) => [k, arbol(l)])) };
}

/** Lee una zona y devuelve los códigos del catálogo que mejor explican lo impreso. lp: log de la probabilidad de que ponga justo eso. */
export function leerZona(px, zona, idx, red) {
  const nota = new Map(), textos = [], pon = (c, lp) => { if (lp > (nota.get(c.clave)?.lp ?? -16)) nota.set(c.clave, { clave: c.clave, ids: c.ids, lp }); };
  const orden = () => [...nota.values()].sort((a, b) => b.lp - a.lp).slice(0, 8);
  for (const modo of [0, 1]) { // letra clara; si no basta, letra oscura
    const rs = recortes(px, zona, modo); for (const r of rs) { r.p = leer(red, r.linea, r.ancho); r.s = directa(r.p); textos.push(r.s); }
    for (const b of rs) {
      if (b.s.length < 3) continue; // aquí no hay nada escrito
      for (const [c, lp] of posibles(b.p, idx[/^go/.test(zona) ? 'promo' : /^playca/.test(zona) ? 'playca' : 'clasica'])) pon(c, lp);
      if (!/^go/.test(zona)) continue;
      const h = b.r.h, serie = new Map(); // el mismo 025/068 sale en varias series: lo decide la línea de encima
      for (const a of rs) if (a.s && b.r.my - a.r.my > h * .9 && b.r.my - a.r.my < h * 2.4 && a.r.x0 < b.r.x1 && b.r.x0 < a.r.x1) for (const [s, lp] of posibles(a.p, idx.series)) if (lp > (serie.get(s) ?? -7)) serie.set(s, lp);
      for (const [c, lp] of posibles(b.p, idx.go, 90)) pon(c, lp + (serie.get(c.set) ?? -7));
    }
    const [x, y] = orden(); if (x && x.lp > -.1 && x.lp - (y?.lp ?? -20) > 3) break;
  }
  return { textos, orden: orden() };
}

// ---- Decidir ----
export const SEGURA = { lp: -1, margen: 5 }; // medido con cartas que la red no había visto: entrena/umbral.mjs
/** De una lectura: segura (una carta encaja y ninguna otra se acerca), duda (hay candidatas) o nada. p: reparto entre candidatas. */
export function juzga(orden) {
  if (!orden.length || orden[0].lp < -12) return { estado: 'nada', orden: [] };
  const m = orden[0].lp, z = orden.reduce((s, o) => s + Math.exp(o.lp - m), 0), l = orden.map((o) => ({ ...o, p: Math.exp(o.lp - m) / z }));
  return { estado: m > SEGURA.lp && m - (orden[1]?.lp ?? -40) > SEGURA.margen ? 'segura' : 'duda', orden: l };
}
const mismas = (a, b) => (a.claves ?? [a.clave]).some((c) => (b.claves ?? [b.clave]).includes(c)); // llevan el mismo dibujo
export const DIBUJO = { s: .62, margen: .12, choca: .8 }; // parecido mínimo, ventaja sobre la segunda y desde dónde desmiente a un código
/** Une el código leído y el dibujo reconocido ([{clave, ids, s}]). El dibujo solo nunca es seguro: hay cartas distintas con el mismo.
 *  -> {estado, orden, dibujo: la carta que dice el dibujo, si lo dice claro} */
export function junta(orden, huella = []) {
  const j = juzga(orden), h = huella[0], otra = huella.find((o) => !mismas(o, h)), dibujo = h && h.s > DIBUJO.s && h.s - (otra?.s ?? 0) > DIBUJO.margen ? h : null;
  if (!dibujo) return { ...j, dibujo };
  const c = j.orden.find((o) => (h.claves ?? [h.clave]).includes(o.clave));
  if (c && c.lp > -5 && j.orden[0].lp - c.lp < 2) return { estado: 'segura', orden: [c, ...j.orden.filter((o) => o !== c)], dibujo }; // las dos pistas dicen lo mismo
  // un código que parece seguro no vale si esa carta se conoce y el dibujo es claramente de otra
  if (j.estado === 'segura' && j.orden[0].sabida && h.s > DIBUJO.choca) return { ...j, estado: 'duda', dibujo };
  return { ...j, dibujo };
}
/** Junta varias miradas a la misma carta. Solo confirma si la misma sale segura dos veces, va primera en tres y ninguna otra ha salido segura. */
export class Votos {
  constructor() { this.l = []; }
  suma(orden, huella = []) { this.l.push({ ...junta(orden, huella), huella }); if (this.l.length > 12) this.l.shift(); return this.ganadora(); }
  ganadora() {
    const n = new Map(), pri = new Map();
    for (const { estado, orden: [o] } of this.l) if (o) { pri.set(o.clave, (pri.get(o.clave) ?? 0) + 1); if (estado === 'segura') n.set(o.clave, [...(n.get(o.clave) ?? []), o]); }
    if (n.size !== 1) return null; const [[k, v]] = n; return v.length >= 2 && pri.get(k) >= 3 ? v[0] : null;
  }
  /** La carta que el dibujo repite en tres de las últimas cinco miradas sin que salga otra: para preguntar por ella, no para darla por buena */
  propuesta() { const l = this.l.slice(-5).map((x) => x.dibujo).filter(Boolean); return l.length >= 3 && l.every((d) => mismas(d, l[0])) ? l[0] : null; }
  /** Las que más han sonado, de mejor a peor */
  candidatas(max = 3) {
    const s = new Map(), pon = (o, x) => { const v = s.get(o.clave) ?? { ...o, n: 0 }; v.n += x; s.set(o.clave, v); };
    for (const { orden, huella } of this.l) { for (const o of orden) if (o.lp > -5) pon(o, o.p * Math.exp(o.lp / 3)); for (const o of huella) if (o.s > .58) pon(o, (o.s - .4) * 2); }
    return [...s.values()].sort((a, b) => b.n - a.n).filter((o, i, l) => o.n > l[0].n * .03).slice(0, max);
  }
}

/** Busca la carta en una foto pequeña (RGBA): el fondo es lo que se va pareciendo desde el borde. Devuelve su recuadro o null. */
export function busca(d, w, h) {
  const visto = new Uint8Array(w * h), pila = []; for (let x = 0; x < w; x++) pila.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) pila.push(y * w, y * w + w - 1);
  for (const p of pila) visto[p] = 1;
  while (pila.length) {
    const p = pila.pop(), x = p % w;
    for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !visto[q] && Math.abs(d[4 * p] - d[4 * q]) + Math.abs(d[4 * p + 1] - d[4 * q + 1]) + Math.abs(d[4 * p + 2] - d[4 * q + 2]) < 26) { visto[q] = 1; pila.push(q); }
  }
  const col = new Array(w).fill(0), fil = new Array(h).fill(0); for (let p = 0; p < w * h; p++) if (!visto[p]) { col[p % w]++; fil[(p / w) | 0]++; }
  const lim = (a, m) => { let i = 0, j = a.length - 1; while (i < j && a[i] < m) i++; while (j > i && a[j] < m) j--; return [i, j + 1]; };
  const [x0, x1] = lim(col, h * .2), [y0, y1] = lim(fil, w * .2), r = (x1 - x0) / (y1 - y0);
  return (r > .62 && r < .82) || (r > 1.22 && r < 1.62) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
