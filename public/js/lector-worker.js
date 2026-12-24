// La red corre aparte para que la cámara no se atasque
import { cargar, leer } from './red.js';
let red;
onmessage = async ({ data: { id, url, lineas } }) => {
  try {
    if (url) { red = await cargar(url); postMessage({ id, ok: 1 }); return; }
    postMessage({ id, ps: lineas.map((l) => leer(red, l.linea, l.ancho)) });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
