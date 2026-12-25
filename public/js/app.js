// Estado de la colección: en la cuenta si hay sesión, en localStorage si no.
const KEY = 'inazumatracker:v1';
try { const old = localStorage.getItem('silenole:v1'); if (old) { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, old); localStorage.removeItem('silenole:v1'); } } catch { /* sin permiso para guardar */ }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const user = document.body.dataset.user;
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

const readLocal = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
let mine = user ? Object.fromEntries(Object.entries(JSON.parse(document.body.dataset.mine || '{}')).map(([k, q]) => [k, { q }])) : readLocal();
export const qty = (id) => mine[id]?.q ?? 0;
const localItems = (o = mine) => Object.entries(o).map(([card, i]) => ({ card, qty: i.q, cond: i.c ?? '', paid: i.p ?? null, note: i.n ?? '' }));
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

/* ---------- pintar ---------- */
const word = (n) => { const s = document.createElement('span'); s.textContent = n ? 'Tienes ' : 'Te falta'; return n ? [s, String(n)] : [s]; };
function paint(root = document) {
  for (const el of root.matches?.('[data-card]') ? [root] : $$('[data-card]', root)) {
    const n = qty(el.dataset.card);
    if (el.dataset.qty === String(n)) continue;
    el.dataset.qty = n;
    if ('toggle' in el.dataset) { el.setAttribute('aria-pressed', n > 0); continue; }
    for (const s of $$('.step', el)) { const menos = $('[data-step="-1"]', s); if (!n && document.activeElement === menos) $('[data-step="1"]', s).focus(); s.dataset.qty = n; $('output', s).replaceChildren(...word(n)); menos.disabled = !n; }
    const f = $('[data-item]', el); if (f) { f.hidden = !n; if (!n) for (const x of f.elements) if (x.name) x.value = ''; }
  }
  $$('[data-board]', root).forEach(paintBoard);
}
function paintBoard(b) {
  const cells = $$('.cell', b); const miss = cells.filter((c) => c.dataset.qty === '0');
  $('[data-have]', b).textContent = cells.length - miss.length;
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
  paint();
  if (!user) {
    try { const all = readLocal(); if (next.q > 0) all[id] = next; else delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); mine = all; } catch { say('Este navegador no deja guardar datos. Crea una cuenta para no perderlos.'); }
    return;
  }
  const data = { card: id, qty: next.q }; if ('c' in next) data.cond = next.c; if ('p' in next) data.paid = next.p; if ('n' in next) data.note = next.n;
  queue = queue.then(async () => {
    const r = await post('/api/coleccion', data).catch(() => null);
    if (r?.ok) return;
    if (prev) mine[id] = prev; else delete mine[id];
    paint(); say(r?.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se ha podido guardar. Vuelve a intentarlo.');
  });
}
export const setQty = (id, n) => save(id, { ...mine[id], q: Math.max(0, Math.min(999, n)) });
/** Cuando termine lo que se esté guardando en la cuenta. */
export const whenSaved = () => queue;
/** Quita la última copia. Deshacer devuelve también el estado, lo pagado y la nota. */
async function quita(id, nombre) {
  let old = mine[id]; let f = $('[data-item]'); if (f?.closest('[data-card]').dataset.card !== id) f = null;
  if (user && f) { const { cond, paid, note } = f.elements; old = { ...old, c: cond.value, p: cents(paid.value), n: note.value }; }
  else if (user && !('c' in old)) old = await whenSaved().then(() => fetch('/api/coleccion')).then((r) => r.json()).then((d) => { const i = d.items.find((x) => x.card === id); return i ? { q: i.qty, c: i.cond, p: i.paid, n: i.note } : old; }).catch(() => old);
  setQty(id, 0); refreshTotals();
  say(old.q > 1 ? `${nombre}: quitadas las ${old.q}.` : `${nombre}: quitada.`, () => { save(id, old); refreshTotals(); if (f) rellena(f.elements, old); });
}

