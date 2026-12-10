// Service Worker демо-панели: внутри него работает сервер панели (router.mjs) с базой SQLite в WebAssembly.
// Страницы сайта приходят из data.json, состояние (база и загруженные фото) хранится в IndexedDB этого браузера.
import { putFile } from "./shims/fs.mjs";

self.importScripts("sql-wasm.js");

const SCOPE = new URL(self.registration.scope).pathname;
const SITE = SCOPE.replace(/[^/]+\/$/, "");
const net = self.fetch.bind(self);

// Интеграции панели обращаются к Telegram, Битрикс24 и amoCRM через fetch. В демо такие запросы не уходят.
self.fetch = async () => { throw new Error("в демо-версии отправка во внешние сервисы выключена"); };
// Код панели написан для Node: таймеры там умеют unref().
if (!Number.prototype.unref) Number.prototype.unref = function unref() { return this; };

/* ---------- IndexedDB ---------- */
const STORE = "state";
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("tm-panel-demo", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const request = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(request?.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
const loadState = () => idb("readonly", store => store.get("current"));
const saveState = value => idb("readwrite", store => store.put(value, "current"));

/* ---------- Запуск ---------- */
let ready = null;

async function start() {
  const [SQL, saved, data] = await Promise.all([
    // Двоичный файл SQLite передаем сами: в Service Worker нет XMLHttpRequest, которым его грузит sql.js.
    net(`${SCOPE}sql-wasm.wasm`).then(response => response.arrayBuffer()).then(wasmBinary => self.initSqlJs({ wasmBinary })),
    loadState().catch(() => null),
    net(`${SCOPE}data.json`, { cache: "no-cache" }).then(response => {
      if (!response.ok) throw new Error(`data.json: ${response.status}`);
      return response.json();
    })
  ]);
  globalThis.__tmDemo = { SQL, dbBytes: saved?.db || null };
  for (const [route, html] of Object.entries(data.pages)) putFile(`/data/base${route}index.html`, html);
  putFile("/data/base/.stamp", data.stamp);
  putFile("/repo/_taksimaniya-build/blog.json", data.blog);
  putFile("/repo/taksimaniya-demo/assets/js/cars.js", data.cars);
  for (const [file, bytes] of Object.entries(saved?.uploads || {})) putFile(`/data/uploads/${file}`, bytes);
  const router = await import("./router.mjs");
  router.init({ scope: SCOPE, site: SITE, fetch: net, fresh: !saved?.db });
  if (!saved?.db) await saveState(router.snapshot());
  return router;
}

const backend = () => ready ||= start().catch(error => { ready = null; throw error; });

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => {
  if (event.data === "claim") event.waitUntil(self.clients.claim());
});

const failed = error => new Response(JSON.stringify({ error: `Демо-версия не запустилась: ${error.message}` }), {
  status: 503, headers: { "Content-Type": "application/json; charset=utf-8" }
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  // Панель и сайт ссылаются на /assets/ от корня домена, а стенд лежит в подпапке.
  if (path.startsWith("/assets/uploads/")) {
    event.respondWith(backend().then(router => router.uploadFile(path.slice(16))).catch(() => new Response("", { status: 404 })));
    return;
  }
  if (SITE !== "/" && path.startsWith("/assets/")) {
    event.respondWith(net(new Request(SITE + path.slice(1), { headers: request.headers })));
    return;
  }

  if (!path.startsWith(SCOPE)) return;
  const rest = path.slice(SCOPE.length);
  if (/^(static\/|sql-wasm\.|data\.json|sw\.js|index\.html$)/.test(rest)) return;

  event.respondWith(backend().then(async router => {
    const response = await router.handle(request, rest, url);
    if (!["GET", "HEAD"].includes(request.method)) event.waitUntil(saveState(router.snapshot()));
    return response;
  }).catch(failed));
});
