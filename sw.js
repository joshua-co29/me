// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu Progressive Web App (PWA) Service Worker
// Pre-caches static shell assets and uses network-first with cache fallback
// ─────────────────────────────────────────────────────────────────────────────
const CACHE_NAME = 'sentinel-edu-v7';
const CORE_SHELL_ASSETS = [
    './',
    './index.html',
    './login.html',
    './dashboard.html',
    './engine.html',
    './students.html',
    './incidents.html',
    './schools.html',
    './leaderboard.html',
    './participation-points.html',
    './teacher-dashboard.html',
    './dean-dashboard.html',
    './counselor-dashboard.html',
    './principal-dashboard.html',
    './auth.js',
    './js/live-sync.js',
    './js/pdf-dossier.js',
    './js/login.js',
    './js/dashboard.js',
    './js/students.js',
    './js/incidents.js',
    './js/schools.js',
    './js/leaderboard.js',
    './js/participation-points.js',
    './js/teacher-dashboard.js',
    './js/dean-dashboard.js',
    './js/counselor-dashboard.js',
    './js/principal-dashboard.js',
    './data/seed.js',
    './config/matrixWeights.js',
    './style/style.css',
    './style/common.css',
    './style/dashboard.css',
    './style/teacher.css',
    './style/dean-counselor.css',
    './style/directories.css',
    './style/profile.css',
    './style/auth.css',
    './manifest.json'
];

// Install: pre-cache core shell pages and scripts
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_SHELL_ASSETS)).catch(() => null)
    );
    self.skipWaiting();
});

// Activate: evict outdated cache versions immediately
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // Never cache or spoof API / health endpoints in the Service Worker
    if (url.pathname.startsWith('/api/')) return;

    // Network-first for all same-origin GET requests; cache fallback when offline
    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
    );
});

