import { defineConfig } from "astro/config";
import { deployment, siteBase } from "./src/lib/deployment.js";

export default defineConfig({
  output: "static",
  outDir: deployment.release ? "./dist-release" : "./dist",
  site: deployment.origin,
  base: siteBase,
  trailingSlash: "ignore",
  server: { host: "127.0.0.1", port: Number(process.env.PORT || 8766) }
});
