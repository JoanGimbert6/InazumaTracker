// Estado de la colección: en la cuenta si hay sesión, en localStorage si no.
import { alDia as estadio, deAntes } from './estadio.js';
import { deWiki, deNuevo, politica } from './imagen.js';
const KEY = 'inazumatracker:v1';
try { const old = localStorage.getItem('silenole:v1'); if (old) { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, old); localStorage.removeItem('silenole:v1'); } } catch { /* sin permiso para guardar */ }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const user = document.body.dataset.user;
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });

const readLocal = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
let mine = user ? Object.fromEntries(Object.entries(JSON.parse(document.body.dataset.mine || '{}')).map(([k, q]) => [k, { q }])) : readLocal();
export const qty = (id) => mine[id]?.q ?? 0;
const localItems = (o = mine) => Object.entries(o).map(([card, i]) => ({ card, qty: i.q, cond: i.c ?? '', paid: i.p ?? null, note: i.n ?? '' }));
/** Lo justo para saber qué se tiene: sin notas ni precios pagados, que no hacen falta para filtrar ni para sumar. */
const soloCopias = () => Object.entries(mine).map(([card, i]) => ({ card, qty: i.q }));
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

/* ---------- movimiento: solo transform y opacity, y nada si se pide menos movimiento ---------- */
/** Un reflejo que cruza la carta una vez. */
function brilla(scan) { if (!scan || quieto.matches) return; scan.classList.remove('is-brilla'); void scan.offsetWidth; scan.classList.add('is-brilla'); scan.addEventListener('animationend', () => scan.classList.remove('is-brilla'), { once: true }); }
/** La carta cae en su sitio. Si ya se veía, se levanta y se deja caer. */
function cae(scan, desdeFuera) {
  if (!scan) return; if (quieto.matches) return;
  const pasos = desdeFuera ? [{ transform: 'translateY(-90px) rotate(-7deg) scale(1.14)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'translateY(4px) scale(0.98)', offset: 0.72 }, { transform: 'none' }] : [{ transform: 'none' }, { transform: 'translateY(-26px) rotate(-3deg) scale(1.05)', offset: 0.38, easing: 'cubic-bezier(0.5, 0, 0.9, 0.4)' }, { transform: 'translateY(3px) scale(0.985)', offset: 0.74 }, { transform: 'none' }];
  scan.animate(pasos, { duration: desdeFuera ? 520 : 460, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }).finished.then(() => brilla(scan)).catch(() => {});
}
const clase = (e, c, ms) => { if (!e) return; e.classList.remove(c); void e.offsetWidth; e.classList.add(c); setTimeout(() => e.classList.remove(c), ms); };
/** Las cifras ruedan hasta su valor, como un marcador. Al acabar vuelve el texto normal. */
function rueda(cifra, antes = '') {
  if (!cifra || quieto.matches) return; const ve = [...cifra.childNodes].filter((n) => !n.classList?.contains('vh')).map((n) => n.textContent).join(''); if (ve === antes) return;
  const hijos = [...cifra.childNodes]; const leido = document.createElement('span'); leido.className = 'vh'; leido.textContent = cifra.textContent;
  const caja = document.createElement('span'); caja.className = 'ruedas'; caja.setAttribute('aria-hidden', 'true'); const viejas = antes.replace(/\D/g, ''), nuevas = ve.replace(/\D/g, ''); let k = 0; const fin = [];
  for (const ch of ve) {
    if (!/\d/.test(ch)) { caja.append(ch); continue; }
    const col = document.createElement('span'), tira = document.createElement('span'); col.className = 'rueda'; for (let i = 0; i < 20; i++) { const d = document.createElement('i'); d.textContent = i % 10; tira.append(d); } col.append(tira); caja.append(col);
    const pos = nuevas.length - k++; const de = Number(viejas.at(-pos) ?? 0), a = Number(ch); const hasta = a <= de && viejas ? (a === de ? a : a + 10) : viejas ? a : a + 10;
    tira.style.transform = `translateY(${-hasta * 5}%)`; if (de !== hasta) fin.push(tira.animate([{ transform: `translateY(${-de * 5}%)` }, { transform: `translateY(${-hasta * 5}%)` }], { duration: 620 + k * 70, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }).finished);
  }
  cifra.replaceChildren(leido, caja); Promise.allSettled(fin).then(() => { if (cifra.contains(caja)) cifra.replaceChildren(...hijos); });
}
const textoCifra = (c) => (c ? [...c.childNodes].filter((n) => !n.classList?.contains('vh')).map((n) => n.textContent).join('') : '');

/** Expansión completa: sus cartas se reparten sobre la mesa y cae el sello. */
function celebra(d) {
  const e = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x) n.textContent = x; return n; };
  const caja = e('dialog', 'celebra'); caja.setAttribute('aria-label', `${d.n}, expansión completa`); const mesa = e('div', 'escena'); mesa.dataset.forma = 'abanico'; mesa.setAttribute('aria-hidden', 'true');
  for (const [src, w, h] of d.k) { const s = e('span', w > h ? 'scan is-wide' : 'scan'), i = new Image(w, h); i.alt = ''; i.src = src; s.append(i); mesa.append(s); }
  const sello = e('p', 'sello'); sello.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>Completa'; const act = e('p', 'vit-btns'), sigue = e('button', 'btn btn-bolt', 'Seguir'); sigue.type = 'button'; sigue.onclick = () => caja.close(); const ver = e('a', 'btn btn-quiet', 'Ver la expansión'); ver.href = `/set/${d.c}`; act.append(sigue); if (location.pathname !== `/set/${d.c}`) act.append(ver);
  caja.append(mesa, sello, (() => { const h = e('h2'); h.append(e('span', 'cod', d.c), ` ${d.n}`); return h; })(), e('p', '', `Tienes sus ${d.m} cartas.`), act); caja.addEventListener('close', () => caja.remove()); caja.addEventListener('click', (x) => { if (x.target === caja) caja.close(); }); document.body.append(caja); caja.showModal(); navigator.vibrate?.([30, 60, 30]);
  if (quieto.matches) return; const cartas = $$('.scan', mesa);
  cartas.toReversed().forEach((c, i) => { const t = getComputedStyle(c).transform; c.animate([{ transform: `translate(-50%, 130%) rotate(${i % 2 ? 40 : -40}deg)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: t }], { duration: 620, delay: i * 120, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)', fill: 'backwards' }).finished.then(() => brilla(c)).catch(() => {}); });
  sello.animate([{ transform: 'scale(2.4) rotate(-9deg)', opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'scale(0.94)', offset: 0.8 }, { transform: 'none' }], { duration: 420, delay: 160 + cartas.length * 120, easing: 'cubic-bezier(0.3, 0, 0.6, 1)', fill: 'backwards' });
}
/** Tras añadir una carta, mira si con ella se cierra su expansión. Las variantes no cuentan. */
function completa(id) {
  const e = $$('[data-completa]').find((x) => { const c = JSON.parse(x.dataset.completa).c; return id.startsWith(`${c}-`) && /^\d+$/.test(id.slice(c.length + 1)); }); if (!e) return;
  const d = JSON.parse(e.dataset.completa); const n = Object.keys(mine).filter((x) => x.startsWith(`${d.c}-`) && /^\d+$/.test(x.slice(d.c.length + 1))).length; if (n >= d.m) setTimeout(() => celebra(d), quieto.matches ? 0 : 620);
}

/* ---------- pintar ---------- */
const word = (n) => { const s = document.createElement('span'); s.textContent = n ? 'Tienes ' : 'Te falta'; return n ? [s, String(n)] : [s]; };
function paint(root = document) {
  for (const el of root.matches?.('[data-card]') ? [root] : $$('[data-card]', root)) {
    const n = qty(el.dataset.card);
    if (el.dataset.qty === String(n) || el.closest('[data-ajena]')) continue; // la colección de otra persona no se toca
    el.dataset.qty = n;
    if ('toggle' in el.dataset) { el.setAttribute('aria-pressed', n > 0); continue; }
    for (const s of $$('.step', el)) { if (s.closest('[data-card]') !== el) continue; const menos = $('[data-step="-1"]', s); if (!n && document.activeElement === menos) $('[data-step="1"]', s).focus(); s.dataset.qty = n; $('output', s).replaceChildren(...word(n)); menos.disabled = !n; }
    if (el.matches('.ranura')) ranura(el, n); if (el.dataset.u && n) importe(el, n);
    const f = $('[data-item]', el); if (f) { f.hidden = !n; if (!n) for (const x of f.elements) if (x.name) x.value = ''; }
  }
  for (const x of $$('[data-tuyas]')) { const n = JSON.parse(x.dataset.tuyas).filter((id) => qty(id)).length; x.textContent = n ? `tienes ${n}` : 'no tienes ninguna'; }
  $$('[data-board]', root).forEach(paintBoard);
}
function paintBoard(b) {
  const cells = $$('.cell', b); const miss = cells.filter((c) => c.dataset.qty === '0');
  const cuenta = $('[data-have]', b), n = String(cells.length - miss.length); if (cuenta.textContent !== n) { cuenta.textContent = n; clase(cuenta, 'is-salta', 500); } b.classList.toggle('is-full', !miss.length);
  $('progress', b).value = cells.length - miss.length;
  const priced = miss.filter((c) => c.dataset.v); const sin = miss.length - priced.length;
  const falta = `Te ${miss.length === 1 ? 'falta' : 'faltan'} ${miss.length}`;
  $('[data-cost]', b).textContent = !miss.length ? 'Set completo.' : !priced.length ? `${falta}. Todavía no hay precios de este set.`
    : `${falta}: unos ${eur.format(priced.reduce((a, c) => a + Number(c.dataset.v), 0))}${sin ? `, sin contar ${sin} ${sin === 1 ? 'carta' : 'cartas'} sin precio` : ''}.`;
}

/* ---------- guardar ---------- */
const toast = $('.toast'); let timer;
export function say(msg, undo) {
  clearTimeout(timer); toast.replaceChildren(document.createTextNode(msg));
  if (undo) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Deshacer'; b.onclick = () => { toast.hidden = true; undo(); }; toast.append(b); }
  toast.hidden = false; timer = setTimeout(() => { toast.hidden = true; }, undo ? 7000 : 4000);
}
let queue = Promise.resolve();
function save(id, next) {
  const prev = mine[id];
  if (next.q > 0) mine[id] = next; else delete mine[id];
  paint(); progreso();
  if (!user) {
    try { const all = readLocal(); if (next.q > 0) all[id] = next; else delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); mine = all; } catch { say('Este navegador no deja guardar datos. Crea una cuenta para no perderlos.'); }
    return;
  }
  const data = { card: id, qty: next.q }; if ('c' in next) data.cond = next.c; if ('p' in next) data.paid = next.p; if ('n' in next) data.note = next.n;
  queue = queue.then(async () => {
    const r = await post('/api/coleccion', data).catch(() => null);
    if (r?.ok) return;
    if (prev) mine[id] = prev; else delete mine[id];
    paint(); progreso(); ajusta(); say(r?.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se ha podido guardar. Vuelve a intentarlo.');
  });
}
export const setQty = (id, n) => save(id, { ...mine[id], q: Math.max(0, Math.min(999, n)) });
/** Marca o quita muchas cartas de una vez, en un solo guardado. */
function varias(ids, tener) {
  const antes = ids.map((id) => [id, mine[id]]); const pon = (o) => { for (const id of ids) if (tener) o[id] ??= { q: 1 }; else delete o[id]; };
  pon(mine); paint(); progreso(); refreshTotals();
  if (!user) {
    try { const all = readLocal(); pon(all); localStorage.setItem(KEY, JSON.stringify(all)); mine = all; } catch { say('Este navegador no deja guardar datos. Crea una cuenta para no perderlos.'); }
    return;
  }
  queue = queue.then(async () => {
    const r = await post('/api/coleccion/varias', { cartas: ids, tener }).catch(() => null);
    if (r?.ok) return;
    for (const [id, v] of antes) if (v) mine[id] = v; else delete mine[id];
    paint(); progreso(); say(r?.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se ha podido guardar. Vuelve a intentarlo.');
  });
}
/** «Marcar todas»: las que faltan de la expansión, sin las variantes. */
function marcaTodas(set) {
  const ids = $$('.set-tiles [data-card]').map((x) => x.dataset.card).filter((id) => !qty(id) && id.startsWith(`${set}-`) && /^\d+$/.test(id.slice(set.length + 1))); if (!ids.length) return;
  varias(ids, true); say(ids.length === 1 ? 'Marcada la carta que faltaba.' : `Marcadas las ${ids.length} cartas que faltaban.`, () => varias(ids, false));
}
/** Cuando termine lo que se esté guardando en la cuenta. */
export const whenSaved = () => queue;
/** Quita la última copia. Deshacer devuelve también el estado, lo pagado y la nota. */
async function quita(id, nombre) {
  let old = mine[id]; let f = $('[data-item]'); if (f?.closest('[data-card]').dataset.card !== id) f = null;
  if (user && f) { const { cond, paid, note } = f.elements; old = { ...old, c: cond.value, p: cents(paid.value), n: note.value }; }
  else if (user && !('c' in old)) old = await whenSaved().then(() => fetch('/api/coleccion')).then((r) => r.json()).then((d) => { const i = d.items.find((x) => x.card === id); return i ? { q: i.qty, c: i.cond, p: i.paid, n: i.note } : old; }).catch(() => old);
  setQty(id, 0); refreshTotals();
  say(old.q > 1 ? `${nombre}: quitadas las ${old.q}.` : `${nombre}: quitada.`, () => { save(id, old); if (box && ver.orden === 'valor') drawCollection(); else refreshTotals(); if (f) rellena(f.elements, old); });
}

const crea = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
/** Un sitio del álbum pasa de hueco a carta, o al revés si se quita la última copia. */
function ranura(li, n) {
  const vacia = li.classList.contains('is-vacia'); if (vacia !== !!n || !li.dataset.nom) return; const { src, ancha, nom, cod, num, card } = li.dataset; const foco = li.contains(document.activeElement); li.classList.toggle('is-vacia', !n);
  if (!n) { const b = crea('button'); b.type = 'button'; b.dataset.cae = ''; b.setAttribute('aria-label', `Añadir ${nom}, ${cod}`); b.append(crea('b', '', num), crea('span', '', nom)); li.replaceChildren(b); if (foco) b.focus({ preventScroll: true }); return; }
  const caja = crea('div', 'tile-img'), a = crea('a', `scan${ancha ? ' is-wide' : ''}${ancha === '2' ? ' is-el' : ''}`), i = new Image(); a.href = `/carta/${card}`; a.dataset.cod = cod; a.dataset.nom = nom; a.dataset.foto = card; i.alt = `Carta ${nom}, ${cod}`; i.src = src; a.append(i);
  const paso = crea('div', 'step'); paso.dataset.qty = n; paso.innerHTML = '<button type="button" data-step="-1"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><output></output><button type="button" data-step="1"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>';
  $('[data-step="-1"]', paso).setAttribute('aria-label', `Quitar una: ${nom}, ${cod}`); $('[data-step="1"]', paso).setAttribute('aria-label', `Añadir una: ${nom}, ${cod}`); $('output', paso).append(...word(n)); caja.append(a, paso); li.replaceChildren(caja); fotos(li); if (foco) a.focus({ preventScroll: true });
}
/** El importe de una carta de la colección es el de todas sus copias, y debajo se dice a cuánto sale cada una. */
function importe(li, n) {
  const u = Number(li.dataset.u), b = $('[data-importe]', li), c = $('[data-copias]', li); if (!b) return;
  if (li.dataset.flojo) { const s = crea('span', '', '~'); s.setAttribute('aria-hidden', 'true'); b.replaceChildren(crea('span', 'vh', 'unos '), s, eur.format(u * n)); } else b.textContent = eur.format(u * n);
  c.hidden = n < 2; c.textContent = `${n} copias a ${eur.format(u)}`;
}
/** Se ha conseguido una carta: que se note en el sitio donde se ha tocado. */
function conseguida(id, el) {
  const casa = el.closest('[data-card]'); const paso = $('.step', casa) ?? el.closest('.step');
  if (casa.matches('.card-page')) c3d?.then((m) => m.de($('.card-scan .c3d'))?.salta()); else cae($('.scan', casa), casa.matches('.ranura'));
  if (paso && !casa.matches('.ranura')) abre(paso); completa(id);
}
/** El contador se queda abierto hasta que se toca otra cosa. */
const cierra = (menos) => { for (const x of $$('.step.is-abierto')) if (x !== menos) x.classList.remove('is-abierto'); };
const abre = (paso) => { cierra(paso); paso.classList.add('is-abierto'); };
document.addEventListener('pointerdown', (e) => cierra(e.target.closest?.('.step')));

/* ---------- clics ---------- */
// Pulsar el número no se lleva el foco: si no, el contador se pliega entre pulsar y soltar y el clic se pierde
document.addEventListener('mousedown', (e) => { if (e.target.closest('.tile .step') && !e.target.closest('button')) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const step = e.target.closest('[data-step]');
  if (step) { const id = step.closest('[data-card]').dataset.card; const n = qty(id) + Number(step.dataset.step);
    if (n < 1) quita(id, step.getAttribute('aria-label').replace(/^[^:]*: /, '')); else { const nueva = !qty(id); setQty(id, n); refreshTotals(); if (nueva) conseguida(id, step); else { clase($('output', step.parentElement), 'is-salta', 460); if (step.closest('.tile')) abre(step.parentElement); } }
    return; }
  const cerrado = e.target.closest('.tile .step'); if (cerrado) { abre(cerrado); return; }
  const hueco = e.target.closest('[data-cae]');
  if (hueco) { const li = hueco.closest('[data-card]'), id = li.dataset.card; setQty(id, 1); refreshTotals(); conseguida(id, li); say(`${hueco.dataset.nom}: añadida.`, () => { setQty(id, 0); refreshTotals(); }); return; }
  const cell = e.target.closest('[data-toggle]');
  if (cell) {
    const id = cell.dataset.card; peek(cell);
    if (mine[id]) quita(id, cell.dataset.name); else { setQty(id, 1); cae($('.peek .scan', cell.closest('[data-board]')), true); completa(id); }
    return;
  }
  const todas = e.target.closest('[data-todas]'); if (todas) { marcaTodas(todas.dataset.todas); return; }
  const copy = e.target.closest('[data-copy]'); if (copy) copyList();
});

/* ---------- vista previa del cartón ---------- */
function peek(cell) {
  const p = $('[data-peek]', cell.closest('[data-board]')); const d = cell.dataset; if (p.dataset.now === d.card) return;
  p.dataset.now = d.card; const href = `/carta/${d.card}`;
  const img = new Image(); img.alt = ''; if (d.ss.includes(',')) { img.sizes = matchMedia('(max-width: 640px)').matches ? '48px' : '210px'; img.srcset = d.ss; } img.src = d.img;
  const s = $('.scan', p); s.classList.remove('is-broken'); s.classList.toggle('is-wide', !!d.ancha); s.classList.toggle('is-el', d.ancha === '2'); s.href = href; s.dataset.cod = d.card; s.replaceChildren(img);
  const a = $('.peek-name a', p); a.href = href; a.textContent = d.name;
  $('.peek-meta', p).textContent = [cell.textContent.trim(), d.rar].filter(Boolean).join(', ');
  const b = document.createElement('b'); const t = document.createElement('span'); const q = $('.price', p); q.className = `price price-${d.c || 'none'}`;
  if (d.v) { b.textContent = (d.c === 'l' || d.c === 'r' ? '~' : '') + eur.format(Number(d.v)); t.className = `pk pk-${d.c}`; t.textContent = d.k; q.replaceChildren(b, ' ', t); } else { t.textContent = 'Sin precio aún'; q.replaceChildren(t); }
}
let hover;
document.addEventListener('pointerover', (e) => { const c = e.pointerType === 'mouse' && e.target.closest?.('.cell'); clearTimeout(hover); if (c) hover = setTimeout(() => peek(c), 90); });
document.addEventListener('focusin', (e) => { if (e.target.matches('.cell:focus-visible')) peek(e.target); });
document.addEventListener('keydown', (e) => { // flechas dentro del cartón
  if (!e.target.matches?.('.cell') || !/^Arrow/.test(e.key)) return;
  const all = $$('.cell', e.target.parentElement); const cols = all.findIndex((c) => c.offsetTop > all[0].offsetTop); const i = all.indexOf(e.target);
  const to = all[i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -(cols < 0 ? all.length : cols), ArrowDown: cols < 0 ? all.length : cols }[e.key]];
  if (to) { e.preventDefault(); to.focus(); }
});

/* ---------- lista para cambiar ---------- */
function ranges(n) { // 1, 2, 3, 7 -> "1-3, 7"
  const out = []; for (const x of n) { const l = out.at(-1); if (l && l[1] === x - 1) l[1] = x; else out.push([x, x]); }
  return out.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a}-${b}`)).join(', ');
}
async function copyList() {
  const b = $('[data-board]'); const cells = $$('.cell', b); const num = (c) => Number(c.textContent);
  const miss = cells.filter((c) => c.dataset.qty === '0').map(num); const rep = cells.filter((c) => Number(c.dataset.qty) > 1);
  const text = [b.dataset.board, `Me faltan: ${miss.length ? ranges(miss) : 'ninguna, set completo'}`, `Repes: ${rep.length ? rep.map((c) => `${num(c)} (${Number(c.dataset.qty) - 1})`).join(', ') : 'ninguna'}`].join('\n');
  try { await navigator.clipboard.writeText(text); say('Lista copiada. Pégala donde quieras.'); } catch { say('El navegador no ha dejado copiar la lista.'); }
}
for (const b of $$('[data-copy]')) b.hidden = false;

/* ---------- ficha: estado, precio pagado y nota ---------- */
const own = $('[data-item]');
const cents = (v) => { const t = v.trim().replace(/\s*€$/, '').replace(',', '.'); return t === '' ? null : Math.round(Number(t) * 100); };
const rellena = (f, i) => { f.cond.value = i.c ?? ''; f.paid.value = i.p != null ? (i.p / 100).toFixed(2).replace('.', ',') : ''; f.note.value = i.n ?? ''; };
if (own) {
  const id = own.closest('[data-card]').dataset.card; const f = own.elements;
  if (!user && mine[id]) rellena(f, mine[id]);
  const guarda = () => {
    const p = cents(f.paid.value); const bad = p != null && !(p >= 0 && p <= 1e8); f.paid.setAttribute('aria-invalid', bad);
    if (bad) return say('Escribe lo que pagaste con números, por ejemplo 3,50.');
    save(id, { q: qty(id) || 1, c: f.cond.value, p, n: f.note.value }); say('Guardado.');
  };
  own.addEventListener('submit', (e) => { e.preventDefault(); guarda(); }); own.addEventListener('change', guarda);
}

/* ---------- fotos propias ---------- */
const modFotos = import('./fotos.js');
/** El hueco toma el color medio de su carta hasta que llega la imagen. */
const tonos = (raiz) => { for (const e of $$('[data-tono]', raiz)) { e.style.setProperty('--tono', e.dataset.tono); delete e.dataset.tono; } };
const fotos = (raiz) => tonos(raiz) ?? modFotos.then((m) => m.pintaFotos(raiz)).catch(() => {});
fotos(document);
const mifoto = $('[data-mifoto]');
if (mifoto) {
  const id = mifoto.dataset.mifoto; const txt = $('[data-mifoto-txt]', mifoto), quitar = $('[data-mifoto-quita]', mifoto), file = $('input', mifoto); mifoto.hidden = false;
  const estado = (si) => { txt.textContent = si ? 'Cambiar mi foto' : 'Usar mi foto'; quitar.hidden = !si; };
  modFotos.then(async (m) => {
    estado((await m.conFoto()).has(id));
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      try { const c = await m.recorta(f, { apaisada: !!mifoto.dataset.apaisada }); if (!c) return; await m.guardaFoto(id, c); await m.pintaFotos(); estado(true); say('Tu foto ya sustituye al escaneo en este navegador.'); } catch { say('No se ha podido usar esa foto. Prueba con otra en JPG o PNG.'); }
    });
    quitar.addEventListener('click', async () => { await m.quitaFoto(id); location.reload(); });
  }).catch(() => { mifoto.hidden = true; });
}

/* ---------- filtros sin recargar ---------- */
const filters = $('[data-filters]'); const results = $('[data-results]'); let ctl;
/** Pide una página de resultados: solo el trozo, no la web entera. */
async function trae(u, signal) {
  let r; if (!user && u.searchParams.get('tengo')) r = await fetch(`/parcial/cartas${u.search}`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: soloCopias() }) });
  else { const p = new URL(u); p.searchParams.set('parcial', '1'); r = await fetch(p, { signal }); }
  if (!r.ok) throw new Error(r.status); return r.text();
}
async function load(url, push) {
  ctl?.abort(); ctl = new AbortController(); results.setAttribute('aria-busy', 'true');
  const u = new URL(url, location.href); if (push) history.pushState(null, '', u);
  try {
    results.innerHTML = await trae(u, ctl.signal); paint(results); progreso(); fotos(results); results.setAttribute('aria-busy', 'false'); tramos();
    cuentaFiltros(u.searchParams); if (toast.hidden) { $('.live').textContent = [$('.cerca', results)?.textContent, $('.count', results)?.textContent ?? 'Ninguna carta coincide'].filter(Boolean).join(' '); }
    return true;
  } catch (e) {
    if (e.name === 'AbortError') return;
    results.setAttribute('aria-busy', 'false'); say('No se han podido cargar las cartas. Comprueba la conexión.');
  }
}
/* Las páginas se añaden al llegar abajo. Cada cinco se espera a que lo pidan, para que se pueda llegar al pie */
let seguidas = 0, primera = 1; const abajo = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) anade(); }, { rootMargin: '1100px' });
function tramos() { seguidas = 0; primera = Number($('.pager', results)?.dataset.pag ?? 1); prepaMas(); }
/* Con «las que tengo», «las que me faltan» o «repes», una carta puede dejar de cumplir el filtro al tocarla: se esconde ella sola, sin volver a pedir la lista ni perder el sitio */
const filtroMio = () => (results && new URLSearchParams(location.search).get('tengo')) || '';
const encaja = (li) => { const n = qty(li.dataset.card), f = filtroMio(); return f === 'nole' ? !n : f === 'sile' ? n > 0 : f === 'repe' ? n > 1 : true; };
function ajusta() {
  if (!filtroMio()) return; const todas = $$('.tile', results); let foco = -1;
  todas.forEach((li, i) => { const fuera = !encaja(li); if (fuera && !li.hidden && li.contains(document.activeElement)) foco = i; li.hidden = fuera; });
  for (const g of $$('[data-grupo]', results)) g.hidden = !$('.tile:not([hidden])', g);
  for (const e of $$('[data-edicion]', results)) e.hidden = !$('.tile:not([hidden])', e);
  const quedan = todas.filter((x) => !x.hidden); if (!quedan.length) { if (todas.length) load(location.href); return; }
  if (foco >= 0) $('h3 a', todas.slice(foco).find((x) => !x.hidden) ?? quedan.at(-1)).focus({ preventScroll: true });
  const c = $('.count', results), n = Number(c.dataset.n) - (todas.length - quedan.length); c.textContent = `${n.toLocaleString('es-ES', { useGrouping: 'always' })} ${n === 1 ? 'carta' : 'cartas'}`;
}
function prepaMas() {
  abajo.disconnect(); const nav = $('.pager', results); if (!nav) return; const sig = $('[rel="next"]', nav); nav.classList.add('is-tramos'); if (!sig) { nav.hidden = true; return; }
  sig.className = 'btn btn-quiet'; sig.textContent = 'Ver más cartas'; if (seguidas < 5) abajo.observe(sig);
}
const hijos = (el, sel) => [...el.children].filter((x) => x.matches(sel));
function fundeBloques(origen, destino, antes) {
  for (const g of hijos(origen, '[data-grupo]')) { const u = hijos(destino, '[data-grupo]').at(-1); if (u?.dataset.grupo === g.dataset.grupo) { $('.tiles', u).append(...$('.tiles', g).children); g.remove(); } else if (antes) antes.before(g); else destino.append(g); }
  const sueltas = hijos(origen, '.tiles')[0]; if (sueltas) { const ul = hijos(destino, '.tiles').at(-1); if (ul) ul.append(...sueltas.children); else if (antes) antes.before(sueltas); else destino.append(sueltas); }
}
async function anade(aMano) {
  const nav = $('.pager', results), sig = nav && $('[rel="next"]', nav); if (!sig || nav.dataset.va) return; nav.dataset.va = 1; const mio = ctl; abajo.disconnect(); seguidas = aMano ? 1 : seguidas + 1;
  try {
    const t = document.createElement('template'), u = new URL(sig.href), mias = filtroMio();
    if (mias) { await queue; u.searchParams.set('p', primera + Math.floor($$('.tile', results).filter(encaja).length / nav.dataset.por)); } // las que ya no cumplen no cuentan para saber por dónde seguir
    t.innerHTML = await trae(u); if (!nav.isConnected || mio !== ctl) return;
    if (mias) { const ya = new Set($$('.tile', results).map((x) => x.dataset.card)); for (const x of $$('.tile', t.content)) if (ya.has(x.dataset.card)) x.remove(); for (const g of $$('[data-grupo]', t.content)) if (!$('.tile', g)) g.remove(); for (const e of $$('[data-edicion]', t.content)) if (!$('.tile', e)) e.remove(); }
    const nuevas = $$('.tile', t.content), n = $('.count', t.content)?.dataset.n;
    const eds = hijos(t.content, '[data-edicion]');
    if (eds.length) {
      for (const e of eds) { const u = hijos(results, '[data-edicion]').at(-1); if (u?.dataset.edicion === e.dataset.edicion) { fundeBloques(e, u); e.remove(); } else nav.before(e); }
    } else fundeBloques(t.content, results, nav);
    const otro = $('.pager', t.content); if (otro) nav.replaceWith(otro); else nav.remove(); for (const x of nuevas) paint(x); progreso(); fotos(results); if (mias && n) { $('.count', results).dataset.n = Number(n) + $$('.tile', results).filter((x) => !encaja(x)).length; ajusta(); } if (aMano) $('h3 a', nuevas[0])?.focus({ preventScroll: true }); prepaMas();
  } catch { delete nav.dataset.va; say('No se han podido cargar más cartas. Comprueba la conexión.'); }
}
const cuentaFiltros = (q) => { $('[data-limpia]').hidden = !['serie', 'set', 'rareza', 'tipo', 'atributo', 'tengo', 'precio'].some((k) => q.get(k)); };
if (filters) {
  /* con una serie elegida, Expansión solo ofrece las suyas y suelta la que ya no encaja */
  const { serie, set } = filters.elements, grupos = $$('optgroup', $('[data-todos-sets]')?.content ?? set).map((x) => x.cloneNode(true)); let deSerie = serie.value;
  const ponSets = () => { if (serie.value === deSerie) return; deSerie = serie.value; const v = set.value, nombre = serie.selectedOptions[0].text; set.replaceChildren(set.options[0], ...grupos.filter((x) => !deSerie || x.label === nombre).map((x) => x.cloneNode(true))); set.value = v; if (set.selectedIndex < 0) set.value = ''; };
  /* en el móvil los filtros se deslizan: la flecha y el borde difuminado dicen que hay más */
  const tira = $('#filtros'), mas = $('[data-mas-filtros]'), hayMas = () => { const si = tira.scrollWidth - tira.clientWidth - tira.scrollLeft > 8; mas.hidden = !si; tira.classList.toggle('hay-mas', si); };
  tira.addEventListener('scroll', hayMas, { passive: true }); new ResizeObserver(hayMas).observe(tira); filters.addEventListener('change', hayMas); hayMas();
  const go = () => { ponSets(); hayMas(); const q = new URLSearchParams([...new FormData(filters)].filter(([, v]) => v)); return load(`/cartas${q.size ? `?${q}` : ''}`, true); };
  let t; filters.addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(go, e.target.type === 'search' ? 220 : 0); });
  filters.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); go(); });
  results.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; const a = e.target.closest('.pager [rel="next"]'); if (a) { e.preventDefault(); anade(true); return; }
    const x = e.target.closest('[data-quita]'); if (x) { e.preventDefault(); filters.elements[x.dataset.quita].value = ''; go().then((si) => { if (si) $('.count, .empty h2', results)?.focus(); }); }
  });
  tramos();
  addEventListener('popstate', () => { const q = new URLSearchParams(location.search); for (const el of filters.elements) if (el.type === 'radio') el.checked = el.value === q.get('orden'); else if (el.name) { if (el === set) ponSets(); el.value = q.get(el.name) ?? ''; if (el.selectedIndex < 0) el.value = ''; } load(location.href); });
  $('[data-limpia]').addEventListener('click', (e) => { e.preventDefault(); for (const x of filters.elements) if (x.name && x.name !== 'q' && x.name !== 'orden') x.value = ''; go(); $('#f-tengo').focus(); });
  if (!user && new URLSearchParams(location.search).get('tengo')) load(location.href);
}

