// Foto de perfil: se recorta y se reduce aquí, así que al servidor solo llega un cuadrado de 480 px sin los datos de la cámara.
const campo = document.querySelector('[data-retrato]'), aviso = document.querySelector('[data-retrato-error]');
if (campo) {
  campo.closest('[data-con-js]').hidden = false;
  campo.addEventListener('change', async () => {
    const f = campo.files[0]; if (!f) return; aviso.hidden = true;
    try {
      const b = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => { throw new Error('No se puede abrir esa foto. Prueba con un JPG o un PNG.'); });
      const l = Math.min(b.width, b.height), c = document.createElement('canvas'); c.width = c.height = 480;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, (b.width - l) / 2, (b.height - l) / 3, l, l, 0, 0, 480, 480); // algo más arriba del centro: ahí está la cara
      const foto = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      const r = await fetch('/cuenta/foto', { method: 'POST', headers: { 'content-type': 'image/jpeg', accept: 'application/json' }, body: foto });
      if (!r.ok) throw new Error(r.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se ha podido guardar. Vuelve a intentarlo.');
      location.reload();
    } catch (e) { aviso.textContent = e.message; aviso.hidden = false; campo.value = ''; }
  });
}

// Una copia de la colección, hecha aquí, en la web o en el ordenador: se junta con la que haya.
const copia = document.querySelector('[data-abre-copia]'), dice = document.querySelector('[data-copia-aviso]');
if (copia) {
  copia.closest('[data-con-js]').hidden = false; const di = (t, mal = true) => { dice.textContent = t; dice.className = mal ? 'err' : 'aviso-bien'; dice.hidden = false; };
  copia.addEventListener('change', async () => {
    const f = copia.files[0]; copia.value = ''; if (!f) return; let items;
    try { const o = JSON.parse(f.size < 5e6 ? await f.text() : ''); if (o.app !== 'InazumaTracker') throw 0; items = Object.entries(o.coleccion).map(([card, i]) => ({ card, qty: i.q, cond: i.c ?? '', paid: i.p ?? null, note: i.n ?? '' })); } catch { di('Ese archivo no es una copia de InazumaTracker.'); return; }
    const r = await fetch('/api/coleccion/fusionar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) }).catch(() => null);
    if (!r?.ok) { di(r?.status === 401 ? 'Tu sesión ha caducado. Vuelve a entrar.' : 'No se ha podido guardar. Vuelve a intentarlo.'); return; }
    const { merged } = await r.json(); di(`Hecho: ${merged.toLocaleString('es-ES')} ${merged === 1 ? 'carta recuperada' : 'cartas recuperadas'}. Recarga la página para verlas en tu carné.`, false);
  });
}
