// Escáner: cámara o foto -> código impreso -> carta del catálogo -> colección
import { recuadro, juzga, Votos, busca } from './lector.js';
import { consejo, mira, pistaFoto, tumbada } from './mirada.js';
import { setQty, qty, say } from './app.js';
import { foto as urlDe } from './imagen.js';
import { afina, esquinasDe, guardaFoto, pintaFotos, recorta } from './fotos.js';

const $ = (s, el = caja) => el.querySelector(s);
const caja = document.querySelector('[data-escaner]'), video = $('video'), quieta = $('.esc-foto'), guia = $('.esc-guia'), aviso = $('.esc-aviso'), hoja = $('[data-hoja]'), zoom = $('#esc-zoom');
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const CLASE = { v: 'vendida', o: 'en venta', l: 'estimado por lote', r: 'orientativo' };
const el = (t, p = {}, ...h) => { const e = Object.assign(document.createElement(t), p); e.append(...h.filter((x) => x != null)); return e; };
const escena = $('.esc-escena'), dice = (...l) => l.includes(caja.dataset.estado), reposo = () => dice('inicio', 'foto');
const estado = (e) => { caja.dataset.estado = e; historia(); };
/* El botón Atrás: al salir del reposo se apunta un paso en el historial, y al volver a él se quita. Así Atrás cierra lo que haya en vez de salir de la página */
let quitando = false, ancla = location.hash;
function historia() { if (quitando) return; const esc = history.state?.esc; if (reposo()) { if (esc) { quitando = true; history.back(); } } else if (!esc) history.pushState({ esc: 1 }, ''); }
addEventListener('popstate', () => {
  if (location.hash !== ancla) { ancla = location.hash; return; } // «Saltar al contenido»
  if (quitando) { quitando = false; if (!reposo()) historia(); return; } if (history.state?.esc || reposo()) return;
  const d = document.querySelector('dialog[open]'); if (d) { d.close(); return historia(); } alInicio();
});
/** El foco va a lo que acaba de aparecer: si no, se pierde con el botón que se ha pulsado */
const aEscena = () => { escena.focus({ preventScroll: true }); escena.scrollIntoView({ block: 'nearest' }); };
const aPortada = () => { const b = $('[data-abrir]'); (b.offsetParent ? b : $('[data-foto]')).focus({ preventScroll: true }); escena.scrollIntoView({ block: 'nearest' }); };
const di = (t) => { if (aviso.textContent !== t) aviso.textContent = t; };

