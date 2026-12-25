// El lector corre aparte para que la cámara no se atasque
import { cargar } from './red.js';
import { indice, leerZona } from './lector.js';
import { cargaOjo, compara, localiza, estadoDe } from './ojo.js';
let red, idx, ojo, por;
onmessage = async ({ data: { id, url, ver, cartas, px, zona, mira, giro } }) => {
  try {
    if (url) { // si falla lo de reconocer por el dibujo, se sigue leyendo el código
      idx = indice(cartas); por = new Map(idx.codigos.map((c) => [c.clave, c])); [red, ojo] = await Promise.all([cargar(url), ver ? cargaOjo(ver).catch(() => null) : null]); postMessage({ id, r: { codigos: idx.codigos.length, ojo: Boolean(ojo) } }); return;
    }
    if (mira) {
      if (!ojo) { postMessage({ id, r: { p: 0, ciego: true } }); return; }
      const { q, p } = localiza(mira, ojo.marco); if (p < .5) { postMessage({ id, r: { p } }); return; }
      let c = compara(mira, q, ojo, giro == null ? undefined : [giro]); if (giro != null && c.orden[0].s < .6) c = compara(mira, q, ojo);
      if (c.orden[0].s < .6) { const e = compara(mira, q, ojo, [4, 5, 6, 7]); if (e.orden[0].s > .62) c = e; } // hay cámaras que dan la imagen en espejo
      postMessage({ id, r: { p, esq: c.esq, giro: c.giro, huella: c.orden.flatMap((o) => { const k = por.get(o.clave); return k ? [{ ...o, ids: k.ids, land: k.land }] : []; }), ...estadoDe(mira, c.esq) } }); return;
    }
    const r = leerZona(px, zona, idx, red); if (ojo) for (const o of r.orden) o.sabida = ojo.sabidas.has(o.clave); postMessage({ id, r });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
