const CACHE_NAME = 'fl-class-e-pwa-v6';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './signs/added_lane.svg',
  './signs/advisory_exit_speed.svg',
  './signs/bicycle_crossing.svg',
  './signs/bump_ahead.svg',
  './signs/cattle_crossing.svg',
  './signs/chevron_alignment.svg',
  './signs/crossroad_ahead.svg',
  './signs/curve_right.svg',
  './signs/dead_end_sign.svg',
  './signs/deer_crossing.svg',
  './signs/detour_orange.svg',
  './signs/dip_ahead.svg',
  './signs/disabled_parking_blue.svg',
  './signs/divided_highway_begins.svg',
  './signs/divided_highway_ends.svg',
  './signs/do_not_block_intersection.svg',
  './signs/do_not_enter.svg',
  './signs/do_not_pass.svg',
  './signs/drawbridge_ahead.svg',
  './signs/end_road_work.svg',
  './signs/evacuation_route.svg',
  './signs/express_lanes_purple_green.svg',
  './signs/flagger_ahead.svg',
  './signs/flashing_red_light.svg',
  './signs/flashing_yellow_arrow.svg',
  './signs/flashing_yellow_light.svg',
  './signs/florida_state_road.svg',
  './signs/green_left_arrow.svg',
  './signs/guide_green_exit.svg',
  './signs/hospital_blue_h.svg',
  './signs/hov_lane_diamond.svg',
  './signs/interstate_shield.svg',
  './signs/keep_left_sign.svg',
  './signs/keep_right.svg',
  './signs/lane_ends_right.svg',
  './signs/lane_signal_flashing_yellow_x.svg',
  './signs/lane_signal_green_arrow.svg',
  './signs/lane_signal_red_x.svg',
  './signs/lane_signal_yellow_x.svg',
  './signs/left_lane_must_turn_left.svg',
  './signs/low_clearance.svg',
  './signs/low_shoulder.svg',
  './signs/merge_ahead.svg',
  './signs/minimum_speed_40.svg',
  './signs/move_over_sign.svg',
  './signs/narrow_bridge.svg',
  './signs/no_bicycles.svg',
  './signs/no_left_turn.svg',
  './signs/no_outlet_sign.svg',
  './signs/no_parking_symbol.svg',
  './signs/no_passing_pennant.svg',
  './signs/no_pedestrians_symbol.svg',
  './signs/no_right_turn.svg',
  './signs/no_trucks.svg',
  './signs/no_turn_on_red.svg',
  './signs/no_u_turn.svg',
  './signs/object_marker_striped.svg',
  './signs/one_lane_bridge.svg',
  './signs/one_way_arrow.svg',
  './signs/orange_work_zone.svg',
  './signs/pass_with_care.svg',
  './signs/pavement_bike_lane_marking.svg',
  './signs/pavement_broken_white.svg',
  './signs/pavement_double_solid_yellow.svg',
  './signs/pavement_double_white_express.svg',
  './signs/pavement_ends.svg',
  './signs/pavement_hov_diamond_marking.svg',
  './signs/pavement_railroad_rxr.svg',
  './signs/pavement_sharrow_marking.svg',
  './signs/pavement_solid_broken_yellow.svg',
  './signs/pavement_solid_white.svg',
  './signs/pavement_stop_line_crosswalk.svg',
  './signs/pavement_yellow_center.svg',
  './signs/pavement_yield_triangles.svg',
  './signs/pedestrian_crossing.svg',
  './signs/pedestrian_dont_walk_hand.svg',
  './signs/pedestrian_walk_signal.svg',
  './signs/recreation_brown.svg',
  './signs/red_lane_reflectors.svg',
  './signs/red_left_arrow.svg',
  './signs/reverse_curve.svg',
  './signs/reverse_turn.svg',
  './signs/right_lane_must_turn_right.svg',
  './signs/road_closed_ahead.svg',
  './signs/roundabout_sign.svg',
  './signs/rr_crossbuck.svg',
  './signs/rr_multiple_tracks.svg',
  './signs/rr_round_advance.svg',
  './signs/school_crossing_arrow.svg',
  './signs/school_pentagon.svg',
  './signs/school_speed_limit_20.svg',
  './signs/service_blue_gas_food.svg',
  './signs/sharp_turn_right.svg',
  './signs/shoulder_work_orange.svg',
  './signs/side_road_ahead.svg',
  './signs/signal_ahead.svg',
  './signs/slippery_when_wet.svg',
  './signs/slow_moving_vehicle.svg',
  './signs/slower_traffic_keep_right.svg',
  './signs/soft_shoulder.svg',
  './signs/speed_limit_55.svg',
  './signs/speed_zone_ahead.svg',
  './signs/steady_green_light.svg',
  './signs/steady_red_light.svg',
  './signs/steady_yellow_arrow.svg',
  './signs/steady_yellow_light.svg',
  './signs/steep_hill_grade.svg',
  './signs/stop_ahead.svg',
  './signs/stop_octagon.svg',
  './signs/sunpass_toll_only.svg',
  './signs/t_intersection.svg',
  './signs/two_way_left_turn_only.svg',
  './signs/two_way_traffic.svg',
  './signs/uneven_lanes.svg',
  './signs/us_route_shield.svg',
  './signs/winding_road.svg',
  './signs/wrong_way.svg',
  './signs/y_intersection.svg',
  './signs/yield_ahead.svg',
  './signs/yield_triangle.svg',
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

  if (event.request.mode === 'navigate') {
    const indexUrl = new URL('./index.html', self.registration.scope).href;
    event.respondWith(
      caches.match(event.request).then((cachedNav) => {
        if (cachedNav) return cachedNav;
        return fetch(event.request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              const clone = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(indexUrl, clone));
            }
            return response;
          })
          .catch(() =>
            caches.match(indexUrl).then((cachedIndex) => cachedIndex || caches.match('./'))
          );
      })
    );
    return;
  }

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
        .catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
    })
  );
});
