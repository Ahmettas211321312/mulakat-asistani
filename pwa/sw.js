/* ============================================================
 * Copilot PRO — Service Worker
 * YALNIZCA uygulama kabuğu (aşağıdaki sabit liste) önbelleğe alınır.
 * Gemini/Deepgram dahil başka hiçbir istek ele alınmaz: respondWith çağrılmaz, istek doğrudan ağa gider.
 * SURUM ve KABUK scripts/build-pwa.js tarafından doldurulur (içerik değişince sürüm değişir).
 * ============================================================ */
'use strict';
const SURUM = '__SURUM__';
const KABUK = ['__KABUK__'];
const ONEK = 'copilotpro-kabuk-';
const CACHE = ONEK + SURUM;
const KABUK_URL = new Set(KABUK.map((p) => new URL(p, self.registration.scope).href));
const ANA = new URL('./', self.registration.scope).href;

self.addEventListener('install', (e) => {
  // Hep birlikte iner ya da hiç kurulmaz; 'reload' HTTP önbelleğindeki eski kopyayı atlar
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(KABUK.map((p) => new Request(p, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(ONEK) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Mevzuat bildirimine dokununca açık uygulama öne gelir ve sekme açılır; kapalıysa uygulama açılır
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    const c = l.find((x) => x.url.startsWith(self.registration.scope));
    if (!c) return self.clients.openWindow(ANA);
    c.postMessage('mevzuat-ac');
    return c.focus();
  }));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API istekleri: SW hiç dokunmaz
  url.search = '';
  url.hash = '';
  const key = req.mode === 'navigate' && (url.href === ANA || url.href === `${ANA}index.html`) ? ANA : url.href;
  if (!KABUK_URL.has(key)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((r) => r || fetch(req)));
});
