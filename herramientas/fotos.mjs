// Publica las fotos de las cartas en su propio proyecto de Vercel (inazumatracker-fotos). La web las enseña por /img/carta/.
//   node herramientas/fotos.mjs [--desde https://otra-web]
// Solo se suben las nuevas o cambiadas: las demás las copia Vercel, al construir, de lo que ya está publicado. Si no hay cambios, no hace nada.
// --desde: de dónde copiarlas la primera vez, cuando el proyecto todavía está vacío.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { FOTOS, NOMBRE_WEBP, esperados } from './construye.mjs';

const RAIZ = path.join(import.meta.dirname, '..'), PROYECTO = 'inazumatracker-fotos', TOPE = 95e6, A_LA_VEZ = 24;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const pon = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const rutaDe = (carpeta, f) => path.join(carpeta, f.startsWith('dorso-') ? 'dorsos' : '', f);

/** Todas las fotos que necesita la web, con su huella. */
export function lista(raiz = RAIZ, carpeta = process.env.ESCANEOS || path.join(raiz, 'data', 'escaneos')) {
  return Object.fromEntries(esperados(raiz).map((f) => {
    if (!NOMBRE_WEBP.test(f)) throw new Error(`Nombre de imagen no válido: ${f}`);
    const r = rutaDe(carpeta, f); if (!fs.existsSync(r)) throw new Error(`Falta el archivo de escaneo: ${r}`);
    return [f, sha(fs.readFileSync(r))];
  }));
}
/** Las que hay que subir porque no están publicadas o han cambiado. */
export const nuevas = (quiero, hay) => Object.keys(quiero).filter((f) => quiero[f] !== hay[f]);

/** Monta la carpeta que se sube: la lista, las fotos que faltan y este mismo archivo, que es quien construye. */
export function prepara({ raiz = RAIZ, carpeta = process.env.ESCANEOS || path.join(raiz, 'data', 'escaneos'), destino, quiero, sube, desde }) {
  fs.rmSync(path.join(destino, 'nuevas'), { recursive: true, force: true }); let bytes = 0;
  for (const f of sube) { const b = fs.readFileSync(rutaDe(carpeta, f)); bytes += b.length; pon(path.join(destino, 'nuevas', f), b); }
  if (bytes > TOPE) throw new Error(`Las fotos nuevas pesan ${(bytes / 1e6).toFixed(0)} MB y Vercel deja subir 100 de una vez: publícalas en varias tandas`);
  pon(path.join(destino, 'lista.json'), JSON.stringify(quiero)); pon(path.join(destino, 'desde.json'), JSON.stringify(desde));
  for (const f of ['herramientas/fotos.mjs', 'herramientas/construye.mjs', 'public/js/imagen.js']) pon(path.join(destino, f), fs.readFileSync(path.join(RAIZ, f)));
  pon(path.join(destino, 'package.json'), '{"private":true,"type":"module","engines":{"node":">=24"}}');
  pon(path.join(destino, 'vercel.json'), JSON.stringify({ framework: null, installCommand: 'true', buildCommand: 'node herramientas/fotos.mjs --construye' }));
  return bytes;
}

/** Lo que ejecuta Vercel: junta las subidas y las ya publicadas, comprobando la huella de cada una. */
export async function construyeFotos({ raiz = RAIZ, salida = path.join(raiz, '.vercel', 'output'), pide = fetch, espera = 1000 } = {}) {
  const lee = (f) => JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8')), quiero = lee('lista.json'), desde = lee('desde.json'), todas = Object.keys(quiero);
  fs.rmSync(salida, { recursive: true, force: true }); let i = 0, copiadas = 0;
  const trae = async (f) => {
    const local = path.join(raiz, 'nuevas', f); if (fs.existsSync(local)) return fs.readFileSync(local);
    for (let n = 1; ; n++) {
      let falla; try { const r = await pide(`${desde}/img/carta/${f}?v=${quiero[f].slice(0, 8)}`); if (r.ok) { copiadas++; return Buffer.from(await r.arrayBuffer()); } falla = `respuesta ${r.status}`; } catch (e) { falla = e.message; }
      if (n === 4) throw new Error(`No se ha podido copiar ${f}: ${falla}`);
      await new Promise((ok) => setTimeout(ok, n * n * espera));
    }
  };
  await Promise.all(Array.from({ length: A_LA_VEZ }, async () => {
    while (i < todas.length) {
      const f = todas[i++]; if (!NOMBRE_WEBP.test(f)) throw new Error(`Nombre de imagen no válido: ${f}`);
      const b = await trae(f); if (sha(b) !== quiero[f]) throw new Error(`Huella distinta en ${f}`);
      pon(path.join(salida, 'static/img/carta', f), b);
    }
  }));
  pon(path.join(salida, 'static/lista.json'), JSON.stringify(quiero));
  pon(path.join(salida, 'config.json'), JSON.stringify({ version: 3, routes: [
    { src: '/.*', headers: { 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }, continue: true },
    { src: '/img/.*', has: [{ type: 'query', key: 'v' }], headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { handle: 'filesystem' },
  ] }));
  return { fotos: todas.length, copiadas };
}

const vercel = (args, cwd) => {
  const win = process.platform === 'win32', r = spawnSync(win ? 'cmd.exe' : 'npx', [...(win ? ['/d', '/c', 'npx'] : []), '--yes', 'vercel@latest', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`vercel ${args[0]} ha fallado:\n${`${r.stderr}${r.stdout}`.trim().slice(-1500)}`);
};

if (import.meta.main && process.argv.includes('--construye')) {
  const r = await construyeFotos(); console.log(`${r.fotos} fotos, ${r.copiadas} copiadas de lo ya publicado`);
} else if (import.meta.main) {
  const k = process.argv.indexOf('--desde'), otra = k > 0 ? process.argv[k + 1] : null, quiero = lista(); let hay = {};
  if (otra) hay = quiero; // la primera vez se copian todas de ahí, y la huella dice si son las mismas
  else { const r = await fetch(`${FOTOS}/lista.json`, { cache: 'no-store' }); if (!r.ok) throw new Error(`No se puede leer lo publicado en ${FOTOS} (${r.status})`); hay = await r.json(); }
  const sube = nuevas(quiero, hay), quita = Object.keys(hay).filter((f) => !(f in quiero));
  if (!otra && !sube.length) console.log(`Fotos al día: ${Object.keys(quiero).length}${quita.length ? ` (${quita.length} ya no se usan)` : ''}`);
  else {
    const destino = path.join(RAIZ, '.vercel', 'fotos'), bytes = prepara({ destino, quiero, sube, desde: otra ?? FOTOS });
    console.log(`${Object.keys(quiero).length} fotos: ${sube.length} por subir (${(bytes / 1e6).toFixed(1)} MB)`);
    if (!process.argv.includes('--sin-subir')) {
      if (!fs.existsSync(path.join(destino, '.vercel', 'project.json'))) vercel(['link', '--project', PROYECTO, '--yes'], destino);
      vercel(['deploy', '--prod', '--yes'], destino);
      const ya = await (await fetch(`${FOTOS}/lista.json`, { cache: 'no-store' })).json(); if (nuevas(quiero, ya).length) throw new Error('Se han publicado, pero la lista que sale no es la nueva');
      console.log('Fotos publicadas');
    }
  }
}
