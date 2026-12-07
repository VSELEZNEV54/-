import { cars, carUrl, classes } from "../data/cars.js";

export const redirects = {
  "/contact": "/kontakty/",
  "/stati/": "/blog",
  "/stati/arenda-ili-vykup/": "/blog/arenda-ili-vykup",
  "/stati/kak-ustroen-vykup/": "/blog/kak-rabotaet-arenda-s-vykupom",
  "/stati/komu-podoydet-vykup/": "/blog/komu-podhodit-vykup",
  "/test": "/",
  "/page68789129.html": "/",
  "/page72204317.html": "/",
  "/page86379026.html": "/",
  "/t/tproduct/389378654861-dongfeng-shine-max": "/arenda-avto/dongfeng-shine-max/",
  "/tpost/no1ilmrmt1-otziv-1": "/otzyvy/",
  ...Object.fromEntries(Object.values(classes).map(tariff => [`/tarif-${tariff.url.split("/").at(-2)}.html`, tariff.url])),
  ...Object.fromEntries(cars.map(car => [`/avto-${car.id}.html`, carUrl(car)]))
};

export const oldCatalog = "/avtopark.html";
export const catalogPath = "/arenda-avto/";

export function legacyRedirect(route, target, base) {
  if (route !== oldCatalog) return `location.replace(${JSON.stringify(target)} + location.search + location.hash);`;

  const models = Object.fromEntries(cars.map(car => [car.id, {
    rent: car.rent ? carUrl(car, "rent") : null,
    buyout: car.buyout.length ? carUrl(car, "buyout") : null
  }]));
  const tariffs = Object.fromEntries(Object.entries(classes).map(([key, tariff]) => [key, tariff.url]));
  return `
    const params = new URLSearchParams(location.search);
    const buyout = params.get("format") === "buyout";
    const classId = params.get("class");
    const model = location.hash.startsWith("#car-") ? location.hash.slice(5) : "";
    const models = ${JSON.stringify(models)};
    const tariffs = ${JSON.stringify(tariffs)};
    const match = Object.hasOwn(models, model) && models[model];
    const selected = match && (buyout ? match.buyout || match.rent : match.rent || match.buyout);
    const catalog = buyout ? "/vykup-avto/" : Object.hasOwn(tariffs, classId) ? tariffs[classId] : ${JSON.stringify(catalogPath)};
    const target = new URL(${JSON.stringify(base)} + (selected || catalog).slice(1), location.origin);
    params.delete("format");
    params.delete("class");
    target.search = params;
    if (!selected) target.hash = location.hash;
    location.replace(target.href);
  `;
}

export function legacyPage(route, target, base) {
  const redirect = legacyRedirect(route, target, base);
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="robots" content="noindex, follow">
  <title>Новый адрес страницы — Таксимания</title><script>${redirect}</script></head>
  <body><p><a href="${target}">Перейти на новый адрес</a></p></body></html>`;
}
