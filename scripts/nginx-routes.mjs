import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { classes } from "../src/data/cars.js";
import { catalogPath, redirects } from "../src/lib/legacy.js";

const sitemap = readFileSync("dist-release/sitemap.xml", "utf8");
const routes = new Set(Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => new URL(url).pathname));
const redirectsForNginx = new Map();

for (const [from, to] of Object.entries(redirects)) {
  if (routes.has(from) || !routes.has(to)) throw new Error(`Некорректное перенаправление: ${from} → ${to}`);
  redirectsForNginx.set(from, to);
  if (!from.endsWith(".html")) {
    redirectsForNginx.set(from.endsWith("/") ? from.slice(0, -1) : `${from}/`, to);
    redirectsForNginx.set(`${from.replace(/\/$/, "")}/index.html`, to);
  }
}
for (const route of routes) {
  if (route !== "/") redirectsForNginx.set(route.endsWith("/") ? route.slice(0, -1) : `${route}/`, route);
  redirectsForNginx.set(`${route.replace(/\/$/, "")}/index.html`, route);
}

const mapEntries = [...redirectsForNginx].map(([from, to]) => `    ${from} ${to};`).join("\n");
const classEntries = Object.entries(classes).map(([id, tariff]) => `    ${id} ${tariff.url};`).join("\n");
const config = `# Сгенерировано из карты сайта и старых адресов командой npm run build:release.
map $request_uri $taximania_path {
    ~^([^?]+) $1;
}
map $taximania_path $taximania_redirect {
    default "";
${mapEntries}
}
map $arg_class $taximania_rental {
    default ${catalogPath};
${classEntries}
}
map $arg_format $taximania_catalog {
    default $taximania_rental;
    buyout /vykup-avto/;
}
`;

mkdirSync("dist-nginx", { recursive: true });
writeFileSync("dist-nginx/routes.conf", config);
console.log(`Релиз: ${routes.size} канонических страниц и ${redirectsForNginx.size} правил перенаправления.`);
