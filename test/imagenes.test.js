import http from 'node:http';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazuma-img-'));
process.env.DB_PATH = path.join(dir, 't.db'); process.env.ESCANEOS = path.join(dir, 'escaneos'); process.env.ESCANEOS_INDICE = path.join(dir, 'escaneos.json');
const { server } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');
const { compensa, dorsoDe, tipoDorso } = await import('../lib/imagenes.js');
const { deUrl, foto, juego, politica, propia } = await import('../public/js/imagen.js');
let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const carpeta = process.env.ESCANEOS; const de = (id) => D.cardById.get(id);
const webp = (n) => { const b = Buffer.alloc(200 + n, n % 256); b.write('RIFF', 0); b.write('WEBPVP8 ', 8); return b; };
const pon = (id, cara, anchos) => { fs.mkdirSync(carpeta, { recursive: true }); for (const a of anchos) fs.writeFileSync(path.join(carpeta, `${id}-${cara}-${a}.webp`), webp(a)); };
const indice = (o) => fs.writeFileSync(process.env.ESCANEOS_INDICE, JSON.stringify(o));
/** Sin que fetch arregle la ruta antes de mandarla */
const cruda = (ruta, metodo = 'GET') => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: server.address().port, path: ruta, method: metodo }, (s) => { s.resume(); s.on('end', () => ok(s.statusCode)); }); r.on('error', no); r.end(); });