/* ---------- motor ---------- */
let cartas = new Map(), n = 0; const pend = new Map();
let w; try { w = new Worker('/js/lector-worker.js', { type: 'module' }); } catch { /* navegador sin workers de módulo */ }
if (w) {
  w.onmessage = ({ data }) => { const p = pend.get(data.id); pend.delete(data.id); if (data.error) p?.no(new Error(data.error)); else p?.ok(data.r); };
  w.onerror = () => { for (const p of pend.values()) p.no(new Error('worker')); pend.clear(); w = null; };
}
const pide = (m, t) => new Promise((ok, no) => { if (!w) return no(new Error('worker')); const id = ++n; pend.set(id, { ok, no }); w.postMessage({ id, ...m }, t ?? []); });
// [id, set, num, total, nombre, rareza, variante, valor, clase de precio, ruta, versión, ancho, alto]
const catalogo = fetch('/api/cartas.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((l) => { cartas = new Map(l.map((c) => [c[0], c])); return l; });
const listo = catalogo.then((l) => { const u = (k) => new URL(caja.dataset[k], location.href).href; return pide({ url: u('lector'), ver: { marco: u('marco'), huella: u('huella'), huellas: u('huellas') }, cartas: l.map((c) => [...c.slice(0, 4), c[11] > c[12]]) }); });
let conDibujo = new Set(); listo.then((r) => { conDibujo = new Set(r.series); }, () => {});
/** A las que propone el dibujo se suman las del mismo nombre y familia de series cuyo dibujo no conocemos: a veces lo repiten */
function conParecidas(ids) {
  const f = (c) => /^(IG|EP|)/.exec(c[1])[1], c = cartas.get(ids[0]); if (!c) return ids;
  return [...ids, ...[...cartas.values()].filter((k) => k[4] === c[4] && k[5] === c[5] && f(k) === f(c) && !conDibujo.has(k[1])).slice(0, 4).map((k) => k[0])];
}
let caido = false; catalogo.catch(() => { caido = true; }); listo.catch(() => { caido = true; });
addEventListener('online', () => { if (caido) location.reload(); }); // sin catálogo no se puede hacer nada: al volver la red se empieza de nuevo

const lona = document.createElement('canvas'), g = lona.getContext('2d', { willReadFrequently: true });
/** Copia el trozo de una zona. giro: 1 si la carta apaisada está de pie con su parte de arriba a la izquierda, -1 a la derecha. */
function copia(src, m, zona, giro) {
  const r = recuadro(giro ? { x: 0, y: 0, w: m.h, h: m.w } : { x: 0, y: 0, w: m.w, h: m.h }, zona), s = r.cw / r.w;
  lona.width = r.cw; lona.height = r.ch; g.imageSmoothingQuality = 'high';
  if (giro === 1) g.setTransform(0, s, -s, 0, (m.y + m.h - r.x) * s, (-m.x - r.y) * s); else if (giro) g.setTransform(0, -s, s, 0, (-m.y - r.x) * s, (m.x + m.w - r.y) * s); else g.setTransform(s, 0, 0, s, (-m.x - r.x) * s, (-m.y - r.y) * s);
  g.drawImage(src, 0, 0); const d = g.getImageData(0, 0, r.cw, r.ch).data; return { d, w: r.cw, h: r.ch, alto: r.alto, W: r.W };
}
const ZONAS = { v: ['clasica', 'go', 'playca'], h: ['clasicaH', 'playcaS', 'playca'] };
/** Prueba las zonas donde puede estar el código, empezando por la última que funcionó */
async function identifica(src, marco, giro = 0) {
  const zs = ZONAS[(marco.w > marco.h) !== Boolean(giro) ? 'h' : 'v'], nota = new Map();
  for (const z of zs) {
    const px = copia(src, marco, z, giro), { orden } = await pide({ px, zona: z }, [px.d.buffer]);
    for (const c of orden) if ((nota.get(c.clave)?.lp ?? -99) < c.lp) nota.set(c.clave, c);
    if (juzga(orden).estado === 'segura') { zs.splice(zs.indexOf(z), 1); zs.unshift(z); break; }
  }
  return [...nota.values()].sort((a, b) => b.lp - a.lp).slice(0, 8);
}
// La mano no encaja la carta justa: se mira también un poco más grande, más pequeña y desplazada
const AJUSTES = [[1, 0, 0], [.95, 0, 0], [1.05, 0, 0], [1, 0, .02], [1, 0, -.02], [1, .02, 0], [1, -.02, 0]];
const mueve = (m, [k, dx, dy]) => { const W = Math.min(m.w, m.h); return { x: m.x + m.w * (1 - k) / 2 + dx * W, y: m.y + m.h * (1 - k) / 2 + dy * W, w: m.w * k, h: m.h * k }; };

/* ---------- la foto de la carta que se acaba de leer, por si se quiere guardar como su imagen ---------- */
let toma = null;
function guardaToma(src, W, H, m, giro = 0, esq = null) {
  if (esq) { const x = esq.map((p) => p[0]), y = esq.map((p) => p[1]); m = { x: Math.min(...x), y: Math.min(...y), w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) }; }
  const aire = Math.min(m.w, m.h) * .14, x = Math.max(0, m.x - aire), y = Math.max(0, m.y - aire), w = Math.min(W, m.x + m.w + aire) - x, h = Math.min(H, m.y + m.h + aire) - y, k = Math.min(1, 2000 / Math.max(w, h));
  const lienzo = document.createElement('canvas'); lienzo.width = Math.round(w * k); lienzo.height = Math.round(h * k); lienzo.getContext('2d').drawImage(src, x, y, w, h, 0, 0, lienzo.width, lienzo.height);
  toma = { lienzo, esquinas: (esq ? esq.map(([a, b]) => ({ x: a, y: b })) : esquinasDe(m, giro)).map((p) => ({ x: (p.x - x) * k, y: (p.y - y) * k })) };
}
/** Solo si se pide: se ajustan las esquinas, se endereza y sustituye al escaneo en este navegador. */
async function usaToma(c, b) {
  try {
    const foto = await recorta(toma.lienzo, { apaisada: c[11] > c[12], esquinas: afina(toma.lienzo, toma.esquinas) }); if (!foto) return;
    await guardaFoto(c[0], foto); await pintaFotos(hoja); b.textContent = 'Foto guardada'; b.disabled = true; say('Tu foto ya es la imagen de esta carta en este navegador.');
  } catch { say('No se ha podido guardar la foto en este navegador.'); }
}

