import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inazumatracker-reto-'));
process.env.DB_PATH = path.join(dir, 't.db');
const { server, resetLimits } = await import('../server.js');
const { db } = await import('../lib/db.js');
const D = await import('../lib/data.js');
const R = await import('../lib/reto.js');
const { FOTOS } = await import('../public/js/imagen.js');
const { construyeLista, elegibles } = await import('../herramientas/reto.mjs');
const CON_ESCANEOS = fs.existsSync(path.join(import.meta.dirname, '..', 'data', 'escaneos'));

let base;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = (u, cookie) => fetch(base + u, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const form = (u, data, { cookie, origin = base } = {}) => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin && { origin }), ...(cookie && { cookie }) }, body: new URLSearchParams(data) });
const api = (u, data, cookie, origin = base) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(cookie && { cookie }) }, body: JSON.stringify(data) });
const signup = async (nombre) => { const r = await form('/registro', { nombre, clave: 'contrasena-larga' }); assert.equal(r.status, 303); return r.headers.get('set-cookie').split(';')[0]; };

test('el día cambia a medianoche de Europe/Madrid en invierno y en verano', () => {
  // Invierno (CET = UTC+1): 22:59:59Z es 23:59:59 en Madrid; 23:00:00Z ya es el día siguiente
  assert.equal(R.diaMadrid(new Date('2026-12-29T22:59:59Z')), '2026-12-29');
  assert.equal(R.diaMadrid(new Date('2026-12-29T23:00:00Z')), '2026-12-30');
  // Verano (CEST = UTC+2): 21:59:59Z es 23:59:59 en Madrid; 22:00:00Z ya es el día siguiente
  assert.equal(R.diaMadrid(new Date('2027-07-15T21:59:59Z')), '2027-07-15');
  assert.equal(R.diaMadrid(new Date('2027-07-15T22:00:00Z')), '2027-07-16');
  // Reto número 1 = 2026-12-29
  assert.equal(R.numeroReto('2026-12-29'), 1);
  assert.equal(R.numeroReto('2026-12-30'), 2);
  // Medianoche en cambio de hora (marzo 23h, octubre 25h)
  assert.equal((R.proximaMedianoche('2027-03-28') - R.proximaMedianoche('2027-03-27')) / 36e5, 23);
  assert.equal((R.proximaMedianoche('2027-10-31') - R.proximaMedianoche('2027-10-30')) / 36e5, 25);
});

test('data/app/reto.json: >= 365 cartas válidas, sin repetir jugador en 30 días, y el guion solo añade', () => {
  assert.ok(R.listaReto.length >= 365, `solo ${R.listaReto.length}`);
  assert.equal(new Set(R.listaReto).size, R.listaReto.length);
  const esc = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'data', 'app', 'escaneos.json'), 'utf8'));
  const aptos = new Set(elegibles(D.cards, esc).map((x) => x.c.id));
  for (const id of R.listaReto) {
    assert.ok(D.cardById.has(id), `falta ${id}`);
    assert.ok(aptos.has(id), `no elegible: ${id}`);
  }
  // Sin repetir jugador en menos de 30 días
  const ult = new Map();
  for (let i = 0; i < R.listaReto.length; i++) {
    const jug = D.fold(D.cardById.get(R.listaReto[i]).name);
    if (ult.has(jug)) assert.ok(i - ult.get(jug) >= 30, `${jug} repetido en ${i - ult.get(jug)} días`);
    ult.set(jug, i);
  }
  // Primeras 14: de los 14 jugadores con más cartas en el catálogo
  const top14 = new Set(elegibles(D.cards, esc).sort((a, b) => b.total - a.total).reduce((acc, x) => (acc.includes(x.jug) ? acc : acc.length < 14 ? [...acc, x.jug] : acc), []));
  assert.equal(top14.size, 14);
  for (const id of R.listaReto.slice(0, 14)) assert.ok(top14.has(D.fold(D.cardById.get(id).name)), id);
  // Si se vuelve a ejecutar, nunca reordena ni quita
  assert.deepEqual(construyeLista(D.cards, esc, R.listaReto), R.listaReto);
  const recorte = R.listaReto.slice(0, 50);
  const ampliada = construyeLista(D.cards, esc, recorte);
  assert.deepEqual(ampliada.slice(0, 50), recorte);
  assert.ok(ampliada.length >= 365);
  // Si un id dejara de existir, salta al siguiente válido; si se acaba la lista, vuelve a empezar
  assert.equal(R.cartaDeDia('2026-12-29', ['NO-EXISTE', 'FF-001', 'FF-002']).id, 'FF-001');
  assert.equal(R.cartaDeDia('2026-12-31', ['FF-001', 'FF-002']).id, 'FF-001');
});