/* ---------- mi colección ---------- */
const box = $('[data-collection]'); let tt;
const guardado = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } }; const guarda = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin permiso */ } };
const ORDEN = 'inazumatracker:orden', VISTA = 'inazumatracker:vista';
const ver = { orden: guardado(ORDEN) === 'set' ? 'set' : 'valor', q: '', repes: '' };
/** Pide la colección o un trozo: el servidor ordena, busca y pagina, así va igual con 10 cartas que con 4.000. */
async function pide(extra = {}) {
  const o = { ...ver, ...extra }; if (user) await queue;
  const res = await (user ? fetch(`/coleccion?${new URLSearchParams({ ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')), parcial: 1 })}`) : post('/parcial/coleccion', { items: localItems(), ver: o })); if (!res.ok) throw new Error(res.status); return res.text();
}
const vigila = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { vigila.unobserve(x.target); sigueCartas(x.target); } }, { rootMargin: '900px' });
async function sigueCartas(a) {
  if (a.dataset.va) return; a.dataset.va = 1; const caja = a.closest('[data-mias]');
  try { const t = document.createElement('template'); t.innerHTML = await pide({ solo: 'cartas', desde: a.dataset.desde }); if (!a.isConnected) return; const lista = $('.mias', t.content);
    if (lista) { $('.mias', caja).append(...lista.children); lista.remove(); } a.replaceWith(t.content); listo(caja); } catch { delete a.dataset.va; }
}
function listo(raiz) { fotos(raiz); for (const a of $$('.mias-mas', raiz)) vigila.observe(a); }
/** Deja la barra y la vista como las eligió la persona. */
function ponVista() {
  const v = guardado(VISTA) === 'lista' ? 'lista' : 'grid'; const caja = $('[data-mias]', box ?? document); if (!caja) return; caja.dataset.vista = v; for (const b of $$('[data-vistas] [data-vista]')) b.setAttribute('aria-pressed', b.dataset.vista === v);
  if (box) for (const b of $$('[data-ordena]')) b.setAttribute('aria-pressed', b.dataset.ordena === ver.orden); const vistas = $('[data-vistas]'); if (vistas) vistas.hidden = !!$('[data-ordena="set"][aria-pressed="true"]'); if (box) for (const x of $$('.orden [data-con-js]', box)) x.hidden = false;
}
async function drawCollection() {
  const antes = textoCifra($('[data-cifra]', box));
  try {
    box.innerHTML = await pide(); const f = $('[data-only-repes]', box); if (f) f.checked = !!ver.repes; else if (ver.repes) { ver.repes = ''; return drawCollection(); }
    ponVista(); listo(box); graficos(box); rueda($('[data-cifra]', box), antes);
  } catch { if ($('[data-skeleton]', box)) box.innerHTML = '<div class="empty"><h2>No se ha podido cargar</h2><p>Comprueba la conexión y recarga la página. Tus cartas siguen guardadas en este navegador.</p></div>'; }
}
/** Solo la columna del valor: la lista no se vuelve a pintar y no se pierde el sitio. */
async function drawValor() {
  const col = $('[data-valor]', box); if (!col || !Object.keys(mine).length) return drawCollection(); const antes = textoCifra($('[data-cifra]', col)), abierto = $('[data-valor-abre]', col)?.getAttribute('aria-expanded');
  try { const t = await pide({ solo: 'valor', q: '', repes: '' }); col.innerHTML = t; $('[data-valor-abre]', col)?.setAttribute('aria-expanded', abierto ?? 'false'); graficos(col); rueda($('[data-cifra]', col), antes); progreso(); } catch { /* se queda el valor de antes */ }
}
async function drawCartas() { const caja = $('[data-mias]', box); if (!caja) return; try { const t = await pide({ solo: 'cartas' }); caja.innerHTML = t; ponVista(); listo(caja); } catch { say('No se han podido cargar las cartas. Comprueba la conexión.'); } }
let tf;
function refreshTotals() {
  if (filtroMio()) { clearTimeout(tf); tf = setTimeout(ajusta, 1600); } // un momento, por si se añade otra copia o se deshace
  if (box) { clearTimeout(tt); tt = setTimeout(() => queue.then(drawValor), 500); for (const li of $$('.mia[data-qty="0"]', box)) seVa(li); }
}
/** La carta que se quita sale de la lista; deshacer la devuelve porque se vuelve a pedir. */
function seVa(li) { const otra = li.nextElementSibling ?? li.previousElementSibling; const foco = li.contains(document.activeElement); const quita = () => { li.remove(); if (foco) $('h3 a', otra ?? box)?.focus({ preventScroll: true }); }; if (quieto.matches) quita(); else li.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], { duration: 180, easing: 'ease-in' }).finished.then(quita, quita); }
document.addEventListener('click', async (e) => {
  const o = e.target.closest('[data-ordena]'); if (o && !box) { location.search = `orden=${o.dataset.ordena}`; return; } if (o) { ver.orden = o.dataset.ordena; guarda(ORDEN, ver.orden); ponVista(); drawCartas(); return; }
  const v = e.target.closest('[data-vistas] [data-vista]'); if (v) { guarda(VISTA, v.dataset.vista); ponVista(); return; }
  const lu = e.target.closest('[data-mia-lupa]'); if (lu) { const si = lu.getAttribute('aria-expanded') !== 'true'; lu.setAttribute('aria-expanded', si); if (si) $('[data-mia-q]', box)?.focus(); return; }
  const m = e.target.closest('[data-valor-abre]'); if (m) { m.setAttribute('aria-expanded', m.getAttribute('aria-expanded') !== 'true'); return; }
  const mas = e.target.closest('.mias-mas'); if (mas && box) { e.preventDefault(); sigueCartas(mas); return; }
  const al = e.target.closest('[data-album]'); if (al && box) { al.disabled = true; const lista = $('.ranuras', al.closest('.pagina')); try { lista.innerHTML = await pide({ album: al.dataset.album }); fotos(lista); al.remove(); lista.querySelector('a, button')?.focus({ preventScroll: true }); } catch { al.disabled = false; say('No se ha podido abrir el álbum. Comprueba la conexión.'); } }
});
let tq; box?.addEventListener('input', (e) => { if (!e.target.matches('[data-mia-q]')) return; clearTimeout(tq); tq = setTimeout(() => { ver.q = e.target.value.trim(); drawCartas(); }, 220); });
box?.addEventListener('change', (e) => { if (e.target.matches('[data-only-repes]')) { ver.repes = e.target.checked ? '1' : ''; drawCartas(); } });

