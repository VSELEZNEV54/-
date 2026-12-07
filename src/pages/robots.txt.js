import { deployment } from "../lib/deployment.js";

export function GET({ site }) {
  const sitemap = import.meta.env.PROD && deployment.release ? `\nSitemap: ${new URL("/sitemap.xml", site).href}\n` : "";
  return new Response(`User-agent: *\nAllow: /\n${sitemap}`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}