/** Las esquinas de la carta tal como se lee: las apaisadas se miran tumbadas */
const derecha = (v) => (v?.esq ? (/H$|S$/.test(v.zona ?? '') || (!v.zona && v.huella[0]?.land) ? tumbada(v.esq) : v.esq) : null);
const reduce = (b, k) => { const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const q = c.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(b, 0, 0, c.width, c.height); return c; };

/* ---------- cámara ---------- */
let mirada, stream, vivo = false, votos = new Votos(), desde = 0, vuelta = 0, dejada = '', vista = 0;
// Se repite la postura que funciona; mientras no se lee nada, una mirada de cada dos va probando otras: [ajuste, giro]
const PRUEBAS = [[0, 0], [1, 0], [2, 0], [0, 1], [3, 0], [4, 0], [0, -1], [5, 0], [6, 0]]; let postura = PRUEBAS[0], malas = 0;
let turno = 0, camara = false; // turno cambia al cerrar, y lo que estaba a medias se descarta; camara: lo último abierto fue la cámara y no una foto
let previa = {}, ultima = null, otra = '', atascada = false; // de la última mirada buena: zona y giro; la última mirada; la cámara elegida a mano
const pista = () => stream?.getVideoTracks()[0];
async function abre() {
  if (!navigator.mediaDevices?.getUserMedia) { caja.dataset.sinCamara = ''; return sinCamara('Aquí no se puede abrir la cámara en directo. Haz una foto.'); }
  cierra(); const mio = turno; toma = null; hoja.replaceChildren(); estado('abriendo'); di('Abriendo la cámara'); aEscena();
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(otra ? { deviceId: { exact: otra } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (mio !== turno || !dice('abriendo')) return s.getTracks().forEach((t) => t.stop());
    stream = s; camara = true; video.srcObject = stream; caja.dataset.viva = ''; quieta.hidden = true; await video.play(); di('Preparando el lector'); await listo;
    if (mio !== turno) return; const cap = pista().getCapabilities?.() ?? {}; if (cap.focusMode?.includes('continuous')) pista().applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    pista().onended = () => { if (mio !== turno) return; if (dice('abriendo', 'buscando')) sinCamara('La cámara se ha cortado. Vuelve a abrirla o haz una foto.'); else cierra(); };
    $('[data-luz]').hidden = !cap.torch; caja.toggleAttribute('data-espejo', pista().getSettings?.().facingMode !== 'environment'); // como en un espejo si la cámara mira a la persona
    $('[data-otra]').hidden = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput').length < 2; if (mio === turno && dice('abriendo')) sigue();
  } catch (e) {
    if (mio !== turno) return; if (!dice('abriendo')) return cierra();
    sinCamara(e.name === 'NotAllowedError' ? 'No has dado permiso para usar la cámara. Haz una foto o busca el código.' : e.name === 'NotFoundError' ? 'No hay ninguna cámara conectada. Sube una foto o busca el código.' : stream ? 'No se ha podido cargar el lector. Comprueba la conexión o busca el código.' : 'No se ha podido abrir la cámara. Haz una foto o busca el código.');
  }
}
async function otraCamara() {
  const mio = turno, l = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); if (mio !== turno) return; const i = l.findIndex((d) => d.deviceId === pista()?.getSettings().deviceId); if (l.length < 2) return;
  otra = l[(i + 1) % l.length].deviceId; abre();
}
function cierra() { turno++; vivo = false; const s = stream; stream = null; s?.getTracks().forEach((t) => t.stop()); video.srcObject = null; delete caja.dataset.viva; $('[data-luz]').setAttribute('aria-pressed', 'false'); }
function sinCamara(t) { cierra(); estado('foto'); di(t); aPortada(); }
function empieza() { votos = new Votos(); desde = performance.now(); vuelta = 0; }
function sigue() { toma = null; atascada = false; hoja.replaceChildren(); empieza(); estado('buscando'); di('Encaja la carta en el marco'); if (!vivo) { vivo = true; bucle(); } }

