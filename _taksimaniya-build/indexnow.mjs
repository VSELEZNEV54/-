// Уведомление Яндекса через IndexNow о страницах, изменившихся в последнем выпуске.
//
// 1. До выкладки:   node _taksimaniya-build/indexnow.mjs snapshot
//    сохраняет опубликованный seo-manifest.json как предыдущую версию.
// 2. После выкладки: INDEXNOW_KEY=... node _taksimaniya-build/indexnow.mjs submit [--send]
//    сверяет новый манифест на сайте со сборкой dist/, проверяет статусы и ключ,
//    без --send только печатает запрос.
//
// Состояние и журнал лежат в .indexnow/ (не в git).
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { PRODUCTION_ORIGIN } = require("./seo.js");
const root = path.resolve(import.meta.dirname, "..");
const stateDir = path.join(root, ".indexnow");
const previousFile = path.join(stateDir, "previous.json");
const logFile = path.join(stateDir, "log.jsonl");
const origin = new URL(process.env.TAXIMANIA_SITE_URL || PRODUCTION_ORIGIN).origin;
const endpoint = process.env.INDEXNOW_ENDPOINT || "https://yandex.com/indexnow";
const [command, ...flags] = process.argv.slice(2);

const fetchManifest = async () => {
  const response = await fetch(`${origin}/seo-manifest.json`, { redirect: "manual", cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`seo-manifest.json: HTTP ${response.status}`);
  return response.json();
};
const log = entry => appendFileSync(logFile, JSON.stringify({ time: new Date().toISOString(), ...entry }) + "\n");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function snapshot() {
  mkdirSync(stateDir, { recursive: true });
  const live = await fetchManifest();
  // Без опубликованного манифеста первая выкладка служит базой и ничего не отправляет.
  writeFileSync(previousFile, JSON.stringify(live ? { manifest: live } : { baseline: true }, null, 2));
  console.log(live ? `Сохранено ${Object.keys(live).length} адресов текущей версии.` : "Манифеста на сайте нет: следующая выкладка станет базой.");
}

// Проверяем адрес на том хосте, куда выложена сборка (для локальной проверки он отличается от адреса в манифесте).
async function status(url) {
  const { pathname, search } = new URL(url);
  const response = await fetch(origin + pathname + search, { method: "HEAD", redirect: "manual", cache: "no-store" });
  return response.status;
}

async function submit() {
  const send = flags.includes("--send");
  if (!existsSync(previousFile)) throw Error("Нет .indexnow/previous.json: запустите snapshot до выкладки.");
  const previous = JSON.parse(readFileSync(previousFile, "utf8"));
  const built = JSON.parse(readFileSync(path.join(root, "dist", "seo-manifest.json"), "utf8"));
  const live = await fetchManifest();
  if (JSON.stringify(live) !== JSON.stringify(built)) throw Error("Манифест на сайте не совпадает с dist/: выкладка не завершена или собрана другая версия.");
  if (previous.baseline) {
    log({ result: "baseline", urls: Object.keys(built).length });
    return console.log("Первая выкладка принята за базу, уведомления не отправляются.");
  }
  const before = previous.manifest;
  const changed = Object.keys(built).filter(url => before[url] !== built[url]);
  const removed = Object.keys(before).filter(url => !Object.hasOwn(built, url));
  const urlList = [...changed, ...removed];
  if (!urlList.length) {
    log({ result: "no-changes" });
    return console.log("Изменений нет, очередь пуста.");
  }
  for (const url of changed) {
    const code = await status(url);
    if (code !== 200) throw Error(`${url}: ожидался 200, получен ${code}`);
  }
  for (const url of removed) {
    const code = await status(url);
    if (code === 200) throw Error(`${url}: снят из манифеста, но отвечает 200`);
  }
  const key = process.env.INDEXNOW_KEY;
  if (!key) throw Error("Задайте INDEXNOW_KEY, тот же, что при сборке.");
  const keyResponse = await fetch(`${origin}/${key}.txt`, { redirect: "manual", cache: "no-store" });
  if (keyResponse.status !== 200 || (await keyResponse.text()).trim() !== key) throw Error(`Файл ключа ${origin}/${key}.txt недоступен или не совпадает.`);

  const version = createHash("sha256").update(JSON.stringify(built)).digest("hex").slice(0, 16);
  const sentBefore = existsSync(logFile) && readFileSync(logFile, "utf8").split("\n").filter(Boolean)
    .map(line => JSON.parse(line)).some(entry => entry.version === version && [200, 202].includes(entry.status));
  if (sentBefore) return console.log(`Версия ${version} уже принята сервисом, повтор не нужен.`);

  const body = { host: new URL(origin).host, key, keyLocation: `${origin}/${key}.txt`, urlList };
  console.log(`Изменено: ${changed.length}, снято: ${removed.length}`);
  urlList.forEach(url => console.log(`  ${url}`));
  if (!send) {
    log({ result: "dry-run", version, urlList });
    return console.log(`Проверка пройдена. Для отправки на ${endpoint} добавьте --send.`);
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    let code = 0;
    let retryAfter = 0;
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) });
      code = response.status;
      retryAfter = Number(response.headers.get("retry-after")) || 0;
    } catch (error) {
      log({ result: "network-error", version, attempt, error: String(error) });
    }
    if (code) log({ result: "response", version, status: code, attempt, urls: urlList.length });
    if (code === 200 || code === 202) return console.log(`IndexNow: HTTP ${code}${code === 202 ? ", ключ ещё проверяется" : ""}.`);
    if ([400, 403, 422].includes(code)) throw Error(`IndexNow: HTTP ${code}. Повтор бесполезен до исправления запроса или ключа.`);
    if (attempt < 4) await sleep(Math.max(retryAfter * 1000, 2 ** attempt * 5000));
  }
  throw Error("IndexNow: попытки исчерпаны, событие оставлено в журнале .indexnow/log.jsonl.");
}

const commands = { snapshot, submit };
if (!commands[command]) {
  console.error("Использование: indexnow.mjs snapshot | submit [--send]");
  process.exit(2);
}
commands[command]().catch(error => {
  console.error(error.message);
  process.exit(1);
});
