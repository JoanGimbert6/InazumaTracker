// Empaqueta los escaneos en .tar estables, sube solo los que cambian al almacén Vercel Blob privado
// y monta la carpeta lista blanca .vercel/subida para desplegar con construcción remota en Vercel:
//   node herramientas/publica.mjs
//   npx vercel deploy .vercel/subida --prod
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compruebaLimpio, empaquetaTar, esperados } from './construye.mjs';

const RAIZ = path.join(import.meta.dirname, '..');
const PREFIJO = 'escaneos/', TOPE_SUBIDA = 100e6;
const lee = (f) => fs.readFileSync(f, 'utf8');
const pon = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

/** Reparto estable por expansión: añadir cartas francesas (UTC/FI/GC/S2) solo toca el paquete «fr». */
export function grupoDe(nombre, setDe) {
  if (nombre.startsWith('dorso-')) return 'eu';
  const id = nombre.replace(/-\d+-\d+\.webp$/, ''), s = setDe.get(id) ?? '';
  if (id === 'IG-P4-000') return 'sueltas'; // llegó después: aparte, para no rehacer el paquete go-a
  if (s === 'UTC' || s === 'FI' || s === 'GC' || s === 'S2') return 'fr';
  if (s === 'FF' || s === 'S1') return 'eu';
  if (/^(?:1-|2-[12]$)/.test(s)) return 'ie-12';
  if (/^(?:2-[34]|3-[12])$/.test(s)) return 'ie-23';
  if (/^3-/.test(s)) return 'ie-3';
  if (s === 'R2') return 'ie-r2';
  if (s === 'R1' || /^[YP]/.test(s)) return 'ie-r1';
  if (s === 'IG-11') return 'go-b';
  if (s.startsWith('IG-')) return 'go-a';
  return 'otros';
}

/** Construye los paquetes .tar deterministas con nombre por contenido en `dirPaquetes`. */
export function preparaPaquetes({
  raiz = RAIZ,
  carpetaEscaneos = process.env.ESCANEOS || path.join(raiz, 'data', 'escaneos'),
  dirPaquetes = path.join(raiz, '.vercel', 'paquetes'),
} = {}) {
  const cards = JSON.parse(lee(path.join(raiz, 'data/app/cards.json')));
  const setDe = new Map(cards.map((c) => [c.id, c.set]));
  const lista = esperados(raiz);
  if (!lista.length) throw new Error('No hay escaneos en data/app/escaneos.json');

  const grupos = new Map();
  for (const nombre of lista) {
    const ruta = path.join(carpetaEscaneos, nombre.startsWith('dorso-') ? 'dorsos' : '', nombre);
    if (!fs.existsSync(ruta)) throw new Error(`Falta el archivo de escaneo: ${ruta}`);
    const g = grupoDe(nombre, setDe);
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push({ nombre, ruta });
  }

  fs.mkdirSync(dirPaquetes, { recursive: true });
  const paquetes = [], activos = new Set();
  for (const grupo of [...grupos.keys()].sort()) {
    const tmp = path.join(dirPaquetes, `.${grupo}.tmp.tar`);
    const { sha256, bytes, archivos } = empaquetaTar(grupos.get(grupo), tmp);
    const archivo = `${grupo}-${sha256.slice(0, 16)}.tar`;
    const destino = path.join(dirPaquetes, archivo);
    if (fs.existsSync(destino)) fs.rmSync(tmp, { force: true });
    else fs.renameSync(tmp, destino);
    activos.add(archivo);
    paquetes.push({ grupo, pathname: `${PREFIJO}${archivo}`, bytes, archivos, sha256 });
  }
  for (const f of fs.readdirSync(dirPaquetes)) if (f.endsWith('.tar') && !activos.has(f)) fs.rmSync(path.join(dirPaquetes, f), { force: true });

  return { version: 1, totalArchivos: lista.length, paquetes };
}

/** Lee BLOB_READ_WRITE_TOKEN del entorno o de .env.local (sin imprimirlo nunca). */
function leeToken(raiz = RAIZ) {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  const f = path.join(raiz, '.env.local');
  if (fs.existsSync(f)) {
    const m = /^BLOB_READ_WRITE_TOKEN=(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\r\n]+))/m.exec(lee(f));
    if (m) return m[1] ?? m[2] ?? m[3];
  }
  throw new Error('Falta BLOB_READ_WRITE_TOKEN. Ejecuta `npx vercel env pull` para crear .env.local.');
}

