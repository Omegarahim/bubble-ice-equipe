// Service worker : garde l'appli disponible même avec un réseau faible.
// Les données (heures, planning…) viennent toujours du serveur ; seuls les fichiers de l'appli sont mis en cache.
const CACHE = "bubble-ice-v74";
const FILES = ["./", "index.html", "styles.css", "manifest.webmanifest", "js/config.js", "js/app.js", "js/util.js",
  "js/api-demo.js", "js/api-supabase.js", "js/tuto.js", "js/analyse.js", "js/ca.js", "icons/logo.png", "icons/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== "bubble-ice-open").map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Réseau d'abord, sans le cache HTTP du navigateur (sinon une ancienne version peut rester 10 min),
// et la copie locale seulement hors ligne.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.endsWith("/version.json")) return; // toujours en direct
  if (u.pathname.includes("/video/")) return; // vidéos : lecture directe (iPhone demande des morceaux du fichier)
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request)));
});

// Notifications push : affichées même quand l'appli est fermée.
self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data ? e.data.json() : {}; } catch { n = { title: "Bubble Ice", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(n.title || "Bubble Ice", {
      body: n.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: n.tag, data: { url: n.url || "#accueil" },
    }),
    // Pastille sur l'icône (iPhone : appli ajoutée à l'écran d'accueil, iOS 16.4 ou plus).
    typeof n.badge === "number" && self.navigator.setAppBadge ? self.navigator.setAppBadge(n.badge).catch(() => {}) : null,
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const hash = e.notification.data?.url || "#accueil";
  e.waitUntil((async () => {
    // L'appli lit cette adresse au démarrage (utile sur iPhone, qui rouvre parfois la page d'accueil).
    const c = await caches.open("bubble-ice-open");
    await c.put("open", new Response(JSON.stringify({ hash, at: Date.now() })));
    const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = cs.find((x) => x.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ type: "open", hash }); return w.focus(); }
    return self.clients.openWindow(new URL("./" + hash, self.registration.scope).href);
  })());
});
