// Only cache public, same-origin release files. Never store requests at runtime.
const prefix = 'venture-empire-shell-';
const version = prefix + '2';
const url = path => new URL(path, self.registration.scope).href;
const files = [
    "index.html",
    "landing.html",
    "privacy.html",
    "features.html",
    "expansions.html",
    "style.css?v=expansion9",
    "analytics-consent.css?v=1",
    "analytics-consent.js?v=2",
    "app.webmanifest",
    "icon-192.png",
    "icon-512.png",
    "icon-180.png",
    "mobile.js",
    "expansion-catalog.js?v=expansion9",
    "simulation.js?v=teamSharing1",
    "expansion-access.js?v=teamSharing1",
    "trends.js?v=indigoPalette1",
    "growth.js?v=teamSharing1",
    "strategy.js?v=branchFunds1",
    "stocks.js?v=branchFunds1",
    "locations.js?v=teamSharing1",
    "coop.js?v=teamSharing1",
    "market-export.js?v=marketValue1",
    "market.js?v=marketValue1",
    "studio.js?v=1.0.1",
    "public-businesses.js?v=security10",
    "cloud-saves.js?v=snapshot1",
    "career.js?v=teamSharing1",
    "script.js?v=security11",
    "venturely.css?v=darkgreen6"
].map(url);
self.addEventListener('install', event => {
    event.waitUntil(caches.open(version).then(cache =>
        cache.addAll(files.map(path => new Request(path, {cache:'reload',credentials:'omit',redirect:'error'})))));
});
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key.startsWith(prefix) && key !== version) await caches.delete(key);
        }
        await self.clients.claim();
    })());
});
self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET' || req.headers.has('authorization')) return;
    const path = new URL(req.url);
    path.hash = '';
    let key = path.href;
    if (req.mode === 'navigate' && ['', '?practice=1', '?practice=0'].includes(path.search)) {
        path.search = '';
        if ([url('./'), url('index.html')].includes(path.href)) key = url('index.html');
    }
    if (!files.includes(key)) return;
    event.respondWith(fetch(req).catch(async () => {
        const cache = await caches.open(version);
        return await cache.match(key) || Response.error();
    }));
});
