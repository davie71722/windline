// 整組檔案以版本為單位快取，先用快取再於背景更新：收訊差時立即可用，也不會新舊檔案混用。
// 每次發布都要同步更新這裡與 js/content.js 的版本（tests 會檢查）。
const CACHE = 'windline-1.7.0';
const FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/core.js', 'js/content.js', 'js/handoff.js', 'js/evac.js', 'js/sync.js', 'vendor/qrcode/qrcode.mjs', 'data/erg.json', 'data/hsinchu.json', 'icon.svg', 'manifest.webmanifest', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('windline-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