async function merge() { // al entrar, sube lo marcado como invitado sin pisar lo que ya hay en la cuenta
  const local = readLocal(); if (!Object.keys(local).length) return;
  const r = await post('/api/coleccion/fusionar', { items: localItems(local) }).catch(() => null);
  if (!r?.ok) return say('No se han podido añadir las cartas de este navegador. Recarga para reintentarlo.');
  const data = await r.json();
  if (!data.rejected) localStorage.removeItem(KEY);
  mine = Object.fromEntries(data.items.map((i) => [i.card, { q: i.qty }])); await drawCollection();
  say(data.rejected ? 'Algunas cartas no se han podido añadir; las mantenemos en este navegador.' : 'Hemos añadido lo que tenías marcado en este navegador.');
}

/* ---------- gráfico e imágenes ---------- */
function graficos(raiz) { for (const fig of $$('[data-chart]', raiz)) {
  const tip = $('.tip', fig);
  const show = (e) => { const g = e.target.closest('.pt'); if (!g) { tip.hidden = true; return; } tip.textContent = g.dataset.tip; tip.hidden = false; const a = $('.hit', g).getBoundingClientRect(), b = fig.getBoundingClientRect(); tip.style.transform = `translate(${Math.max(0, Math.min(b.width - tip.offsetWidth, a.x - b.x + a.width / 2 - tip.offsetWidth / 2))}px, ${Math.max(0, a.y - b.y - tip.offsetHeight - 4)}px)`; };
const cerca = (e) => { let g, d = 1e9; for (const p of $$('.pt', fig)) { const r = $('.hit', p).getBoundingClientRect(); const x = Math.hypot(r.x + r.width / 2 - e.clientX, (r.y + r.height / 2 - e.clientY) / 3); if (x < d) { d = x; g = p; } } show({ target: g }); };
  const plano = $('.chart-p', fig); plano.addEventListener('pointermove', cerca); plano.addEventListener('pointerdown', cerca); plano.addEventListener('pointerleave', () => { tip.hidden = true; }); fig.addEventListener('focusin', show); fig.addEventListener('focusout', () => { tip.hidden = true; });
} }
graficos(document);
if (user && box) { if (ver.orden === 'set') drawCartas(); ponVista(); listo(box); rueda($('[data-cifra]', box)); } else if (!box) { ponVista(); rueda($('.valor [data-cifra]')); }

