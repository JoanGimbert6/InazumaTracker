// node umbral.mjs resultados.json: aciertos, dudas y errores seguros según lo exigente que sea el umbral (SEGURA en public/js/lector.js)
import fs from 'node:fs';
import { SEGURA, Votos } from '../public/js/lector.js';
const R = JSON.parse(fs.readFileSync(process.argv[2])).map((r) => {
  const n = new Map(); for (const z of r.zonas) for (const [k, lp, ok] of z.orden) if ((n.get(k)?.lp ?? -99) < lp) n.set(k, { k, lp, ok });
  const o = [...n.values()].sort((a, b) => b.lp - a.lp); return { ...r, o, lp: o[0]?.lp ?? -99, mar: o[0] ? o[0].lp - (o[1]?.lp ?? -40) : 0, ok: o[0]?.ok ?? 0, tres: o.slice(0, 3).some((x) => x.ok) };
});
const mide = (l, a, b) => { const s = l.filter((r) => r.lp > a && r.mar > b); return [s.filter((r) => r.ok).length, s.filter((r) => !r.ok).length]; };
const casos = [...new Set(R.map((r) => r.caso))];
console.log('caso'.padEnd(14), 'n'.padStart(4), 'primera', 'entre 3', 'segura bien', 'segura MAL', `(lp > ${SEGURA.lp}, margen > ${SEGURA.margen})`);
for (const c of casos) { const l = R.filter((r) => r.caso === c), [b, m] = mide(l, SEGURA.lp, SEGURA.margen); console.log(c.padEnd(14), String(l.length).padStart(4), String(l.filter((r) => r.ok).length).padStart(7), String(l.filter((r) => r.tres).length).padStart(7), String(b).padStart(11), String(m).padStart(10)); }
console.log('\nbien/MAL en todo el banco según umbral'); const ms = [1, 2, 3, 4, 5, 6];
console.log('lp \\ margen', ...ms.map((m) => String(m).padStart(9)));
for (const a of [-3, -2, -1.5, -1, -.7, -.5, -.3, -.2, -.1, -.05]) console.log(String(a).padEnd(11), ...ms.map((m) => mide(R, a, m).join('/').padStart(9)));
// Como en directo: varias miradas seguidas a la misma carta y los votos deciden
const cam = Map.groupBy(R.filter((r) => r.caso === 'camara'), (r) => r.id); let si = 0, no = 0, dudas = 0, entre = 0;
for (const l of cam.values()) { const v = new Votos(); let g = null; for (const r of l) g ??= v.suma(r.o.slice(0, 8).map((x) => ({ clave: x.k, ids: [x.ok], lp: x.lp }))); if (g) g.ids[0] ? si++ : no++; else { dudas++; if (v.candidatas().some((c) => c.ids[0])) entre++; } }
if (cam.size) console.log(`
en directo, ${cam.size} cartas con varias miradas: confirma bien ${si}, confirma MAL ${no}, pregunta ${dudas} (la buena está entre las que ofrece: ${entre})`);
const mal = R.filter((r) => !r.ok && r.lp > -3).sort((a, b) => b.lp * 1 - a.lp).slice(0, Number(process.argv[3] ?? 15));
for (const r of mal) console.log(r.id, r.caso, r.o.slice(0, 3).map((x) => `${x.k} ${x.lp.toFixed(2)}`).join('  '), '|', r.zonas.flatMap((z) => z.textos).filter(Boolean).slice(0, 9).join(' '));