// Del marco de la pantalla a píxeles de la imagen (que tapa o cabe en su caja)
function marcoDe(e, w, h, tapa) {
  const v = e.getBoundingClientRect(), q = guia.getBoundingClientRect(), k = (tapa ? Math.max : Math.min)(v.width / w, v.height / h);
  return { x: (q.x - v.x - (v.width - w * k) / 2) / k, y: (q.y - v.y - (v.height - h * k) / 2) / k, w: q.width / k, h: q.height / k };
}
async function bucle() {
  while (vivo) {
    const t = performance.now();
    if (caja.dataset.estado === 'buscando' && video.videoWidth && !document.hidden) {
      const m = marcoDe(video, video.videoWidth, video.videoHeight, true), fija = !malas || vuelta % 2 === 0, p = fija ? postura : PRUEBAS[(vuelta >> 1) % PRUEBAS.length], mio = votos; vuelta++;
      try {
        const v = ultima = await mira(video, video.videoWidth, video.videoHeight, pide, previa); let o = v.orden;
        if (v.p > .5) { if (v.zona) previa.zona = v.zona; const va = v.huella[0]?.s > .7; previa.giro = va ? v.giro : undefined; if (!va) previa.intento = (previa.intento ?? 0) + 1; } else if (v.ciego || vuelta % 3 === 0) { o = await identifica(video, mueve(m, AJUSTES[p[0]]), p[1]); if (o[0]?.lp > -2) { postura = p; malas = 0; } else malas++; } // sin carta a la vista, se prueba dentro del marco
        if (vivo && mio === votos && caja.dataset.estado === 'buscando') { mirada = { m: mueve(m, AJUSTES[p[0]]), giro: p[1], v }; cuenta(o, v); }
      } catch (e) { if (!w) { sinCamara('El lector no funciona en este navegador. Busca la carta por su código.'); return; } console.warn(e); }
    }
    await new Promise((r) => setTimeout(r, Math.max(30, 180 - (performance.now() - t))));
  }
}
function cuenta(orden, v) {
  if (dejada) { // la que se acaba de apuntar no vuelve a contar hasta que lleva un rato sin verse
    const t = performance.now(); if (orden[0]?.clave === dejada || (v.huella[0]?.claves.includes(dejada) && v.huella[0].s > .5)) { vista = t; empieza(); return di('Pon la siguiente carta'); }
    if (t - vista > 2500) { dejada = ''; empieza(); } else if (!orden.length && !(v.huella[0]?.s > .62)) return;
  }
  const mia = () => guardaToma(video, video.videoWidth, video.videoHeight, mirada.m, mirada.giro, derecha(v));
  const o = votos.suma(orden, v.huella); if (o) { mia(); return encontrada(o.ids); }
  const va = performance.now() - desde, d = votos.propuesta();
  if (d && va > (v.letra >= 7 && !v.borrosa ? 3500 : 1200)) { mia(); const l = conParecidas(d.ids); return duda(l, l.length > 1 ? 'Por el dibujo es esta. ¿Qué versión tienes?' : '¿Es esta carta?'); } // el código no se lee, pero el dibujo sí
  if (va < 2500 && !atascada) return di(orden[0]?.lp > -6 || v.huella[0]?.s > .6 ? 'La tengo casi. No la muevas' : 'Encaja la carta en el marco');
  di(consejo(v, { H: video.videoHeight, movil: matchMedia('(pointer: coarse)').matches }) + (atascada ? '. O búscala por su código' : ''));
  if (va > 8000) { const c = votos.candidatas(); if (c.length) { mia(); return duda(c.flatMap((x) => x.ids)); } empieza(); atascada = true; }
}

