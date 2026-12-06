/* ALAGA service worker: lets the app open at once, with or without signal.
   - the app page: the copy saved on the phone opens immediately; a fresh copy
     is downloaded in the background, and the page is told when it differs, so
     it can offer "May bagong bersyon — I-update" (a weak rural signal no
     longer keeps the farmer waiting on a blank screen)
   - Firebase SDK files (versioned URLs): cached forever, so cloud sync can start offline
   - Firestore / sign-in traffic is never touched */
const CACHE = 'alaga-v2';
const SHELL = ['./', 'index.html', 'logo.jpg', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* keep the downloaded page; tell open pages when it is a new version */
async function keepPage(res) {
  const text = await res.clone().text();
  const c = await caches.open(CACHE);
  const old = await c.match('index.html');
  const oldText = old ? await old.text() : null;
  await c.put('index.html', res);
  if (oldText !== null && oldText !== text) {
    const list = await self.clients.matchAll({ type: 'window' });
    list.forEach((cl) => cl.postMessage({ type: 'alaga-update' }));
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    const net = fetch(req, { cache: 'no-store' }).then((res) => {
      if (res.ok && res.type === 'basic') e.waitUntil(keepPage(res.clone()).catch(() => {}));
      return res;
    });
    e.waitUntil(net.then(() => {}, () => {}));
    e.respondWith(caches.match('index.html')
      .then((hit) => hit || net)
      .catch(() => net));
    return;
  }
  // logo, icons, manifest: cached copy now, refresh in the background
  e.respondWith(caches.match(req).then((hit) => {
    const net = fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
