// Uygulama dosyalarını telefonda saklar; internet yokken de açılır.
// Dosyaları güncellediğinizde aşağıdaki sürüm numarasını bir artırın.
const VERSION = 'butce-v1';
const FILES = ['./', 'index.html', 'app.js', 'firebase.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Kendi dosyalarımız: önce telefondaki kopya (hızlı ve çevrimdışı), arkada güncel sürümü çek.
// Firebase istekleri (veri, giriş) hiç önbelleğe alınmaz; onları Firebase kendisi yönetir.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const key = e.request.mode === 'navigate' ? 'index.html' : e.request;
    const hit = await c.match(key, {ignoreSearch: true});
    const net = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('Çevrimdışı', {status: 503});
  }));
});