/* ---------- foto ---------- */
let bmp, tx = 0, ty = 0;
async function leeFoto(marcos) {
  const v = new Votos(), fin = performance.now() + 9000; let seguido = 0, vista;
  if (!marcos[0]?.fijo) { // primero, la carta donde esté; con dos tamaños distintos para no fiarse de una sola lectura
    let u, W = bmp.width, H = bmp.height; for (const k of [1, .93, .86]) { const t = k === 1 ? bmp : reduce(bmp, k); u = await mira(t, W * k, H * k, pide, { todas: true }); vista ??= u; if (u.p < .5) break; u.esq = u.esq.map(([x, y]) => [x / k, y / k]); const r = v.suma(u.orden, u.huella); if (r) return { ids: r.ids, v: u }; }
    const d = v.propuesta(); if (d) return { duda: conParecidas(d.ids), propuesta: true, v: u }; if (u.p > .5 && v.candidatas().length) return { duda: v.candidatas().flatMap((o) => o.ids), v: u };
  }
  for (const m of marcos) if (performance.now() < fin) for (const giro of m.fijo ? [0, 1, -1] : [0]) {
    const o = await identifica(bmp, m, giro), r = v.suma(o); if (r) return { ids: r.ids, m, giro };
    if (!giro && juzga(o).estado === 'segura' && !seguido++) for (const a of AJUSTES.slice(1, 5)) { const r2 = v.suma(await identifica(bmp, mueve(m, a))); if (r2) return { ids: r2.ids, m, giro }; }
  }
  return { duda: v.candidatas().flatMap((o) => o.ids), m: marcos[0], giro: 0, vista };
}
function marcosDe(W, H) { // la carta encontrada y, por si acaso, la foto entera y varios tamaños centrados
  const k = Math.min(1, 220 / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); const q = c.getContext('2d', { willReadFrequently: true }); q.drawImage(bmp, 0, 0, c.width, c.height);
  const b = busca(q.getImageData(0, 0, c.width, c.height).data, c.width, c.height), l = b ? AJUSTES.map((a) => mueve({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k }, a)) : [];
  for (const f of [1, .9, .8, .7]) for (const r of [63 / 88, 88 / 63]) { let w2 = W * f, h2 = w2 / r; if (h2 > H * f) { h2 = H * f; w2 = h2 * r; } l.push({ x: (W - w2) / 2, y: (H - h2) / 2, w: w2, h: h2 }); }
  return l;
}
async function foto(file) {
  cierra(); const mio = turno; camara = false; toma = null; hoja.replaceChildren(); estado('leyendo'); di('Leyendo la foto'); aEscena(); const falla = (t) => { if (mio === turno) { estado('foto'); di(t); aPortada(); } };
  try { bmp?.close(); bmp = null; const b = await createImageBitmap(file); if (mio !== turno) return b.close(); bmp = b; } catch { return falla('No se ha podido abrir esa imagen. Prueba con otra foto.'); }
  URL.revokeObjectURL(quieta.src); quieta.src = URL.createObjectURL(file); quieta.hidden = false; coloca(1, 0, 0);
  try { await listo; if (mio !== turno) return; const r = await leeFoto(marcosDe(bmp.width, bmp.height)); if (mio === turno) resuelve(r); } catch { falla('No se ha podido cargar el lector. Comprueba la conexión o busca el código.'); }
}
async function relee() {
  const mio = turno; hoja.replaceChildren(); estado('leyendo'); di('Leyendo la foto'); aEscena(); const m = marcoDe(quieta, bmp.width, bmp.height, false);
  try { const r = await leeFoto(AJUSTES.map((a) => ({ ...mueve(m, a), fijo: a === AJUSTES[0] }))); if (mio === turno) resuelve(r); } catch { if (mio === turno) ajusta(); }
}
function resuelve({ ids, duda: l, m, giro, v, propuesta, vista }) { if (ids || l.length) guardaToma(bmp, bmp.width, bmp.height, m, giro, v && derecha(v)); if (ids) return encontrada(ids); if (l.length) return duda(l, propuesta ? (l.length > 1 ? 'Por el dibujo es esta. ¿Qué versión tienes?' : '¿Es esta carta?') : undefined); ajusta(pistaFoto(vista)); }
const otraFoto = (cls) => boton('Otra foto', cls, () => $('[data-foto]').click());
function ajusta(porque) {
  di('Llena el marco con la carta y pulsa Leer');
  muestra('ajusta', el('h2', { textContent: 'No la encuentro' }), el('p', { textContent: porque || 'Prueba con otra foto o mueve esta hasta que la carta llene el marco.' }), el('div', { className: 'esc-act' }, otraFoto('btn-rayo'), 'sinCamara' in caja.dataset ? null : boton('Abrir la cámara', 'btn-quiet', abre)));
}
function coloca(k, x, y) { tx = x; ty = y; zoom.value = k; quieta.style.setProperty('transform', `translate(${tx}px, ${ty}px) scale(${zoom.value})`); }
zoom.oninput = () => coloca(zoom.value, tx, ty);
{ const dedos = new Map(); let d0 = 0, z0 = 1; const lejos = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const esc = escena;
  esc.addEventListener('pointerdown', (e) => { if (caja.dataset.estado !== 'ajusta' || e.target.closest('.esc-ajuste')) return; esc.setPointerCapture(e.pointerId); dedos.set(e.pointerId, [e.clientX, e.clientY]); if (dedos.size === 2) { d0 = lejos(); z0 = Number(zoom.value); } });
  esc.addEventListener('pointermove', (e) => { const a = dedos.get(e.pointerId); if (!a) return; dedos.set(e.pointerId, [e.clientX, e.clientY]); if (dedos.size === 2) coloca(z0 * lejos() / d0, tx, ty); else coloca(zoom.value, tx + e.clientX - a[0], ty + e.clientY - a[1]); });
  for (const t of ['pointerup', 'pointercancel']) esc.addEventListener(t, (e) => dedos.delete(e.pointerId)); }

