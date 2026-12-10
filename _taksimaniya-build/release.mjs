// Индексируемая сборка для основного домена в dist/. Папка taksimaniya-demo остаётся стендом с noindex.
import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { PRODUCTION_ORIGIN } = require("./seo.js");
const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");

rmSync(dist, { recursive: true, force: true });
cpSync(path.join(root, "taksimaniya-demo"), dist, { recursive: true, filter: src => path.basename(src) !== ".DS_Store" });
execFileSync(process.execPath, [path.join(import.meta.dirname, "build.js")], {
  stdio: "inherit",
  env: { ...process.env, TAXIMANIA_OUT: "dist", TAXIMANIA_SITE_URL: process.env.TAXIMANIA_SITE_URL || PRODUCTION_ORIGIN }
});
console.log(`Релиз готов: ${path.relative(root, dist)}/. Правила nginx: deploy/nginx/.`);