test('ni la página, ni /api/reto mientras se juega, ni las cabeceras de /reto/foto filtran id o nombre', async () => {
  resetLimits();
  const hoy = R.diaMadrid(), card = R.cartaDeDia(hoy);
  const res = await get('/reto');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)|<style|\sstyle=/i, 'CSP estricta');
  assert.ok(!html.includes(card.id), 'el HTML no lleva el id');
  assert.ok(!D.fold(html).includes(D.fold(card.name)), 'el HTML no lleva el nombre');
  if (card.romaji) assert.ok(!D.fold(html).includes(D.fold(card.romaji)), 'el HTML no lleva el romaji');
  assert.doesNotMatch(html, /\/img\/carta\//, 'sin ruta normal de escaneo');
  assert.match(html, new RegExp(`/reto/foto\\?d=${hoy}`));

  // Un fallo en /api/reto no revela ni id ni nombre
  const otro = R.jugadores.find((j) => !R.esAcierto(j, card));
  const rFail = await api('/api/reto', { dia: hoy, nombre: otro.name, n: 1 });
  assert.equal(rFail.status, 200);
  const dFail = await rFail.json();
  assert.equal(dFail.acierto, false);
  assert.equal(dFail.acabado, false);
  assert.equal(dFail.carta, undefined);
  assert.equal(dFail.pista.etiqueta, 'Posición');
  assert.ok(!JSON.stringify(dFail).includes(card.id));
  assert.ok(!D.fold(JSON.stringify(dFail)).includes(D.fold(card.name)));

  // /reto/foto: en local sirve desde data/escaneos; sin archivo local, reenvía desde FOTOS sin filtrar el id
  if (CON_ESCANEOS) {
    const rf = await get(`/reto/foto?d=${hoy}`);
    assert.equal(rf.status, 200);
    assert.equal(rf.headers.get('content-type'), 'image/webp');
    assert.match(rf.headers.get('cache-control') ?? '', /no-cache/);
    const etag = rf.headers.get('etag');
    assert.ok(etag && !etag.includes(card.id));
    for (const [k, v] of rf.headers) {
      assert.ok(!v.includes(card.id), `cabecera ${k} filtra el id`);
      assert.ok(!D.fold(v).includes(D.fold(card.name)), `cabecera ${k} filtra el nombre`);
    }
    assert.equal((await fetch(`${base}/reto/foto?d=${hoy}`, { headers: { 'if-none-match': etag } })).status, 304);
    const rh = await fetch(`${base}/reto/foto?d=${hoy}`, { method: 'HEAD' });
    assert.equal(rh.status, 200);
    assert.equal((await rh.arrayBuffer()).byteLength, 0);
  }
  // Proxy desde FOTOS cuando no hay archivo en disco (versión publicada)
  const fakeBuf = Buffer.from('RIFFxxxxWEBPVP8 fake');
  let pedidaUrl = '';
  const cab = {};
  let estado = 0, cuerpo = null;
  const fakeC = {
    req: { method: 'GET', headers: {} },
    res: { writeHead: (s, h) => { estado = s; Object.assign(cab, h); }, end: (b) => { cuerpo = b; } },
  };
  const okProxy = await R.sirveFoto(fakeC, hoy, {
    carpeta: path.join(dir, 'no-existe'),
    fetchImpl: async (u) => { pedidaUrl = u; return new Response(fakeBuf, { status: 200 }); },
  });
  assert.equal(okProxy, true);
  assert.equal(estado, 200);
  assert.ok(pedidaUrl.startsWith(`${FOTOS}/img/carta/${card.id}-0-`));
  assert.deepEqual(cuerpo, fakeBuf);
  assert.ok(!cab.etag.includes(card.id));
  assert.match(cab['cache-control'], /no-cache/);
});