/* ---------- resultado ---------- */
const codigo = (c) => `${c[1]} ${c[2]}${c[6] ? ` ${c[6]}` : ''}`;
/** Lo mismo para enseñarlo, con el código de la expansión como distintivo. */
const marcado = (c) => [el('span', { className: 'cod', textContent: c[1] }), ` ${c[2]}${c[6] ? ` ${c[6]}` : ''}`];
const src = (c, a) => urlDe(c.slice(9), a);
const imagen = (c, a, alt = '') => el('img', { src: src(c, a), alt, width: 100, height: Math.round(100 * c[12] / c[11]), decoding: 'async' });
const precio = (c) => el('p', { className: `price price-${c[8] || 'none'}` }, ...(c[7] == null ? [el('span', { textContent: 'Sin precio aún' })] : [el('b', { textContent: eur.format(c[7]) }), ' ', el('span', { className: `pk pk-${c[8]}`, textContent: CLASE[c[8]] ?? '' })]));
const boton = (t, cls, f) => el('button', { type: 'button', className: `btn ${cls}`, textContent: t, onclick: f });
let hacer3d; const c3d = import('./carta3d.js').then((m) => { hacer3d = m.carta3d; }, () => {}); // sin ese módulo, la carta sale plana
const conId = (e, c) => { e.dataset.foto = c[0]; return e; };
const grande = (c) => { const alt = `Carta ${c[4]}, ${codigo(c)}`; return conId(hacer3d ? hacer3d({ src: src(c, 480), w: c[11], h: c[12], rar: c[5], variante: c[6], alt, nombre: c[4], codigo: codigo(c), serie: /^IG/.test(c[1]) ? 'go' : /^EP/.test(c[1]) ? 'ep' : /^EL/.test(c[1]) ? 'el' : 'ie', entra: true, ampliar: true }) : el('div', { className: 'scan esc-carta' }, imagen(c, 480, alt)), c); };
const muestra = (e, ...h) => { estado(e); hoja.replaceChildren(...h); const t = $('h2', hoja); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } hoja.scrollIntoView({ block: 'nearest' }); };

