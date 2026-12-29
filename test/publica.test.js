import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

Object.assign(process.env, { SIN_CUENTAS: '1', DB_PATH: ':memory:' });
const { server } = await import('../server.js');
const { FOTOS, compruebaLimpio, construye } = await import('../herramientas/construye.mjs');
const { preparaSubida } = await import('../herramientas/publica.mjs');
const { construyeFotos, lista, nuevas, prepara } = await import('../herramientas/fotos.mjs');

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const RAIZ = path.join(import.meta.dirname, '..');
const tmps = [];
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-pub-')); tmps.push(d); return d; };
after(() => {
  server.close(); server.closeAllConnections();
  for (const d of tmps) fs.rmSync(d, { recursive: true, force: true });
});

const webp = (n) => { const b = Buffer.alloc(120 + n, n % 251); b.write('RIFF', 0); b.write('WEBPVP8 ', 8); return b; };
const pon = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };

/** Crea una copia mínima del proyecto con archivos privados falsos para probar lista blanca y construcción. */
function proyectoFalso() {
  const d = tmpDir();
  for (const dir of ['lib', 'public', 'data/historial']) fs.cpSync(path.join(RAIZ, dir), path.join(d, dir), { recursive: true });
  for (const f of ['server.js', 'package.json', 'data/arte_manual.json', 'herramientas/construye.mjs',
    ...['arte', 'espana', 'reparto', 'reto', 'sets', 'stats'].map((x) => `data/app/${x}.json`)]) {
    pon(path.join(d, f), fs.readFileSync(path.join(RAIZ, f)));
  }
  pon(path.join(d, 'data/app/cards.json'), JSON.stringify([
    { id: 'FF-001', set: 'FF', name: 'Mark', img: [] },
    { id: 'IG-01-001', set: 'IG-01', name: 'Arion', img: [] },
    { id: 'GC-001', set: 'GC', name: 'Gala', img: [] },
    { id: 'UTC-001', set: 'UTC', name: 'Fr', img: [] },
  ]));
  pon(path.join(d, 'data/app/prices.json'), JSON.stringify({
    'FF-001': { obs: [{ p: 1000, t: 'título privado de anuncio' }] },
  }));
  pon(path.join(d, 'data/app/escaneos.json'), JSON.stringify({
    'FF-001': [[1000, 1400, '#112233', 'aaaa1111']],
    'IG-01-001': [[480, 672, '#223344', 'bbbb2222']],
    'GC-001': [[320, 448, '#334455', 'cccc3333']],
  }));
  pon(path.join(d, 'data/app/dorsos.json'), JSON.stringify({
    tipos: { europeo: ['/img/carta/dorso-europeo-0', 'dddd4444', 320, 448] },
    series: { eu: 'europeo' },
  }));
  // Imágenes en disco para todos los anchos esperados
  for (const [id, anchos] of [['FF-001-0', [160, 240, 320, 480, 640, 1000]], ['IG-01-001-0', [160, 240, 320, 480]], ['GC-001-0', [160, 240, 320]]]) {
    for (const a of anchos) pon(path.join(d, 'data/escaneos', `${id}-${a}.webp`), webp(a));
  }
  for (const a of [160, 240, 320]) pon(path.join(d, 'data/escaneos/dorsos', `dorso-europeo-0-${a}.webp`), webp(a + 7));
  // Archivos prohibidos que jamás deben pasar a la subida ni a .vercel/output
  pon(path.join(d, 'data/inazumatracker.db'), 'sqlite-fake');
  pon(path.join(d, 'data/inazumatracker.db-wal'), 'wal-fake');
  pon(path.join(d, 'data/privado/secreto.txt'), 'secreto');
  pon(path.join(d, 'data/lecturas/buzon.json'), '{"privado":true}');
  pon(path.join(d, 'data/buzon/captura.jpg'), 'img');
  pon(path.join(d, '.env.local'), 'BLOB_READ_WRITE_TOKEN=secreto');
  return d;
}

