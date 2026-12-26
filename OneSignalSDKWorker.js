importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

// ---- Hermes offline support ----
const SHELL = "hermes-shell-v1", MEDIA = "hermes-media-v1";
const isLibrary = u => u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com" || (u.hostname === "www.gstatic.com" && u.pathname.startsWith("/firebasejs/"));
const isMedia = u => u.hostname.endsWith(".supabase.co") && u.pathname.includes("/storage/v1/object/public/");
const isOwn = u => u.origin === self.location.origin && !u.pathname.startsWith("/api/") && !/Worker\.js$/.test(u.pathname);

async function fetchAndKeep(name, url, request) {
  const res = await fetch(request);
  if (res.status === 200) {
    const cache = await caches.open(name);
    await cache.put(url, res.clone()).catch(() => {});
    if (name === MEDIA) { const keys = await cache.keys(); await Promise.all(keys.slice(0, Math.max(0, keys.length - 300)).map(k => cache.delete(k))); }
  }
  return res;
}
const saved = url => caches.match(url, { ignoreVary: true });

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => {
  const list = e.data && e.data.hermesSave; if (!list) return;
  e.waitUntil(Promise.all([...new Set(list)].map(async href => {
    const u = new URL(href, self.location.origin);
    if ((isOwn(u) || isLibrary(u)) && !(await saved(u.href))) await fetchAndKeep(SHELL, u.href, new Request(u.href, { mode: "cors" })).catch(() => {});
  })));
});
self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || req.headers.has("range")) return;
  if (isOwn(u)) {
    // newest version when online, saved copy when offline or very slow
    const key = req.mode === "navigate" ? self.location.origin + "/" : u.href;
    const fresh = fetchAndKeep(SHELL, key, req);
    e.waitUntil(fresh.catch(() => {}));
    e.respondWith((async () => {
      const old = await saved(key);
      if (!old) return fresh;
      return Promise.race([fresh, new Promise(r => setTimeout(() => r(old), 3500))]).then(r => (r.ok ? r : old)).catch(() => old);
    })());
  } else if (isLibrary(u)) {
    e.respondWith(saved(u.href).then(old => old || fetchAndKeep(SHELL, u.href, new Request(u.href, { mode: "cors" }))));
  } else if (isMedia(u)) {
    e.respondWith(saved(u.href).then(old => old || fetchAndKeep(MEDIA, u.href, new Request(u.href, { mode: "cors" }))));
  }
});
