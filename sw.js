// Service worker: makes OpenDorf installable and playable offline: alone, in the sandbox or
// together on one device. Online rooms need the Lilienstern game server, and a connection.
//
// Code and data are fetched from the network first, so a new deploy shows up on the next load,
// and fall back to the cache when offline. Models, textures and sounds rarely change and are
// served from the cache first. Other sites (Google Fonts, the Lilienstern game server, Badge
// Collector, Wavedash) and non-GET requests are never touched.
// The page lists, once the game has loaded, every file it fetched before this worker took over
// (js/install.js), and they are kept too: after one visit the whole game is here.

const BUILD = '__BUILD__';            // replaced with the commit id when deploying
const CACHE = `opendorf-${BUILD}`;
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'achievements.json', 'js/main.js',
  'js/view.js', 'js/shore.js', 'js/rules.js', 'js/tiles.js', 'js/geojson.js', 'js/geo.js', 'js/saves.js', 'js/foundry.js', 'js/ofm-scene.js',
  'js/net.js', 'js/wavedash.js', 'js/install.js', 'vendor/three.module.min.js',
  'vendor/jsm/loaders/GLTFLoader.js', 'vendor/jsm/utils/BufferGeometryUtils.js',
  'vendor/openachievements/openachievements.js', 'vendor/openachievements/openachievements.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];
const STATIC = /\.(glb|gltf|bin|png|jpe?g|webp|ogg|mp3|wav|ttf|woff2?)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('opendorf-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const inScope = (url) => {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !inScope(url)) return;
  event.respondWith(STATIC.test(url.pathname) ? cacheFirst(req) : networkFirst(req));
});

// The files the page loaded before this worker controlled it (see js/install.js).
self.addEventListener('message', (event) => {
  const urls = event.data && event.data.keep;
  if (!Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const todo = urls.filter((u) => typeof u === 'string' && inScope(new URL(u)));
    const next = async () => {
      for (let u = todo.pop(); u; u = todo.pop()) {
        try {
          if (await cache.match(u)) continue;
          const res = await fetch(u);
          if (res.ok && res.type === 'basic') await cache.put(u, res);
        } catch { /* it will be cached when it is next used */ }
      }
    };
    await Promise.all([next(), next(), next(), next(), next(), next()]);
  })());
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || refresh(req);
}

async function networkFirst(req) {
  try {
    return await refresh(req);
  } catch (err) {
    // Pages are opened with query strings (?seed=…, ?join=…, ?mode=…); any copy of the page will do.
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}

async function refresh(req) {
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}
