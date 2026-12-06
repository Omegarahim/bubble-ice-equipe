// Service worker : garde l'appli disponible même avec un réseau faible.
// Les données (heures, planning…) viennent toujours du serveur ; seuls les fichiers de l'appli sont mis en cache.
const CACHE = "bubble-ice-v2";
const FILES = ["./", "index.html", "styles.css", "manifest.webmanifest", "js/config.js", "js/app.js", "js/util.js",
  "js/api-demo.js", "js/api-supabase.js", "icons/icon.svg", "icons/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Réseau d'abord (pour toujours avoir la dernière version), cache si hors ligne.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request)));
});
