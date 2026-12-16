// Sunday System offline cache. release.py stamps VERSION; a new VERSION makes phones download everything fresh.
const VERSION = "d31f51cbbe";
const CACHE = "sunday-" + VERSION;
const SHELL = ["./", "./index.html", "./css/app.css", "./js/config.js", "./js/backend.js", "./js/store.js", "./js/app.js", "./js/shell.js", "./manifest.webmanifest",
  "./icons/icon-180.png", "./icons/icon-512.png", "./fonts/familjen-grotesk-latin.woff2", "./fonts/atkinson-next-latin.woff2"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Supabase calls go straight to the network
  const root = new URL("./", self.location).pathname, rest = url.pathname.slice(root.length);
  if (url.pathname.indexOf(root) !== 0) return;
  // the page and the weekly plans: network first (so a new plan shows up at once), cache when offline
  if (req.mode === "navigate" || rest.indexOf("plans/") === 0) {
    const key = req.mode === "navigate" ? "./index.html" : req;
    e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; })
      .catch(() => caches.match(key, {ignoreSearch: true}).then(hit => hit || new Response("", {status: 504}))));
    return;
  }
  e.respondWith(caches.match(req, {ignoreSearch: true}).then(hit => hit || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; })));
});
