const KEY = 'inazumatracker:v1';
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const intFmt = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });
const COND = { NM: 'Como nueva', EX: 'Muy buena', GD: 'Jugada', PL: 'Dañada' };
const PRICE_KIND = { v: 'vendida', o: 'en venta', l: 'estimado por lote', r: 'orientativo' };

const $ = (s) => document.querySelector(s);
const statsEl = $('[data-offline-stats]');
const toolsEl = $('[data-offline-tools]');
const filterEl = $('[data-offline-filter]');
const outEl = $('[data-offline-collection]');
const retryBtn = $('[data-retry]');

retryBtn?.addEventListener('click', () => location.reload());
window.addEventListener('online', () => location.reload());

function readLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function writeLocal(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* almacenamiento no disponible */
  }
}

let catalog = new Map();
let mine = readLocal();

function normalize(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function render() {
  const entries = Object.entries(mine).filter(([, v]) => v && Number(v.q) > 0);
  if (!entries.length) {
    statsEl.hidden = true;
    toolsEl.hidden = true;
    outEl.replaceChildren();
    const box = document.createElement('div');
    box.className = 'empty';
    const h = document.createElement('h3');
    h.textContent = 'No hay cartas guardadas en este navegador';
    const p = document.createElement('p');
    p.textContent = 'Cuando vuelvas a tener conexión, marca cartas como invitado o entra en tu cuenta para ver tu colección.';
    box.append(h, p);
    outEl.append(box);
    return;
  }

  let copies = 0;
  let repes = 0;
  let total = 0;
  const rows = entries.map(([id, item]) => {
    const q = Math.max(1, Math.min(999, Math.trunc(Number(item.q)) || 1));
    const c = catalog.get(id);
    const val = c && c.value != null ? c.value * q : null;
    copies += q;
    repes += q - 1;
    if (val != null) total += val;
    return { id, q, item, c, val };
  });

  rows.sort((a, b) => (b.val ?? -1) - (a.val ?? -1) || a.id.localeCompare(b.id, 'es'));

  $('[data-stat-cards]').textContent = intFmt.format(rows.length);
  $('[data-stat-copies]').textContent = intFmt.format(copies);
  $('[data-stat-repes]').textContent = intFmt.format(repes);
  $('[data-stat-value]').textContent = (rows.some((r) => r.val != null && (r.c.kind === 'l' || r.c.kind === 'r')) ? '~' : '') + eur.format(total);
  statsEl.hidden = false;
  toolsEl.hidden = false;

  const q = normalize(filterEl?.value ?? '').trim();
  const shown = q
    ? rows.filter((r) => normalize(`${r.id} ${r.c?.name ?? ''} ${r.c?.set ?? ''} ${r.c?.num ?? ''} ${r.item.n ?? ''}`).includes(q))
    : rows;

  outEl.replaceChildren();
  if (!shown.length) {
    const p = document.createElement('p');
    p.className = 'lead';
    p.textContent = 'Ninguna carta de tu colección local coincide con ese filtro.';
    outEl.append(p);
    return;
  }

  const ul = document.createElement('ul');
  ul.className = 'offline-list';
  for (const r of shown) {
    const li = document.createElement('li');
    li.className = 'offline-row';

    const main = document.createElement('div');
    main.className = 'offline-row-main';
    const title = document.createElement('b');
    title.textContent = r.c ? r.c.name : r.id;
    const meta = document.createElement('span');
    meta.className = 'offline-row-meta';
    const parts = [r.c ? `${r.c.set} ${r.c.num}${r.c.var ? ` ${r.c.var}` : ''}` : r.id];
    if (r.c?.rar) parts.push(r.c.rar);
    if (r.item.c && COND[r.item.c]) parts.push(COND[r.item.c]);
    if (r.item.p != null) parts.push(`pagado ${eur.format(r.item.p / 100)}`);
    if (r.item.n) parts.push(r.item.n);
    meta.textContent = parts.join(', ');
    main.append(title, meta);

    const right = document.createElement('div');
    right.className = 'offline-row-right';

    const price = document.createElement('span');
    price.className = 'offline-price';
    price.textContent = r.val != null ? (r.c.kind === 'l' || r.c.kind === 'r' ? '~' : '') + eur.format(r.val) : 'Sin precio';
    if (r.c?.kind && PRICE_KIND[r.c.kind]) price.title = PRICE_KIND[r.c.kind];

    const step = document.createElement('div');
    step.className = 'offline-step';
    const minus = document.createElement('button');
    minus.type = 'button';
    minus.textContent = '−';
    minus.setAttribute('aria-label', `Quitar una copia de ${title.textContent}`);
    minus.addEventListener('click', () => updateQty(r.id, r.q - 1));

    const qtyOut = document.createElement('output');
    qtyOut.textContent = String(r.q);

    const plus = document.createElement('button');
    plus.type = 'button';
    plus.textContent = '+';
    plus.setAttribute('aria-label', `Añadir una copia de ${title.textContent}`);
    plus.addEventListener('click', () => updateQty(r.id, r.q + 1));

    step.append(minus, qtyOut, plus);
    right.append(price, step);
    li.append(main, right);
    ul.append(li);
  }
  outEl.append(ul);
}

function updateQty(id, nextQty) {
  const clamped = Math.max(0, Math.min(999, nextQty));
  if (clamped > 0) mine[id] = { ...(mine[id] ?? {}), q: clamped };
  else delete mine[id];
  writeLocal(mine);
  render();
}

filterEl?.addEventListener('input', render);
window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    mine = readLocal();
    render();
  }
});

async function init() {
  try {
    const res = await fetch('/api/cartas.json');
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        catalog = new Map(
          list.map((row) => [
            row[0],
            { set: row[1], num: row[2], total: row[3], name: row[4], rar: row[5], var: row[6], value: row[7], kind: row[8] },
          ])
        );
      }
    }
  } catch {
    /* si tampoco está el catálogo en caché, se muestran los códigos locales */
  }
  render();
}

init();