/* ---------- el panel de los precios ---------- */
const panel = $('[data-panel]');
document.addEventListener('click', (e) => { if (e.target.closest('[data-precios]') && panel?.showModal && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); panel.showModal(); } else if (e.target.closest('[data-cierra]') || e.target === panel) panel.close(); });

/* ---------- tiras que se arrastran con el ratón, con inercia. Con el dedo ya lo hace el navegador ---------- */
for (const t of $$('[data-arrastra]')) {
  let id = null, x0, s0, lx, lt, v = 0, movida = false, raf; const mide = () => { for (const m of $$(`[aria-controls="${t.id}"]`)) m.parentElement.hidden = t.scrollWidth <= t.clientWidth + 4 || !matchMedia('(hover: hover)').matches; }; mide(); addEventListener('resize', mide);
  t.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button) return; cancelAnimationFrame(raf); id = e.pointerId; x0 = lx = e.clientX; s0 = t.scrollLeft; lt = e.timeStamp; v = 0; movida = false; });
  t.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const dx = e.clientX - x0; if (!movida) { if (Math.abs(dx) < 6) return; movida = true; t.setPointerCapture(id); t.classList.add('is-cogida'); } v = v * 0.7 + ((lx - e.clientX) / Math.max(1, e.timeStamp - lt)) * 0.3; lx = e.clientX; lt = e.timeStamp; t.scrollLeft = s0 - dx; });
  const suelta = (e) => { if (e.pointerId !== id) return; id = null; t.classList.remove('is-cogida'); if (!movida || quieto.matches || e.timeStamp - lt > 90) return; let antes = performance.now(), pos = t.scrollLeft; const anda = (n) => { const dt = Math.min(40, n - antes); antes = n; pos += v * dt; v *= 0.996 ** dt; t.scrollLeft = pos; if (Math.abs(v) > 0.02 && pos > 0 && pos < t.scrollWidth - t.clientWidth) raf = requestAnimationFrame(anda); }; raf = requestAnimationFrame(anda); };
  t.addEventListener('pointerup', suelta); t.addEventListener('pointercancel', suelta); t.addEventListener('dragstart', (e) => e.preventDefault()); t.addEventListener('click', (e) => { if (movida) { e.preventDefault(); e.stopPropagation(); movida = false; } }, true);
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-corre]'); if (!b) return; const t = document.getElementById(b.getAttribute('aria-controls')); t.scrollBy({ left: Number(b.dataset.corre) * t.clientWidth * 0.7, behavior: quieto.matches ? 'auto' : 'smooth' }); });

