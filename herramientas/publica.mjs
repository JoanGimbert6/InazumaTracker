// Prepara la versión pública en .vercel/output: node herramientas/publica.mjs
// Antes hay que tener data/web (pipeline/prepara_web.py). Después se sube con: npx vercel deploy --prebuilt --prod
// No lleva cuentas ni buzón, y nunca entran la base de datos, data/privado ni las lecturas.
import fs from 'node:fs'; import path from 'node:path';
const RAIZ = path.join(import.meta.dirname, '..'), WEB = path.join(RAIZ, 'data', 'web'), SALE = path.join(RAIZ, '.vercel', 'output');
const FUN = path.join(SALE, 'functions', 'app.func'), FIJO = path.join(SALE, 'static'), TOPE = 100e6;
if (!fs.existsSync(path.join(WEB, 'lista.json'))) { console.error('Falta data/web. Ejecuta antes pipeline/prepara_web.py.'); process.exit(1); }
const lee = (f) => fs.readFileSync(f, 'utf8'), pon = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
fs.rmSync(SALE, { recursive: true, force: true });

/* La función: el servidor de siempre, con lo justo para funcionar */
for (const d of ['lib', 'public', 'data/historial']) fs.cpSync(path.join(RAIZ, d), path.join(FUN, d), { recursive: true });
for (const f of ['server.js', 'package.json', 'data/arte_manual.json', ...['arte', 'cards', 'espana', 'reparto', 'sets', 'stats'].map((x) => `data/app/${x}.json`)]) pon(path.join(FUN, f), fs.readFileSync(path.join(RAIZ, f)));
const precios = JSON.parse(lee(path.join(RAIZ, 'data/app/prices.json'))); for (const p of Object.values(precios)) for (const o of p.obs ?? []) delete o.t; // los títulos de los anuncios no se enseñan
pon(path.join(FUN, 'data/app/prices.json'), JSON.stringify(precios));
for (const f of ['escaneos', 'dorsos']) pon(path.join(FUN, `data/app/${f}.json`), lee(path.join(WEB, `${f}.json`)));
for (const d of ['', 'dorsos']) pon(path.join(FUN, 'data/escaneos', d, 'lista.json'), lee(path.join(WEB, 'lista.json')));
const cambia = (f, a, b) => { const t = lee(path.join(FUN, f)); if (!t.includes(a)) throw new Error(`${f} ha cambiado: no encuentro «${a}»`); pon(path.join(FUN, f), t.replace(a, b)); };
cambia('public/js/imagen.js', 'const PROPIOS = ANCHOS;', 'const PROPIOS = [240];');
const man = JSON.parse(lee(path.join(FUN, 'public/manifest.webmanifest'))); delete man.share_target; pon(path.join(FUN, 'public/manifest.webmanifest'), JSON.stringify(man));
pon(path.join(FUN, 'index.mjs'), `Object.assign(process.env, { NODE_ENV: 'production', TRUST_PROXY: '1', SIN_CUENTAS: '1', PRECIOS_AUTO: '0', DB_PATH: ':memory:' });
const { server } = await import('./server.js');
export default (req, res) => new Promise((ok) => { res.on('close', ok); server.emit('request', req, res); });
`);
pon(path.join(FUN, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, regions: ['cdg1'], maxDuration: 30 }));

/* Lo que no cambia sale de la red de Vercel sin pasar por la función. sw.js y el HTML no: los escribe el servidor */
fs.cpSync(path.join(FUN, 'public'), FIJO, { recursive: true, filter: (f) => !/(?:sw\.js|\.html)$/.test(f) });
pon(path.join(FIJO, 'css/app.css'), ['tokens.css', 'app.css', 'pwa.css'].map((f) => lee(path.join(RAIZ, 'public/css', f))).join('\n')); // como JUNTAS en server.js
fs.mkdirSync(path.join(FIJO, 'img/carta'), { recursive: true });
for (const f of JSON.parse(lee(path.join(WEB, 'lista.json')))) fs.copyFileSync(path.join(WEB, 'carta', f), path.join(FIJO, 'img/carta', f));
const fijo = { 'cache-control': 'public, max-age=31536000, immutable' };
pon(path.join(SALE, 'config.json'), JSON.stringify({ version: 3, routes: [
  { src: '/.*', headers: { 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }, continue: true },
  { src: '/(?:css|js|fonts|datos|icons|img)/.*|/icon\\.svg', has: [{ type: 'query', key: 'v' }], headers: fijo, continue: true },
  { handle: 'filesystem' },
  { src: '/.*', dest: '/app' },
] }));

let n = 0, b = 0; for (const e of fs.readdirSync(SALE, { recursive: true, withFileTypes: true })) if (e.isFile()) { const f = path.join(e.parentPath, e.name); if (/\.db|privado|lecturas/.test(path.relative(SALE, f))) throw new Error(`Esto no se publica: ${f}`); n++; b += fs.statSync(f).size; }
console.log(`${n} archivos, ${(b / 1e6).toFixed(1)} MB en .vercel/output`); if (b > TOPE) { console.error('Pasa de los 100 MB del plan gratuito: baja TOPE o CALIDAD en pipeline/prepara_web.py.'); process.exit(1); }
