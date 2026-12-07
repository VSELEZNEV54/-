import { catalogPath, legacyPage, oldCatalog, redirects } from "../lib/legacy.js";
import { sitePath } from "../lib/site-path.js";

export function getStaticPaths() {
  const files = { ...redirects, [oldCatalog]: catalogPath };
  return Object.entries(files).filter(([path]) => path.endsWith(".html")).map(([route, to]) => ({
    params: { alias: route.slice(1, -5) }, props: { route, to }
  }));
}

export function GET({ props: { route, to } }) {
  return new Response(legacyPage(route, sitePath(to), sitePath("/")), {
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}
