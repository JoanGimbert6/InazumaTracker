// El lector corre aparte para que la cámara no se atasque
import { cargar } from './red.js';
import { indice, leerZona } from './lector.js';
import { cargaOjo, estadoDe, reconoce } from './ojo.js';
let red, idx, ojo, por;
onmessage = async ({ data: { id, url, ver, cartas, px, zona, mira, giro, intento, todas } }) => {
  try {
    if (url) { // si falla lo de reconocer por el dibujo, se sigue leyendo el código
      idx = indice(cartas); por = new Map(idx.codigos.map((c) => [c.clave, c])); [red, ojo] = await Promise.all([cargar(url), ver ? cargaOjo(ver).catch(() => null) : null]); postMessage({ id, r: { codigos: idx.codigos.length, series: ojo ? [...new Set([...ojo.sabidas].map((c) => c.split('|')[0]))] : [] } }); return;
    }
    if (mira) {
      if (!ojo) { postMessage({ id, r: { p: 0, ciego: true } }); return; }
      const c = reconoce(mira, ojo, { giro, intento, todas }); if (!c.orden.length) { postMessage({ id, r: { p: c.p } }); return; }
      postMessage({ id, r: { p: c.p, esq: c.esq, giro: c.giro, huella: c.orden.flatMap((o) => { const claves = o.clave.split(' '), k = claves.map((c) => por.get(c)).filter(Boolean); return k.length ? [{ clave: claves[0], claves, s: o.s, ids: k.flatMap((x) => x.ids), land: k[0].land }] : []; }), ...estadoDe(mira, c.esq) } }); return;
    }
    const r = leerZona(px, zona, idx, red); if (ojo) for (const o of r.orden) o.sabida = ojo.sabidas.has(o.clave); postMessage({ id, r });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
