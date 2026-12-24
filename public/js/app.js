// Estado de la colección: en la cuenta si hay sesión, en localStorage si no.
const KEY = 'inazumatracker:v1';
try { const old = localStorage.getItem('silenole:v1'); if (old) { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, old); localStorage.removeItem('silenole:v1'); } } catch { /* sin permiso para guardar */ }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const user = document.body.dataset.user;
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

const readLocal = () => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
let mine = user ? Object.fromEntries(Object.entries(JSON.parse(document.body.dataset.mine || '{}')).map(([k, q]) => [k, { q }])) : readLocal();
const qty = (id) => mine[id]?.q ?? 0;
const localItems = (o = mine) => Object.entries(o).map(([card, i]) => ({ card, qty: i.q, cond: i.c ?? '', paid: i.p ?? null, note: i.n ?? '' }));
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

/* ---------- pintar ---------- */
const word = (n) => (n ? `Tienes ${n}` : 'Te falta');
function paint(root = document) {
  for (const el of root.matches?.('[data-card]') ? [root] : $$('[data-card]', root)) {
    const n = qty(el.dataset.card);
    if (el.dataset.qty === String(n)) continue;
    el.dataset.qty = n;
    if ('toggle' in el.dataset) { el.setAttribute('aria-pressed', n > 0); continue; }
    for (const s of $$('.step', el)) { s.dataset.qty = n; $('output', s).textContent = word(n); $('[data-step="-1"]', s).disabled = !n; }
    const f = $('[data-item]', el); if (f) f.hidden = !n;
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
function say(msg, undo) {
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
const setQty = (id, n) => save(id, { ...mine[id], q: Math.max(0, Math.min(999, n)) });

/* ---------- clics ---------- */
document.addEventListener('click', (e) => {
  const step = e.target.closest('[data-step]');
  if (step) { const id = step.closest('[data-card]').dataset.card; setQty(id, qty(id) + Number(step.dataset.step)); refreshTotals(); return; }
  const cell = e.target.closest('[data-toggle]');
  if (cell) {
    const id = cell.dataset.card; const old = mine[id]; peek(cell);
    if (old) { setQty(id, 0); if (old.q > 1) say(`${cell.dataset.name}: quitadas las ${old.q}.`, () => save(id, old)); } else { setQty(id, 1); cell.classList.add('is-new'); }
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
  const s = $('.scan', p); s.classList.remove('is-broken'); s.href = href; s.replaceChildren(img);
  const a = $('.peek-name a', p); a.href = href; a.textContent = d.name;
  $('.peek-meta', p).textContent = [cell.textContent.trim(), d.rar].filter(Boolean).join(', ');
  const b = document.createElement('b'); const t = document.createElement('span'); const q = $('.price', p);
  if (d.v) { b.textContent = eur.format(Number(d.v)); t.textContent = d.k; q.replaceChildren(b, ' ', t); } else { t.textContent = 'Sin precio aún'; q.replaceChildren(t); }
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
if (own) {
  const id = own.closest('[data-card]').dataset.card; const f = own.elements;
  if (!user && mine[id]) { f.cond.value = mine[id].c ?? ''; f.paid.value = mine[id].p != null ? (mine[id].p / 100).toFixed(2).replace('.', ',') : ''; f.note.value = mine[id].n ?? ''; }
  own.addEventListener('submit', (e) => e.preventDefault());
  own.addEventListener('change', () => {
    const t = f.paid.value.trim().replace(',', '.').replace(/\s*€$/, ''); const p = t === '' ? null : Math.round(Number(t) * 100);
    const bad = p != null && !(p >= 0 && p <= 1e8); f.paid.setAttribute('aria-invalid', bad);
    if (bad) return say('Escribe lo que pagaste con números, por ejemplo 3,50.');
    save(id, { q: qty(id) || 1, c: f.cond.value, p, n: f.note.value }); say('Guardado.');
  });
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
    results.innerHTML = await r.text(); paint(results); results.setAttribute('aria-busy', 'false');
    if (toast.hidden) { $('.live').textContent = $('.count', results)?.textContent ?? 'Ninguna carta coincide'; }
  } catch (e) {
    if (e.name === 'AbortError') return;
    results.setAttribute('aria-busy', 'false'); say('No se han podido cargar las cartas. Comprueba la conexión.');
  }
}
if (filters) {
  const go = () => { const q = new URLSearchParams([...new FormData(filters)].filter(([, v]) => v)); load(`/cartas${q.size ? `?${q}` : ''}`, true); };
  let t; filters.addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(go, e.target.type === 'search' ? 220 : 0); });
  filters.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); go(); });
  results.addEventListener('click', (e) => { const a = e.target.closest('.pager a'); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); load(a.href, true).then(() => { scrollTo(0, 0); $('.count')?.focus(); }); } });
  addEventListener('popstate', () => { const q = new URLSearchParams(location.search); for (const el of filters.elements) if (el.name) el.value = q.get(el.name) ?? ''; load(location.href); });
  if (!user && new URLSearchParams(location.search).get('tengo')) load(location.href);
}