function encontrada(ids) {
  if (ids.length > 1) return duda(ids, 'Esta carta tiene varias versiones. ¿Cuál es la tuya?');
  const c = cartas.get(ids[0]); navigator.vibrate?.(30);
  if ($('[data-directo]').checked && stream) { apunta(c); return sigue(); }
  di(`${c[4]}, ${codigo(c)}`); const t = qty(c[0]);
  muestra('hallada', el('div', { className: 'esc-hallada' }, grande(c), el('div', { className: 'esc-datos' }, el('h2', {}, el('a', { href: `/carta/${c[0]}`, textContent: c[4] })), el('p', { className: 'where' }, el('span', {}, ...marcado(c))), precio(c), el('p', { className: 'esc-tengo', textContent: t ? `Ya tienes ${t}` : 'Te falta' }))),
    el('div', { className: 'esc-act' }, boton(t ? 'Añadir otra' : 'Añadir a mi colección', 'btn-rayo', () => { apunta(c); vuelve(); }), boton('Escanear otra', 'btn-quiet', () => { if (camara) { dejada = `${c[1]}|${c[2]}`; vista = performance.now(); } vuelve(); }), boton('No es esta', 'btn-quiet', () => { dejada = `${c[1]}|${c[2]}`; vista = performance.now(); aMano(); }), toma && boton('Usar mi foto como imagen de la carta', 'btn-quiet esc-mifoto', (e) => usaToma(c, e.currentTarget))));
  pintaFotos(hoja).catch(() => {}); // si ya tiene foto propia, se enseña esa
}
const opciones = (ids, elige) => el('ul', { className: 'esc-op' }, ...ids.map((id) => { const c = cartas.get(id); return el('li', {}, el('button', { type: 'button', onclick: () => elige(id) }, el('span', { className: `scan${c[11] > c[12] ? ' is-wide' : ''}${c[1].startsWith('EL') ? ' is-el' : ''}` }, imagen(c, 200)), el('b', { textContent: c[4] }), el('span', {}, ...marcado(c)))); }));
function duda(ids, titulo = '¿Es alguna de estas?') {
  di('Elige la tuya'); const elige = (id) => { const k = cartas.get(id), v = [...cartas.values()].filter((c) => c[1] === k[1] && c[2] === k[2]).map((c) => c[0]); if (v.length > 1 && !v.every((x) => ids.includes(x))) duda(v, 'Esta carta tiene varias versiones. ¿Cuál es la tuya?'); else { apunta(cartas.get(id)); vuelve(); } };
  muestra('duda', el('h2', { textContent: titulo }), opciones([...new Set(ids)].slice(0, 8), elige), el('div', { className: 'esc-act' }, boton('Ninguna, buscar por código', 'btn-quiet', aMano), camara ? null : otraFoto('btn-quiet'), boton(camara ? 'Volver a escanear' : 'Volver', 'btn-quiet', vuelve)));
}
const plano = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Código escrito como sale en la carta (3-1 42/68, IG-06 025, EP-05-042, P-22) o nombre */
function buscaTexto(t) {
  const q = plano(t).replace(/\/\s*\d+/, ' ').trim(); if (!q) return []; const junto = q.replace(/[^a-z0-9]/g, ''), l = [...cartas.values()];
  const cod = /\d/.test(q) ? l.filter((c) => { const s = plano(c[1]).replace(/[^a-z0-9]/g, ''), m = junto.startsWith(s) && junto.slice(s.length).replace(/a$/, ''); return m && /^\d+$/.test(m) && Number(m) === Number(c[2]); }) : [];
  if (cod.length) return cod; const p = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return l.filter((c) => { const h = ` ${plano(`${c[4]} ${c[1]} ${c[1].replace(/-/g, ' ')} ${c[2]} ${Number(c[2])}`)}`; return p.every((x) => h.includes(` ${x}`)); });
}
function aMano() {
  if (!stream) quieta.hidden = true; const q = el('input', { type: 'search', id: 'esc-q', autocomplete: 'off', placeholder: '3-1 42, IG-06 025, Mark' }), l = el('div', { className: 'esc-res' }), nota = el('p', { className: 'esc-nada', role: 'status' }); q.setAttribute('autocapitalize', 'characters');
  const pinta = async () => { try { await catalogo; } catch { nota.textContent = 'No se ha podido cargar el catálogo. Comprueba la conexión.'; return; } const r = buscaTexto(q.value); l.replaceChildren(...(r.length ? [opciones(r.slice(0, 8).map((c) => c[0]), (id) => encontrada([id]))] : [])); nota.textContent = !q.value.trim() ? '' : !r.length ? 'Ninguna carta coincide. Escribe la serie y el número, por ejemplo 3-1 42.' : r.length > 8 ? `Hay ${r.length}. Escribe el número para afinar.` : ''; };
  q.oninput = pinta; di(''); muestra('mano', el('h2', { textContent: 'Busca la carta' }), el('div', { className: 'field' }, el('label', { htmlFor: 'esc-q', textContent: 'Código impreso o nombre' }), q), nota, l, el('div', { className: 'esc-act' }, boton(camara ? 'Volver a escanear' : 'Volver', 'btn-quiet', vuelve))); q.focus();
}
/** Seguir con lo que se estaba haciendo: la cámara, aunque se haya cerrado al salir de la página, o elegir foto */
function vuelve() { if (stream) { sigue(); aEscena(); } else if (camara) abre(); else alInicio(); }
function alInicio() { cierra(); camara = false; toma = null; hoja.replaceChildren(); quieta.hidden = true; estado('inicio'); di(''); aPortada(); }

