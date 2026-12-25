// El lector corre aparte para que la cámara no se atasque
import { cargar } from './red.js';
import { indice, leerZona } from './lector.js';
let red, idx;
onmessage = async ({ data: { id, url, cartas, px, zona } }) => {
  try {
    if (url) { idx = indice(cartas); red = await cargar(url); postMessage({ id, r: idx.codigos.length }); return; }
    postMessage({ id, r: leerZona(px, zona, idx, red) });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
