// Una mirada a la imagen: encuentra la carta, la reconoce por el dibujo y, si hay píxeles bastantes, lee su código.
// Va en el hilo de la página porque recorta con canvas; el trabajo pesado lo hace lector-worker.js.
import { borroso, recuadro } from './lector.js';
import { homografia, lleva } from './ojo.js';

const lona = document.createElement('canvas'), g = lona.getContext('2d', { willReadFrequently: true });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const LETRA = .0122; // alto de una letra del código, en anchos de carta
/** De más a menos probable según lo que parece la carta */
const ZONAS = { v: ['clasica', 'go', 'playca'], h: ['clasicaH', 'goH', 'playcaS', 'playca'] };
const familia = (z) => (z.startsWith('go') ? 'go' : z.startsWith('playca') ? 'ep' : 'ie'), de = (clave) => (/^IG/.test(clave) ? 'go' : /^EP/.test(clave) ? 'ep' : 'ie');

/** Copia enderezada de una zona. esq: esquinas de la carta tal como se lee, empezando por la de arriba a la izquierda. */
export function copiaZona(src, esq, zona) {
  const W0 = dist(esq[0], esq[1]), H0 = dist(esq[1], esq[2]), corto = Math.max(20, Math.min(W0, H0)), w = W0 > H0 ? corto * 1.397 : corto, h = W0 > H0 ? corto : corto * 1.397;
  const r = recuadro({ x: 0, y: 0, w, h }, zona), M = homografia([[0, 0], [w, 0], [w, h], [0, h]], esq); if (!M) return null;
  // en un trozo tan pequeño la perspectiva es casi una inclinación: basta con tres puntos
  const [ox, oy] = lleva(M, r.x, r.y), [ax, ay] = lleva(M, r.x + r.w, r.y), [bx, by] = lleva(M, r.x, r.y + r.h), a = (ax - ox) / r.cw, b = (ay - oy) / r.cw, c = (bx - ox) / r.ch, d = (by - oy) / r.ch, z = a * d - b * c; if (Math.abs(z) < 1e-9) return null;
  lona.width = r.cw; lona.height = r.ch; g.imageSmoothingQuality = 'high'; g.fillStyle = '#444'; g.fillRect(0, 0, r.cw, r.ch); g.setTransform(d / z, -b / z, -c / z, a / z, (c * oy - d * ox) / z, (b * ox - a * oy) / z);
  g.drawImage(src, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); return { d: g.getImageData(0, 0, r.cw, r.ch).data, w: r.cw, h: r.ch, alto: r.alto, W: r.W };
}
/** Esquinas para leer: las apaisadas se guardan de pie, con la parte de arriba a la izquierda */
export const tumbada = (e) => [e[3], e[0], e[1], e[2]];

/** src: vídeo o imagen de W x H. pide: manda trabajo al worker.
 *  -> {p: si hay carta, esq, ancho en píxeles, huella: [{clave, ids, s}], orden: [{clave, ids, lp}], nitidez, brillo, luz} */
export async function mira(src, W, H, pide, { zona: antes, giro, intento, todas } = {}) {
  const k = Math.min(1, 512 / Math.max(W, H)); lona.width = Math.round(W * k); lona.height = Math.round(H * k); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, lona.width, lona.height);
  const f = g.getImageData(0, 0, lona.width, lona.height), v = await pide({ mira: { d: f.data, w: f.width, h: f.height }, giro, intento, todas }, [f.data.buffer]); if (v.p < .5) return { ...v, orden: [], huella: [] };
  const esq = v.esq.map(([x, y]) => [x / k, y / k]), ancho = dist(esq[0], esq[1]), o = { ...v, esq, ancho, letra: ancho * LETRA, orden: [] }; if (o.letra < 4.5) return o;
  const cree = v.huella[0]?.s > .6 ? v.huella[0] : null, l = [...ZONAS.v.map((z) => [z, esq]), ...ZONAS.h.map((z) => [z, tumbada(esq)])], nota = new Map();
  const peso = ([z]) => (z === antes ? -2 : 0) + (cree ? (familia(z) === de(cree.clave) ? 0 : 4) + (/H$|S$/.test(z) === Boolean(cree.land) ? 0 : 2) : /H$|S$/.test(z) ? 1 : 0);
  for (const [z, e] of l.sort((a, b) => peso(a) - peso(b)).slice(0, cree ? 2 : 7)) {
    const px = copiaZona(src, e, z); if (!px) continue; if (o.borrosa == null) o.borrosa = borroso(px) > .28; const r = await pide({ px, zona: z }, [px.d.buffer]);
    for (const c of r.orden) if ((nota.get(c.clave)?.lp ?? -99) < c.lp) nota.set(c.clave, c);
    if (r.orden[0]?.lp > -1) { o.zona = z; break; }
  }
  o.orden = [...nota.values()].sort((a, b) => b.lp - a.lp).slice(0, 8); return o;
}

/** Qué decirle a la persona cuando no sale. Nunca se queda callado. fps no hace falta: basta con lo que se ve ahora. */
export function consejo(v, { H, movil }) {
  if (v?.ciego) return 'Acércala un poco y evita los reflejos';
  if (!v || v.p < .5) return 'No encuentro la carta. Ponla entera dentro del marco';
  if (v.luz < 45) return 'Hay poca luz. Enciende una lámpara';
  if (v.brillo > .06) return 'Hay brillo encima. Inclínala un poco';
  if (v.letra < 7 && v.ancho * 1.4 < H * .75) return 'Acércala hasta llenar el marco';
  if (v.borrosa) return movil ? 'Está borrosa. Aléjala un poco y no la muevas' : 'Esta cámara no enfoca tan cerca. Usa el móvil o sube una foto';
  if (v.letra < 7) return 'Esta cámara no llega a leer el código. Usa el móvil o sube una foto';
  return 'No la muevas un momento';
}
/** Por qué no ha salido una foto, solo cuando se sabe. Sin luz tampoco se ve si hay carta: por eso esos dos casos se dicen juntos. */
export function pistaFoto(v) {
  if (!v) return ''; if (v.p < .5) return 'No veo ninguna carta en la foto. Hazla con buena luz y que la carta salga entera.';
  if (v.luz < 45) return 'La foto está muy oscura. Hazla con más luz.'; if (v.borrosa) return 'La foto está borrosa. Aléjate un poco y no muevas el móvil.'; return '';
}
