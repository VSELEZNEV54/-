// Настройки админки. Секретный адрес панели и прочее, что не должно попасть в git, лежит в admin/data/config.json.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const DATA = path.resolve(process.env.TM_ADMIN_DATA || path.join(ROOT, "admin/data"));
const CONFIG_FILE = path.join(DATA, "config.json");

fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

// Адрес панели: /panel-<12 символов>/. Короткие и словарные адреса легко подобрать, поэтому берем случайный.
export function randomAdminPath() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  return `/panel-${Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("")}/`;
}

function normalizePath(value) {
  let p = String(value || "").trim();
  if (!p.startsWith("/")) p = "/" + p;
  if (!p.endsWith("/")) p += "/";
  if (!/^\/[a-z0-9][a-z0-9-]{2,62}\/$/.test(p) || ["/assets/", "/api/", "/blog/"].includes(p)) {
    throw Error(`Адрес панели ${value}: латиница, цифры и дефис, например /panel-x7k2m9/`);
  }
  return p;
}

function load() {
  let stored = {};
  if (fs.existsSync(CONFIG_FILE)) stored = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  if (!stored.adminPath) {
    stored.adminPath = randomAdminPath();
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
  }
  return stored;
}

const stored = load();
const siteRoot = path.resolve(ROOT, process.env.TM_SITE_ROOT || path.join(DATA, "site"));

export const config = {
  adminPath: normalizePath(process.env.TM_ADMIN_PATH || stored.adminPath),
  host: process.env.TM_ADMIN_HOST || "127.0.0.1",
  port: Number(process.env.TM_ADMIN_PORT || 8790),
  // Публичный адрес сайта для индексируемой сборки. Без него сайт собирается как стенд с noindex.
  siteUrl: process.env.TM_SITE_URL || stored.siteUrl || "",
  // Папка, которую отдает nginx. На сервере - /var/www/taksimaniya, локально - admin/data/site.
  siteRoot,
  // Исходники сайта: шаблоны и ассеты. После перехода на Astro здесь будет проект Astro.
  siteSource: path.resolve(ROOT, process.env.TM_SITE_SOURCE || "taksimaniya-demo"),
  // Своя команда сборки (например, Astro). Получает папку результата в TM_BUILD_OUT.
  buildCommand: process.env.TM_BUILD_CMD || stored.buildCommand || "",
  // Локально сервер админки сам раздает сайт, чтобы предпросмотр, формы и панель жили на одном адресе.
  serveSite: process.env.TM_SERVE_SITE ? process.env.TM_SERVE_SITE === "1" : !process.env.TM_SITE_ROOT,
  // За nginx с HTTPS cookie получают флаг Secure. Локально по http его ставить нельзя.
  secureCookies: process.env.TM_SECURE_COOKIES ? process.env.TM_SECURE_COOKIES === "1" : Boolean(process.env.TM_SITE_URL || stored.siteUrl),
  trustProxy: process.env.TM_TRUST_PROXY !== "0",
  // Только для показа на своем компьютере: панель открывается без логина и кода.
  // Не включается, если задан адрес сайта или сервер слушает не localhost.
  noAuth: process.env.TM_ADMIN_NO_AUTH === "1",
  paths: {
    db: path.join(DATA, "admin.db"),
    uploads: path.join(DATA, "uploads"),
    base: path.join(DATA, "base"),
    build: path.join(DATA, "build"),
    exportDir: path.join(DATA, "export"),
    nginx: path.join(DATA, "nginx-admin.conf")
  }
};

for (const dir of [config.paths.uploads, config.paths.base, config.paths.build, config.paths.exportDir]) fs.mkdirSync(dir, { recursive: true });

export function saveConfig(patch) {
  const next = { ...load(), ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  Object.assign(stored, next);
}

const LOOPBACK = ["127.0.0.1", "::1", "localhost"];
if (config.noAuth && (config.siteUrl || !LOOPBACK.includes(config.host))) {
  console.error("TM_ADMIN_NO_AUTH работает только локально: без TM_SITE_URL и с адресом 127.0.0.1. Вход без пароля выключен.");
  config.noAuth = false;
}
