import { test, after } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { SIN_CUENTAS: '1', DB_PATH: ':memory:' });
const { server } = await import('../server.js');
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => { server.close(); server.closeAllConnections(); });

test('la versión publicada no tiene cuentas ni buzón, ni enlaces a ellos', async () => {
  for (const u of ['/entrar', '/registro', '/cuenta', '/u/alguien', '/buzon', '/buzon/nuevo', '/coleccion.csv', '/api/coleccion']) assert.equal((await fetch(base + u, { redirect: 'manual' })).status, 404, u);
  for (const u of ['/registro', '/entrar', '/buzon/compartir', '/api/precio', '/api/coleccion/varias']) assert.equal((await fetch(base + u, { method: 'POST', headers: { origin: base }, body: 'nombre=prueba&clave=contrasena-larga' })).status, 404, u);
  for (const u of ['/', '/cartas', '/coleccion', '/metodo', '/carta/GC-055', '/set/GC']) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.doesNotMatch(await r.text(), /href="\/(?:entrar|registro|cuenta|buzon)/, u); }
});
test('sin cuenta, la colección del navegador se sigue sumando', async () => {
  const r = await fetch(`${base}/parcial/coleccion`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ card: 'GC-055', qty: 2 }], ver: {} }) });
  assert.equal(r.status, 200); assert.match(await r.text(), /GC-055/);
});
