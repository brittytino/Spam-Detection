/* Offline support and the Android share sheet. FILES and VERSION are filled in by vite.config.ts. */
/* global self, caches, fetch, Response, URL */
const VERSION = "__VERSION__";
const FILES = ["__FILES__"];
const APP = `app-${VERSION}`;
const READER = "reader-v7"; // Text-reader files are large and only fetched once someone scans an image.

self.addEventListener("install", (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES))));
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![APP, READER, "shared"].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

async function receiveShare(request) {
  const form = await request.formData();
  const cache = await caches.open("shared");
  const image = form.get("image");
  const text = [form.get("title"), form.get("text"), form.get("url")].filter(Boolean).join("\n");
  if (image && image.size) await cache.put("/shared-image", new Response(image, { headers: { "content-type": image.type } }));
  if (text) await cache.put("/shared-text", new Response(text));
  return Response.redirect("/scan?shared=1", 303);
}

const cacheFirst = async (name, request) => {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(name)).put(request, res.clone());
  return res;
};

self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === "POST" && url.pathname === "/share") return e.respondWith(receiveShare(request));
  if (request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") return e.respondWith(fetch(request).catch(() => caches.match("/index.html")));
  if (url.pathname.startsWith("/ocr/")) return e.respondWith(cacheFirst(READER, request));
  if (url.pathname.startsWith("/assets/")) return e.respondWith(cacheFirst(APP, request));
  e.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()));
});