/* ---------- mi colección ---------- */
const box = $('[data-collection]'); let tt;
async function drawCollection() {
  try {
    const r = await (user ? fetch('/coleccion') : post('/parcial/coleccion', { items: localItems() }));
    if (!r.ok) throw new Error(r.status);
    const html = await r.text(); const only = $('[data-only-repes]', box)?.checked;
    if (user) box.innerHTML = $('[data-collection]', new DOMParser().parseFromString(html, 'text/html')).innerHTML; else box.innerHTML = html;
    if (only && $('[data-only-repes]', box)) { $('[data-only-repes]', box).checked = true; onlyRepes(); }
  } catch { if ($('[data-skeleton]', box)) box.innerHTML = '<div class="empty"><h2>No se ha podido cargar</h2><p>Comprueba la conexión y recarga la página. Tus cartas siguen guardadas en este navegador.</p></div>'; }
}
function refreshTotals() { if (box) { clearTimeout(tt); tt = setTimeout(() => queue.then(drawCollection), 700); } }
function onlyRepes() { const on = $('[data-only-repes]', box)?.checked; for (const tr of $$('.mine tbody tr', box)) tr.hidden = on && Number(tr.dataset.qty) < 2; }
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
for (const fig of $$('[data-chart]')) {
  const tip = $('.tip', fig);
  const show = (e) => { const g = e.target.closest('.pt'); if (!g) { tip.hidden = true; return; } tip.textContent = g.dataset.tip; tip.hidden = false; const a = g.getBoundingClientRect(), b = fig.getBoundingClientRect(); tip.style.transform = `translate(${Math.max(0, Math.min(b.width - tip.offsetWidth, a.x - b.x + a.width / 2 - tip.offsetWidth / 2))}px, ${Math.max(0, a.y - b.y - tip.offsetHeight - 4)}px)`; };
  fig.addEventListener('pointerover', show); fig.addEventListener('focusin', show); fig.addEventListener('pointerleave', () => { tip.hidden = true; }); fig.addEventListener('focusout', () => { tip.hidden = true; });
}
const broken = (img) => { img.closest('.scan')?.classList.add('is-broken'); img.hidden = true; };
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement) broken(e.target); }, true);
for (const i of $$('.scan img')) if (i.complete && i.src && !i.naturalWidth) broken(i);

if (!user) {
  paint();
  for (const tr of $$('[data-set]')) { /* progreso por set para invitados */ const code = tr.dataset.set; const n = Object.keys(mine).filter((id) => new RegExp(`^${code}-\\d+$`).test(id)).length; $('[data-have]', tr).textContent = n; const p = $('progress', tr); p.value = n; tr.classList.toggle('is-full', n >= p.max); }
  const small = $('[data-mini]'); if (small && Object.keys(mine).length) post('/parcial/resumen', { items: localItems() }).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) small.innerHTML = t; }).catch(() => {});
  if (box) drawCollection();
  addEventListener('storage', (e) => { if (e.key === KEY) { mine = readLocal(); paint(); if (box) drawCollection(); } });
} else if ($('[data-merge]')) { history.replaceState(null, '', '/coleccion'); merge(); }