/* ---------- clics ---------- */
document.addEventListener('click', (e) => {
  const step = e.target.closest('[data-step]');
  if (step) { const id = step.closest('[data-card]').dataset.card; const n = qty(id) + Number(step.dataset.step);
    if (n < 1) quita(id, step.getAttribute('aria-label').replace(/^[^:]*: /, '')); else { setQty(id, n); refreshTotals(); }
    return; }
  const cell = e.target.closest('[data-toggle]');
  if (cell) {
    const id = cell.dataset.card; peek(cell);
    if (mine[id]) quita(id, cell.dataset.name); else { setQty(id, 1); cell.classList.add('is-new'); }
    return;
  }
  const copy = e.target.closest('[data-copy]'); if (copy) copyList();
});

/* ---------- vista previa del cartón ---------- */
const IMG = 'https://static.wikia.nocookie.net/inazuma-eleven/images';
function peek(cell) {
  const p = $('[data-peek]', cell.closest('[data-board]')); const d = cell.dataset; if (p.dataset.now === d.card) return;
  p.dataset.now = d.card; const [path, cb] = d.img.split('?'); const href = `/carta/${d.card}`;
  const img = new Image(); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = `${IMG}/${path}/revision/latest/scale-to-width-down/300?${cb}`;
  const s = $('.scan', p); s.classList.remove('is-broken'); s.href = href; s.dataset.cod = d.card; s.replaceChildren(img);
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
const fotos = (raiz) => modFotos.then((m) => m.pintaFotos(raiz)).catch(() => {});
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
async function load(url, push) {
  ctl?.abort(); ctl = new AbortController(); results.setAttribute('aria-busy', 'true');
  const u = new URL(url, location.href); if (push) history.pushState(null, '', u);
  try {
    let r;
    if (!user && u.searchParams.get('tengo')) r = await fetch(`/parcial/cartas${u.search}`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: localItems() }) });
    else { const p = new URL(u); p.searchParams.set('parcial', '1'); r = await fetch(p, { signal: ctl.signal }); }
    if (!r.ok) throw new Error(r.status);
    results.innerHTML = await r.text(); paint(results); fotos(results); results.setAttribute('aria-busy', 'false');
    cuentaFiltros(u.searchParams); if (toast.hidden) { $('.live').textContent = $('.count', results)?.textContent ?? 'Ninguna carta coincide'; }
  } catch (e) {
    if (e.name === 'AbortError') return;
    results.setAttribute('aria-busy', 'false'); say('No se han podido cargar las cartas. Comprueba la conexión.');
  }
}
const cuentaFiltros = (q) => { const n = ['serie', 'set', 'rareza', 'tipo', 'atributo', 'tengo', 'precio'].filter((k) => q.get(k)).length; $('[data-n-filtros]').textContent = n ? `Filtros (${n})` : 'Filtros'; $('[data-limpia]').hidden = !n; };
if (filters) {
  const go = () => { const q = new URLSearchParams([...new FormData(filters)].filter(([, v]) => v)); load(`/cartas${q.size ? `?${q}` : ''}`, true); };
  let t; filters.addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(go, e.target.type === 'search' ? 220 : 0); });
  filters.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); go(); });
  results.addEventListener('click', (e) => { const a = e.target.closest('.pager a'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); load(a.href, true).then(() => { scrollTo(0, 0); $('.count')?.focus(); }); } });
  addEventListener('popstate', () => { const q = new URLSearchParams(location.search); for (const el of filters.elements) if (el.name) el.value = q.get(el.name) ?? ''; load(location.href); });
  $('[data-limpia]').addEventListener('click', (e) => { e.preventDefault(); for (const x of filters.elements) if (x.name && x.name !== 'q' && x.name !== 'orden') x.value = ''; go(); $('[data-n-filtros]').focus(); });
  if (!user && new URLSearchParams(location.search).get('tengo')) load(location.href);
}

