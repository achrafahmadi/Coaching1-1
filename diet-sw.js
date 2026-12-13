/* Offline support for the client diet app (/diet).
 * The page is fetched from the network when possible (so updates arrive straight away)
 * and from the cache when there is no connection. Fonts and icons are cached as they load.
 * Calls to the Google Apps Script backend are never touched: the app saves on the phone
 * and sends everything once it is back online. */
const CACHE = 'aac-diet-offline-v1';
const PAGE = '/diet';

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([PAGE, '/diet-icon-192.png'])).catch(() => {}));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('aac-diet-offline-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const isPage = u => u.origin === location.origin && /^\/diet(\.html|\/)?$/.test(u.pathname);
const isAsset = u => (u.origin === location.origin && /^\/(diet-icon-\d+\.png|track\.js)$/.test(u.pathname))
  || u.host === 'fonts.googleapis.com' || u.host === 'fonts.gstatic.com';

async function plain(res) {   // a redirected response cannot be replayed for a page load
  return res.redirected ? new Response(await res.blob(), { status: res.status, headers: res.headers }) : res;
}
async function pageFirstNetwork(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 6000))]);
    if (res.ok) { const copy = await plain(res.clone()); cache.put(PAGE, copy); }
    return res;
  } catch (e) {
    return (await cache.match(PAGE)) || Response.error();
  }
}
async function assetCacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (isPage(u)) e.respondWith(pageFirstNetwork(req));
  else if (isAsset(u)) e.respondWith(assetCacheFirst(req));
});
