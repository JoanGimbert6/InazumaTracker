const VERSION = '__SW_VERSION__';
const SHELL_CACHE = `inazuma-shell-${VERSION}`;
const DATA_CACHE = `inazuma-data-${VERSION}`;
const PAGE_CACHE = `inazuma-pages-${VERSION}`;
const KEEP_CACHES = new Set([SHELL_CACHE, DATA_CACHE, PAGE_CACHE]);

const SHELL_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/css/tokens.css',
  '/css/app.css',
  '/css/pwa.css',
  '/js/app.js',
  '/js/pwa.js',
  '/js/offline.js',
  '/fonts/archivo.woff2',
  '/fonts/archivo-ext.woff2',
];

const PRIVATE_PREFIXES = ['/cuenta', '/entrar', '/registro', '/salir', '/coleccion', '/u/', '/parcial/'];
const STATIC_PREFIXES = ['/css/', '/js/', '/fonts/', '/icons/'];

function isPrivatePath(pathname) {
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

function isStaticPath(pathname) {
  return pathname === '/icon.svg' || pathname === '/manifest.webmanifest' || pathname === '/offline.html'
    || STATIC_PREFIXES.some((p) => pathname.startsWith(p));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL_URLS);
    try {
      const res = await fetch('/api/cartas.json', { credentials: 'omit' });
      if (res.ok) {
        const data = await caches.open(DATA_CACHE);
        await data.put('/api/cartas.json', res);
      }
    } catch {
      /* si falla en la instalación, se guardará cuando haya red */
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

async function handleStatic(req, url) {
  const shell = await caches.open(SHELL_CACHE);
  if (url.pathname === '/manifest.webmanifest') {
    try {
      const res = await fetch(req);
      if (res.ok && res.status === 200) await shell.put(url.pathname, res.clone());
      return res;
    } catch {
      return (await shell.match(url.pathname)) || Response.error();
    }
  }
  const hit = await shell.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && !res.headers.has('set-cookie')) {
      await shell.put(req, res.clone());
    }
    return res;
  } catch {
    return (await shell.match(url.pathname)) || Response.error();
  }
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
          await pages.put(req, res.clone());
        }
      }
    }
    return res;
  } catch {
    if (!isPrivate) {
      const pages = await caches.open(PAGE_CACHE);
      const cached = await pages.match(req);
      if (cached) return cached;
    }
    const shell = await caches.open(SHELL_CACHE);
    return (await shell.match('/offline.html')) || new Response('Sin conexión', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/cartas.json') event.respondWith(handleCardsJson(req));
    return;
  }

  if (isStaticPath(url.pathname)) {
    event.respondWith(handleStatic(req, url));
    return;
  }

  const accept = req.headers.get('accept') || '';
  if (req.mode === 'navigate' || accept.includes('text/html')) {
    event.respondWith(handleNavigation(req, url));
  }
});