/* ---------- mi colección ---------- */
const box = $('[data-collection]'); let tt;
async function drawCollection() {
  try {
    const a = document.activeElement; const foco = box.contains(a) && a.dataset.step ? [a.closest('[data-card]').dataset.card, a.dataset.step] : null;
    const r = await (user ? fetch('/coleccion') : post('/parcial/coleccion', { items: localItems() }));
    if (!r.ok) throw new Error(r.status);
    const html = await r.text(); const only = $('[data-only-repes]', box)?.checked;
    if (user) box.innerHTML = $('[data-collection]', new DOMParser().parseFromString(html, 'text/html')).innerHTML; else box.innerHTML = html;
    ordena(orden); fotos(box); graficos(box);
    if (only && $('[data-only-repes]', box)) { $('[data-only-repes]', box).checked = true; onlyRepes(); }
    if (foco) { const fila = $(`[data-card="${CSS.escape(foco[0])}"]`, box); (fila ? $(`[data-step="${foco[1]}"]`, fila) : $('.mine [data-step="1"]', box))?.focus({ preventScroll: true }); }
  } catch { if ($('[data-skeleton]', box)) box.innerHTML = '<div class="empty"><h2>No se ha podido cargar</h2><p>Comprueba la conexión y recarga la página. Tus cartas siguen guardadas en este navegador.</p></div>'; }
}
let tf;
function refreshTotals() {
  if (filters && new URLSearchParams(location.search).get('tengo')) { clearTimeout(tf); tf = setTimeout(() => queue.then(() => load(location.href)), 1600); }
  if (box) { clearTimeout(tt); tt = setTimeout(() => queue.then(drawCollection), 700); }
}
/* Orden de la lista: por valor, como llega, o por expansión con una cabecera en cada una */
const ORDEN = 'inazumatracker:orden'; let orden = 'valor'; try { orden = localStorage.getItem(ORDEN) === 'set' ? 'set' : 'valor'; } catch { /* sin permiso */ }
function ordena(modo) {
  const cuerpo = $('.mine tbody', box ?? document); if (!cuerpo) return; for (const x of $$('.corte', cuerpo)) x.remove(); const filas = $$('tr', cuerpo); filas.forEach((f, i) => { f.dataset.puesto ??= i; });
  filas.sort((a, b) => (modo === 'set' ? a.dataset.rank - b.dataset.rank : a.dataset.puesto - b.dataset.puesto)); let ultima = '';
  for (const f of filas) { if (modo === 'set' && f.dataset.code !== ultima) { ultima = f.dataset.code; const c = document.createElement('tr'), t = document.createElement('th'), n = filas.filter((x) => x.dataset.code === ultima).length; c.className = 'corte'; t.scope = 'colgroup'; t.colSpan = 5; t.textContent = f.dataset.nom; const s = document.createElement('span'); s.textContent = n === 1 ? '1 carta' : `${n} cartas`; t.append(s); c.append(t); cuerpo.append(c); } cuerpo.append(f); }
  for (const b of $$('[data-ordena]')) b.setAttribute('aria-pressed', b.dataset.ordena === modo); onlyRepes();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ordena]'); if (!b) return; orden = b.dataset.ordena; try { localStorage.setItem(ORDEN, orden); } catch { /* sin permiso */ } ordena(orden); });
function onlyRepes() { const on = $('[data-only-repes]', box ?? document)?.checked; for (const tr of $$('.mine tbody tr:not(.corte)', box ?? document)) tr.hidden = !!on && Number(tr.dataset.qty) < 2; for (const c of $$('.mine .corte', box ?? document)) { let f = c.nextElementSibling, ve = false; while (f && !f.classList.contains('corte')) { ve ||= !f.hidden; f = f.nextElementSibling; } c.hidden = !ve; } }
box?.addEventListener('change', (e) => { if (e.target.matches('[data-only-repes]')) onlyRepes(); });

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
graficos(document); if (!box || user) ordena(orden);
const broken = (img) => { img.closest('.scan, .c3d')?.classList.add('is-broken'); img.hidden = true; };
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement) broken(e.target); }, true);
for (const i of $$('.scan img, .c3d-frente img')) if (i.complete && i.src && !i.naturalWidth) broken(i);

/* ---------- buscador del móvil ---------- */
const lupa = $('[data-lupa]');
lupa?.addEventListener('click', () => { const si = lupa.getAttribute('aria-expanded') !== 'true'; lupa.setAttribute('aria-expanded', si); $('.top').classList.toggle('is-buscando', si); if (si) $('#top-q').focus(); });
$('#top-find')?.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lupa.getAttribute('aria-expanded') === 'true') { lupa.click(); lupa.focus(); } });