/* ---------- las cartas asoman al llegar a ellas. Solo las que aún no se ven, y una vez ---------- */
const asoma = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { asoma.unobserve(x.target); x.target.classList.remove('is-baja'); } }, { threshold: 0.05 });
function prepara(raiz) { if (quieto.matches) return; for (const e of $$('.exp .escena', raiz)) if (e.getBoundingClientRect().top > innerHeight * 0.9) { e.classList.add('is-baja'); asoma.observe(e); } }
prepara(document);

/* ---------- expansiones: todas las series seguidas, con salto rápido y buscador ---------- */
const exps = $('[data-expansiones]');
if (exps) {
  const busca = $('[data-exp-busca]', exps), q = $('input', busca), nada = $('[data-exp-nada]', exps), emp = $('[data-empezadas]', exps), fam = $$('[data-fam]', exps); let solo = false, actual = fam[0]?.id ?? 'eu';
  const pliega = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase(); const empezada = (li) => Number($('[data-have]', li).textContent) > 0;
  const marcaFam = (id) => { actual = id; const filtra = !!q.value.trim() || solo; for (const a of $$('[data-familia]', exps)) a.setAttribute('aria-current', !filtra && a.dataset.familia === id); };
  const pinta = () => {
    const w = pliega(q.value).split(/\s+/).filter(Boolean); const filtra = w.length > 0 || solo; let hay = 0;
    for (const f of fam) { let n = 0; for (const li of $$('.exp', f)) { const si = w.every((x) => li.dataset.busca.includes(x)) && (!solo || empezada(li)); li.hidden = !si; if (si) n++; } for (const u of $$('.exps', f)) u.hidden = ![...u.children].some((x) => !x.hidden); const t = $('.familia-t', f); if (t) t.hidden = filtra || t.nextElementSibling.hidden; f.hidden = !n; hay += n; }
    nada.hidden = hay > 0; marcaFam(actual); emp.setAttribute('aria-pressed', solo);
  };
  exps.repinta = () => { const n = $$('.exp', exps).filter(empezada).length; emp.hidden = !n; $('span', emp).textContent = n; if (!n) solo = false; pinta(); };
  exps.addEventListener('click', (e) => {
    const a = e.target.closest('[data-familia]');
    if (a) { e.preventDefault(); const id = a.dataset.familia; if (q.value || solo) { q.value = ''; solo = false; pinta(); } marcaFam(id); history.replaceState(null, '', `#${id}`); document.getElementById(id)?.scrollIntoView({ behavior: quieto.matches ? 'auto' : 'smooth', block: 'start' }); return; }
    if (e.target.closest('[data-empezadas]')) { solo = !solo; pinta(); }
  });
  let rafEsp; const sigue = () => { rafEsp = 0; if (q.value.trim() || solo) return; const v = fam.filter((f) => !f.hidden); const en = v.findLast((f) => f.getBoundingClientRect().top <= 120) ?? v[0]; if (en && en.id !== actual) marcaFam(en.id); };
  addEventListener('scroll', () => { if (!rafEsp) rafEsp = requestAnimationFrame(sigue); }, { passive: true });
  q.addEventListener('input', pinta); busca.addEventListener('submit', (e) => e.preventDefault()); exps.repinta(); if (location.hash && fam.some((x) => `#${x.id}` === location.hash)) marcaFam(location.hash.slice(1)); prepara(exps);
}
/* Las imágenes aparecen al llegar, sin saltos. Las que asoman detrás o están más abajo esperan su turno: primero lo que se ve, y seis a la vez como mucho */
const TOPE = 6, cola = []; let bajando = 0;
const lista = (i) => i.classList.add('is-lista');
document.addEventListener('load', (e) => { if (e.target instanceof HTMLImageElement) lista(e.target); }, true);
for (const i of $$('.scan img')) if (i.complete && i.naturalWidth) lista(i);
function tira() {
  while (bajando < TOPE && cola.length) {
    const medio = innerHeight / 2, lejos = (i) => { const r = i.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - medio) + (i.closest('.escena') && i.parentElement !== i.closest('.escena').firstElementChild ? innerHeight * 0.6 : 0); };
    cola.sort((a, b) => lejos(a) - lejos(b)); const i = cola.shift(); if (!i.isConnected || !i.dataset.src) continue;
    bajando++; let ya = false; const fin = () => { if (!ya) { ya = true; bajando--; tira(); } }; setTimeout(fin, 4000); // una atascada no frena a las demás
    i.addEventListener('load', fin, { once: true }); i.addEventListener('error', fin, { once: true }); const { src, srcset } = i.dataset; delete i.dataset.src; delete i.dataset.srcset; if (srcset) i.srcset = srcset; i.src = src; atasco(i);
  }
}
let aviso; const pideYa = (l) => { for (const i of l) if (i.dataset.src && !cola.includes(i)) cola.push(i); clearTimeout(aviso); aviso = setTimeout(tira, 0); };
const cercaImg = new IntersectionObserver((l) => { const v = l.filter((x) => x.isIntersecting).map((x) => { cercaImg.unobserve(x.target); return x.target; }); if (v.length) pideYa(v); }, { rootMargin: '350px 150px' });
/* La wiki rechaza o deja colgada alguna imagen. Se vuelve a pedir dos veces, la primera sin referer y la segunda en su tamaño original, antes de darla por perdida.
   Si se queda colgada, el hueco ya enseña qué carta es mientras se insiste. Cada imagen tiene un solo reloj: o se vigila la petición en marcha o se espera para la siguiente */