test('nombre europeo, japonés, sin acentos y mayúsculas valen; inexistente o repetido no gasta intento', async () => {
  resetLimits();
  const hoy = R.diaMadrid(), card = R.cartaDeDia(hoy);
  const jug = R.resuelveJugador(card.name);
  assert.ok(jug);
  // Sin acentos y en mayúsculas
  assert.equal(R.resuelveJugador('GABRIEL GARCIA')?.name, 'Gabriel García');
  assert.equal(R.resuelveJugador('endou mamoru')?.name, 'Mark Evans');
  assert.equal(R.resuelveJugador('mark evans')?.name, 'Mark Evans');
  assert.equal(R.resuelveJugador('No Existe Nadie'), null);

  // Acertar por nombre europeo, japonés y sin acentos como invitado
  for (const variante of [card.name.toUpperCase(), D.fold(card.name), ...(jug.romajis.length ? [jug.romajis[0].toLowerCase()] : [])]) {
    const r = await api('/api/reto', { dia: hoy, nombre: variante, n: 1 });
    assert.equal(r.status, 200, variante);
    const d = await r.json();
    assert.equal(d.acierto, true, variante);
    assert.equal(d.acabado, true, variante);
    assert.equal(d.carta.id, card.id);
  }

  // Con cuenta: inexistente y repetido dan 400 y NO gastan intento
  const ck = await signup('RetoVal');
  assert.equal((await api('/api/reto', { dia: hoy, nombre: 'Jugador Inventado', n: 1 }, ck)).status, 400);
  const otros = R.jugadores.filter((j) => !R.esAcierto(j, card));
  const r1 = await api('/api/reto', { dia: hoy, nombre: otros[0].name, n: 99 }, ck);
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(d1.intento, 1, 'el servidor ignora n y cuenta él');
  // Repetir el mismo jugador (o su romaji) no gasta intento
  assert.equal((await api('/api/reto', { dia: hoy, nombre: otros[0].name, n: 2 }, ck)).status, 400);
  if (otros[0].romajis.length) assert.equal((await api('/api/reto', { dia: hoy, nombre: otros[0].romajis[0], n: 2 }, ck)).status, 400);
  const r2 = await api('/api/reto', { dia: hoy, nombre: otros[1].name, n: 1 }, ck);
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).intento, 2);
});

test('pistas en orden exacto (con respaldo de tipo si falta atributo)', () => {
  const conAtr = D.cards.find((c) => R.listaReto.includes(c.id) && c.attr);
  assert.deepEqual(R.pistasDe(conAtr).map((p) => p.etiqueta), ['Posición', 'Atributo', 'Equipo', 'Expansión', 'Empieza por']);
  assert.deepEqual(['F', 'E', 'FR', 'RV'].map(D.atributos), ['Potencia', 'Trabajo en equipo', 'Potencia e Inazuma', 'Inazuma y Velocidad']);
  const sinAtr = D.cards.find((c) => R.listaReto.includes(c.id) && !c.attr);
  assert.ok(sinAtr);
  assert.deepEqual(R.pistasDe(sinAtr).map((p) => p.etiqueta), ['Posición', 'Tipo', 'Equipo', 'Expansión', 'Empieza por']);
  assert.equal(R.pistasDe(sinAtr)[1].valor, sinAtr.type);
});

test('con cuenta: no pasa de 6, no sigue tras acertar, dos envíos simultáneos no cuelan un séptimo y el recuento global exige 3+', async () => {
  resetLimits();
  const hoy = R.diaMadrid(), card = R.cartaDeDia(hoy);
  const otros = R.jugadores.filter((j) => !R.esAcierto(j, card));

  // Jugador 1: acierta en el intento 2 -> no puede volver a jugar
  const ck1 = await signup('RetoUno');
  assert.equal((await api('/api/reto', { dia: hoy, nombre: otros[0].name, n: 1 }, ck1)).status, 200);
  const win = await (await api('/api/reto', { dia: hoy, nombre: card.name, n: 1 }, ck1)).json();
  assert.equal(win.acierto, true);
  assert.equal(win.acabado, true);
  assert.equal(win.intento, 2);
  assert.equal(win.carta.id, card.id);
  assert.equal(win.global, null, 'con menos de 3 cuentas terminadas no sale el recuento');
  assert.equal((await api('/api/reto', { dia: hoy, nombre: otros[1].name, n: 3 }, ck1)).status, 409);

  // En la portada ya sale «Hecha hoy, racha de 1», y en /reto se ve acabada
  const home = await (await get('/', ck1)).text();
  assert.match(home, /Carta del día<\/b><small[^>]*>Hecha hoy, racha de 1</);
  const pag = await (await get('/reto', ck1)).text();
  assert.match(pag, /is-fin/);

  // Jugador 2: 5 fallos + dos envíos simultáneos para el sexto -> solo uno pasa, jamás 7
  const ck2 = await signup('RetoDos');
  for (let i = 0; i < 5; i++) {
    const r = await api('/api/reto', { dia: hoy, nombre: otros[i].name, n: i + 1 }, ck2);
    assert.equal(r.status, 200);
  }
  const [s1, s2] = await Promise.all([
    api('/api/reto', { dia: hoy, nombre: otros[5].name, n: 6 }, ck2),
    api('/api/reto', { dia: hoy, nombre: otros[6].name, n: 6 }, ck2),
  ]);
  assert.deepEqual([s1.status, s2.status].sort(), [200, 409]);
  const u2 = db.prepare('SELECT id FROM users WHERE name = ?').get('RetoDos');
  const fila2 = db.prepare('SELECT dichos, acierto FROM retos WHERE user_id = ? AND dia = ?').get(u2.id, hoy);
  assert.equal(JSON.parse(fila2.dichos).length, 6);
  assert.equal(fila2.acierto, 0);
  // Intento posterior también rechazado
  assert.equal((await api('/api/reto', { dia: hoy, nombre: card.name, n: 6 }, ck2)).status, 409);

  // Jugador 3: tercer usuario que acaba hoy -> ya sale el recuento global (3 jugados, 2 aciertos), sin nombres
  const ck3 = await signup('RetoTres');
  const d3 = await (await api('/api/reto', { dia: hoy, nombre: card.name, n: 1 }, ck3)).json();
  assert.deepEqual(d3.global, { jugados: 3, aciertos: 2 });
  assert.ok(!JSON.stringify(d3.global).includes('RetoUno'));
});

