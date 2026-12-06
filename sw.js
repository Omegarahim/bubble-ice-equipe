// Service worker : garde l'appli disponible même avec un réseau faible.
// Les données (heures, planning…) viennent toujours du serveur ; seuls les fichiers de l'appli sont mis en cache.
const CACHE = "bubble-ice-v12";
const FILES = ["./", "index.html", "styles.css", "manifest.webmanifest", "js/config.js", "js/app.js", "js/util.js",
  "js/api-demo.js", "js/api-supabase.js", "icons/logo.png", "icons/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Réseau d'abord, sans le cache HTTP du navigateur (sinon une ancienne version peut rester 10 min),
// et la copie locale seulement hors ligne.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.endsWith("/version.json")) return; // toujours en direct
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
