// Service worker: najpierw sieć (świeże przepisy i kod), a bez połączenia - kopia z pamięci podręcznej.
const CACHE_NAME = 'planner-v78';
const APP_SHELL = [
  'index.html',
  'app-settings.html',
  'app-recipes.html',
  'app-measurements.html',
  'app-trainings.html',
  'app-dietitian.html',
  'app-all.html',
  'manifest.webmanifest',
  'static/js/backup.js',
  'static/js/files.js',
  'static/js/core.js',
  'static/js/substitutes.js',
  'static/js/recipe-import.js',
  'static/js/sync.js',
  'static/measurements.css',
  'static/module-nav.css',
  'static/js/measurements-data.js',
  'static/js/measurements.js',
  'static/js/settings.js',
  'static/js/meal-push.js',
  'static/js/trainings.js',
  'static/js/dietitian-excel.js',
  'static/js/dietitian.js',
  'static/js/send-reminder.js',
  'static/js/health.js',
  'static/js/overview.js',
  'static/js/all-modules.js',
  'static/js/activity.js',
  'static/js/strava.js',
  'static/js/calories.js',
  'static/js/app.js',
  'static/js/recipe-editor.js',
  'static/js/pdf-import.js',
  'static/vendor/pdfjs/pdf.min.js',
  'static/vendor/pdfjs/pdf.worker.min.js',
  // Bez data/recipes-index.js - nie ma go w repozytorium (same dane), a brak pliku przerwałby instalację.
  // Trafia do pamięci podręcznej przy pierwszym wczytaniu (obsługa fetch niżej).
  'static/icon.svg',
  'static/icon-180.png',
  'static/icon-recipes.svg',
  'static/icon-trainings.svg',
  'static/icon-measurements.svg',
  'static/icon-dietitian.svg',
  'static/icon-settings.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('planner-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Przypomnienie o posiłku (automat z tools/przypomnienia). Nowe zastępuje poprzednie.
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data?.json() || {}; } catch { /* pusta albo obca treść: zostaje ogólny tekst */ }
  event.waitUntil(self.registration.showNotification(String(message.title || 'Hej, czas na posiłek!'), {
    body: String(message.body || ''), icon: 'static/icon-180.png', tag: 'posilek', lang: 'pl'
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([page]) => {
    if (!page) return self.clients.openWindow('app-recipes.html');
    return page.focus().then(focused => /app-recipes\.html/.test(page.url) ? focused : focused.navigate('app-recipes.html'));
  }));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    // no-cache: zawsze pytamy serwer o aktualną wersję (stary HTML z nowym JS psułby aplikację po aktualizacji).
    fetch(event.request, { cache: 'no-cache' })
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
