import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fueraDeDatos, lecturasWeb } from '../herramientas/diario.mjs';

test('el repaso solo se para si hay cambios sin guardar fuera de data/', () => {
  assert.deepEqual(fueraDeDatos('M data/app/prices.json\n M data/app/stats.json\n?? data/historial/2026-12-28.json'), [], 'a la primera línea le falta el espacio');
  assert.deepEqual(fueraDeDatos(''), []); assert.equal(fueraDeDatos('M data/app/prices.json\n M server.js').length, 1); assert.equal(fueraDeDatos('M server.js').length, 1);
});

test('lo apuntado en la web cuenta si lleva enlace o coinciden dos personas, y no lleva nombres', () => {
  const f = (user_id, cents, url = null, card = 'FF-001') => ({ user_id, card, cents, kind: 'venta', source: 'Wallapop', url, seen: '2026-12-20' });
  const seg = (l) => lecturasWeb(l).map((x) => x.seguridad);
  assert.deepEqual(seg([f(1, 4000)]), ['baja']); assert.deepEqual(seg([f(1, 4000), f(1, 4100)]), ['baja', 'baja'], 'la misma persona dos veces no vale');
  assert.deepEqual(seg([f(1, 4000), f(2, 5000)]), ['media', 'media']); assert.deepEqual(seg([f(1, 100), f(2, 90000)]), ['baja', 'baja']); assert.deepEqual(seg([f(1, 4000, 'https://es.wallapop.com/item/x')]), ['media']);
  assert.doesNotMatch(JSON.stringify(lecturasWeb([f(1, 4000)])), /user/);
});