test('la versión publicada no tiene cuentas ni buzón, ni enlaces a ellos', async () => {
  for (const u of ['/entrar', '/registro', '/cuenta', '/u/alguien', '/buzon', '/buzon/nuevo', '/coleccion.csv', '/api/coleccion']) assert.equal((await fetch(base + u, { redirect: 'manual' })).status, 404, u);
  for (const u of ['/registro', '/entrar', '/buzon/compartir', '/api/precio', '/api/coleccion/varias']) assert.equal((await fetch(base + u, { method: 'POST', headers: { origin: base }, body: 'nombre=prueba&clave=contrasena-larga' })).status, 404, u);
  for (const u of ['/', '/cartas', '/coleccion', '/metodo', '/reto', '/carta/GC-055', '/set/GC']) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.doesNotMatch(await r.text(), /href="\/(?:entrar|registro|cuenta|buzon)/, u); }
});

test('sin cuenta, la colección del navegador se sigue sumando', async () => {
  const r = await fetch(`${base}/parcial/coleccion`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ card: 'GC-055', qty: 2 }], ver: {} }) });
  assert.equal(r.status, 200); assert.match(await r.text(), /GC-055/);
});

test('la versión publicada tiene un perfil que vive en el navegador', async () => {
  const t = await (await fetch(`${base}/`)).text(); assert.match(t, /class="who[^>]*href="\/perfil"/); assert.match(t, /\/js\/perfil\.js/);
  const p = await fetch(`${base}/perfil`); assert.equal(p.status, 200); assert.match(await p.text(), /class="carne"[^]*data-foto[^]*data-guarda-copia[^]*data-abre-copia/);
  const r = await fetch(`${base}/parcial/perfil`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ card: 'GC-055', qty: 2 }, { card: 'no-existe', qty: 1 }] }) });
  assert.equal(r.status, 200); assert.match(await r.text(), /<dt>Cartas<\/dt><dd>1<\/dd>[^]*<dt>Copias<\/dt><dd>2<\/dd>/);
});

test('las fotos van en su proyecto: solo se suben las nuevas, el resto se copia de lo publicado y todas se comprueban', async () => {
  const d = proyectoFalso(), carpeta = path.join(d, 'data/escaneos'), destino = path.join(d, '.vercel/fotos'), salida = path.join(d, 'salida');
  const antes = lista(d, carpeta); assert.equal(Object.keys(antes).length, 16); assert.deepEqual(nuevas(antes, antes), []);
  const publicadas = new Map(Object.keys(antes).map((f) => [f, fs.readFileSync(path.join(carpeta, f.startsWith('dorso-') ? 'dorsos' : '', f))]));
  pon(path.join(carpeta, 'GC-001-0-160.webp'), webp(33)); // una foto cambia
  const quiero = lista(d, carpeta), sube = nuevas(quiero, antes); assert.deepEqual(sube, ['GC-001-0-160.webp']);
  assert.equal(prepara({ raiz: d, carpeta, destino, quiero, sube, desde: 'https://fotos.example' }), 153);
  assert.deepEqual(fs.readdirSync(path.join(destino, 'nuevas')), sube);
  for (const f of fs.readdirSync(destino, { recursive: true })) assert.doesNotMatch(f, /\.db|privado|lecturas|buzon|\.env/i);
  let fallos = 2; const pide = async (u) => { const f = new URL(u); assert.equal(f.origin, 'https://fotos.example'); if (fallos-- > 0) return new Response('', { status: 503 }); const b = publicadas.get(path.basename(f.pathname)); return b ? new Response(b) : new Response('', { status: 404 }); };
  assert.deepEqual(await construyeFotos({ raiz: destino, salida, pide, espera: 0 }), { fotos: 16, copiadas: 15 });
  assert.deepEqual(fs.readFileSync(path.join(salida, 'static/img/carta/GC-001-0-160.webp')), webp(33)); assert.ok(fs.existsSync(path.join(salida, 'static/img/carta/dorso-europeo-0-320.webp')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(salida, 'static/lista.json'), 'utf8')), quiero);
  await assert.rejects(() => construyeFotos({ raiz: destino, salida, pide: async () => new Response('otra cosa'), espera: 0 }), /Huella distinta/);
  await assert.rejects(() => construyeFotos({ raiz: destino, salida, pide: async () => new Response('', { status: 404 }), espera: 0 }), /No se ha podido copiar/);
  fs.rmSync(path.join(carpeta, 'GC-001-0-160.webp')); assert.throws(() => lista(d, carpeta), /Falta el archivo/);
});

