/* Chantis Farm – Service Worker: App-Dateien offline verfügbar. */
var CACHE = 'chantis-farm-v13';
var DATEIEN = [
  './',
  'index.html',
  'style.css',
  'logik.js',
  'three.min.js',
  'szene3d.js',
  'app.js',
  'manifest.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', function (ereignis) {
  ereignis.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(DATEIEN.map(function (d) {
        return new Request(d, { cache: 'reload' });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (ereignis) {
  ereignis.waitUntil(
    caches.keys().then(function (namen) {
      return Promise.all(namen.map(function (name) {
        if (name !== CACHE) return caches.delete(name);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (ereignis) {
  if (ereignis.request.method !== 'GET') return;
  ereignis.respondWith(
    caches.match(ereignis.request, { ignoreSearch: true }).then(function (treffer) {
      if (treffer) return treffer;
      return fetch(ereignis.request).then(function (antwort) {
        var kopie = antwort.clone();
        caches.open(CACHE).then(function (cache) { cache.put(ereignis.request, kopie); });
        return antwort;
      });
    })
  );
});
