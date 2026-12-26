// La carta viaja de la lista a la ficha y vuelve. Va en un archivo aparte y sin type="module" porque `pagereveal` salta antes de que carguen los módulos.
try { document.documentElement.dataset.estadio = JSON.parse(localStorage.getItem('inazumatracker:estadio'))?.puesto ?? 0; } catch { /* sin guardar: el primero */ } // antes de pintar, para que el fondo no cambie a la vista
document.documentElement.classList.add('js'); // con JavaScript, las imágenes aparecen al llegar; sin él se ven directamente
(() => {
  if (!('onpagereveal' in window)) return;
  const id = (u) => { const m = /^\/carta\/([^/]+)$/.exec(new URL(u, location.href).pathname); return m && m[1]; };
  let tocada; addEventListener('click', (e) => { tocada = e.target.closest?.('a[href^="/carta/"]')?.getAttribute('href'); }, true);
  const dentro = (e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const marca = (carta, vt) => {
    const href = `/carta/${carta}`; const e = [...document.querySelectorAll(`[data-foto="${CSS.escape(decodeURIComponent(carta))}"]`)].filter((x) => !x.classList.contains('c3d') && (x.closest('a')?.getAttribute('href') === href)).find(dentro); if (!e) return;
    const ficha = document.querySelector('.card-scan .c3d'); if (ficha) ficha.style.viewTransitionName = 'none';
    e.style.viewTransitionName = 'carta'; vt.finished.finally(() => { e.style.viewTransitionName = ''; if (ficha) ficha.style.viewTransitionName = ''; });
  };
  addEventListener('pageswap', (e) => { const a = e.activation?.entry?.url; if (!e.viewTransition || !a) return; const c = id(a); if (c && tocada === `/carta/${c}`) marca(c, e.viewTransition); });
  addEventListener('pagereveal', (e) => { const de = window.navigation?.activation?.from?.url; if (!e.viewTransition || !de || id(location.href)) return; const c = id(de); if (c) marca(c, e.viewTransition); });
})();
