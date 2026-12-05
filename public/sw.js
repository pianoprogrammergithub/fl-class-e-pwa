const CACHE_NAME = 'fl-class-e-pwa-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './signs/stop_octagon.svg',
  './signs/yield_triangle.svg',
  './signs/no_passing_pennant.svg',
  './signs/school_pentagon.svg',
  './signs/rr_round_advance.svg',
  './signs/rr_crossbuck.svg',
  './signs/do_not_enter.svg',
  './signs/wrong_way.svg',
  './signs/red_lane_reflectors.svg',
  './signs/no_u_turn.svg',
  './signs/no_left_turn.svg',
  './signs/keep_right.svg',
  './signs/divided_highway_begins.svg',
  './signs/divided_highway_ends.svg',
  './signs/slippery_when_wet.svg',
  './signs/merge_ahead.svg',
  './signs/added_lane.svg',
  './signs/lane_ends_right.svg',
  './signs/low_clearance.svg',
  './signs/winding_road.svg',
  './signs/stop_ahead.svg',
  './signs/signal_ahead.svg',
  './signs/orange_work_zone.svg',
  './signs/roundabout_sign.svg',
  './signs/two_way_traffic.svg',
  './signs/disabled_parking_blue.svg',
  './signs/lane_signal_red_x.svg',
  './signs/lane_signal_yellow_x.svg',
  './signs/flashing_yellow_arrow.svg',
  './signs/pavement_yellow_center.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== 'basic') {
            return response;
          }
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          return response;
        })
        .catch(() => {
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
    })
  );
});