/** Ejecuta el CLI de Vercel con los argumentos indicados, ocultando cualquier token en errores. */
function vercel(args, { cwd = RAIZ } = {}) {
  const win = process.platform === 'win32';
  const r = spawnSync(win ? 'cmd.exe' : 'npx', win ? ['/d', '/c', 'npx', '--yes', 'vercel@latest', ...args] : ['--yes', 'vercel@latest', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.status !== 0) {
    const detalle = [r.stderr, r.stdout].filter(Boolean).join('\n').trim().replace(/vercel_blob_rw_\S+/g, '[TOKEN]');
    throw new Error(`vercel ${args.slice(0, 2).join(' ')} falló (${r.status})${detalle ? `:\n${detalle}` : ''}`);
  }
  return r.stdout ?? '';
}

/** Sube al almacén privado solo los paquetes que han cambiado. Cada uno sustituye al anterior de su grupo antes de pasar al siguiente,
 * empezando por los que menos crecen: todos los nuevos y los viejos a la vez no caben en el 1 GB gratuito. Al final borra lo que sobre. */
export function sincronizaBlob(manifiesto, dirPaquetes, { ejecuta = vercel, token, borrar = false } = {}) {
  const rw = ejecuta === vercel ? ['--rw-token', token ?? leeToken()] : [];
  const salida = ejecuta(['blob', 'list', '--prefix', PREFIJO, '--limit', '1000', '--json', ...rw]);
  const j0 = salida.indexOf('{'), j1 = salida.lastIndexOf('}');
  if (j0 < 0 || j1 < j0) throw new Error('No pude leer la lista de Vercel Blob');
  const actuales = new Map((JSON.parse(salida.slice(j0, j1 + 1)).blobs ?? []).map((b) => [b.pathname, b]));

  let subidos = 0, sinCambios = 0, borrados = 0;
  // Vercel exige que alguien apruebe cada borrado: sin --borrar-viejos se para antes de tocar nada y dice cuáles son
  const nuevos = new Set(manifiesto.paquetes.map((p) => p.pathname)), viejosTodos = [...actuales.values()].filter((b) => !nuevos.has(b.pathname));
  if (viejosTodos.length && !borrar) throw new Error(`Hay que borrar ${viejosTodos.length} paquetes viejos (${(viejosTodos.reduce((n, b) => n + b.size, 0) / 1e6).toFixed(0)} MB) y no se puede deshacer:\n${viejosTodos.map((b) => `  ${b.pathname}`).join('\n')}\nSi está aprobado, repite con --borrar-viejos.`);
  const quita = (l) => { for (const v of l) { ejecuta(['blob', 'delete', v, '--confirm-name', v, ...rw]); actuales.delete(v); borrados++; } };
  const deseados = new Set();
  const viejosDe = (p) => [...actuales.values()].filter((b) => b.pathname !== p.pathname && b.pathname.startsWith(`${PREFIJO}${p.grupo}-`) && /^[0-9a-f]{16}\.tar$/.test(b.pathname.slice(PREFIJO.length + p.grupo.length + 1)));
  const crece = (p) => p.bytes - viejosDe(p).reduce((n, b) => n + b.size, 0);
  for (const p of [...manifiesto.paquetes].sort((x, y) => crece(x) - crece(y))) {
    deseados.add(p.pathname);
    const ya = actuales.get(p.pathname);
    if (ya && ya.size === p.bytes) { sinCambios++; quita(viejosDe(p).map((b) => b.pathname)); continue; }
    const local = path.relative(RAIZ, path.join(dirPaquetes, path.basename(p.pathname)));
    ejecuta(['blob', 'put', local, '--pathname', p.pathname, '--access', 'private', '--no-multipart', '--content-type', 'application/x-tar', '--force', ...rw]);
    subidos++;
    quita(viejosDe(p).map((b) => b.pathname));
  }
  quita([...actuales.keys()].filter((k) => !deseados.has(k)));
  return { subidos, sinCambios, borrados, operacionesAvanzadas: 1 + subidos };
}

/** Prepara una carpeta limpia solo con los archivos en lista blanca que se suben a Vercel. */
export function preparaSubida({
  raiz = RAIZ,
  destino = path.join(raiz, '.vercel', 'subida'),
  manifiesto,
} = {}) {
  fs.rmSync(destino, { recursive: true, force: true });
  for (const d of ['lib', 'public', 'data/historial']) fs.cpSync(path.join(raiz, d), path.join(destino, d), { recursive: true });
  for (const f of [
    'server.js', 'package.json', 'data/arte_manual.json', 'herramientas/construye.mjs',
    ...['arte', 'cards', 'dorsos', 'escaneos', 'espana', 'reparto', 'sets', 'stats'].map((x) => `data/app/${x}.json`),
  ]) pon(path.join(destino, f), fs.readFileSync(path.join(raiz, f)));

  // Los títulos de los anuncios tampoco salen en la subida
  const precios = JSON.parse(lee(path.join(raiz, 'data/app/prices.json')));
  for (const p of Object.values(precios)) for (const o of p.obs ?? []) delete o.t;
  pon(path.join(destino, 'data/app/prices.json'), JSON.stringify(precios));

  pon(path.join(destino, 'paquetes.json'), JSON.stringify(manifiesto, null, 2));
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
  const sinSubir = process.argv.includes('--sin-subir');
  const dirPaquetes = path.join(RAIZ, '.vercel', 'paquetes');
  const manifiesto = preparaPaquetes({ raiz: RAIZ, dirPaquetes });
  const totalBytes = manifiesto.paquetes.reduce((s, p) => s + p.bytes, 0);
  console.log(`${manifiesto.paquetes.length} paquetes, ${manifiesto.totalArchivos} imágenes, ${(totalBytes / 1e6).toFixed(1)} MB`);
  for (const p of manifiesto.paquetes) console.log(`  ${p.pathname}  ${(p.bytes / 1e6).toFixed(1)} MB  (${p.archivos} archivos)`);

  if (!sinSubir) {
    const r = sincronizaBlob(manifiesto, dirPaquetes, { borrar: process.argv.includes('--borrar-viejos') });
    console.log(`Blob sincronizado: ${r.subidos} subidos, ${r.sinCambios} sin cambios, ${r.borrados} borrados (~${r.operacionesAvanzadas} operaciones avanzadas)`);
  }
  const s = preparaSubida({ raiz: RAIZ, manifiesto });
  console.log(`Carpeta lista en .vercel/subida: ${s.archivos} archivos, ${(s.bytes / 1e6).toFixed(2)} MB`);
  console.log('Previsualización: npx vercel deploy .vercel/subida');
  console.log('Producción:       npx vercel deploy .vercel/subida --prod');
}
