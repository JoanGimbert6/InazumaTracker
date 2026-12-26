import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.document ??= { addEventListener() {} };
const { ESTADIOS, EXTRA, nivel, puntos } = await import('../public/js/estadio.js');

test('estadios: de menos a más, cada uno con su imagen y su miniatura', () => {
  assert.equal(ESTADIOS[0].desde, 0); assert.ok(ESTADIOS.every((e, i) => !i || e.desde > ESTADIOS[i - 1].desde));
  for (const { n } of ESTADIOS) for (const s of ['', '-s']) assert.ok(fs.existsSync(new URL(`../public/img/campo-${n}${s}.webp`, import.meta.url)), `campo-${n}${s}`);
});
test('puntos: una carta, un punto; la expansión completa suma más y las variantes no la completan', () => {
  assert.equal(puntos([]), 0); assert.equal(puntos(['S1-01', 'S1-02'], { S1: 3 }), 2); assert.equal(puntos(['S1-01', 'S1-02', 'S1-03'], { S1: 3 }), 3 + EXTRA);
  assert.equal(puntos(['S1-01', 'S1-02', 'S1-02-kira'], { S1: 3 }), 3); assert.equal(puntos(['1-1-001', '1-1-002'], { '1-1': 2 }), 2 + EXTRA);
});
test('nivel: cambia justo al llegar', () => { for (const { n, desde } of ESTADIOS) { assert.equal(nivel(desde), n); if (desde) assert.equal(nivel(desde - 1), n - 1); } assert.equal(nivel(1e6), ESTADIOS.length - 1); });
