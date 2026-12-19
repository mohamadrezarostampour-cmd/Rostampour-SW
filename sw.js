const CACHE_NAME = 'rostampour-unified-v17';
const ASSETS = [
  './','./index.html','./cmm.html','./warehouse.html','./meters.html','./sewage.html','./desal.html',
  './module.css','./ux.css','./themes.css','./palettes.js','./aurora.css','./aurora-wh.css','./role.js','./shell-tools.js','./plant-specs.js','./report-kit.js','./station-reports.js','./pfd.js','./plant-core.js','./i18n-en.js','./vendor-docx.js','./fb-app.js','./fb-auth.js','./fb-firestore.js','./xl-import.js','./xl-station.js','./xl-meters.js','./xl-warehouse.js','./Daily-Entry-Template.xlsx',
  './manifest.json','./icon-192.png','./icon-512.png','./favicon-32.png','./apple-touch-icon.png','./report-logo.png','./banner-logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.indexOf('rostampour-unified') === 0 && k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const resClone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, resClone));
        return res;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
