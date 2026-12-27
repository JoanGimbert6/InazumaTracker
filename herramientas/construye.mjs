// Construye .vercel/output (Build Output API v3). Las fotos de las cartas están en otro proyecto (herramientas/fotos.mjs).
// Lo ejecuta Vercel en remoto (buildCommand) y también sirve para probar en local sin --prebuilt.
import fs from 'node:fs';
import path from 'node:path';
import { anchosDe } from '../public/js/imagen.js';

/** El proyecto de las fotos. */
export const FOTOS = 'https://inazumatracker-fotos.vercel.app';
export const NOMBRE_WEBP = /^[\w-]{1,40}-\d-\d{2,4}\.webp$/;
const PROHIBIDO = /(?:^|[\\/])(?:\.env(?:[.\\/]|$)|(?:[^\\/]*\.db(?:[-.].*)?$)|privado(?:[\\/]|$)|lecturas(?:[\\/]|$)|data[\\/]buzon(?:[\\/]|$))/i;
const lee = (f) => fs.readFileSync(f, 'utf8');
const pon = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

/** Todos los archivos .webp que exigen data/app/escaneos.json y dorsos.json. */
export function esperados(raiz) {
  const esc = JSON.parse(lee(path.join(raiz, 'data/app/escaneos.json')));
  const dor = JSON.parse(lee(path.join(raiz, 'data/app/dorsos.json')));
  const lista = [];
  for (const [id, caras] of Object.entries(esc)) {
    for (let i = 0; i < caras.length; i++) {
      const v = caras[i]; if (!v) continue;
      for (const a of anchosDe(v[0])) lista.push(`${id}-${i}-${a}.webp`);
    }
  }
  for (const im of Object.values(dor.tipos ?? {})) {
    const base = im[0].split('/').at(-1);
    for (const a of anchosDe(im[2])) lista.push(`${base}-${a}.webp`);
  }
  return [...new Set(lista)].sort();
}

/** Comprueba que en una carpeta no se cuela nada privado ni bases de datos. */
export function compruebaLimpio(carpeta, { saltarVercel = false } = {}) {
  let n = 0, b = 0;
  for (const e of fs.readdirSync(carpeta, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const f = path.join(e.parentPath, e.name), rel = path.relative(carpeta, f);
    if (saltarVercel && (rel === path.join('.vercel', 'project.json') || rel.startsWith(`.vercel${path.sep}`))) continue;
    if (PROHIBIDO.test(rel)) throw new Error(`Esto no se publica: ${rel}`);
    n++; b += fs.statSync(f).size;
  }
  return { archivos: n, bytes: b };
}

/** Monta .vercel/output completo (función, estáticos y config.json). */
export function construye({
  raiz = path.join(import.meta.dirname, '..'),
  salida = path.join(raiz, '.vercel', 'output'),
} = {}) {
  const FUN = path.join(salida, 'functions', 'app.func'), FIJO = path.join(salida, 'static');
  fs.rmSync(salida, { recursive: true, force: true });

  /* La función: el servidor de siempre, sin cuentas ni buzón */
  for (const d of ['lib', 'public', 'data/historial']) fs.cpSync(path.join(raiz, d), path.join(FUN, d), { recursive: true });
  for (const f of ['server.js', 'package.json', 'data/arte_manual.json', ...['arte', 'cards', 'dorsos', 'escaneos', 'espana', 'reparto', 'sets', 'stats'].map((x) => `data/app/${x}.json`)]) {
    pon(path.join(FUN, f), fs.readFileSync(path.join(raiz, f)));
  }
  const precios = JSON.parse(lee(path.join(raiz, 'data/app/prices.json')));
  for (const p of Object.values(precios)) for (const o of p.obs ?? []) delete o.t;
  pon(path.join(FUN, 'data/app/prices.json'), JSON.stringify(precios));
  const man = JSON.parse(lee(path.join(FUN, 'public/manifest.webmanifest')));
  delete man.share_target;
  pon(path.join(FUN, 'public/manifest.webmanifest'), JSON.stringify(man));
  pon(path.join(FUN, 'index.mjs'), `Object.assign(process.env, { NODE_ENV: 'production', TRUST_PROXY: '1', SIN_CUENTAS: '1', PRECIOS_AUTO: '0', DB_PATH: ':memory:' });
const { server } = await import('./server.js');
export default (req, res) => new Promise((ok) => { res.on('close', ok); server.emit('request', req, res); });
`);
  pon(path.join(FUN, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs',
    shouldAddHelpers: false, supportsResponseStreaming: true, regions: ['cdg1'], maxDuration: 30,
  }));

  /* Estáticos servidos por Vercel; sw.js y HTML los escribe la función */
  fs.cpSync(path.join(FUN, 'public'), FIJO, { recursive: true, filter: (f) => !/(?:sw\.js|\.html)$/.test(f) });
  pon(path.join(FIJO, 'css/app.css'), ['tokens.css', 'app.css', 'estadio.css', 'pwa.css'].map((f) => lee(path.join(raiz, 'public/css', f))).join('\n'));

  /* La función no lleva las fotos, solo la lista de las que hay */
  const listaJson = JSON.stringify(esperados(raiz));
  for (const d of ['', 'dorsos']) pon(path.join(FUN, 'data/escaneos', d, 'lista.json'), listaJson);

  const fijo = { 'cache-control': 'public, max-age=31536000, immutable' };
  pon(path.join(salida, 'config.json'), JSON.stringify({
    version: 3,
    routes: [
      { src: '/.*', headers: { 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }, continue: true },
      { src: '/(?:css|js|fonts|datos|icons|img)/.*|/icon\\.svg', has: [{ type: 'query', key: 'v' }], headers: fijo, continue: true },
      { src: '/img/carta/([\\w-]+\\.webp)', dest: `${FOTOS}/img/carta/$1` },
      { handle: 'filesystem' },
      { src: '/.*', dest: '/app' },
    ],
  }));

  const { archivos, bytes } = compruebaLimpio(salida);
  return { archivos, bytes };
}

if (import.meta.main) {
  const r = construye();
  console.log(`${r.archivos} archivos, ${(r.bytes / 1e6).toFixed(1)} MB en .vercel/output`);
}