test('sin la carpeta de escaneos todo sale de la wiki y la ruta da 404', async () => {
  assert.ok(D.cards.every((c) => (c.wiki.length ? c.img === c.wiki : c.sinFoto && foto(c.img[0], 320) === '/img/sin-carta.svg') && !propia(c.img[0])));
  for (const u of ['/', '/cartas', '/sets', '/set/1-1', '/carta/1-1-001', '/metodo']) { const r = await fetch(base + u); assert.equal(r.status, 200, u); const t = await r.text(); assert.doesNotMatch(t, /\/img\/carta\//, u); assert.match(t, /href="https:\/\/inazumaelevencartas\.com"/, u); assert.match(t, /Inazuma Eleven Wiki/, u); }
  assert.equal((await fetch(`${base}/img/carta/1-1-001-0-160.webp`)).status, 404);
  assert.match(foto(de('1-1-001').img[0], 100), /^https:\/\/static\.wikia\.nocookie\.net\/.+\/scale-to-width-down\/100\?cb=\d+$/);
});

test('las imágenes de la wiki se piden con el referer de la web, y el hueco sabe qué carta es', async () => {
  assert.deepEqual([0, 1, 2, 3].map(politica), ['', 'no-referrer', '', 'no-referrer']); // sin referer, la wiki rechaza muchas: solo al reintentar
  for (const u of ['/', '/sets', '/set/1-1', '/carta/3-5-37-atari']) { const r = await fetch(base + u), t = await r.text(); assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', u); assert.match(t, /static\.wikia\.nocookie\.net/, u); assert.doesNotMatch(t, /referrerpolicy|<meta name="referrer"/i, u); }
  assert.match(await (await fetch(`${base}/set/1-1`)).text(), /data-cod="1-1 001" data-nom="Mark Evans"/);
  const js = path.join(import.meta.dirname, '../public/js'); for (const f of fs.readdirSync(js).filter((x) => x.endsWith('.js') && x !== 'imagen.js')) assert.doesNotMatch(fs.readFileSync(path.join(js, f), 'utf8'), /no-referrer/, f);
});

test('con escaneos se usan los propios, con todas sus caras y tamaños, y el resto sigue en la wiki', async () => {
  indice({ '1-1-001': [[1000, 1400, '#112233', 'abcd1234']], 'IG-00-001': [[200, 279, '555', 'aaaa0000']], 'Y6-01': [[600, 420, '000', 'c1c1c1c1'], [500, 700, '111', 'c2c2c2c2']], '1-1-002': [[1000, 1400, '123', 'ffff0000']], '2-4-01': [null, [800, 560, '#000000', '2b2b2b2b']], inventada: [[200, 279, '000', '00000000']] });
  pon('1-1-001', 0, [160, 240, 320, 480, 640, 1000]); pon('IG-00-001', 0, [160, 200]); pon('2-4-01', 1, [160, 240, 320, 480, 640, 800]); pon('Y6-01', 0, [160, 240, 320, 480, 600]); pon('Y6-01', 1, [160, 240, 320, 500]); pon('1-1-002', 0, [160, 320]); // esta, a medias
  const etiqueta = D.etiqueta; assert.equal(D.repasaEscaneos(), true); assert.equal(D.repasaEscaneos(), false); assert.notEqual(D.etiqueta, etiqueta);
  assert.deepEqual(de('1-1-001').img, [['/img/carta/1-1-001-0', 'abcd1234', 1000, 1400]]); assert.equal(de('Y6-01').img.length, 2); assert.ok(de('2-4-01').img.length === 2 && !propia(de('2-4-01').img[0]) && propia(de('2-4-01').img[1])); // la cara que falta, de la wiki
  assert.ok(!propia(de('1-1-002').img[0])); assert.ok(!propia(de('1-1-003').img[0]));
  assert.equal(foto(de('1-1-001').img[0], 300), '/img/carta/1-1-001-0-320.webp?v=abcd1234'); assert.equal(foto(de('1-1-001').img[0]), '/img/carta/1-1-001-0-1000.webp?v=abcd1234'); assert.equal(foto(de('IG-00-001').img[0], 720), '/img/carta/IG-00-001-0-200.webp?v=aaaa0000');
  assert.equal(juego(de('IG-00-001').img[0], 320), '/img/carta/IG-00-001-0-160.webp?v=aaaa0000 160w, /img/carta/IG-00-001-0-200.webp?v=aaaa0000 200w'); assert.equal(juego(de('IG-00-001').img[0]), '/img/carta/IG-00-001-0-200.webp?v=aaaa0000 200w');
  const t = await (await fetch(`${base}/carta/1-1-001`)).text(); assert.match(t, /src="\/img\/carta\/1-1-001-0-1000\.webp\?v=abcd1234"/); assert.match(t, /1000w/); assert.match(await (await fetch(`${base}/carta/Y6-01`)).text(), /data-dorso="\/img\/carta\/Y6-01-1-500\.webp\?v=c2c2c2c2"/);
  assert.match(await (await fetch(`${base}/cartas?q=1-1-001`)).text(), /data-tono="#112233"/);
  // todo lo que enseña una página existe
  const pedidas = [...(await (await fetch(`${base}/set/IG-00`)).text()).matchAll(/\/img\/carta\/[^" ]+/g)].map((m) => m[0]); assert.ok(pedidas.length); for (const u of new Set(pedidas)) assert.equal((await fetch(base + u)).status, 200, u);
  const [, , , , , , , , , ruta, ver, w, h] = JSON.parse(D.escaneables).find((x) => x[0] === '1-1-001'); assert.deepEqual([ruta, ver, w, h], ['/img/carta/1-1-001-0', 'abcd1234', 1000, 1400]);
});

test('un escaneo pequeño no quita uno mucho más nítido de la wiki', () => {
  const w = (a, b) => ['x.png', 1, a, b]; assert.equal(compensa([138, 192], w(1500, 2100)), false); assert.equal(compensa([138, 192], w(138, 192)), true); assert.equal(compensa([192, 138], w(275, 200)), false); assert.equal(compensa([200, 279], w(220, 307)), true); assert.equal(compensa([400, 558], w(2000, 2800)), true); assert.equal(compensa([200, 279], undefined), true);
});

test('una dirección ya hecha vuelve a dar su imagen, sea propia o de la wiki', () => {
  for (const id of ['1-1-001', '1-1-003', 'IG-00-001']) { const [im] = de(id).img; assert.equal(juego(deUrl(foto(im, 480), im[2])), juego(im)); assert.equal(juego(deUrl(`http://localhost${foto(im, 480)}`.replace('http://localhosthttps', 'https'), im[2])), juego(im)); }
  assert.equal(deUrl('blob:http://localhost/1', 100), null); assert.equal(deUrl('https://otra.example/a.png', 100), null);
});

test('la ruta de imágenes: tipo, caché, ETag, HEAD y solo lo que está en el índice', async () => {
  const u = `${base}/img/carta/1-1-001-0-320.webp`; const r = await fetch(`${u}?v=abcd1234`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/webp'); assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), webp(320)); const etag = r.headers.get('etag'); const n = await fetch(u, { headers: { 'if-none-match': etag } }); assert.equal(n.status, 304); assert.equal(n.headers.get('cache-control'), 'no-cache'); assert.equal((await fetch(`${u}?v=vieja`)).headers.get('cache-control'), 'no-cache');
  assert.notEqual((await fetch(`${base}/img/carta/1-1-001-0-480.webp`)).headers.get('etag'), etag);
  const h = await fetch(u, { method: 'HEAD' }); assert.equal(h.status, 200); assert.equal(Number(h.headers.get('content-length')), 520); assert.equal((await h.arrayBuffer()).byteLength, 0);
  fs.writeFileSync(path.join(carpeta, 'secreto-0-100.webp'), 'x'); fs.writeFileSync(path.join(dir, 'fuera-0-100.webp'), 'x');
  for (const p of ['1-1-001-0-321.webp', '1-1-001-1-320.webp', '1-1-999-0-160.webp', '1-1-002-0-160.webp', 'inventada-0-160.webp', 'secreto-0-100.webp', '1-1-001-0-320.png', '1-1-001-0-320.webp/', '', '__proto__-0-160.webp', '..%2ffuera-0-100.webp', '..%5cfuera-0-100.webp', '%2e%2e/fuera-0-100.webp', '../../escaneos.json', '1-1-001-0-320.webp%00']) assert.equal(await cruda(`/img/carta/${p}`), 404, p);
  assert.equal(await cruda('/img/carta/%E0%A4%A'), 400); assert.equal(await cruda('/img/carta/1-1-001-0-320.webp', 'POST'), 403); assert.equal(await cruda('/img/carta/1-1-001-0-320.webp', 'PUT'), 405);
});

test('si un archivo o la carpeta desaparecen, vuelve la wiki sin errores', async () => {
  fs.rmSync(path.join(carpeta, 'IG-00-001-0-200.webp')); assert.equal((await fetch(`${base}/img/carta/IG-00-001-0-200.webp`)).status, 404); // aún no se ha repasado
  fs.utimesSync(carpeta, new Date(), new Date(Date.now() + 5000)); D.repasaEscaneos(); assert.ok(!propia(de('IG-00-001').img[0])); assert.ok(propia(de('1-1-001').img[0]));
  fs.writeFileSync(process.env.ESCANEOS_INDICE, '{roto'); D.repasaEscaneos(); assert.ok(D.cards.every((c) => !propia(c.img[0])));
  fs.rmSync(carpeta, { recursive: true }); D.repasaEscaneos(); assert.equal((await fetch(`${base}/carta/1-1-001`)).status, 200); assert.equal((await fetch(`${base}/img/carta/1-1-001-0-320.webp`)).status, 404);
});

test('el service worker solo guarda escaneos ya vistos, con un tope', async () => {
  const sw = await (await fetch(`${base}/sw.js`)).text(); assert.match(sw, /const MAX_CARDS = \d+/); assert.match(sw, /startsWith\('\/img\/carta\/'\)\) \{ event\.respondWith\(handleCardImage/); assert.doesNotMatch(/const SHELL_URLS = (\[.*?\]);/.exec(sw)[1], /\/img\/carta\//);
});

test('las miniaturas de la wiki pueden pedirse a 100 px; las propias, solo a los anchos que hay en disco', () => {
  const wiki = ['a/ab/X.jpg', '1', 800, 1120], mia = ['/img/carta/1-1-001-0', 'aaaa0000', 800, 1120];
  assert.match(foto(wiki, 60), /scale-to-width-down\/100\?/); assert.match(juego(wiki, 160), /down\/100\?cb=1 100w, .*down\/160\?cb=1 160w$/); assert.doesNotMatch(juego(wiki), / 100w/);
  assert.match(foto(mia, 60), /-160\.webp/); assert.doesNotMatch(juego(mia, 160), /100w/);
});

test('dorsos reales: reparto por serie, técnica, promo y respaldo si faltan los archivos', async () => {
  const d = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'data', 'app', 'dorsos.json'), 'utf8'));
  const dDir = path.join(carpeta, 'dorsos'); fs.mkdirSync(dDir, { recursive: true });
  for (const [, im] of Object.entries(d.tipos)) {
    const baseN = im[0].split('/').at(-1);
    for (const a of [160, 240, 320, 480, 640, 960].filter((x) => x < im[2] * 0.9).concat(im[2])) fs.writeFileSync(path.join(dDir, `${baseN}-${a}.webp`), webp(a));
  }
  fs.utimesSync(dDir, new Date(), new Date(Date.now() + 8000)); D.repasaEscaneos();
  const tipo = (id) => tipoDorso(de(id), D.setByCode.get(de(id).set));
  assert.equal(tipo('FF-001'), 'europeo'); assert.equal(tipo('S1-01'), 'europeo');
  assert.equal(tipo('1-1-001'), 'japones'); assert.equal(tipo('P2-26'), 'japones');
  assert.equal(tipo('IG-08-005'), 'go'); assert.equal(tipo('IG-A4-016'), 'go');
  assert.equal(tipo('EP-01-001'), 'playca');
  const epTec = D.cards.find((c) => D.setByCode.get(c.set).serie === 'ep' && c.type === 'Supertécnica');
  const epSin = D.cards.find((c) => D.setByCode.get(c.set).serie === 'ep' && !c.type);
  assert.equal(tipo(epTec.id), 'playca-tecnica'); assert.equal(tipo(epSin.id), null); assert.equal(dorsoDe(epSin, D.setByCode.get(epSin.set)), null);
  assert.equal(tipo('P-25'), 'promo-2009');
  // En la ficha: europeo lleva su dorso, dos caras conserva su segunda cara, sin prueba no pone data-dorso
  const euHtml = await (await fetch(`${base}/carta/FF-001`)).text(); assert.match(euHtml, /data-dorso="\/img\/carta\/dorso-europeo-0-756\.webp\?v=/);
  const tecHtml = await (await fetch(`${base}/carta/${epTec.id}`)).text(); assert.match(tecHtml, /data-dorso="\/img\/carta\/dorso-playca-tecnica-0-756\.webp\?v=/); assert.match(tecHtml, /data-gira/);
  const dosHtml = await (await fetch(`${base}/carta/2-4-01`)).text(); assert.doesNotMatch(dosHtml, /dorso-japones/); assert.doesNotMatch(dosHtml, /data-gira/);
  const sinHtml = await (await fetch(`${base}/carta/${epSin.id}`)).text(); assert.doesNotMatch(sinHtml, /data-dorso=/);
  const r = await fetch(`${base}${foto(d.tipos.europeo, 756)}`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/webp');
  // Si falta la carpeta de dorsos, se vuelve al SVG de respaldo sin errores
  fs.rmSync(dDir, { recursive: true, force: true }); D.repasaEscaneos();
  assert.equal(dorsoDe(de('FF-001'), D.setByCode.get('FF')), null);
  assert.doesNotMatch(await (await fetch(`${base}/carta/FF-001`)).text(), /data-dorso=/);
});