const reloj = new WeakMap(), enEspera = new WeakSet();
const cuenta = (i, f, ms) => { clearTimeout(reloj.get(i)); reloj.set(i, setTimeout(f, ms)); };
const atasco = (i) => { if (deWiki(i.src)) cuenta(i, () => { if (i.isConnected && !i.complete) { roto(i); broken(i); } }, 5000); };
function otraVez(i) {
  if (enEspera.has(i)) return true; const n = Number(i.dataset.intento ?? 0); if (n > 1 || !deWiki(i.src)) return false; i.dataset.intento = n + 1; enEspera.add(i);
  cuenta(i, () => {
    enEspera.delete(i); if (!i.isConnected || (i.complete && i.naturalWidth)) return; const src = i.currentSrc || i.src; i.loading = 'eager'; i.removeAttribute('srcset');
    i.referrerPolicy = politica(n + 1); i.src = deNuevo(src, n); atasco(i);
  }, 400 + n * 1600);
  return true;
}
document.addEventListener('load', (e) => { const i = e.target; if (!(i instanceof HTMLImageElement) || !i.dataset.intento) return; clearTimeout(reloj.get(i)); enEspera.delete(i); i.hidden = false; i.closest('.scan, .c3d')?.classList.remove('is-broken'); }, true);
const aLaVista = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { aLaVista.unobserve(x.target); if (!x.target.complete && !x.target.dataset.src) atasco(x.target); } });
/* Vale para lo que ya está y para lo que se añada después: más cartas, el álbum, la colección o la vitrina */
const encola = (raiz) => { for (const i of raiz.matches?.('img') ? [raiz] : $$('img', raiz)) { if (i.dataset.src) cercaImg.observe(i); else if (i.closest('.scan, .c3d-frente') && !i.complete) aLaVista.observe(i); } };
encola(document); new MutationObserver((l) => { for (const x of l) for (const n of x.addedNodes) if (n.nodeType === 1) encola(n); }).observe(document.body, { childList: true, subtree: true });
/* Al señalar una expansión se adelantan sus cartas, las de la siguiente y su página */
const adelantadas = new Set();
document.addEventListener('pointerover', (e) => { const li = e.target.closest?.('.exp'); if (!li || adelantadas.has(li)) return; adelantadas.add(li); pideYa($$('img[data-src]', li)); if (li.nextElementSibling) pideYa($$('img[data-src]', li.nextElementSibling)); if (navigator.connection?.saveData) return; const p = document.createElement('link'); p.rel = 'prefetch'; p.href = $('a', li).href; document.head.append(p); });
const roto = (img) => img.closest('.scan, .c3d-frente')?.closest('.scan, .c3d').classList.add('is-broken');
const broken = (img) => { if ('estadio' in img.dataset || otraVez(img)) return; // los estadios ponen su propia copia (estadio.js)
  const { respaldo } = img.dataset; if (respaldo) { if (!img.src.endsWith(respaldo)) { img.src = respaldo; } return; } roto(img); img.hidden = true; };
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement) broken(e.target); }, true);
for (const i of $$('.scan img, .c3d-frente img')) if (i.complete && i.src && !i.naturalWidth) broken(i);