test('lista blanca y filtro de privacidad: nunca entran .db*, privado, lecturas, buzon ni .env*', async () => {
  const d = proyectoFalso(), subida = path.join(d, '.vercel/subida');
  preparaSubida({ raiz: d, destino: subida });

  const archivos = fs.readdirSync(subida, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.relative(subida, path.join(e.parentPath, e.name)).replaceAll('\\', '/'));
  for (const rel of archivos) {
    assert.doesNotMatch(rel, /\.db|privado|lecturas|^data\/buzon\/|(?:^|\/)\.env/i, `no debe entrar: ${rel}`);
  }
  assert.ok(archivos.includes('vercel.json') && archivos.includes('herramientas/construye.mjs') && archivos.includes('data/app/reto.json'));
  // Los títulos o.t se quitan ya en la subida
  const preciosSub = JSON.parse(fs.readFileSync(path.join(subida, 'data/app/prices.json'), 'utf8'));
  assert.equal(preciosSub['FF-001'].obs[0].t, undefined);

  // Si alguien cuela un archivo prohibido, compruebaLimpio lo detecta y falla
  for (const malo of ['data/x.db', 'data/x.db-shm', 'data/privado/a.txt', 'data/lecturas/a.json', 'data/buzon/a.jpg', '.env.local']) {
    const t = tmpDir(); pon(path.join(t, malo), 'x');
    assert.throws(() => compruebaLimpio(t), /Esto no se publica/, malo);
  }
});

test('construcción remota: monta .vercel/output sin las fotos, que se piden a su proyecto', async () => {
  const d = proyectoFalso(), subida = path.join(d, '.vercel/subida');
  preparaSubida({ raiz: d, destino: subida }); construye({ raiz: subida });

  const out = path.join(subida, '.vercel/output');
  // Ni una foto dentro, pero sí su lista y la ruta que las trae; manifest sin share_target y sw.js fuera de static
  assert.ok(!fs.existsSync(path.join(out, 'static/img/carta')));
  assert.ok(fs.existsSync(path.join(out, 'functions/app.func/data/app/reto.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'functions/app.func/data/escaneos/lista.json'), 'utf8')).length, 16);
  const { routes } = JSON.parse(fs.readFileSync(path.join(out, 'config.json'), 'utf8')), ruta = routes.find((x) => x.dest?.startsWith(FOTOS));
  assert.equal('/img/carta/FF-001-0-640.webp'.replace(new RegExp(`^${ruta.src}$`), ruta.dest), `${FOTOS}/img/carta/FF-001-0-640.webp`); assert.doesNotMatch('/img/carta/../x.webp', new RegExp(`^${ruta.src}$`));
  assert.ok(!fs.existsSync(path.join(out, 'static/sw.js')));
  assert.ok(!fs.existsSync(path.join(out, 'static/offline.html')));
  const man = JSON.parse(fs.readFileSync(path.join(out, 'functions/app.func/public/manifest.webmanifest'), 'utf8'));
  assert.equal(man.share_target, undefined);
  const vc = JSON.parse(fs.readFileSync(path.join(out, 'functions/app.func/.vc-config.json'), 'utf8'));
  assert.deepEqual(vc.regions, ['cdg1']);
  const imgJs = fs.readFileSync(path.join(out, 'functions/app.func/public/js/imagen.js'), 'utf8');
  assert.doesNotMatch(imgJs, /PROPIOS\s*=\s*\[240\]/);
});
