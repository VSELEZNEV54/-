import fs from "node:fs";
import path from "node:path";

export function renderReview(site) {
  const sitemap = fs.readFileSync(path.join(site, "sitemap.xml"), "utf8");
  const urls = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), match => new URL(match[1]));
  const base = urls[0].pathname;
  const pages = urls.map(url => {
    const relative = url.pathname.slice(base.length);
    const html = fs.readFileSync(path.join(site, relative, "index.html"), "utf8");
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? url.pathname;
    return { route: `/${relative}`, title: title.replace(/\s*[—|]\s*Таксимания$/, "") };
  });

  const groups = [
    ["Главная", page => page.route === "/"],
    ["Аренда авто", page => page.route.startsWith("/arenda-avto/")],
    ["Выкуп авто", page => page.route.startsWith("/vykup-avto/")],
    ["Информация о парке", page => !/^\/(?:arenda-avto\/|vykup-avto\/|stati\/)/.test(page.route) && page.route !== "/"],
    ["Статьи", page => page.route.startsWith("/stati/")]
  ];
  const sections = groups.map(([heading, belongsToGroup]) => {
    const links = pages.filter(belongsToGroup).map(({ route, title }) =>
      `<li><a href="${route}">${title}<small>${route}</small></a></li>`
    ).join("");
    return `<section><h2>${heading}</h2><ul>${links}</ul></section>`;
  }).join("");

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Страницы для просмотра — Таксимания</title>
  <link rel="stylesheet" href="/assets/css/style.css">
  <style>
    .review { padding-block: clamp(36px, 8vw, 96px); }
    .review h1 { margin-top: 10px; }
    .review section { margin-top: 42px; }
    .review h2 { font-size: 24px; font-weight: 600; margin-bottom: 12px; }
    .review ul { list-style: none; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); }
    .review li { display: flex; }
    .review li a { display: grid; gap: 5px; width: 100%; padding: 14px 16px; border-radius: var(--r-sm); background: #fff; overflow-wrap: anywhere; }
    .review li a:hover { color: var(--orange); }
    .review small { color: var(--muted); }
  </style>
</head>
<body>
  <main class="container review">
    <p class="eyebrow">Таксимания · Локальная версия</p>
    <h1 class="h2">Все страницы сайта</h1>
    <p>Всего страниц для просмотра — ${pages.length}.</p>
    ${sections}
  </main>
</body>
</html>`;
}