/* ---------- vitrina de la portada ---------- */
const vit = $('[data-vitrina]'); const c3d = $('.c3d') ? import('./carta3d.js') : null;
async function ponVitrina(b, seco) {
  const { activa } = await c3d; const d = JSON.parse(b.dataset.vit); const caja = $('.c3d', vit); const carta = activa(caja);
  for (const x of $$('[data-vit]', vit)) x.setAttribute('aria-pressed', x === b);
  const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.sizes = '380px'; if (d.ss) pre.srcset = d.ss; pre.src = d.s;
  await Promise.race([pre.decode().catch(() => {}), new Promise((r) => setTimeout(r, 700))]);
  if (b.getAttribute('aria-pressed') !== 'true') return; // ya se ha elegido otra
  const pinta = () => {
    $('.c3d-talla', caja).setAttribute('viewBox', `0 0 ${d.w} ${d.h}`); $('.c3d-sin b', caja).textContent = d.n; $('.c3d-sin span', caja).textContent = d.c; caja.classList.remove('is-broken');
    const img = $('.c3d-frente img', caja); img.hidden = false; img.alt = `Carta ${d.n}, ${d.c}`; if (d.ss) img.srcset = d.ss; else img.removeAttribute('srcset'); img.src = d.s; caja.dataset.foto = d.id; delete caja.dataset.mia; caja.dataset.talla = 'g'; fotos(vit);
    caja.dataset.brillo = d.b; caja.setAttribute('aria-label', `Carta ${d.n}, ${d.c}. Flechas izquierda y derecha para girarla, Intro para ampliarla.`);
    const pie = $('[data-vit-pie]', vit); const a = $('a', pie); a.href = `/carta/${d.id}`; a.textContent = d.n; $('.vit-nom span', pie).textContent = [d.c, d.r].filter(Boolean).join(', ');
    const p = $('.price', pie); p.className = `price price-${d.k}`; const n = document.createElement('b'), t = document.createElement('span'); n.textContent = (d.k === 'l' || d.k === 'r' ? '~' : '') + d.p; t.className = `pk pk-${d.k}`; t.textContent = d.kt; p.replaceChildren(n, ' ', t);
  };
  caja.dataset.serie = d.e; $('.c3d-dorso img', caja).src = d.d || `/img/dorso-${d.e}.svg`; if (d.d) caja.dataset.dorso = d.d; else delete caja.dataset.dorso;
  if (seco) pinta(); else carta.cambia(pinta);
}
vit?.addEventListener('click', (e) => { const b = e.target.closest('[data-vit]'); if (b && b.getAttribute('aria-pressed') !== 'true') ponVitrina(b); });
/** La mejor carta de quien ya tiene colección va la primera de la tira. */
function mejor() {
  const t = $('[data-mejor]', vit); if (!t) return; const nueva = t.content.firstElementChild; const id = JSON.parse(nueva.dataset.vit).id; const tira = $('.vit-tira', vit); t.remove();
  if (JSON.parse(tira.firstElementChild.dataset.vit).id === id) return;
  $$('[data-vit]', tira).find((b) => JSON.parse(b.dataset.vit).id === id)?.remove(); $('[data-mia]', tira)?.remove(); if (tira.children.length > 5) tira.lastElementChild.remove(); nueva.dataset.mia = ''; tira.prepend(nueva); ponVitrina(nueva, true);
}
const small = $('[data-mini]'); const inicial = small?.innerHTML;
async function drawHome() {
  const t = Object.keys(mine).length ? await post('/parcial/resumen', { items: localItems() }).then((r) => (r.ok ? r.text() : '')).catch(() => '') : '';
  small.innerHTML = t || inicial; small.classList.remove('is-cargando'); mejor();
}
function progreso() { if (user) return; for (const tr of $$('[data-set]')) { const code = tr.dataset.set; const n = Object.keys(mine).filter((id) => new RegExp(`^${code}-\\d+$`).test(id)).length; $('[data-have]', tr).textContent = n; const p = $('progress', tr); p.value = n; tr.classList.toggle('is-full', n >= p.max); } }

if (!user) {
  const dibuja = () => { paint(); progreso(); if (small) drawHome(); if (box) drawCollection(); };
  if (small && Object.keys(mine).length) small.classList.add('is-cargando');
  dibuja(); const relee = () => { mine = readLocal(); dibuja(); };
  addEventListener('storage', (e) => { if (e.key === KEY) relee(); }); addEventListener('pageshow', (e) => { if (e.persisted) relee(); });
} else if (small) mejor();
else if ($('[data-merge]')) { history.replaceState(null, '', '/coleccion'); merge(); }
