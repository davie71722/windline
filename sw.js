// 先連網、斷線才用快取，避免現場使用過期的程式或數據。
const CACHE = 'windline-4';
const FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/core.js', 'js/content.js', 'js/handoff.js', 'js/evac.js', 'vendor/qrcode/qrcode.mjs', 'data/erg.json', 'data/hsinchu.json', 'icon.svg', 'manifest.webmanifest', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
