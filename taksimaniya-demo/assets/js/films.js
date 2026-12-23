/* Таксимания: фоновая загрузка роликов.
   Сайт открывается сразу с обложкой, ролик страницы подключает main.js после ее загрузки.
   Здесь на компьютере по одному докачиваются ролики остальных страниц, чтобы они включались без ожидания.
   На телефоне, в режиме экономии трафика и на медленной сети ничего лишнего не качаем.
   Файлы кладем в Cache Storage, sw.js отдает их страницам. Список роликов - в preload.json, его пишет build.js. */
(() => {
  "use strict";
  const CACHE = "tm-video";
  const DELAY = 4000; // мс после загрузки страницы: сначала картинки, шрифты и ролик самой страницы
  const siteRoot = new URL("../../", document.currentScript.src);
  if (!("caches" in window) || !("serviceWorker" in navigator) || !window.isSecureContext) return;

  const connection = navigator.connection || {};
  const light = !matchMedia("(hover: hover) and (pointer: fine)").matches
    || connection.saveData || /(^|-)2g|3g/.test(connection.effectiveType || "");

  // Раньше ролики копились и на телефонах: освобождаем место и отключаем обработчик.
  async function cleanUp() {
    if (!await caches.has(CACHE)) return;
    await caches.delete(CACHE);
    const registration = await navigator.serviceWorker.getRegistration(siteRoot);
    if (registration?.active?.scriptURL === new URL("sw.js", siteRoot).href) await registration.unregister();
  }

  // Какой формат видео берет этот браузер (та же проверка, что в main.js).
  const av1 = document.createElement("video").canPlayType('video/webm; codecs="av01.0.08M.08"') === "probably";
  const filmUrl = path => new URL(av1 ? path.replace(/\.mp4(?=\?|$)/, ".webm") : path, siteRoot).href;

  async function start() {
    if (light) return cleanUp();
    await navigator.serviceWorker.register(new URL("sw.js", siteRoot), { scope: siteRoot.pathname });
    const manifest = await fetch(new URL("preload.json", siteRoot), { cache: "no-cache" }).then(response => response.json());
    const cache = await caches.open(CACHE);

    // Удаляем ролики, которых больше нет в списке (сменилась версия файла).
    const known = new Set([...manifest.wide, ...manifest.portrait].map(([path]) => filmUrl(path)));
    for (const request of await cache.keys()) if (!known.has(request.url)) await cache.delete(request);

    const films = matchMedia("(max-aspect-ratio: 3/4)").matches ? manifest.portrait : manifest.wide;
    for (const [path] of films) {
      const url = filmUrl(path);
      if (await cache.match(url)) continue;
      const response = await fetch(url, { credentials: "same-origin", priority: "low" });
      if (response.status === 200) await cache.put(url, response);
    }
  }

  const later = () => setTimeout(() => start().catch(() => { /* ролик загрузится обычным способом */ }), DELAY);
  if (document.readyState === "complete") later();
  else addEventListener("load", later, { once: true });
  try { localStorage.removeItem("tm-preload"); } catch { /* приватный режим */ }
})();
