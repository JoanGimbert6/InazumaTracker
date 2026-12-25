// node evalua.mjs banco.bin salida.json lector0.bin [lector1.bin lector2.bin lector3.bin]: lee el banco con public/js/lector.js.
// Con cuatro redes, cada carta la lee la que no la vio al entrenar (g).
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { indice, leerZona } from '../public/js/lector.js';
import { abre } from '../public/js/red.js';
import { escaneables } from '../lib/data.js';
const [banco, sal, ...redes] = process.argv.slice(2), N = 6, parte = process.env.PARTE;
if (parte === undefined) { // reparte el trabajo entre varios procesos
  const t = performance.now(); await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => spawn(process.execPath, process.argv.slice(1), { env: { ...process.env, PARTE: i }, stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(c)) : ok())))));
  const o = Array.from({ length: N }, (_, i) => { const f = `${sal}.${i}`, l = JSON.parse(fs.readFileSync(f)); fs.unlinkSync(f); return l; }).flat().sort((a, b) => a.n - b.n);
  fs.writeFileSync(sal, JSON.stringify(o)); console.log(o.length, 'lecturas en', Math.round((performance.now() - t) / 1000), 's'); process.exit();
}
const leeRed = (p) => { const b = fs.readFileSync(p); return abre(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const R = redes.map(leeRed), idx = indice(JSON.parse(escaneables)), F = fs.openSync(banco), fin = fs.fstatSync(F).size, out = []; let p = 0, k = 0;
const lee = (n) => { const b = Buffer.alloc(n); fs.readSync(F, b, 0, n, p); p += n; return b; };
while (p < fin) {
  const m = JSON.parse(lee(lee(4).readUInt32LE()).toString()), tam = m.z.reduce((s, z) => s + 3 * z.w * z.h, 0); if (k++ % N != parte) { p += tam; continue; }
  const red = R[Math.min(m.g, R.length - 1)], o = { n: k, id: m.id, caso: m.caso, g: m.g, zonas: [] };
  for (const z of m.z) {
    const n = z.w * z.h, b = lee(3 * n), d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { d[4 * i] = b[3 * i]; d[4 * i + 1] = b[3 * i + 1]; d[4 * i + 2] = b[3 * i + 2]; }
    const r = leerZona({ d, w: z.w, h: z.h, alto: z.alto, W: z.W }, z.zona, idx, red);
    o.zonas.push({ zona: z.zona, textos: r.textos, orden: r.orden.map((c) => [c.clave, +c.lp.toFixed(3), c.ids.includes(m.id) ? 1 : 0]) });
  }
  out.push(o);
}
fs.writeFileSync(`${sal}.${parte}`, JSON.stringify(out));
