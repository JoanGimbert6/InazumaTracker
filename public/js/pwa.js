if ('serviceWorker' in navigator) {
  let reloading = false;
  let expectReload = Boolean(navigator.serviceWorker.controller);
  let banner, nueva;

  const showUpdate = (worker) => {
    if (!worker) return; nueva = worker;
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'pwa-update';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');

      const msg = document.createElement('span');
      msg.textContent = 'Hay una versión nueva de InazumaTracker.';

      const actions = document.createElement('div');
      actions.className = 'pwa-update-actions';

      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'pwa-reload';
      reload.textContent = 'Actualizar';
      reload.addEventListener('click', () => {
        reload.disabled = true;
        expectReload = true;
        nueva.postMessage({ type: 'SKIP_WAITING' });
      });

      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'pwa-dismiss';
      dismiss.textContent = 'Luego';
      dismiss.addEventListener('click', () => { banner.hidden = true; });

      actions.append(reload, dismiss);
      banner.append(msg, actions);
      document.body.append(banner);
    }
    banner.hidden = false;
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!expectReload || reloading) return;
    reloading = true;
    location.reload();
  });

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) showUpdate(next);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    } catch {
      /* sin soporte o contexto no seguro */
    }
  });
}
