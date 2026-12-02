// CuentaClara instalada en el celular o el computador (fase 18, docs/18-app-en-el-celular.md).
//
// Este service worker NO guarda tus datos ni la app en el dispositivo: todo se sigue pidiendo al
// servidor, así que siempre ves la versión publicada y tus números al día. Solo guarda una página
// «Sin conexión» para mostrarla en lugar del error del navegador cuando no hay internet.
const CACHE = 'cuentaclara-sin-conexion-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Pide la página mientras arranca el service worker (abre igual de rápido que sin él).
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  // Solo las páginas (abrir la app o recargarla). Las llamadas a /api, los scripts y las imágenes van
  // directas al servidor, sin pasar por aquí.
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        if (preloaded) return preloaded;
        return await fetch(event.request);
      } catch {
        return (await caches.match(OFFLINE_URL)) ?? Response.error();
      }
    })(),
  );
});
