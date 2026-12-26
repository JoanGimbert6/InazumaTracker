// Construye .vercel/output (Build Output API v3) descargando los paquetes de escaneos desde Vercel Blob privado.
// Lo ejecuta Vercel en remoto (buildCommand) y también sirve para probar en local sin --prebuilt.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { anchosDe } from '../public/js/imagen.js';

export const NOMBRE_WEBP = /^[\w-]{1,40}-\d-\d{2,4}\.webp$/;
const PROHIBIDO = /(?:^|[\\/])(?:\.env(?:[.\\/]|$)|(?:[^\\/]*\.db(?:[-.].*)?$)|privado(?:[\\/]|$)|lecturas(?:[\\/]|$)|data[\\/]buzon(?:[\\/]|$))/i;
const BLOQUE = 512, CERO = Buffer.alloc(BLOQUE);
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

/** Dirección de un objeto en un almacén Vercel Blob privado a partir del token. */
export function urlBlob(token, pathname) {
  const store = String(token ?? '').split('_')[3]?.toLowerCase();
  if (!store || !/^[a-z0-9]+$/.test(store)) throw new Error('BLOB_READ_WRITE_TOKEN no tiene el formato esperado');
  const ruta = pathname.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  return `https://${store}.private.blob.vercel-storage.com/${ruta}`;
}

/** Cabecera POSIX ustar determinista (mtime/uid/gid=0) para un archivo plano. */
function cabeceraTar(nombre, size) {
  if (!NOMBRE_WEBP.test(nombre)) throw new Error(`Nombre de imagen no válido: ${nombre}`);
  const h = Buffer.alloc(BLOQUE);
  h.write(nombre, 0, 100, 'ascii');
  h.write('0000644\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  h.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  h.write('00000000000\0', 136, 12, 'ascii');
  h.fill(0x20, 148, 156);
  h.write('0', 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  let suma = 0; for (let i = 0; i < BLOQUE; i++) suma += h[i];
  h.write(`${suma.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return h;
}

/** Escribe un .tar determinista con entradas [{ nombre, ruta }] ordenadas por nombre y devuelve su huella. */
export function empaquetaTar(entradas, destino) {
  const orden = [...entradas].sort((a, b) => (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const fd = fs.openSync(destino, 'w'), hash = createHash('sha256');
  let bytes = 0;
  const mete = (buf) => { fs.writeSync(fd, buf); hash.update(buf); bytes += buf.length; };
  try {
    for (const { nombre, ruta } of orden) {
      const datos = fs.readFileSync(ruta);
      mete(cabeceraTar(nombre, datos.length));
      mete(datos);
      const resto = datos.length % BLOQUE;
      if (resto) mete(CERO.subarray(0, BLOQUE - resto));
    }
    mete(CERO); mete(CERO);
  } finally { fs.closeSync(fd); }
  return { sha256: hash.digest('hex'), bytes, archivos: orden.length };
}

/** Extrae un .tar en streaming comprobando cabecera, nombres permitidos, SHA-256, tamaño y número de archivos. */
export async function desempaquetaTar(flujo, destino, esperado) {
  fs.mkdirSync(destino, { recursive: true });
  const hash = createHash('sha256'), vistos = new Set(), nombres = [];
  let bytes = 0, estado = 'cab', falta = 0, relleno = 0, buf = Buffer.alloc(0);
  let actual = '', partes = [], fin = false;

  const procesa = () => {
    while (true) {
      if (estado === 'cab') {
        if (buf.length < BLOQUE) return;
        const h = buf.subarray(0, BLOQUE); buf = buf.subarray(BLOQUE);
        if (h.every((x) => x === 0)) { fin = true; continue; }
        if (fin) throw new Error('Paquete .tar corrupto: datos después del final');
        const guardada = parseInt(h.subarray(148, 156).toString('ascii').replace(/\0.*$/, '').trim(), 8);
        let suma = 0; for (let i = 0; i < BLOQUE; i++) suma += i >= 148 && i < 156 ? 0x20 : h[i];
        if (!Number.isFinite(guardada) || suma !== guardada) throw new Error('Paquete .tar corrupto: suma de cabecera incorrecta');
        const tipo = h[156]; if (tipo !== 0 && tipo !== 0x30) throw new Error(`Tipo de entrada no permitido en .tar: ${tipo}`);
        const nombre = h.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
        if (!NOMBRE_WEBP.test(nombre)) throw new Error(`Ruta no permitida en .tar: ${nombre}`);
        if (vistos.has(nombre)) throw new Error(`Archivo duplicado en .tar: ${nombre}`);
        const size = parseInt(h.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim(), 8);
        if (!Number.isFinite(size) || size < 0) throw new Error(`Tamaño inválido en .tar para ${nombre}`);
        vistos.add(nombre); actual = nombre; falta = size; relleno = (BLOQUE - (size % BLOQUE)) % BLOQUE; partes = [];
        if (falta === 0) { fs.writeFileSync(path.join(destino, actual), Buffer.alloc(0)); nombres.push(actual); estado = 'cab'; }
        else estado = 'datos';
      } else if (estado === 'datos') {
        if (!buf.length) return;
        const n = Math.min(falta, buf.length);
        partes.push(Buffer.from(buf.subarray(0, n))); buf = buf.subarray(n); falta -= n;
        if (falta === 0) {
          fs.writeFileSync(path.join(destino, actual), Buffer.concat(partes));
          nombres.push(actual); partes = [];
          estado = relleno ? 'relleno' : 'cab';
        }
      } else {
        if (buf.length < relleno) return;
        buf = buf.subarray(relleno); relleno = 0; estado = 'cab';
      }
    }
  };

  for await (const trozo of flujo) {
    const b = Buffer.isBuffer(trozo) ? trozo : Buffer.from(trozo);
    hash.update(b); bytes += b.length;
    buf = buf.length ? Buffer.concat([buf, b]) : b;
    procesa();
  }
  if (estado !== 'cab' || buf.length !== 0) throw new Error('Paquete .tar truncado');
  const sha256 = hash.digest('hex');
  if (esperado) {
    if (bytes !== esperado.bytes) throw new Error(`Tamaño distinto en ${esperado.pathname}: esperado ${esperado.bytes}, recibido ${bytes}`);
    if (sha256 !== esperado.sha256) throw new Error(`SHA-256 distinto en ${esperado.pathname}`);
    if (nombres.length !== esperado.archivos) throw new Error(`Archivos distintos en ${esperado.pathname}: esperados ${esperado.archivos}, recibidos ${nombres.length}`);
  }
  return { nombres, sha256, bytes };
}

/** Descarga un paquete privado con reintentos ante fallos transitorios de red o 5xx. */
async function bajaYExtrae(paquete, destino, { origenPaquetes, token, fetchImpl = fetch }) {
  if (origenPaquetes) {
    const f = path.join(origenPaquetes, path.basename(paquete.pathname));
    if (!fs.existsSync(f)) throw new Error(`Falta el paquete local: ${f}`);
    return desempaquetaTar(fs.createReadStream(f), destino, paquete);
  }
  if (!token) throw new Error('Falta BLOB_READ_WRITE_TOKEN para descargar los escaneos');
  const url = urlBlob(token, paquete.pathname);
  let ultimo;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` } });
      if (!r.ok) {
        const err = new Error(`Error ${r.status} al descargar ${paquete.pathname}`);
        if (r.status < 500 && r.status !== 429) throw err;
        ultimo = err;
      } else if (!r.body) {
        throw new Error(`Respuesta vacía al descargar ${paquete.pathname}`);
      } else {
        return await desempaquetaTar(r.body, destino, paquete);
      }
    } catch (e) {
      if (intento === 3 || /Error 4\d\d|SHA-256|Tamaño|Archivos|Ruta no permitida|duplicado|corrupto/.test(e.message)) throw e;
      ultimo = e;
    }
    await new Promise((r) => setTimeout(r, intento * 1000));
  }
  throw ultimo;
}