/* En el móvil los enlaces de fuera se abren en la misma pestaña: dentro de otra app (y con la nuestra instalada) una pestaña nueva a veces no se abre */
if (matchMedia('(pointer: coarse)').matches) document.addEventListener('click', (e) => { const a = e.target.closest?.('a[target="_blank"]'); if (a && a.origin !== location.origin) a.removeAttribute('target'); }, true);

/* ---------- buscador del móvil ---------- */
const lupa = $('[data-lupa]');
lupa?.addEventListener('click', () => { const si = lupa.getAttribute('aria-expanded') !== 'true'; lupa.setAttribute('aria-expanded', si); $('.top').classList.toggle('is-buscando', si); if (si) $('#top-q').focus(); });
$('#top-find')?.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lupa.getAttribute('aria-expanded') === 'true') { lupa.click(); lupa.focus(); } });

/* ---------- vitrina de la portada ---------- */
const vit = $('[data-vitrina]'); const c3d = $('.c3d') ? import('./carta3d.js') : null;
/** Baja y descodifica la imagen de una carta sin enseñarla. Se guarda, para que la siguiente esté lista antes de que haga falta. */
const traidas = new Map();
function traeCarta(d) {
  if (!traidas.has(d.id)) traidas.set(d.id, prueba(d).then((i) => { if (!i) traidas.delete(d.id); return i; }));
  return traidas.get(d.id);
}
/** Con los mismos reintentos que las demás. Null si no hay manera. */
async function prueba(d, n = 0) {
  const i = new Image(); i.referrerPolicy = politica(n); i.draggable = false; if (n) i.src = deNuevo(d.s, n - 1); else { i.sizes = d.z; if (d.ss) i.srcset = d.ss; i.src = d.s; }
  const bien = await Promise.race([i.decode().then(() => true, () => false), new Promise((ok) => { setTimeout(ok, 5000, false); })]); return bien ? i : n < 2 && deWiki(d.s) ? prueba(d, n + 1) : null;
}
const marcaVit = (b) => { for (const x of $$('[data-vit]', vit)) x.setAttribute('aria-pressed', x === b); };
/** Pone otra carta. La que hay no se va hasta que la nueva está cargada y descodificada. `sola`: es la vuelta automática. */
let pedida = 0;
async function ponVitrina(b, { seco = false, sola = false } = {}) {
  const yo = ++pedida; const { activa } = await c3d; const d = JSON.parse(b.dataset.vit); const caja = $('.c3d', vit); const carta = activa(caja); if (!sola) marcaVit(b);
  const lista = await traeCarta(d); if (yo !== pedida || (sola && (tocada || !lista))) return; // ya se ha elegido otra, o alguien ha tocado mientras llegaba
  marcaVit(b);
  const pinta = () => {
    $('.c3d-talla', caja).setAttribute('viewBox', d.w > d.h ? (d.e === 'el' ? '0 0 860 540' : '0 0 880 630') : '0 0 630 880'); caja.classList.toggle('is-wide', d.w > d.h); $('.c3d-sin b', caja).textContent = d.n; $('.c3d-sin span', caja).textContent = d.c; caja.classList.toggle('is-broken', !lista);
    const vieja = $('.c3d-frente img:not(.previa)', caja); (lista ?? vieja).alt = `Carta ${d.n}, ${d.c}`; if (lista) { vieja.replaceWith(lista); lista.hidden = false; traidas.set(d.id, Promise.resolve(lista)); } else vieja.hidden = true;
    caja.dataset.foto = d.id; delete caja.dataset.mia; caja.dataset.talla = d.t; caja.dataset.px = Math.min(d.w, d.h); caja.dataset.serie = d.e; if (d.d) caja.dataset.dorso = d.d; else delete caja.dataset.dorso; if (d.dg) caja.dataset.gira = ''; else delete caja.dataset.gira; carta.dorso(); fotos(vit);
    caja.dataset.brillo = d.b; caja.setAttribute('aria-label', `Carta ${d.n}, ${d.c}. Flechas izquierda y derecha para girarla, Intro para ampliarla.`);
    const pie = $('[data-vit-pie]', vit); const a = $('a', pie); a.href = `/carta/${d.id}`; a.textContent = d.n; $('.vit-nom span', pie).textContent = [d.c, d.r].filter(Boolean).join(', ');
    const p = $('.price', pie); p.className = `price price-${d.k}`; const n = document.createElement('b'), t = document.createElement('span'); n.textContent = (d.k === 'l' || d.k === 'r' ? '~' : '') + d.p; t.className = `pk pk-${d.k}`; t.textContent = d.kt; p.replaceChildren(n, ' ', t);
  };
  if (seco) pinta(); else carta.cambia(pinta);
}
/* La carta grande cambia sola cada pocos segundos. En cuanto alguien toca la carta, la tira o un mando se para, y no vuelve hasta que se sale de la página */
let turno, vitVista = true, tocada = false; const sigueVit = () => { const l = $$('[data-vit]', vit); return l[(l.findIndex((x) => x.getAttribute('aria-pressed') === 'true') + 1) % l.length]; };
function espera(ms = 5200) {
  clearTimeout(turno); if (!vit || quieto.matches || tocada) return;
  if (!navigator.connection?.saveData) setTimeout(() => { if (!tocada) c3d.then(() => traeCarta(JSON.parse(sigueVit().dataset.vit))); }, ms / 2);
  turno = setTimeout(async () => {
    const zona = [$('.vit-escena', vit), $('.vit-tira', vit)];
    if (!document.hidden && vitVista && !document.querySelector('dialog[open]') && !zona.some((z) => z.matches(':hover') || $(':focus-visible', z))) { $('[data-vit-pie]', vit).setAttribute('aria-live', 'off'); await ponVitrina(sigueVit(), { sola: true }); }
    espera();
  }, ms);
}
if (vit) {
  new IntersectionObserver((l) => { vitVista = l[0].isIntersecting; }, { threshold: 0.3 }).observe($('.vit-escena', vit)); espera();
  const para = () => { tocada = true; clearTimeout(turno); $('[data-vit-pie]', vit).setAttribute('aria-live', 'polite'); };
  for (const z of [$('.vit-escena', vit), $('.vit-tira', vit)]) { z.addEventListener('pointerdown', para, true); z.addEventListener('keydown', (e) => { if (e.key !== 'Tab') para(); }, true); z.addEventListener('click', para, true); }
  addEventListener('pageshow', (e) => { if (e.persisted) { tocada = false; espera(); } });
}
vit?.addEventListener('click', (e) => { const b = e.target.closest('[data-vit]'); if (b && b.getAttribute('aria-pressed') !== 'true') ponVitrina(b); });
/** Quien ya tiene cartas ve las expansiones que tiene más cerca de completar. */
function cercanas() { const t = $('[data-cerca]', vit); const casa = $('[data-casa]'); if (!t || !casa) return; casa.replaceChildren(...t.content.children); t.remove(); tonos(casa); $('[data-casa-t]').textContent = 'Las que tienes más cerca'; prepara(casa); }
/** La vitrina de quien ya tiene colección: sus mejores cartas. Si aún son menos de seis, detrás siguen las de la portada. */
function mejor() {
  const t = $('[data-mejor]', vit); if (!t) return; const suyas = [...t.content.children], tira = $('.vit-tira', vit), id = (b) => JSON.parse(b.dataset.vit).id, son = new Set(suyas.map(id)); t.remove();
  const resto = [...tira.children].filter((b) => !son.has(id(b)) && !('mia' in b.dataset)), igual = id(tira.firstElementChild) === id(suyas[0]);
  for (const b of suyas) b.dataset.mia = ''; if (igual) suyas[0].setAttribute('aria-pressed', 'true');
  tira.replaceChildren(...[...suyas, ...resto].slice(0, 6)); if (!igual) ponVitrina(suyas[0], { seco: true });
}
const small = $('[data-mini]'); const inicial = small?.innerHTML;
const RETO_KEY = 'inazumatracker:reto';
/** Sin cuenta, el botón de la portada dice si ya se ha hecho la carta de hoy y la racha actual. */
function pintaRetoMenu() {
  if (user) return;
  const el = $('[data-reto-estado]'); if (!el) return;
  const hoy = el.dataset.retoDia; if (!hoy) return;
  try {
    const raw = JSON.parse(localStorage.getItem(RETO_KEY));
    const partidas = raw?.partidas && typeof raw.partidas === 'object' ? raw.partidas : null;
    if (!partidas) return;
    const deHoy = partidas[hoy];
    const acabado = Boolean(deHoy && (deHoy.acierto || (deHoy.dichos?.length ?? 0) >= 6));
    const ganados = new Set(Object.entries(partidas).filter(([, p]) => p?.acierto).map(([d]) => d));
    const perdidoHoy = Boolean(deHoy && !deHoy.acierto && (deHoy.dichos?.length ?? 0) >= 6);
    const ayer = (d) => { const [a, m, x] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, x - 1)).toISOString().slice(0, 10); };
    let racha = 0;
    if (!perdidoHoy) { let c = ganados.has(hoy) ? hoy : ayer(hoy); while (ganados.has(c)) { racha++; c = ayer(c); } }
    if (acabado) el.textContent = racha > 0 ? `Hecha hoy, racha de ${racha}` : 'Hecha hoy';
    else if (racha > 0) el.textContent = `Adivina el jugador, racha de ${racha}`;
  } catch { /* sin permiso para leer */ }
}
async function drawHome() {
  const t = Object.keys(mine).length ? await post('/parcial/resumen', { items: soloCopias() }).then((r) => (r.ok ? r.text() : '')).catch(() => '') : '';
  small.innerHTML = t || inicial; small.classList.remove('is-cargando'); pintaRetoMenu(); mejor(); cercanas(); rueda($('[data-cifra]', small));
}
/** Lo que hay en eBay de esta carta: se pide al llegar a los precios, y si no hay nada no se enseña el apartado. */
const enEbay = $('[data-ebay]');
if (enEbay) new IntersectionObserver((l, o) => {
  if (!l.some((x) => x.isIntersecting)) return; o.disconnect();
  fetch(`/parcial/ebay?carta=${encodeURIComponent(enEbay.dataset.ebay)}`).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) { enEbay.innerHTML = t; enEbay.hidden = false; } }).catch(() => {});
}, { rootMargin: '600px' }).observe($('#precios'));
/** Cuántas se tienen de cada expansión, sin variantes, en todas las barras de la página. */
/** Con cuenta, solo las páginas que traen la colección saben cuántas cartas hay. */
const sabe = !user || 'mine' in document.body.dataset; const expansiones = JSON.parse(document.body.dataset.exp || '{}');
function progreso() {
  if (sabe) estadio(Object.keys(mine).filter((id) => qty(id)), expansiones);
  const filas = $$('[data-set]').filter((x) => !x.closest('[data-ajena]')); if (!filas.length) return; const n = new Map(); for (const id of Object.keys(mine)) { const m = /^(.+)-\d+$/.exec(id); if (m) n.set(m[1], (n.get(m[1]) ?? 0) + 1); }
  for (const f of filas) { const k = n.get(f.dataset.set) ?? 0, p = $('progress', f), al = $('[data-album]', f); $('[data-have]', f).textContent = k; p.value = k; f.classList.toggle('is-full', k >= p.max); const td = $('[data-todas]', f); if (td) td.hidden = k >= p.max; if (al) al.textContent = k < p.max ? `Abrir el álbum, faltan ${p.max - k}` : 'Abrir el álbum entero'; }
  exps?.repinta();
}
if (!sabe) deAntes();

if (!user) {
  const dibuja = () => { paint(); progreso(); if (small) drawHome(); else pintaRetoMenu(); if (box) drawCollection(); };
  if (small && Object.keys(mine).length) small.classList.add('is-cargando');
  dibuja(); const relee = () => { mine = readLocal(); dibuja(); };
  addEventListener('storage', (e) => { if (e.key === KEY) relee(); else if (e.key === RETO_KEY) pintaRetoMenu(); }); addEventListener('pageshow', (e) => { if (e.persisted) relee(); });
} else {
  if (sabe) progreso();
  if (small) { mejor(); cercanas(); rueda($('[data-cifra]', small)); } else if ($('[data-merge]')) { history.replaceState(null, '', '/coleccion'); merge(); }
}
