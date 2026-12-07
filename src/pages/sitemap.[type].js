import { deployment } from "../lib/deployment.js";
import { pages } from "../lib/pages.js";

export function getStaticPaths() {
  return import.meta.env.PROD && deployment.release ? [{ params: { type: "xml" } }] : [];
}

export function GET({ site }) {
  const locations = Array.from(pages.keys(), route => `  <url><loc>${new URL(route, site).href}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations.join("\n")}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" }
  });
}
