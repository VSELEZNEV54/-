/* Таксимания: Service Worker для роликов. Отдает видео из Cache Storage, которое заполняет assets/js/preloader.js.
   Видео запрашивается кусками (Range), поэтому из полного файла в кэше вырезаем нужный диапазон и отвечаем 206. */
const CACHE = "tm-video";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

function rangeResponse(blob, header, type) {
  const size = blob.size;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (match[1]) {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  } else {
    start = Math.max(size - Number(match[2]), 0);
    end = size - 1;
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": type,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes"
    }
  });
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || !new URL(request.url).pathname.includes("/assets/video/")) return;
  event.respondWith((async () => {
    const cached = await caches.open(CACHE).then(cache => cache.match(request.url));
    if (!cached) return fetch(request);
    const range = request.headers.get("range");
    if (!range) return cached;
    const type = cached.headers.get("Content-Type") || "video/mp4";
    const blob = await cached.blob();
    return rangeResponse(blob, range, type) || new Response(blob, { headers: { "Content-Type": type, "Accept-Ranges": "bytes" } });
  })());
});
