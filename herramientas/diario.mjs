// El repaso diario de precios: lee lo que se puede leer, recalcula, comprueba y publica.
//   node herramientas/diario.mjs [--sin-publicar]
// 1. Tiendas que lo permiten (pipeline/lee_tiendas.py). eBay no: el contrato de su API prohíbe usar los anuncios para calcular precios.
// 2. Los precios que ha apuntado la gente en la web -> data/lecturas/web.json. Solo cuentan los que llevan enlace o en los que coinciden dos personas.
// 3. Recalcula con las comprobaciones de lib/actualiza.js. Si algo no cuadra, se quedan los de antes.
// 4. Pasa las pruebas, guarda los datos en git y publica. Con cambios a medias en el código no publica.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { turso } from '../lib/motor.js';
import { atomicWriteFile, createUpdater, huellaLecturas } from '../lib/actualiza.js';

const RAIZ = path.join(import.meta.dirname, '..'), DATA = path.join(RAIZ, 'data');
const di = (t) => console.log(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${t}`);
const corre = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { cwd: RAIZ, encoding: 'utf8', timeout: 25 * 60e3, ...o }); return { bien: r.status === 0, t: `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/vercel_blob_rw_\S+/g, '[TOKEN]').trim() }; };

/** De lo apuntado en la web a lecturas. `filas`: { user_id, card, cents, kind, source, url, seen }. Sin nombres de nadie. */
export function lecturasWeb(filas) {
  const cerca = (a, b) => a.card === b.card && a.kind === b.kind && a.user_id !== b.user_id && Math.max(a.cents, b.cents) <= 1.5 * Math.min(a.cents, b.cents);
  return filas.map((f) => ({ w: f.source, ...(f.url && { url: f.url }), titulo: '', precio: f.cents / 100, moneda: 'EUR', por: 'carta', n: 1, cartas: f.card, tipo: f.kind, vendida: f.kind === 'venta' ? f.seen : null, visto: f.seen, seguridad: f.url || filas.some((x) => cerca(f, x)) ? 'media' : 'baja', nota: 'Apuntado en la web' }));
}
/** Lo que hay sin guardar fuera de data/. `corre` recorta los espacios de los lados, así que a la primera línea le puede faltar uno. */
export const fueraDeDatos = (estado) => estado.split('\n').filter((l) => l.trim() && !/^\S{1,2}\s+data\//.test(l.trim()));
function entorno() { const f = path.join(RAIZ, '.env.local'); return Object.fromEntries((fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '').split(/\r?\n/).map((l) => /^(\w+)=["']?(.*?)["']?$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]])); }

async function main() {
  const env = { ...entorno(), ...process.env }, antes = huellaLecturas(DATA);
  di(corre('python', ['-X', 'utf8', 'pipeline/lee_tiendas.py']).t);
  if (env.TURSO_DATABASE_URL) {
    try {
      const { filas } = await turso({ url: env.TURSO_DATABASE_URL, token: env.TURSO_AUTH_TOKEN }).pide('SELECT user_id, card, cents, kind, source, url, seen FROM reports ORDER BY id');
      const f = path.join(DATA, 'lecturas', 'web.json'); if (filas.length || fs.existsSync(f)) atomicWriteFile(f, JSON.stringify(lecturasWeb(filas), null, 1)); di(`Apuntados en la web: ${filas.length}`);
    } catch (e) { di(`No se han podido leer los precios de la web: ${e.message}`); }
  }
  const sinGuardar = corre('git', ['status', '--porcelain', 'data/lecturas']).t; // lo que dejó antes la búsqueda diaria (pipeline/busqueda.py)
  if (huellaLecturas(DATA) === antes && !sinGuardar) return di('Nada nuevo.');
  const r = await createUpdater().runOnce({ force: true }); if (!r.ok) { process.exitCode = 1; return di(`No se han tocado los precios. ${r.reason}`); }
  di(`Precios recalculados: ${r.summary.priced} cartas con precio, ${r.summary.sold} por venta.`);
  if (process.argv.includes('--sin-publicar')) return;
  const sucio = fueraDeDatos(corre('git', ['status', '--porcelain']).t), rama = corre('git', ['branch', '--show-current']).t;
  if (sucio.length || rama !== 'main') return di('Hay cambios a medias en el código: no se publica hasta la próxima vez.');
  const p = corre('npm', ['test'], { shell: true }); if (!p.bien) { process.exitCode = 1; return di(`Las pruebas fallan: no se publica.\n${p.t.slice(-1500)}`); }
  corre('git', ['add', 'data']); if (corre('git', ['commit', '-m', 'Precios al día']).bien) corre('git', ['push', '-q']);
  const sube = corre('node', ['herramientas/publica.mjs']); if (!sube.bien) { process.exitCode = 1; return di(`No se ha preparado la publicación.\n${sube.t.slice(-800)}`); }
  const v = corre('npx', ['--yes', 'vercel@latest', 'deploy', '.vercel/subida', '--prod', '--yes'], { shell: true }); process.exitCode = v.bien ? 0 : 1; di(v.bien ? 'Publicado.' : `No se ha publicado.\n${v.t.slice(-800)}`);
}
if (import.meta.main) await main();
