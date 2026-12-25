// Buzón: recoge lo compartido, pegado o arrastrado y lo guarda. Nunca abre los enlaces de los anuncios.
import { say } from './app.js';
import { extrae } from './buzon-texto.js';

const $ = (s, el = document) => el.querySelector(s);
const nodo = (tag, txt, clase) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (clase) e.className = clase; return e; };
const TIPOS = /^image\/(?:png|jpeg|webp)$/; const TOPE = { bytes: 8 * 1024 * 1024, fotos: 12 };

/* ---------- lo que ha dejado el service worker al usar «Compartir» ---------- */
const DIA = 864e5;
function compartidos(modo, f) {
  return new Promise((ok, no) => {
    const r = indexedDB.open('inazuma-buzon', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('compartidos', { keyPath: 'id', autoIncrement: true });
    r.onerror = () => no(r.error);
    r.onsuccess = () => { const b = r.result; const t = b.transaction('compartidos', modo); const p = f(t.objectStore('compartidos')); t.oncomplete = () => { b.close(); ok(p.result); }; t.onerror = t.onabort = () => { b.close(); no(t.error); }; };
  });
}
const recientes = async () => { try { return (await compartidos('readonly', (s) => s.getAll())).filter((x) => Date.now() - x.creado < DIA).reverse(); } catch { return []; } };
const olvida = (id) => compartidos('readwrite', (s) => s.delete(id)).catch(() => {});

/* ---------- lista: avisar de lo compartido que se quedó sin guardar ---------- */
const pend = $('[data-pendiente]');
if (pend) recientes().then((l) => {
  if (!l.length) return;
  const x = l[0]; const a = nodo('a', 'Seguir', 'btn btn-quiet'); a.href = `/buzon/nuevo?compartido=${x.id}`; const b = nodo('button', 'Descartar', 'link'); b.type = 'button';
  b.onclick = async () => { for (const y of l) await olvida(y.id); pend.hidden = true; };
  const d = nodo('div', '', 'bz-btns'); d.append(a, b); pend.append(nodo('p', l.length === 1 ? 'Compartiste un anuncio y no lo has guardado.' : `Compartiste ${l.length} anuncios y no los has guardado.`), d); pend.hidden = false;
});

/* ---------- formulario ---------- */
const form = $('[data-buzon]');
if (form) {
  const f = form.elements; const wrap = form.closest('.bz'); const lista = $('[data-fotos]', form), elegidas = $('[data-elegidas]', form), halladas = $('[data-halladas]', form), errores = $('[data-error]', form);
  const guardar = $('[data-guardar]', form), confirmar = $('[data-confirmar]', form); const fotos = new Map(); let compartido = 0, tocada = false, enviando = false;
  for (const x of form.querySelectorAll('[data-con-js]')) x.hidden = false;
  const falla = (t = '') => { errores.textContent = t; };

  /* capturas */
  function pon(files) {
    let mal = '';
    for (const x of files) {
      if (!TIPOS.test(x.type)) { mal = 'Solo valen imágenes PNG, JPG o WebP.'; continue; }
      if (x.size > TOPE.bytes) { mal = 'Hay una captura de más de 8 MB.'; continue; }
      if (fotos.size >= TOPE.fotos) { mal = `Como mucho ${TOPE.fotos} capturas por anuncio.`; break; }
      if ([...fotos.values()].some((y) => y.size === x.size && y.name === x.name && y.lastModified === x.lastModified)) continue;
      const li = nodo('li'); const img = new Image(); img.alt = `Captura ${fotos.size + 1}`; img.src = URL.createObjectURL(x);
      const b = nodo('button', 'Quitar', 'link'); b.type = 'button'; b.onclick = () => { fotos.delete(li); URL.revokeObjectURL(img.src); li.remove(); botones(); $('[data-elegir]', form).focus(); };
      li.append(img, b); lista.append(li); fotos.set(li, x);
    }
    falla(mal); botones();
  }
  $('[data-elegir]', form).addEventListener('change', (e) => { pon(e.target.files); e.target.value = ''; });

  /* texto: enlace, título y precio. Nunca pisa lo que ya está escrito. */
  function lee(o, { pisa = false } = {}) {
    const r = extrae(o); const hay = [];
    const si = (k, v, n) => { if (v == null || v === '' || (f[k].value && !pisa)) return; f[k].value = v; hay.push(n); };
    if (r.url) { if (f.enlace.value !== r.url) hay.push('enlace'); f.enlace.value = r.url; }
    si('titulo', r.titulo, 'título');
    if (r.precio && !f.precio.value) { f.moneda.value = r.moneda; si('precio', (r.moneda === 'JPY' ? String(r.precio) : r.precio.toFixed(2)).replace('.', ','), 'precio'); }
    if (r.por && !f.por.value) { f.por.value = r.por; if (r.n && !f.n.value) f.n.value = r.n; }
    if (r.variosPrecios) say('Había más de un precio. Comprueba que es el bueno.');
    cambia(); return hay;
  }
  const conEnlace = (t) => /https?:\/\/\S*(?:vinted|wallapop)\./i.test(t);
  function pegado(t) { if (!t.trim()) return; if (conEnlace(t)) { const h = lee({ texto: t }); if (h.length) say(`Pegado: ${h.join(', ')}.`); } else falla('Lo copiado no lleva ningún enlace de Vinted o Wallapop.'); }
  f.enlace.addEventListener('change', () => { if (conEnlace(f.enlace.value)) lee({ texto: f.enlace.value }); });
  document.addEventListener('paste', (e) => {
    const d = e.clipboardData; const imgs = [...d.files].filter((x) => x.type.startsWith('image/')); if (imgs.length) { e.preventDefault(); pon(imgs); return; }
    const t = d.getData('text/plain'); const en = e.target.closest?.('input, select'); if (conEnlace(t) && (!en || en === f.enlace)) { e.preventDefault(); pegado(t); }
  });
  const pegar = $('[data-pegar]', form);
  if (navigator.clipboard?.read) {
    pegar.hidden = false;
    pegar.addEventListener('click', async () => {
      falla();
      try {
        for (const it of await navigator.clipboard.read()) {
          const im = it.types.find((t) => TIPOS.test(t)); if (im) { const b = await it.getType(im); pon([new File([b], `pegada-${Date.now()}`, { type: im })]); continue; }
          if (it.types.includes('text/plain')) pegado(await (await it.getType('text/plain')).text());
        }
      } catch { falla('El navegador no ha dejado leer lo copiado. Mantén pulsado el campo del enlace y elige Pegar.'); f.enlace.focus(); }
    });
  }
  const zona = $('[data-zona]', form); let dentro = 0; const trae = (e) => [...(e.dataTransfer?.types ?? [])].some((t) => t === 'Files' || t === 'text/uri-list');
  addEventListener('dragenter', (e) => { if (trae(e)) { dentro++; zona.classList.add('is-encima'); } });
  addEventListener('dragleave', () => { if (--dentro <= 0) { dentro = 0; zona.classList.remove('is-encima'); } });
  addEventListener('dragover', (e) => { if (trae(e)) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!trae(e)) return; e.preventDefault(); dentro = 0; zona.classList.remove('is-encima');
    if (e.dataTransfer.files.length) pon(e.dataTransfer.files); else pegado(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'));
  });

  /* cartas */
  const ids = () => [...elegidas.children].map((x) => x.dataset.id);
  const buscar = $('[data-buscar]', form), cuantas = $('[data-buscar-estado]', form); let tb, cb;
  async function busca() {
    cb?.abort(); const t = buscar.value.trim(); if (t.length < 2) { halladas.replaceChildren(); cuantas.textContent = ''; return; }
    cb = new AbortController();
    try {
      const r = await fetch(`/api/buzon/cartas?q=${encodeURIComponent(t)}`, { signal: cb.signal }); if (!r.ok) throw new Error(r.status); const d = await r.json(); const ya = new Set(ids());
      halladas.replaceChildren(...d.cartas.map((k) => {
        const li = nodo('li'); const b = nodo('button', '', 'bz-carta'); b.type = 'button'; b.disabled = ya.has(k.id); const s = nodo('span', '', 'scan'); const img = new Image(); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = k.img; s.append(img); s.dataset.cod = k.codigo;
        const x = nodo('span', '', 'bz-carta-txt'); x.append(nodo('b', k.nombre), nodo('span', k.codigo)); b.append(s, x, nodo('span', b.disabled ? 'Puesta' : 'Añadir', 'bz-mas-carta')); b.onclick = () => elige(k); li.append(b); return li;
      }));
      if (d.n > d.cartas.length) halladas.append(nodo('li', `Hay ${d.n - d.cartas.length} más. Escribe el código para afinar.`, 'why'));
      if (!d.n) halladas.append(nodo('li', 'Ninguna carta coincide.', 'why'));
      if (d.cerca) halladas.prepend(nodo('li', `Resultados para ${d.cerca}.`, 'why'));
      cuantas.textContent = `${d.cerca ? `Resultados para ${d.cerca}: ` : ''}${d.n === 1 ? '1 carta encontrada' : `${d.n} cartas encontradas`}`;
    } catch (e) { if (e.name !== 'AbortError') falla('No se han podido buscar las cartas. Comprueba la conexión.'); }
  }
  buscar?.addEventListener('input', () => { clearTimeout(tb); tb = setTimeout(busca, 220); });
  buscar?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tb); busca(); } });
  function elige(k) {
    const li = $('[data-fila]', form).content.firstElementChild.cloneNode(true); li.dataset.id = k.id; $('img', li).src = k.img; $('.scan', li).dataset.cod = k.codigo; $('.bz-carta-txt b', li).textContent = k.nombre; $('.bz-carta-txt span', li).textContent = k.codigo;
    $('[data-quitar]', li).setAttribute('aria-label', `Quitar ${k.nombre}, ${k.codigo}`); elegidas.append(li); if (ids().length > 1 && !f.por.value) f.por.value = 'lote';
    buscar.value = ''; halladas.replaceChildren(); cuantas.textContent = `${k.nombre}, añadida`; buscar.focus(); cambia();
  }
  elegidas.addEventListener('click', (e) => { const b = e.target.closest('[data-quitar]'); if (!b) return; b.closest('li').remove(); buscar.focus(); cambia(); });

  /* reparto y botones */
  let tr, cr;
  const dato = () => ({ precio: f.precio.value, moneda: f.moneda.value, por: f.por.value, n: f.n.value, edicion: f.edicion.value, estado: f.estado.value, titulo: f.titulo.value, cartas: ids().join(' ') });
  async function reparte() {
    cr?.abort(); const pinta = (p = {}, r = '') => { for (const li of elegidas.children) $('[data-parte]', li).textContent = p[li.dataset.id] ?? ''; $('[data-reparto]', form).textContent = r; };
    const d = dato(); if (!d.cartas || !d.precio || !d.por) return pinta(); cr = new AbortController();
    try { const r = await fetch('/api/buzon/reparto', { method: 'POST', signal: cr.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); const x = r.ok ? await r.json() : {}; pinta(x.partes, x.resumen); } catch (e) { if (e.name !== 'AbortError') pinta(); }
  }
  /** Con cartas, precio y tipo se puede confirmar ya. Si no, solo hay un botón. */
  function botones() { if (!confirmar) return; const listo = Boolean(ids().length && f.precio.value.trim() && f.por.value); confirmar.hidden = !listo; guardar.classList.toggle('btn-quiet', listo); guardar.textContent = listo ? 'Solo guardar' : 'Guardar'; }
  function cambia() { f.cartas.value = ids().join(' '); botones(); clearTimeout(tr); tr = setTimeout(reparte, 250); }
  form.addEventListener('input', (e) => { tocada = true; if (e.target !== buscar) cambia(); });

  /* guardar: primero la ficha y luego las capturas, de una en una */
  async function sube(id) {
    let i = 0; const n = fotos.size;
    for (const [li, x] of [...fotos]) {
      falla(''); $('.live').textContent = `Subiendo captura ${++i} de ${n}`;
      const r = await fetch(`/api/buzon/captura?anuncio=${id}`, { method: 'POST', headers: { 'content-type': x.type, accept: 'application/json' }, body: x }).catch(() => null);
      if (!r?.ok) throw new Error((await r?.json().catch(() => null))?.error ?? 'Una captura no se ha podido subir. Vuelve a intentarlo.');
      fotos.delete(li); li.remove();
    }
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (enviando) return; falla(); clearTimeout(tb);
    if (!f.enlace.value.trim() && !f.titulo.value.trim() && !fotos.size && !f.id.value) { falla('Pon al menos el enlace, el título o una captura.'); f.enlace.focus(); return; }
    const d = { ...Object.fromEntries(new FormData(form)), confirmar: e.submitter?.value ?? '', capturas: fotos.size }; enviando = true; form.setAttribute('aria-busy', 'true'); const ocupa = (si) => { for (const b of form.querySelectorAll('.bz-pie button')) b.disabled = si; }; ocupa(true);
    try {
      const r = await fetch('/api/buzon', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }).catch(() => null); const x = await r?.json().catch(() => null);
      if (r?.status === 409 && x?.id) { falla('Ya tenías guardado este anuncio. '); const a = nodo('a', 'Ábrelo para cambiarlo'); a.href = `/buzon/${x.id}`; errores.append(a); return; }
      if (!r?.ok || !x) throw new Error(r?.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : x?.error ?? 'No se ha podido guardar. Comprueba la conexión.');
      f.id.value = x.id; await sube(x.id); if (compartido) await olvida(compartido);
      tocada = false; location.assign(`/buzon/${x.id}?hecho=${d.confirmar ? 'confirmar' : 'guardado'}`);
    } catch (x) { falla(x.message); } finally { enviando = false; form.removeAttribute('aria-busy'); ocupa(false); }
  });
  addEventListener('beforeunload', (e) => { if ((tocada && !f.id.value) || (fotos.size && !compartido)) e.preventDefault(); });

  /* al llegar desde «Compartir» */
  const de = wrap.dataset.compartido; const recibido = $('[data-recibido]');
  if (de === 'error') falla('No ha llegado lo que compartías. Vuelve a compartirlo o pega aquí el enlace.');
  else if (/^\d+$/.test(de ?? '')) recientes().then((l) => {
    const x = l.find((y) => y.id === Number(de)); if (!x) { falla('Lo que compartiste ya no está. Vuelve a compartirlo o pega aquí el enlace.'); return; }
    compartido = x.id; pon(x.imagenes); const h = lee({ titulo: x.titulo, texto: x.texto, enlace: x.enlace }); if (x.imagenes.length) h.push(x.imagenes.length === 1 ? 'una captura' : `${x.imagenes.length} capturas`);
    recibido.append(nodo('p', h.length ? `Recibido: ${new Intl.ListFormat('es').format(h)}. Revísalo y guarda.` : 'No se ha reconocido nada en lo que has compartido.')); recibido.hidden = false;
    if (x.descartadas) falla('Alguna imagen no se ha podido recibir: tiene que ser PNG, JPG o WebP de hasta 8 MB.');
  });
  botones(); reparte();
}
