/**
 * De dónde sale la imagen de cada carta: el escaneo propio si está en disco y, si no, el de la wiki.
 * Índice: data/app/escaneos.json (en git). Imágenes: data/escaneos (fuera de git). Las hace pipeline/prepara_escaneos.py.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ANCHOS } from '../public/js/imagen.js';
export { foto, juego, propia } from '../public/js/imagen.js';

const RAIZ = path.join(import.meta.dirname, '..', 'data');
const INDICE = path.resolve(process.env.ESCANEOS_INDICE || path.join(RAIZ, 'app', 'escaneos.json'));
export const CARPETA = path.resolve(process.env.ESCANEOS || path.join(RAIZ, 'escaneos'));

/** nombre de archivo -> versión. Solo lo que está en el índice y en el disco: es lo único que sirve la ruta. */
let archivos = new Map(); let firma = '';
const huella = () => [INDICE, CARPETA].map((f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }).join();
/** ¿Han cambiado el índice o la carpeta desde la última vez? */
export const cambiado = () => huella() !== firma;
export const hayPropios = () => archivos.size > 0;

const nombre = (id, cara, ancho) => `${id}-${cara}-${ancho}.webp`;
const anchosDe = (w) => [...ANCHOS.filter((a) => a < w), w];
/** Pone en `c.img` la imagen que toca. `c.wiki` guarda las de la wiki, por si las propias dejan de estar. */
export function ponImagenes(cards) {
  firma = huella(); archivos = new Map(); let indice = {}, hay = new Set();
  try { hay = new Set(fs.readdirSync(CARPETA)); if (hay.size) indice = JSON.parse(fs.readFileSync(INDICE, 'utf8')); } catch { /* sin escaneos propios se usa la wiki */ }
  for (const c of cards) {
    c.wiki ??= c.img; c.img = c.wiki; const caras = Object.hasOwn(indice, c.id) ? indice[c.id] : null;
    if (!Array.isArray(caras) || !caras.length) continue;
    const lista = caras.flatMap(([w, , , ver], i) => anchosDe(w).map((a) => [nombre(c.id, i, a), ver]));
    if (!lista.every(([f]) => hay.has(f))) continue; // a medias no vale
    for (const [f, ver] of lista) archivos.set(f, ver);
    c.img = caras.map(([w, h, tono, ver], i) => [`/img/carta/${c.id}-${i}`, ver, w, h, tono]);
  }
}

const RUTA = /^\/img\/carta\/([\w-]{1,40}-\d-\d{2,4}\.webp)$/;
export const esRuta = (p) => p.startsWith('/img/carta/');
/** Sirve un escaneo leyéndolo del disco a trozos. Devuelve false si no existe. */
export async function sirve(c, p) {
  const f = RUTA.exec(p)?.[1]; const ver = f && archivos.get(f); if (!ver) return false;
  const etag = `"${ver}-${f.split('-').at(-1).slice(0, -5)}"`;
  const h = { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', etag, 'cache-control': c.q.get('v') === ver ? 'public, max-age=31536000, immutable' : 'no-cache' };
  if ((c.req.headers['if-none-match'] ?? '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) { c.res.writeHead(304, h); c.res.end(); return true; }
  let d; try { d = await fs.promises.open(path.join(CARPETA, f)); } catch { return false; }
  h['content-length'] = (await d.stat()).size; c.res.writeHead(200, h);
  if (c.req.method === 'HEAD') { await d.close(); c.res.end(); return true; }
  const s = d.createReadStream(); s.on('error', () => c.res.destroy()); c.res.on('close', () => s.destroy()); s.pipe(c.res); return true;
}
