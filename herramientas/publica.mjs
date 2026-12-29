// Monta .vercel/subida, la carpeta con lo justo para desplegar la web en Vercel:
//   node herramientas/publica.mjs    (antes publica las fotos nuevas, si las hay: herramientas/fotos.mjs)
//   npx vercel deploy .vercel/subida --prod
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compruebaLimpio } from './construye.mjs';

const RAIZ = path.join(import.meta.dirname, '..');
const TOPE_SUBIDA = 100e6;
const lee = (f) => fs.readFileSync(f, 'utf8');
const pon = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

/** Prepara una carpeta limpia solo con los archivos en lista blanca que se suben a Vercel. */
export function preparaSubida({
  raiz = RAIZ,
  destino = path.join(raiz, '.vercel', 'subida'),
} = {}) {
  fs.rmSync(destino, { recursive: true, force: true });
  for (const d of ['lib', 'public', 'data/historial']) fs.cpSync(path.join(raiz, d), path.join(destino, d), { recursive: true });
  for (const f of [
    'server.js', 'package.json', 'data/arte_manual.json', 'herramientas/construye.mjs',
    ...['arte', 'cards', 'dorsos', 'escaneos', 'espana', 'reparto', 'reto', 'sets', 'stats'].map((x) => `data/app/${x}.json`),
  ]) pon(path.join(destino, f), fs.readFileSync(path.join(raiz, f)));

  // Los títulos de los anuncios tampoco salen en la subida
  const precios = JSON.parse(lee(path.join(raiz, 'data/app/prices.json')));
  for (const p of Object.values(precios)) for (const o of p.obs ?? []) delete o.t;
  pon(path.join(destino, 'data/app/prices.json'), JSON.stringify(precios));

  pon(path.join(destino, 'vercel.json'), JSON.stringify({
    framework: null,
    installCommand: 'true',
    buildCommand: 'node herramientas/construye.mjs',
  }, null, 2));

  const proy = path.join(raiz, '.vercel', 'project.json');
  if (fs.existsSync(proy)) pon(path.join(destino, '.vercel', 'project.json'), fs.readFileSync(proy));

  const { archivos, bytes } = compruebaLimpio(destino, { saltarVercel: true });
  if (bytes > TOPE_SUBIDA) throw new Error(`La carpeta de subida pesa ${(bytes / 1e6).toFixed(1)} MB y pasa de los 100 MB de Hobby`);
  return { archivos, bytes };
}

if (import.meta.main) {
  // Primero las fotos: la web no puede enseñar una que aún no esté publicada
  if (spawnSync(process.execPath, [path.join(import.meta.dirname, 'fotos.mjs')], { cwd: RAIZ, stdio: 'inherit' }).status !== 0) process.exit(1);
  const s = preparaSubida();
  console.log(`Carpeta lista en .vercel/subida: ${s.archivos} archivos, ${(s.bytes / 1e6).toFixed(2)} MB`);
}