/* ---------- lo añadido en esta tanda ---------- */
const tanda = new Map();
function cambia(id, d) { const antes = qty(id), k = (tanda.get(id) ?? 0) + d; setQty(id, antes + d); if (k > 0) tanda.set(id, k); else tanda.delete(id); pintaTanda(); }
function apunta(c) { cambia(c[0], 1); dejada = `${c[1]}|${c[2]}`; vista = performance.now(); const t = qty(c[0]); say(`${c[4]}, ${codigo(c)}: añadida${t > 1 ? `, tienes ${t}` : ''}.`, () => cambia(c[0], -1)); }
function pintaTanda() {
  const s = $('[data-sesion]'), l = [...tanda].reverse(), n2 = l.reduce((a, [, k]) => a + k, 0), v = l.reduce((a, [id, k]) => a + (cartas.get(id)[7] ?? 0) * k, 0); s.hidden = !l.length;
  $('[data-total]').textContent = `${n2 === 1 ? '1 carta' : `${n2} cartas`}, ${eur.format(v)}`;
  $('ul', s).replaceChildren(...l.map(([id, k]) => { const c = cartas.get(id), b = (t, a, d) => { const x = el('button', { type: 'button', textContent: t, onclick: () => cambia(id, d) }); x.setAttribute('aria-label', `${a}: ${c[4]}, ${codigo(c)}`); return x; }; return el('li', {}, el('span', { className: `scan${c[11] > c[12] ? ' is-wide' : ''}${c[1].startsWith('EL') ? ' is-el' : ''}` }, imagen(c, 100)), el('span', { className: 'esc-quien' }, el('b', { textContent: c[4] }), el('span', {}, ...marcado(c), k > 1 ? `, ${k} copias` : '')), b('Quitar', 'Quitar una', -1), b('Otra igual', 'Añadir otra', 1)); }));
}

/* ---------- botones ---------- */
caja.addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if ('abrir' in d) abre(); if ('cerrar' in d) alInicio(); if ('mano' in d) aMano(); if ('otra' in d) otraCamara(); if ('releer' in d) relee();
  if ('luz' in d) { const b = $('[data-luz]'), on = b.getAttribute('aria-pressed') !== 'true'; pista()?.applyConstraints({ advanced: [{ torch: on }] }).then(() => b.setAttribute('aria-pressed', on)).catch(() => {}); }
});
$('[data-foto]').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) foto(f); };
/** Al irse de la página la cámara se apaga. Un resultado a la vista se queda; el historial se arregla al volver, porque al salir estorbaría a la navegación */
function pausa() { const a = dice('abriendo', 'buscando', 'leyendo'); cierra(); if (!a) return; quieta.hidden = true; caja.dataset.estado = 'inicio'; di(camara ? 'Cámara en pausa. Ábrela para seguir' : ''); camara = false; }
document.addEventListener('visibilitychange', () => { if (!document.hidden) historia(); else if (stream) pausa(); });
addEventListener('pagehide', pausa); addEventListener('pageshow', historia);
if (!navigator.mediaDevices?.getUserMedia) { caja.dataset.sinCamara = ''; estado('foto'); di('Aquí no se puede abrir la cámara en directo. Haz una foto.'); }
