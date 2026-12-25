// node evalua_ojo.mjs banco.bin carpeta_de_pesos [-v]: busca y reconoce la carta de cada foto con public/js/ojo.js
import fs from 'node:fs';
import { abreHuellas, compara, localiza } from '../public/js/ojo.js';
import { abre } from '../public/js/red.js';
const [banco, pesos, v] = process.argv.slice(2), ab = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const ojo = { marco: abre(ab(`${pesos}/marco.bin`)), huella: abre(ab(`${pesos}/huella.bin`)), conocidas: abreHuellas(ab(`${pesos}/huellas.bin`)) }, hay = new Set(ojo.conocidas.claves), B = fs.readFileSync(banco), R = []; let p = 0, tl = 0, tc = 0;
while (p < B.length) {
  const n = B.readUInt32LE(p), m = JSON.parse(B.toString('utf8', p + 4, p + 4 + n)); p += 4 + n; const N = m.w * m.h, d = new Uint8ClampedArray(4 * N); for (let i = 0; i < N; i++) { d[4 * i] = B[p + 3 * i]; d[4 * i + 1] = B[p + 3 * i + 1]; d[4 * i + 2] = B[p + 3 * i + 2]; } p += 3 * N;
  const im = { d, w: m.w, h: m.h }; let t = performance.now(); const { q, p: s } = localiza(im, ojo.marco); tl += performance.now() - t; t = performance.now(); const { orden: o } = compara(im, q, ojo); tc += performance.now() - t;
  R.push({ ...m, p: s, o, ok: o[0].clave === m.clave, hay: hay.has(m.clave) });
}
const S = R.filter((r) => r.hay), F = R.filter((r) => !r.hay), pc = (l, q) => l.length ? l.sort((a, b) => a - b)[Math.floor(q * (l.length - 1))].toFixed(2) : '-';
console.log(`conocidas ${S.length}: acierta ${S.filter((r) => r.ok).length}, entre 3 ${S.filter((r) => r.o.slice(0, 3).some((x) => x.clave === r.clave)).length} | localizar ${(tl / R.length).toFixed(0)} ms, comparar ${(tc / R.length).toFixed(0)} ms`);
console.log('parecido: aciertos 10 %', pc(S.filter((r) => r.ok).map((r) => r.o[0].s), .1), 'mediana', pc(S.filter((r) => r.ok).map((r) => r.o[0].s), .5), '| fallos máx', pc(S.filter((r) => !r.ok).map((r) => r.o[0].s), 1), `| desconocidas (${F.length}) mediana`, pc(F.map((r) => r.o[0].s), .5), 'máx', pc(F.map((r) => r.o[0].s), 1));
if (v) for (const r of S.filter((r) => !r.ok)) console.log(r.id, r.k, r.p.toFixed(2), r.o.slice(0, 3).map((x) => `${x.clave} ${x.s.toFixed(2)}`).join('  '));
if (v) for (const r of F.sort((a, b) => b.o[0].s - a.o[0].s).slice(0, 6)) console.log('desconocida', r.id, r.o.slice(0, 2).map((x) => `${x.clave} ${x.s.toFixed(2)}`).join('  '));
