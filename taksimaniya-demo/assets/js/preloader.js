/* Таксимания: экран загрузки и предзагрузка роликов.
   При первом визите показываем оранжевый экран, пока не скачаются ролик текущей страницы и еще несколько
   роликов автомобилей (до BUDGET байт, но не дольше MAX_WAIT). Остальные ролики докачиваются в фоне.
   Файлы кладем в Cache Storage, sw.js отдает их страницам моделей без повторной загрузки.
   Список роликов и размеры - в preload.json, его пишет _taksimaniya-build/build.js. */
(() => {
  "use strict";
  const CONFIG = {
    MIN_SHOW: 1600,                 // мс: столько экран виден минимум, чтобы анимация не мелькала
    MAX_WAIT: 10000,                // мс: дольше не держим, даже если сеть медленная
    BUDGET: 15 * 1024 * 1024,       // байт роликов, которые скачиваем до входа на сайт
    PARALLEL: 3,                    // одновременных загрузок, пока виден экран
    BACKGROUND_PARALLEL: 2          // одновременных загрузок в фоне
  };
  const CACHE = "tm-video";
  const FLAG = "tm-preload";

  const root = document.documentElement;
  const siteRoot = new URL("../../", document.currentScript.src);
  const overlay = document.querySelector("[data-preloader]");
  const showing = root.classList.contains("tm-preloading") && Boolean(overlay);
  const version = root.dataset.preload || "";
  const started = performance.now();
  const connection = navigator.connection || {};
  const constrained = connection.saveData || /(^|-)2g|3g/.test(connection.effectiveType || "");
  const cellular = connection.type === "cellular";
  const canCache = "caches" in window && "serviceWorker" in navigator && window.isSecureContext;

  if (canCache) {
    navigator.serviceWorker.register(new URL("sw.js", siteRoot), { scope: siteRoot.pathname }).catch(() => {});
  }

  /* ---------- Какой формат видео берет этот браузер (та же проверка, что в main.js) ---------- */
  const av1 = document.createElement("video").canPlayType('video/webm; codecs="av01.0.08M.08"') === "probably";
  const format = src => av1 ? src.replace(/\.mp4(?=\?|$)/, ".webm") : src;

  /* ---------- Экран загрузки ---------- */
  const value = overlay?.querySelector("[data-preloader-value]");
  let target = 0;
  let shown = 0;
  let finished = false;
  let timedOut = false;
  const abort = new AbortController();

  function paint() {
    shown += (target - shown) * 0.12;
    if (target - shown < 0.002) shown = target;
    overlay.style.setProperty("--p", shown.toFixed(4));
    if (value) value.textContent = String(Math.round(shown * 100));
    if (finished && shown >= 1) return setTimeout(leave, 280);
    requestAnimationFrame(paint);
  }

  function leave() {
    try { localStorage.setItem(FLAG, version); } catch { /* приватный режим */ }
    const done = () => {
      root.classList.remove("tm-preloading");
      overlay.remove();
      document.dispatchEvent(new Event("tm:preloaded"));
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      overlay.classList.add("is-leaving");
      setTimeout(done, 250);
      return;
    }
    overlay.classList.add("is-leaving");
    overlay.addEventListener("transitionend", done, { once: true });
    setTimeout(done, 1200);
  }

  function finish() {
    if (finished || !showing) return;
    const wait = Math.max(0, CONFIG.MIN_SHOW - (performance.now() - started));
    setTimeout(() => {
      finished = true;
      target = 1;
    }, wait);
  }

  if (showing) {
    requestAnimationFrame(paint);
    // Медленная сеть: пускаем на сайт, прерываем загрузку и не качаем ролики в фоне,
    // чтобы ролик страницы не скачивался дважды и не отнимал канал у остального.
    setTimeout(() => {
      if (finished) return;
      timedOut = true;
      abort.abort();
      finish();
    }, CONFIG.MAX_WAIT);
  }

  /* ---------- Какой ролик нужен этой странице (та же логика, что в main.js) ---------- */
  function pageFilm() {
    const video = document.querySelector("[data-hero-loop]");
    if (!video) return null;
    const isHome = Boolean(video.closest(".home-hero"));
    const mobile = matchMedia(isHome ? "(max-width: 760px) and (orientation: portrait)" : "(max-width: 760px)").matches;
    const portrait = video.dataset.portraitSrc && matchMedia("(max-aspect-ratio: 3/4)").matches;
    let source = video.dataset.src;
    if (mobile && video.dataset.mobileSrc) source = video.dataset.mobileSrc;
    if (portrait && !(isHome && mobile)) source = video.dataset.portraitSrc;
    return source ? new URL(format(source), location.href).href : null;
  }

  /* ---------- Загрузка в кэш с подсчетом байтов ---------- */
  async function download(url, onBytes) {
    const cache = canCache ? await caches.open(CACHE) : null;
    if (cache && await cache.match(url)) return true;
    const response = await fetch(url, { credentials: "same-origin", signal: abort.signal });
    if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
    const reader = response.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      chunks.push(chunk);
      onBytes(chunk.byteLength);
    }
    if (cache) {
      const blob = new Blob(chunks, { type: response.headers.get("Content-Type") || "video/mp4" });
      await cache.put(url, new Response(blob, { headers: { "Content-Type": blob.type, "Content-Length": String(blob.size) } }));
    }
    return false;
  }

  async function run(queue, parallel, onBytes) {
    const worker = async () => {
      while (queue.length && !abort.signal.aborted) {
        const [url] = queue.shift();
        try { await download(url, onBytes); } catch { /* ролик подгрузится обычным способом */ }
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
  }

  async function start() {
    const manifest = await fetch(new URL("preload.json", siteRoot), { cache: "no-cache" }).then(r => r.json());
    const variant = matchMedia("(max-aspect-ratio: 3/4)").matches ? manifest.portrait : manifest.wide;
    // Строка списка: [путь к .mp4, размер .mp4, размер .webm].
    const all = variant.map(([path, mp4, webm]) => [new URL(format(path), siteRoot).href, av1 ? webm : mp4]);

    // Удаляем из кэша ролики, которых больше нет в списке (сменилась версия файла).
    if (canCache) {
      const known = new Set([...manifest.wide, ...manifest.portrait].map(([path]) => new URL(format(path), siteRoot).href));
      const cache = await caches.open(CACHE);
      for (const request of await cache.keys()) if (!known.has(request.url)) cache.delete(request);
    }

    const current = pageFilm();
    const ordered = [...all.filter(([url]) => url === current), ...all.filter(([url]) => url !== current)];
    const cached = canCache ? await caches.open(CACHE).then(cache => Promise.all(ordered.map(([url]) => cache.match(url)))) : [];
    const pending = ordered.filter((_, i) => !cached[i]);

    // Что скачиваем, пока виден экран: ролик страницы и следующие в пределах бюджета.
    const blocking = [];
    let budget = 0;
    for (const item of pending) {
      const isCurrent = item[0] === current;
      if (!isCurrent && (constrained || budget + item[1] > CONFIG.BUDGET)) break;
      blocking.push(item);
      budget += item[1];
    }
    const rest = pending.slice(blocking.length);

    if (showing) {
      let loaded = 0;
      const total = blocking.reduce((sum, [, size]) => sum + size, 0) || 1;
      await run([...blocking], CONFIG.PARALLEL, bytes => {
        loaded += bytes;
        if (!finished) target = Math.min(0.97, loaded / total);
      });
      finish();
    } else {
      // Ролик этой страницы уже качает сам плеер, второй раз его не тянем.
      rest.unshift(...blocking.filter(([url]) => url !== current));
    }

    // Фон: без экономии трафика и не на мобильной сети.
    if (!timedOut && !constrained && !cellular && canCache) await run(rest, CONFIG.BACKGROUND_PARALLEL, () => {});
  }

  start().catch(() => finish());
})();
