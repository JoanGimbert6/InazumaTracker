// Los anuncios de eBay: que casen con su carta y que un fallo no rompa la ficha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anuncios, esDe, olvida } from '../lib/ebay.js';

const c = (id) => { const [, set, num] = /^(.+)-(\d+)$/.exec(id); return { id, set, num, name: 'Mark Evans' }; };
const es = (t, id, n, eu = false) => esDe(t, c(id), { n, eu });

test('reconoce la carta por su código y no la confunde', () => {
  assert.ok(es('Tsunami Jousuke Inazuma Eleven Card TCG 3-1 53/68', '3-1-53', 68)); assert.ok(!es('Card TCG 3-1 53/68', '3-1-05', 68)); assert.ok(!es('Card 2-3-1 53/68', '3-1-53', 68));
  assert.ok(es('Skie Blue IG-06 014/068 Japanese', 'IG-06-014', 68)); assert.ok(es('Tezcat TCG IG07 042 C135', 'IG-07-042', 68)); assert.ok(!es('IG-06 014/054', 'IG-06-014', 68));
  assert.ok(es('Tenma GO P4-001 Japanese', 'IG-P4-001', 32)); assert.ok(!es('Playca EP-P-001', 'P-01', 60)); assert.ok(es('TCG P2-07', 'P2-07', 62)); assert.ok(!es('Inazuma GO P2-07', 'P2-07', 62));
  assert.ok(es('Football jumeau - FF066/100', 'FF-066', 100, true)); assert.ok(es('Mark Evans 42/102 VF', 'UTC-042', 102, true)); assert.ok(!es('Axel 42/102 VF', 'UTC-042', 102, true));
  assert.ok(!es('Earthquake Mark Evans Japanese TCG 1-1 069/100', 'FF-069', 100, true)); assert.ok(!es('Lot 3 cartes IG-06 014/068', 'IG-06-014', 68)); assert.ok(!es('Set of 2 EL06-16', 'EL06-16', 21));
});

test('pide una vez, ordena con el envío y aguanta un fallo', async () => {
  const antes = { ...process.env }; const e = console.error; console.error = () => {}; let veces = 0; const carta = c('IG-06-014'), s = { n: 68 };
  const uno = (id, v, envio, o = {}) => ({ title: 'IG-06 014/068', price: { value: v, currency: 'EUR' }, shippingOptions: [{ shippingCost: { value: envio, currency: 'EUR' } }], buyingOptions: ['FIXED_PRICE'], itemWebUrl: `https://www.ebay.es/itm/${id}?x=1`, ...o });
  const pide = async (u) => { if (u.includes('oauth')) return Response.json({ access_token: 't', expires_in: 7200 }); veces++; return Response.json({ itemSummaries: [uno(1, '5', '9'), uno(2, '8', '0'), uno(3, '1', '0', { buyingOptions: ['AUCTION'] }), uno(4, '1', '0', { itemWebUrl: 'https://malo.example/itm/4' })] }); };
  try {
    delete process.env.EBAY_CLIENT_ID; assert.deepEqual(await anuncios(carta, s, pide), []); process.env.EBAY_CLIENT_ID = 'a'; process.env.EBAY_CLIENT_SECRET = 'b';
    const l = await anuncios(carta, s, pide); assert.deepEqual(l.map((x) => x.url), ['https://www.ebay.es/itm/2', 'https://www.ebay.es/itm/1', 'https://www.ebay.es/itm/3']); await anuncios(carta, s, pide); assert.equal(veces, 1);
    olvida(); assert.deepEqual(await anuncios(carta, s, async () => new Response('', { status: 500 })), []);
  } finally { olvida(); console.error = e; for (const k of ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET']) if (k in antes) process.env[k] = antes[k]; else delete process.env[k]; }
});