/** Ejecuta tareas en paralelo con un tope de concurrencia. */
async function conTope(lista, tope, fn) {
  const res = new Array(lista.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(tope, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; res[k] = await fn(lista[k], k); }
  }));
  return res;
}

/** Monta .vercel/output completo (función, estáticos, escaneos verificados y config.json). */
export async function construye({
  raiz = path.join(import.meta.dirname, '..'),
  salida = path.join(raiz, '.vercel', 'output'),
  origenPaquetes = process.env.PAQUETES_LOCAL || '',
  token = process.env.BLOB_READ_WRITE_TOKEN || '',
  fetchImpl = fetch,
  concurrencia = 4,
} = {}) {
  const rutaMan = path.join(raiz, 'paquetes.json');
  if (!fs.existsSync(rutaMan)) throw new Error('Falta paquetes.json en la carpeta de construcción');
  const manifiesto = JSON.parse(lee(rutaMan));
  if (!Array.isArray(manifiesto.paquetes) || !manifiesto.paquetes.length) throw new Error('paquetes.json no tiene paquetes');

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

  /* Escaneos y dorsos desde los paquetes .tar */
  const imgDir = path.join(FIJO, 'img/carta');
  fs.mkdirSync(imgDir, { recursive: true });
  const bajados = await conTope(manifiesto.paquetes, concurrencia, (p) => bajaYExtrae(p, imgDir, { origenPaquetes, token, fetchImpl }));
  const obtenidos = new Set();
  for (const { nombres } of bajados) {
    for (const f of nombres) {
      if (obtenidos.has(f)) throw new Error(`Archivo repetido entre paquetes: ${f}`);
      obtenidos.add(f);
    }
  }
  const necesarios = esperados(raiz);
  if (obtenidos.size !== manifiesto.totalArchivos) throw new Error(`Total de imágenes distinto: manifiesto ${manifiesto.totalArchivos}, extraídas ${obtenidos.size}`);
  const faltan = necesarios.filter((f) => !obtenidos.has(f));
  if (faltan.length) throw new Error(`Faltan ${faltan.length} imágenes exigidas por los índices (ej. ${faltan.slice(0, 3).join(', ')})`);
  const sobran = [...obtenidos].filter((f) => !necesarios.includes(f));
  if (sobran.length) throw new Error(`Sobran ${sobran.length} imágenes no listadas en los índices (ej. ${sobran.slice(0, 3).join(', ')})`);

  const listaJson = JSON.stringify(necesarios);
  for (const d of ['', 'dorsos']) pon(path.join(FUN, 'data/escaneos', d, 'lista.json'), listaJson);

  const fijo = { 'cache-control': 'public, max-age=31536000, immutable' };
  pon(path.join(salida, 'config.json'), JSON.stringify({
    version: 3,
    routes: [
      { src: '/.*', headers: { 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }, continue: true },
      { src: '/(?:css|js|fonts|datos|icons|img)/.*|/icon\\.svg', has: [{ type: 'query', key: 'v' }], headers: fijo, continue: true },
      { handle: 'filesystem' },
      { src: '/.*', dest: '/app' },
    ],
  }));

  const { archivos, bytes } = compruebaLimpio(salida);
  return { archivos, bytes, imagenes: necesarios.length, paquetes: manifiesto.paquetes.length };
}

if (import.meta.main) {
  const r = await construye();
  console.log(`${r.archivos} archivos (${r.imagenes} imágenes de ${r.paquetes} paquetes), ${(r.bytes / 1e6).toFixed(1)} MB en .vercel/output`);
}
