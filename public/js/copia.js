// La colección de quien no tiene cuenta, en un archivo: guardarla, recuperarla y sacarla en CSV. Lo usan /coleccion y el perfil del navegador (perfil.js).
const CARTAS = 'inazumatracker:v1';
export const lee = (k) => { try { const o = JSON.parse(localStorage.getItem(k)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
export const guarda = (k, o) => { try { localStorage.setItem(k, JSON.stringify(o)); return true; } catch { return false; } };
export const cartas = () => lee(CARTAS);

/** Deja un archivo en el aparato. En el móvil se ofrece compartirlo, que es como se guarda donde uno quiere. */
async function baja(f) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
/** El mismo formato que /cuenta/copia.json. `extra`: lo que añada quien la pide. */
export const guardaCopia = (extra = {}) => baja(new File([JSON.stringify({ app: 'InazumaTracker', version: 1, ...extra, coleccion: cartas() })], `inazumatracker-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' }));
/** Junta la copia de un archivo con lo que haya aquí. Devuelve la copia y cuántas cartas traía; si no se puede, lanza el motivo. */
export async function recuperaCopia(f) {
  let o; try { if (f.size > 5e6) throw 0; o = JSON.parse(await f.text()); if (o?.app !== 'InazumaTracker' || !o.coleccion || typeof o.coleccion !== 'object') throw 0; } catch { throw new Error('Ese archivo no es una copia de InazumaTracker.'); }
  const mias = cartas(); let n = 0;
  for (const [id, i] of Object.entries(o.coleccion)) {
    const q = Math.trunc(Number(i?.q)); if (!/^[\w-]{1,40}$/.test(id) || id === '__proto__' || !(q >= 1 && q <= 999)) continue;
    const tuya = mias[id] ?? {}, x = { ...tuya, q: Math.max(tuya.q ?? 0, q) }; // no se pierde nada: de cada carta, la cantidad mayor
    if (!x.c && ['NM', 'EX', 'GD', 'PL'].includes(i.c)) x.c = i.c; if (x.p == null && Number.isInteger(i.p) && i.p >= 0 && i.p <= 1e8) x.p = i.p; if (!x.n && typeof i.n === 'string') x.n = i.n.slice(0, 200);
    mias[id] = x; n++;
  }
  if (!guarda(CARTAS, mias)) throw new Error('Este navegador no deja guardar datos.');
  dispatchEvent(new StorageEvent('storage', { key: CARTAS })); // app.js vuelve a pintar, como si se hubiera cambiado en otra pestaña
  return { o, n };
}
export const recuperadas = (n) => `Hecho: ${n.toLocaleString('es-ES')} ${n === 1 ? 'carta recuperada' : 'cartas recuperadas'}.`;

const caja = document.querySelector('[data-copia]');
if (caja) {
  const $ = (s) => caja.querySelector(s), aviso = $('[data-aviso]'), di = (t, mal = true) => { aviso.textContent = t; aviso.className = mal ? 'err' : 'aviso-bien'; aviso.hidden = !t; };
  const abre = document.querySelector('[data-copia-abre]'); abre.hidden = false; abre.addEventListener('click', () => { di(''); caja.showModal(); });
  caja.addEventListener('click', (e) => { if (e.target === caja) caja.close(); });
  const hay = () => { const si = Object.keys(cartas()).length > 0; di(si ? '' : 'Todavía no tienes cartas que guardar.'); return si; };
  $('[data-guarda-copia]').addEventListener('click', () => { if (hay()) guardaCopia(); });
  $('[data-csv]').addEventListener('click', async () => {
    if (!hay()) return; const items = Object.entries(cartas()).map(([card, i]) => ({ card, qty: i?.q, cond: i?.c ?? '', paid: i?.p ?? null, note: i?.n ?? '' }));
    const r = await fetch('/parcial/csv', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) }).catch(() => null);
    if (r?.ok) baja(new File([await r.blob()], 'inazumatracker.csv', { type: 'text/csv' })); else di('No se ha podido preparar el archivo. Comprueba la conexión.');
  });
  $('[data-abre-copia]').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { di(recuperadas((await recuperaCopia(f)).n), false); } catch (x) { di(x.message); } });
}
