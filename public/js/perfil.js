// El perfil de la versión publicada: nombre y foto guardados en este navegador, y una copia para llevarse la colección a otro.
import { alDia as estadio } from './estadio.js';
const CLAVE = 'inazumatracker:perfil', CARTAS = 'inazumatracker:v1';
const $ = (s, el = document) => el.querySelector(s);
const lee = (k) => { try { const o = JSON.parse(localStorage.getItem(k)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const NOMBRE = 20;
/** Solo lo que se espera: un nombre corto y una foto hecha por esta página. */
const limpia = (p) => ({ nombre: String(p?.nombre ?? '').trim().slice(0, NOMBRE), foto: /^data:image\/jpeg;base64,[\w+/=]{1,400000}$/.test(p?.foto ?? '') ? p.foto : '' });
let yo = limpia(lee(CLAVE));
const guarda = (k, o) => { try { localStorage.setItem(k, JSON.stringify(o)); return true; } catch { return false; } };

/* el botón de la cabecera, en todas las páginas */
const boton = $('[data-perfil-boton]');
function pintaBoton() {
  if (!boton) return; $('span', boton).textContent = yo.nombre || 'Tu perfil'; $('img', boton)?.remove();
  if (yo.foto) { const i = new Image(44, 42); i.alt = ''; i.src = yo.foto; boton.prepend(i); }
}
pintaBoton();

const pag = $('[data-perfil]');
if (pag) {
  const carne = $('.carne'), aviso = (c, t, mal = true) => { const p = $(`[data-aviso="${c}"]`); p.textContent = t; p.className = mal ? 'err' : 'aviso-bien'; p.hidden = !t; };
  const icono = $('.carne-foto svg');
  const pinta = () => {
    pintaBoton(); $('h1', carne).textContent = yo.nombre || 'Tu nombre'; const caja = $('.carne-foto'); caja.replaceChildren(icono);
    if (yo.foto) { const i = new Image(320, 320); i.alt = 'Tu foto'; i.src = yo.foto; caja.replaceChildren(i); }
    $('[data-foto-t]').textContent = yo.foto ? 'Cambiar la foto' : 'Poner una foto'; $('[data-quita]').hidden = !yo.foto;
  };
  const pon = (que, c, bien) => { const antes = yo; yo = limpia({ ...yo, ...que }); if (!guarda(CLAVE, yo)) { yo = antes; aviso(c, 'Este navegador no deja guardar datos.'); return; } pinta(); aviso(c, bien, false); };
  const suma = async () => {
    const items = Object.entries(lee(CARTAS)).map(([card, i]) => ({ card, qty: i?.q })); if (!items.length) return;
    const r = await fetch('/parcial/perfil', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) }).catch(() => null);
    if (r?.ok) $('dl', carne).innerHTML = await r.text(); else aviso('carne', 'No se ha podido sumar tu colección. Vuelve a abrir la página.');
  };
  $('#nombre').value = yo.nombre; pinta(); suma();
  $('[data-nombre-form]').addEventListener('submit', (e) => { e.preventDefault(); pon({ nombre: $('#nombre').value }, 'nombre', 'Guardado.'); });
  $('[data-quita]').addEventListener('click', () => pon({ foto: '' }, 'foto', 'Foto quitada.'));
  $('[data-foto]').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const b = await createImageBitmap(f, { imageOrientation: 'from-image' }), l = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 360;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, (b.width - l) / 2, (b.height - l) / 3, l, l, 0, 0, 360, 360); // algo más arriba del centro: ahí está la cara
      pon({ foto: c.toDataURL('image/jpeg', 0.86) }, 'foto', 'Guardada.');
    } catch { aviso('foto', 'No se puede abrir esa foto. Prueba con un JPG o un PNG.'); }
  });
  $('[data-guarda-copia]').addEventListener('click', async () => {
    const f = new File([JSON.stringify({ app: 'InazumaTracker', version: 1, perfil: yo, coleccion: lee(CARTAS) })], `inazumatracker-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
  $('[data-abre-copia]').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let o; try { if (f.size > 5e6) throw 0; o = JSON.parse(await f.text()); if (o?.app !== 'InazumaTracker' || !o.coleccion || typeof o.coleccion !== 'object') throw 0; } catch { aviso('copia', 'Ese archivo no es una copia de InazumaTracker.'); return; }
    const mias = lee(CARTAS); let n = 0;
    for (const [id, i] of Object.entries(o.coleccion)) {
      const q = Math.trunc(Number(i?.q)); if (!/^[\w-]{1,40}$/.test(id) || id === '__proto__' || !(q >= 1 && q <= 999)) continue;
      const tuya = mias[id] ?? {}, x = { ...tuya, q: Math.max(tuya.q ?? 0, q) }; // no se pierde nada: de cada carta, la cantidad mayor
      if (!x.c && ['NM', 'EX', 'GD', 'PL'].includes(i.c)) x.c = i.c; if (x.p == null && Number.isInteger(i.p) && i.p >= 0 && i.p <= 1e8) x.p = i.p; if (!x.n && typeof i.n === 'string') x.n = i.n.slice(0, 200);
      mias[id] = x; n++;
    }
    const p = limpia(o.perfil), junto = { nombre: yo.nombre || p.nombre, foto: yo.foto || p.foto };
    if (!guarda(CARTAS, mias) || !guarda(CLAVE, junto)) { aviso('copia', 'Este navegador no deja guardar datos.'); return; }
    yo = junto; $('#nombre').value = yo.nombre; pinta(); estadio(Object.keys(mias), JSON.parse(document.body.dataset.exp || '{}')); await suma(); aviso('copia', `Hecho: ${n.toLocaleString('es-ES')} ${n === 1 ? 'carta recuperada' : 'cartas recuperadas'}.`, false);
  });
}
