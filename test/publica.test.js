import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

Object.assign(process.env, { SIN_CUENTAS: '1', DB_PATH: ':memory:' });
const { server } = await import('../server.js');
const { compruebaLimpio, construye, desempaquetaTar, empaquetaTar, urlBlob } = await import('../herramientas/construye.mjs');
const { preparaPaquetes, preparaSubida, sincronizaBlob } = await import('../herramientas/publica.mjs');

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
    ...['arte', 'espana', 'reparto', 'sets', 'stats'].map((x) => `data/app/${x}.json`)]) {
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
  for (const u of ['/', '/cartas', '/coleccion', '/metodo', '/carta/GC-055', '/set/GC']) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.doesNotMatch(await r.text(), /href="\/(?:entrar|registro|cuenta|buzon)/, u); }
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

test('paquetes .tar deterministas: añadir cartas francesas solo cambia el paquete fr y sube solo ese', () => {
  const d = proyectoFalso(), paq = path.join(d, '.vercel/paquetes');
  const m1 = preparaPaquetes({ raiz: d, dirPaquetes: paq });
  const m1Rep = preparaPaquetes({ raiz: d, dirPaquetes: paq });
  assert.deepEqual(m1, m1Rep);
  assert.deepEqual(m1.paquetes.map((p) => p.grupo), ['eu', 'fr', 'go-a']);

  // Añadimos una carta francesa (UTC-001) y comprobamos que eu y go-a no cambian
  const esc = JSON.parse(fs.readFileSync(path.join(d, 'data/app/escaneos.json'), 'utf8'));
  esc['UTC-001'] = [[320, 448, '#667788', 'eeee5555']];
  pon(path.join(d, 'data/app/escaneos.json'), JSON.stringify(esc));
  for (const a of [160, 240, 320]) pon(path.join(d, 'data/escaneos', `UTC-001-0-${a}.webp`), webp(a + 3));
  const m2 = preparaPaquetes({ raiz: d, dirPaquetes: paq });
  const por = (m, g) => m.paquetes.find((p) => p.grupo === g);
  assert.equal(por(m2, 'eu').pathname, por(m1, 'eu').pathname);
  assert.equal(por(m2, 'go-a').pathname, por(m1, 'go-a').pathname);
  assert.notEqual(por(m2, 'fr').pathname, por(m1, 'fr').pathname);

  // Al sincronizar contra Blob solo se sube el nuevo fr y se borra el fr antiguo
  const llamadas = [];
  assert.throws(() => sincronizaBlob(m2, paq, { ejecuta: (a) => { assert.equal(a[1], 'list', 'sin permiso no se toca nada'); return JSON.stringify({ blobs: m1.paquetes.map((p) => ({ pathname: p.pathname, size: p.bytes })) }); } }), /--borrar-viejos/);
  const res = sincronizaBlob(m2, paq, {
    borrar: true,
    ejecuta: (args) => {
      llamadas.push(args);
      if (args[1] === 'list') return JSON.stringify({ blobs: m1.paquetes.map((p) => ({ pathname: p.pathname, size: p.bytes })) });
      return '';
    },
  });
  assert.deepEqual(res, { subidos: 1, sinCambios: 2, borrados: 1, operacionesAvanzadas: 2 });
  assert.equal(llamadas.filter((a) => a[1] === 'put').length, 1);
  assert.equal(llamadas.find((a) => a[1] === 'put')[4], por(m2, 'fr').pathname);
  assert.deepEqual(llamadas.find((a) => a[1] === 'delete'), ['blob', 'delete', por(m1, 'fr').pathname, '--confirm-name', por(m1, 'fr').pathname]);
});

test('lista blanca y filtro de privacidad: nunca entran .db*, privado, lecturas, buzon ni .env*', async () => {
  const d = proyectoFalso(), paq = path.join(d, '.vercel/paquetes'), subida = path.join(d, '.vercel/subida');
  const m = preparaPaquetes({ raiz: d, dirPaquetes: paq });
  preparaSubida({ raiz: d, destino: subida, manifiesto: m });

  const archivos = fs.readdirSync(subida, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.relative(subida, path.join(e.parentPath, e.name)).replaceAll('\\', '/'));
  for (const rel of archivos) {
    assert.doesNotMatch(rel, /\.db|privado|lecturas|^data\/buzon\/|(?:^|\/)\.env/i, `no debe entrar: ${rel}`);
  }
  assert.ok(archivos.includes('vercel.json') && archivos.includes('paquetes.json') && archivos.includes('herramientas/construye.mjs'));
  // Los títulos o.t se quitan ya en la subida
  const preciosSub = JSON.parse(fs.readFileSync(path.join(subida, 'data/app/prices.json'), 'utf8'));
  assert.equal(preciosSub['FF-001'].obs[0].t, undefined);

  // Si alguien cuela un archivo prohibido, compruebaLimpio lo detecta y falla
  for (const malo of ['data/x.db', 'data/x.db-shm', 'data/privado/a.txt', 'data/lecturas/a.json', 'data/buzon/a.jpg', '.env.local']) {
    const t = tmpDir(); pon(path.join(t, malo), 'x');
    assert.throws(() => compruebaLimpio(t), /Esto no se publica/, malo);
  }
});

test('construcción remota: monta .vercel/output completo y falla si falta un paquete, cambia el hash o falta una imagen', async () => {
  const d = proyectoFalso(), paq = path.join(d, '.vercel/paquetes'), subida = path.join(d, '.vercel/subida');
  const m = preparaPaquetes({ raiz: d, dirPaquetes: paq });
  preparaSubida({ raiz: d, destino: subida, manifiesto: m });

  const token = 'vercel_blob_rw_abc123XYZ_secretvalue';
  const pedidas = [];
  const fetchFalso = async (url, opts) => {
    assert.equal(opts.headers.authorization, `Bearer ${token}`);
    assert.match(url, /^https:\/\/abc123xyz\.private\.blob\.vercel-storage\.com\/escaneos\//);
    pedidas.push(url);
    const f = path.join(paq, path.basename(new URL(url).pathname));
    if (!fs.existsSync(f)) return new Response('no', { status: 404 });
    return new Response(Readable.toWeb(fs.createReadStream(f)), { status: 200 });
  };

  const r = await construye({ raiz: subida, token, fetchImpl: fetchFalso });
  assert.equal(pedidas.length, m.paquetes.length);
  assert.equal(r.imagenes, 16);

  const out = path.join(subida, '.vercel/output');
  // Imágenes completas (incluidos 640 y 1000 px), manifest sin share_target, sw.js fuera de static, imagen.js sin parche
  assert.ok(fs.existsSync(path.join(out, 'static/img/carta/FF-001-0-1000.webp')));
  assert.ok(fs.existsSync(path.join(out, 'static/img/carta/FF-001-0-640.webp')));
  assert.ok(fs.existsSync(path.join(out, 'static/img/carta/dorso-europeo-0-320.webp')));
  assert.ok(!fs.existsSync(path.join(out, 'static/sw.js')));
  assert.ok(!fs.existsSync(path.join(out, 'static/offline.html')));
  const man = JSON.parse(fs.readFileSync(path.join(out, 'functions/app.func/public/manifest.webmanifest'), 'utf8'));
  assert.equal(man.share_target, undefined);
  const vc = JSON.parse(fs.readFileSync(path.join(out, 'functions/app.func/.vc-config.json'), 'utf8'));
  assert.deepEqual(vc.regions, ['cdg1']);
  const imgJs = fs.readFileSync(path.join(out, 'functions/app.func/public/js/imagen.js'), 'utf8');
  assert.doesNotMatch(imgJs, /PROPIOS\s*=\s*\[240\]/);

  // 1) Falta un paquete en Blob -> 404 -> falla
  await assert.rejects(() => construye({
    raiz: subida, token, fetchImpl: async () => new Response('no', { status: 404 }),
  }), /Error 404/);

  // 2) Paquete corrupto (SHA-256 distinto) -> falla
  const fetchCorrupto = async (url) => {
    const f = path.join(paq, path.basename(new URL(url).pathname));
    const buf = Buffer.from(fs.readFileSync(f)); buf[600] ^= 0xff;
    return new Response(buf, { status: 200 });
  };
  await assert.rejects(() => construye({ raiz: subida, token, fetchImpl: fetchCorrupto }), /SHA-256 distinto/);

  // 3) Paquete con menos archivos de los esperados en escaneos.json -> falla
  const manRoto = structuredClone(m);
  manRoto.paquetes = manRoto.paquetes.filter((p) => p.grupo !== 'fr');
  manRoto.totalArchivos = manRoto.paquetes.reduce((s, p) => s + p.archivos, 0);
  pon(path.join(subida, 'paquetes.json'), JSON.stringify(manRoto));
  await assert.rejects(() => construye({ raiz: subida, token, fetchImpl: fetchFalso }), /Faltan 3 imágenes/);

  // 4) Ruta peligrosa (path traversal) dentro de un .tar -> rechazada
  const h = Buffer.alloc(512);
  h.write('../malo.webp', 0, 100, 'ascii'); h.write('0000644\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii'); h.write('0000000\0', 116, 8, 'ascii');
  h.write('00000000000\0', 124, 12, 'ascii'); h.write('00000000000\0', 136, 12, 'ascii');
  h.fill(0x20, 148, 156); h.write('0', 156, 1, 'ascii'); h.write('ustar\0', 257, 6, 'ascii'); h.write('00', 263, 2, 'ascii');
  let suma = 0; for (let i = 0; i < 512; i++) suma += h[i];
  h.write(`${suma.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  const tarMalo = Buffer.concat([h, Buffer.alloc(1024)]);
  await assert.rejects(() => desempaquetaTar([tarMalo], tmpDir()), /Ruta no permitida/);

  // 5) urlBlob valida formato del token
  assert.equal(urlBlob(token, 'escaneos/eu-123.tar'), 'https://abc123xyz.private.blob.vercel-storage.com/escaneos/eu-123.tar');
  assert.throws(() => urlBlob('invalido', 'a.tar'), /BLOB_READ_WRITE_TOKEN/);
});
