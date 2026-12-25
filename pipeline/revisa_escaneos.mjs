// Lee los códigos de los trozos que deja revisa_escaneos.py con el mismo lector que usa el escáner
import fs from 'node:fs';
import path from 'node:path';
import { abre } from '../public/js/red.js';
import { SEGURA, indice, leerZona } from '../public/js/lector.js';
import { cards, setByCode } from '../lib/data.js';
const dir = process.argv[2]; const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); const fd = fs.openSync(path.join(dir, 'px.bin'), 'r');
const idx = indice(cards.map((c) => [c.id, c.set, c.num, setByCode.get(c.set).n]));
const bin = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'datos', 'lector.bin')); const red = abre(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
const sale = {};
for (const m of meta) {
  const v = sale[m.clave]; if (v?.segura) continue; // ya se ha leído bien con otro encuadre
  const n = m.w * m.h * 4; const d = new Uint8ClampedArray(n); fs.readSync(fd, d, 0, n, m.at);
  const { orden: [a, b], textos } = leerZona({ d, w: m.w, h: m.h, alto: m.alto, W: m.W }, m.zona, idx, red);
  if (a && (!v?.ids || a.lp > v.lp)) sale[m.clave] = { ids: a.ids, lp: Number(a.lp.toFixed(2)), segura: a.lp > SEGURA.lp && a.lp - (b?.lp ?? -40) > SEGURA.margen, texto: textos[0] ?? '' };
  else sale[m.clave] ??= { ids: [], lp: -99, segura: false, texto: textos[0] ?? '' };
}
fs.writeFileSync(path.join(dir, 'sale.json'), JSON.stringify(sale));