test('racha con huecos, viva desde ayer y rota al perder hoy', () => {
  const p = (dia, acierto, intentos = 3) => ({ dia, acierto, intentos });
  // Ganó días 1, 2, 3; hueco día 4; ganó 5 y 6 -> hoy es día 6: racha 2, mejor 3
  const baseP = [p('2026-12-01', true, 2), p('2026-12-02', true, 3), p('2026-12-03', true, 1), p('2026-12-05', true, 4), p('2026-12-06', true, 2)];
  const s6 = R.estadisticas(baseP, '2026-12-06');
  assert.equal(s6.racha, 2);
  assert.equal(s6.mejor, 3);
  assert.deepEqual(s6.histograma, [1, 2, 1, 1, 0, 0]);
  // Hoy es día 7 y todavía no ha jugado -> la racha de ayer (2) sigue viva
  assert.equal(R.estadisticas(baseP, '2026-12-07').racha, 2);
  // Hoy es día 8 (se saltó el 7) -> racha 0, mejor sigue siendo 3
  assert.equal(R.estadisticas(baseP, '2026-12-08').racha, 0);
  assert.equal(R.estadisticas(baseP, '2026-12-08').mejor, 3);
  // Hoy es día 7 y ha perdido hoy -> racha 0
  assert.equal(R.estadisticas([...baseP, p('2026-12-07', false, 6)], '2026-12-07').racha, 0);
});

test('borrar la cuenta borra sus retos, y días futuros o pasados se rechazan', async () => {
  resetLimits();
  const hoy = R.diaMadrid(), manana = R.diaSiguiente(hoy), ayer = R.diaAnterior(hoy), card = R.cartaDeDia(hoy);
  // Día futuro y pasado rechazados en API y foto
  assert.equal((await api('/api/reto', { dia: manana, nombre: card.name, n: 1 })).status, 400);
  assert.equal((await api('/api/reto', { dia: '2099-01-01', nombre: card.name, n: 1 })).status, 400);
  assert.equal((await api('/api/reto', { dia: ayer, nombre: card.name, n: 1 })).status, 400);
  assert.equal((await get(`/reto/foto?d=${manana}`)).status, 404);
  assert.equal((await get('/reto/foto?d=2099-01-01')).status, 404);
  assert.equal((await get(`/reto/foto?d=${ayer}`)).status, 404);

  // Borrar cuenta borra sus retos
  const ck = await signup('RetoBorra');
  const u = db.prepare('SELECT id FROM users WHERE name = ?').get('RetoBorra');
  assert.equal((await api('/api/reto', { dia: hoy, nombre: card.name, n: 1 }, ck)).status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM retos WHERE user_id = ?').get(u.id).n, 1);
  assert.equal((await form('/cuenta/borrar', { confirmar: 'RetoBorra', clave: 'contrasena-larga' }, { cookie: ck })).status, 303);
  assert.equal(db.prepare('SELECT count(*) n FROM retos WHERE user_id = ?').get(u.id).n, 0);
});

test('el service worker no guarda en caché /reto ni /reto/foto y la portada coloca el reto segundo sin usar la carta de hoy', async () => {
  const sw = await (await get('/sw.js')).text();
  assert.match(sw, /'\/reto'/);
  assert.match(sw, /startsWith\('\/reto\/'\)/);
  const home = await (await get('/')).text();
  const menu = home.slice(home.indexOf('<nav class="menu"'), home.indexOf('</nav>', home.indexOf('<nav class="menu"')));
  const enlaces = [...menu.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(enlaces[1], '/reto', 'segundo botón del menú de portada');
  const hoy = R.cartaDeDia(R.diaMadrid());
  const retoBtn = menu.slice(menu.indexOf('href="/reto"'), menu.indexOf('</a>', menu.indexOf('href="/reto"')));
  assert.ok(!retoBtn.includes(hoy.id), 'el arte del botón nunca es la carta de hoy');
  const arte = retoBtn.match(/ arte-([^" ]+)/)[1];
  assert.ok(!fs.readFileSync(new URL('../data/app/reto.json', import.meta.url), 'utf8').includes(`"${arte}"`), 'ni lo será ningún día');
});
