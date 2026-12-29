const VERSION = '__SW_VERSION__';
const SHELL_CACHE = `inazuma-shell-${VERSION}`;
const DATA_CACHE = `inazuma-data-${VERSION}`;
const PAGE_CACHE = `inazuma-pages-${VERSION}`;
const CARD_CACHE = 'inazuma-cartas'; // escaneos ya vistos; la versión va en su dirección, así que vale entre versiones de la app
const MAX_CARDS = 500; // unos 20 MB
const KEEP_CACHES = new Set([SHELL_CACHE, DATA_CACHE, PAGE_CACHE, CARD_CACHE]);

const SHELL_URLS = /*__SW_SHELL__*/[];
const SHELL_SET = new Set(SHELL_URLS);
const PRIVATE_PREFIXES = ['/cuenta', '/perfil', '/entrar', '/registro', '/salir', '/coleccion', '/u/', '/parcial/', '/buzon', '/reto'];

function isPrivatePath(pathname) {
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const shell = await caches.open(SHELL_CACHE);
      const fetched = await Promise.all(SHELL_URLS.map(async (u) => {
        const res = await fetch(u, { credentials: 'omit', cache: 'reload' });
        if (!res.ok || res.status !== 200) throw new Error(`No se pudo instalar ${u} (${res.status})`);
        return [u, res];
      }));
      await Promise.all(fetched.map(([u, res]) => shell.put(u, res)));

      const cardsRes = await fetch('/api/cartas.json', { credentials: 'omit', cache: 'reload' });
      if (!cardsRes.ok || cardsRes.status !== 200) throw new Error(`No se pudo instalar /api/cartas.json (${cardsRes.status})`);
      const data = await caches.open(DATA_CACHE);
      await data.put('/api/cartas.json', cardsRes);

      try {
        const scanRes = await fetch('/escanear', { credentials: 'omit', cache: 'reload' });
        if (scanRes.ok && scanRes.status === 200 && (scanRes.headers.get('content-type') || '').includes('text/html')) {
          const html = await scanRes.clone().text();
          if (!html.includes('data-user=')) {
            const pages = await caches.open(PAGE_CACHE);
            await pages.put('/escanear', scanRes);
          }
        }
      } catch {
        /* /escanear puede no existir todavía en esta rama */
      }
    } catch (err) {
      await Promise.all([SHELL_CACHE, DATA_CACHE, PAGE_CACHE].map((n) => caches.delete(n)));
      throw err;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => !KEEP_CACHES.has(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function handleCardsJson(req) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) await cache.put('/api/cartas.json', res.clone());
    return res;
  } catch {
    const cached = await cache.match('/api/cartas.json');
    if (cached) return cached;
    return new Response(JSON.stringify({ error: 'Sin conexión' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
}

/** Escaneo propio: del dispositivo si ya se ha visto. Se guarda como mucho MAX_CARDS y salen las más viejas. */
let nuevas = 0;
async function handleCardImage(event, req) {
  const cache = await caches.open(CARD_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200 && (res.headers.get('cache-control') || '').includes('immutable')) {
    const copia = res.clone();
    event.waitUntil((async () => {
      try {
        await cache.put(req, copia);
        if (nuevas++ % 25) return;
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_CARDS)).map((k) => cache.delete(k)));
      } catch { /* sin espacio: se ve igual, pero no se guarda */ }
    })());
  }
  return res;
}

async function handleShellAsset(req, url) {
  const shell = await caches.open(SHELL_CACHE);
  const hit = await shell.match(url.pathname);
  if (hit) return hit;
  return fetch(req);
}

async function handleNavigation(req, url) {
  const isPrivate = isPrivatePath(url.pathname);
  try {
    const res = await fetch(req);
    if (!isPrivate && res.ok && res.status === 200) {
      const ct = res.headers.get('content-type') || '';
      const cc = res.headers.get('cache-control') || '';
      if (ct.includes('text/html') && !res.headers.has('set-cookie') && !cc.includes('no-store')) {
        const html = await res.clone().text();
        if (!html.includes('data-user=')) {
          const pages = await caches.open(PAGE_CACHE);
          const key = url.pathname === '/escanear' && !url.search ? '/escanear' : req;
          await pages.put(key, res.clone());
        }
      }
    }
    return res;
  } catch {
    if (!isPrivate) {
      const pages = await caches.open(PAGE_CACHE);
      const cached = (await pages.match(req)) || (url.pathname === '/escanear' ? await pages.match('/escanear') : null);
      if (cached) return cached;
    }
    const shell = await caches.open(SHELL_CACHE);
    return (await shell.match('/offline.html')) || new Response('Sin conexión', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

/* Compartir desde otra app: el envío se queda en este dispositivo y la página lo enseña para que el usuario lo guarde.
   Al servidor no le llega nada de fuera del sitio. public/js/buzon.js lee la misma base. */
const TOPE_COMPARTIDO = { imagenes: 12, bytes: 8 * 1024 * 1024, envios: 5, ms: 864e5 };
function abreCompartidos() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('inazuma-buzon', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('compartidos', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function recibeCompartido(req) {
  let id = 'error';
  try {
    const f = await req.formData();
    const txt = (k) => String(f.get(k) ?? '').slice(0, 4000);
    const todas = f.getAll('capturas').filter((x) => x instanceof File && x.size);
    const imagenes = todas.filter((x) => /^image\/(?:png|jpeg|webp)$/.test(x.type) && x.size <= TOPE_COMPARTIDO.bytes).slice(0, TOPE_COMPARTIDO.imagenes);
    const base = await abreCompartidos();
    id = await new Promise((ok, no) => {
      const t = base.transaction('compartidos', 'readwrite');
      const s = t.objectStore('compartidos');
      const alta = s.add({ creado: Date.now(), titulo: txt('titulo'), texto: txt('texto'), enlace: txt('enlace'), imagenes, descartadas: todas.length - imagenes.length });
      const viejos = s.getAll();
      viejos.onsuccess = () => viejos.result.reverse().forEach((x, i) => { if (i >= TOPE_COMPARTIDO.envios || Date.now() - x.creado > TOPE_COMPARTIDO.ms) s.delete(x.id); });
      t.oncomplete = () => ok(alta.result);
      t.onerror = t.onabort = () => no(t.error);
    });
    base.close();
  } catch { /* la página avisa de que no ha llegado */ }
  return Response.redirect(`/buzon/nuevo?compartido=${id}`, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.pathname === '/buzon/compartir') { event.respondWith(recibeCompartido(req)); return; }
  if (req.method !== 'GET' || url.pathname.startsWith('/buzon/captura/')) return;
  if (url.pathname.startsWith('/reto/')) return;
  if (url.pathname === '/sw.js') return;
  if (url.pathname.startsWith('/img/carta/')) { event.respondWith(handleCardImage(event, req)); return; }

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/cartas.json') event.respondWith(handleCardsJson(req));
    return;
  }

  if (SHELL_SET.has(url.pathname)) {
    event.respondWith(handleShellAsset(req, url));
    return;
  }

  const accept = req.headers.get('accept') || '';
  if (req.mode === 'navigate' || accept.includes('text/html')) {
    event.respondWith(handleNavigation(req, url));
  }
});
