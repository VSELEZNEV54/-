// Сервер панели для демо-версии: работает в Service Worker браузера, а не в Node.
// Маршруты повторяют admin/server.mjs и вызывают те же модули admin/lib: заявки, страницы, блог, интеграции.
// Отличия: вход не нужен, данные хранятся в этом браузере, публикация не меняет настоящий сайт.
import { parseHTML } from "linkedom";
import { articleList, articles, deleteArticle, discardDraft, getArticle, listPages, pageDetails, pageDraft, pendingChanges, publishedOf, readBase, saveArticle, slugify } from "../lib/content.mjs";
import { catalogSource } from "../lib/catalog.mjs";
import { audit, db } from "../lib/db.mjs";
import { HttpError, readBody, readJson } from "../lib/http.mjs";
import { findTelegramChats, listIntegrations, saveIntegration, testIntegration } from "../lib/integrations.mjs";
import { acceptLead, deleteLead, exportCsv, getLead, listLeads, retryDelivery, STATUSES, updateLead } from "../lib/leads.mjs";
import { applyPage, emptyPage } from "../lib/overrides.mjs";
import { pageOp } from "../lib/page-ops.mjs";
import { discardPrices, draftPrices, priceChanges, priceList, publishedPrices, rateReader, savePrices } from "../lib/prices.mjs";
import { listUploads, MAX_UPLOAD, saveUpload } from "../lib/uploads.mjs";
import { createUser, currentUser, ensureDemoUser, requireUser, resetTotp, ROLES, setPassword } from "./auth.mjs";
import { previewBuild, publish, publishHistory, publishState } from "./publish.mjs";
import fs, { filesUnder } from "./shims/fs.mjs";

const SITE_ROLES = ["admin", "editor"];
const CRM = ["admin", "manager"];
const ADMIN_ONLY = ["admin"];
const IP = "этот браузер";

// SCOPE - адрес демо-панели (/-/panel-demo/), SITE - адрес стенда, где лежат страницы и ассеты (/-/).
let SCOPE = "/panel-demo/";
let SITE = "/";
let net = (...args) => fetch(...args);

export function init({ scope, site, fetch: netFetch, fresh }) {
  SCOPE = scope;
  SITE = site;
  net = netFetch;
  db.exec("PRAGMA foreign_keys = ON;");
  ensureDemoUser();
  if (fresh) seed();
}

// Состояние для IndexedDB: база и загруженные фото.
export function snapshot() {
  return { db: db.exportBytes(), uploads: Object.fromEntries(filesUnder("/data/uploads")) };
}

/* ---------- Примеры заявок ---------- */

const SAMPLES = [
  { minutes: 25, status: "new", name: "Алексей (пример)", phone: "9000000001", form: "Подбор автомобиля", page: "arenda-avto/", title: "Аренда авто для такси", car: "geely-coolray", format: "rent", tariff: "comfort", utm: { utm_source: "yandex", utm_medium: "cpc", utm_campaign: "arenda-moskva" } },
  { minutes: 70, status: "new", name: "Дмитрий (пример)", phone: "9000000006", form: "Расчет выкупа", page: "vykup-avto/", title: "Выкуп автомобиля для такси", car: "hongqi-h5", format: "buyout", utm: { utm_source: "vk", utm_medium: "social" } },
  { minutes: 180, status: "work", name: "Марина (пример)", phone: "9000000002", form: "Заявка на выкуп", page: "vykup-avto/", title: "Выкуп автомобиля для такси", car: "tenet-t7", format: "buyout", note: "Перезвонить после 18:00, интересует срок 3 года" },
  { minutes: 1500, status: "meeting", name: "Тимур (пример)", phone: "9000000003", form: "Чат на сайте", page: "", title: "", message: "Добрый день! Есть ли сейчас машины комфорт-класса? Хочу посмотреть в субботу.", note: "Встреча в субботу в 11:00 на площадке" },
  { minutes: 2900, status: "won", name: "Ольга (пример)", phone: "9000000004", form: "Обратный звонок", page: "", title: "", car: "dongfeng-shine-max", format: "rent", tariff: "comfort", note: "Договор подписан, автомобиль выдан" },
  { minutes: 5800, status: "lost", name: "Сергей (пример)", phone: "9000000005", form: "Подбор автомобиля", page: "arenda-avto/econom/", title: "Аренда эконом-класса", tariff: "econom", format: "rent", note: "Нет стажа 3 года" }
];

function seed() {
  const user = currentUser();
  for (const sample of SAMPLES) {
    const { id } = acceptLead({
      ...sample, page: SITE + sample.page, consent: true,
      referrer: sample.utm ? "" : "https://yandex.ru/"
    }, { ip: IP, userAgent: "Демо: пример заявки" });
    if (sample.status !== "new") updateLead(id, user, { status: sample.status, note: sample.note });
    const created = new Date(Date.now() - sample.minutes * 60_000);
    const later = new Date(created.getTime() + 20 * 60_000).toISOString();
    db.prepare("UPDATE leads SET created_at = ?, updated_at = ? WHERE id = ?").run(created.toISOString(), sample.status === "new" ? null : later, id);
    db.prepare("UPDATE lead_events SET at = CASE type WHEN 'create' THEN ? ELSE ? END WHERE lead_id = ?").run(created.toISOString(), later, id);
  }
  db.prepare("DELETE FROM audit").run();
}

function reset() {
  for (const table of ["lead_events", "deliveries", "leads", "content", "uploads", "publishes", "audit", "integrations", "sessions", "login_attempts"]) db.exec(`DELETE FROM ${table}`);
  db.exec("DELETE FROM users WHERE login != 'demo'");
  fs.rmSync("/data/uploads");
  fs.mkdirSync("/data/uploads");
  seed();
}

/* ---------- Маршруты API: как в admin/server.mjs ---------- */

const routes = [];
const route = (method, pattern, roles, handler) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, key) => (keys.push(key), "([^/]+)")) + "$");
  routes.push({ method, re, keys, roles, handler });
};
const noLogin = () => { throw new HttpError(400, "В демо-версии вход не нужен. Обновите страницу."); };

route("GET", "me", null, () => {
  const user = currentUser();
  return {
    user: { ...user, sessionId: undefined }, roles: ROLES, statuses: STATUSES,
    newLeads: db.prepare("SELECT COUNT(*) AS n FROM leads WHERE status = 'new'").get().n,
    pending: pendingChanges().length, siteUrl: `${SCOPE}live`, demoSite: SITE
  };
});
for (const path of ["auth/login", "auth/totp", "auth/enroll", "auth/logout"]) route("POST", path, null, noLogin);
route("GET", "auth/enroll", null, noLogin);

route("GET", "leads", CRM, ({ query }) => listLeads(query));
route("GET", "leads/:id", CRM, ({ params }) => getLead(params.id));
route("PATCH", "leads/:id", CRM, async ({ req, params, user }) => {
  const body = await readJson(req);
  const lead = updateLead(params.id, user, body);
  if (body.status) audit(user, "lead.status", { id: lead.id, status: body.status }, IP);
  return lead;
});
route("DELETE", "leads/:id", ADMIN_ONLY, ({ params, user }) => (deleteLead(params.id), audit(user, "lead.delete", { id: params.id }, IP), { ok: true }));
route("POST", "leads/:id/retry/:integration", CRM, ({ params }) => retryDelivery(params.id, params.integration));

route("GET", "pages", SITE_ROLES, () => listPages());
route("GET", "pages/detail", SITE_ROLES, ({ query }) => ({ ...pageDetails(String(query.route || "/")), prices_pending: priceChanges().length > 0 }));
route("POST", "pages/op", SITE_ROLES, async ({ req, user }) => {
  const { route: pageRoute, op } = await readJson(req);
  const page = pageOp(String(pageRoute), op || {}, user);
  return { ok: true, draft: page, pending: pendingChanges().length };
});
route("POST", "pages/discard", SITE_ROLES, async ({ req, user }) => {
  const { route: pageRoute } = await readJson(req);
  discardDraft(`page:${pageRoute}`);
  audit(user, "page.discard", { route: pageRoute }, IP);
  return { ok: true, pending: pendingChanges().length };
});

route("GET", "prices", SITE_ROLES, () => priceList());
route("POST", "prices", SITE_ROLES, async ({ req, user }) => {
  const log = savePrices((await readJson(req)).changes, user);
  if (log.length) audit(user, "price.save", log.join("; "), IP);
  return { ...priceList(), pending: pendingChanges().length };
});
route("POST", "prices/discard", SITE_ROLES, ({ user }) => {
  discardPrices();
  audit(user, "price.discard", "", IP);
  return { ...priceList(), pending: pendingChanges().length };
});

route("GET", "articles", SITE_ROLES, () => ({ items: articleList() }));
route("GET", "articles/slug", SITE_ROLES, ({ query }) => ({ slug: slugify(query.title || "") }));
route("GET", "articles/:id", SITE_ROLES, ({ params }) => getArticle(params.id));
route("POST", "articles", SITE_ROLES, async ({ req, user }) => {
  const article = saveArticle(null, await readJson(req, 512 * 1024), user);
  audit(user, "article.create", { id: article.id }, IP);
  return article;
});
route("PUT", "articles/:id", SITE_ROLES, async ({ req, params, user }) => {
  getArticle(params.id);
  const article = saveArticle(params.id, await readJson(req, 512 * 1024), user);
  audit(user, "article.save", { id: article.id }, IP);
  return article;
});
route("DELETE", "articles/:id", SITE_ROLES, ({ params, user }) => (deleteArticle(params.id, user), audit(user, "article.delete", { id: params.id }, IP), { ok: true }));
route("POST", "articles/:id/discard", SITE_ROLES, ({ params }) => (discardDraft(`article:${params.id}`), { ok: true }));

route("GET", "uploads", SITE_ROLES, () => ({ items: listUploads() }));
route("POST", "uploads", SITE_ROLES, async ({ req, user, query }) => saveUpload(await readBody(req, MAX_UPLOAD), query.name, user));

route("GET", "publish", SITE_ROLES, () => ({ state: publishState(), pending: pendingChanges(), prices: priceChanges(), history: publishHistory() }));
route("POST", "publish", SITE_ROLES, async ({ user }) => {
  audit(user, "publish", "", IP);
  return publish(user);
});
route("POST", "preview-build", SITE_ROLES, () => previewBuild());

route("GET", "integrations", ADMIN_ONLY, () => ({ items: listIntegrations() }));
route("PUT", "integrations/:id", ADMIN_ONLY, async ({ req, params, user }) => {
  saveIntegration(params.id, await readJson(req));
  audit(user, "integration.save", { id: params.id }, IP);
  return { items: listIntegrations() };
});
route("POST", "integrations/:id/test", ADMIN_ONLY, async ({ req, params }) => testIntegration(params.id, (await readJson(req)).settings));
route("POST", "integrations/telegram/chats", ADMIN_ONLY, async ({ req }) => ({ chats: await findTelegramChats((await readJson(req)).settings) }));

route("GET", "users", ADMIN_ONLY, () => ({
  items: db.prepare("SELECT id, login, name, role, totp_enabled, disabled, created_at, last_login FROM users ORDER BY id").all(), roles: ROLES
}));
route("POST", "users", ADMIN_ONLY, async ({ req, user }) => {
  const body = await readJson(req);
  const id = createUser({ login: body.login, password: body.password, role: body.role, displayName: body.name });
  audit(user, "user.create", { id, login: body.login, role: body.role }, IP);
  return { id };
});
route("PATCH", "users/:id", ADMIN_ONLY, async ({ req, params, user }) => {
  const body = await readJson(req);
  const id = Number(params.id);
  if (id === user.id && (body.disabled || (body.role && body.role !== "admin"))) throw new HttpError(400, "Нельзя отключить себя или снять с себя роль администратора");
  if (body.role !== undefined) {
    if (!ROLES[body.role]) throw new HttpError(400, "Неизвестная роль");
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(body.role, id);
  }
  if (body.disabled !== undefined) db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(body.disabled ? 1 : 0, id);
  if (typeof body.name === "string") db.prepare("UPDATE users SET name = ? WHERE id = ?").run(body.name.slice(0, 80), id);
  audit(user, "user.update", { id, ...body }, IP);
  return { ok: true };
});
route("POST", "users/:id/reset-totp", ADMIN_ONLY, ({ params, user }) => {
  if (Number(params.id) === user.id) throw new HttpError(400, "Свой аутентификатор сбрасывают через другого администратора или консоль сервера");
  resetTotp(Number(params.id));
  audit(user, "user.reset_totp", { id: params.id }, IP);
  return { ok: true };
});
route("POST", "users/:id/password", ADMIN_ONLY, async ({ req, params, user }) => {
  setPassword(Number(params.id), (await readJson(req)).password);
  audit(user, "user.password", { id: params.id }, IP);
  return { ok: true };
});
route("POST", "me/password", null, () => {
  throw new HttpError(400, "В демо-версии пароля нет. В настоящей панели пароль задается командой на сервере.");
});
route("GET", "audit", ADMIN_ONLY, () => ({ items: db.prepare("SELECT at, login, action, details, ip FROM audit ORDER BY id DESC LIMIT 300").all() }));

// Только для демо: заявки, оставленные на тестовом сайте в этом браузере, и сброс к примерам.
route("POST", "_demo/import", null, async ({ req }) => {
  const { leads = [] } = await readJson(req, 256 * 1024);
  let imported = 0;
  for (const item of Array.isArray(leads) ? leads.slice(-50) : []) {
    try {
      const { id } = acceptLead(item, { ip: IP, userAgent: req.headers["user-agent"] });
      if (typeof item.at === "string" && !Number.isNaN(Date.parse(item.at))) {
        const at = new Date(item.at).toISOString();
        db.prepare("UPDATE leads SET created_at = ? WHERE id = ?").run(at, id);
        db.prepare("UPDATE lead_events SET at = ? WHERE lead_id = ?").run(at, id);
      }
      imported++;
    } catch {}
  }
  return { imported };
});
route("POST", "_demo/reset", null, () => (reset(), { ok: true }));

/* ---------- Обработчики ---------- */

const headers = type => ({ "Content-Type": type, "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
const sendJson = (status, data) => new Response(JSON.stringify(data), { status, headers: headers("application/json; charset=utf-8") });
const sendHtml = (status, html) => new Response(html, { status, headers: headers("text/html; charset=utf-8") });
const esc = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export async function handle(request, rest, url) {
  try {
    if (rest.startsWith("api/")) return await handleApi(request, rest.slice(4), url);
    if (rest.startsWith("uploads/")) return uploadFile(rest.slice(8));
    if (rest === "cars.js") return carsFile(draftPrices());
    if (rest.startsWith("preview/")) return preview(rest.slice(8), url);
    if (rest.startsWith("site-preview/")) return await sitePage(request, "site-preview/", rest.slice(13), true);
    if (rest.startsWith("live/")) return await sitePage(request, "live/", rest.slice(5), false);
    if (!["GET", "HEAD"].includes(request.method)) throw new HttpError(405, "Метод не поддерживается");
    // Любой другой адрес внутри панели - приложение, маршрут разбирает браузер.
    const index = await net(`${SCOPE}index.html`, { cache: "no-cache" });
    return new Response(index.body, { status: index.status, headers: headers("text/html; charset=utf-8") });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    if (rest.startsWith("api/") || rest.endsWith("/api/leads")) {
      return sendJson(status, { error: status === 500 ? `Ошибка демо-версии: ${error.message}` : error.message, ...(error.extra || {}) });
    }
    return sendHtml(status, `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>${status}</title><p style="font:16px system-ui;padding:40px">${status === 404 ? "Страница не найдена" : esc(error.message)}</p>`);
  }
}

async function handleApi(request, sub, url) {
  const req = { request, headers: Object.fromEntries(request.headers) };
  const query = Object.fromEntries(url.searchParams);
  if (request.method === "GET" && sub === "leads.csv") {
    requireUser(req, CRM);
    return new Response(exportCsv(query), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="zayavki-${new Date().toISOString().slice(0, 10)}.csv"` }
    });
  }
  for (const r of routes) {
    if (r.method !== request.method) continue;
    const match = r.re.exec(sub);
    if (!match) continue;
    const params = Object.fromEntries(r.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
    const user = r.roles ? requireUser(req, r.roles) : null;
    const result = await r.handler({ req, params, query, user });
    return sendJson(200, result ?? { ok: true });
  }
  throw new HttpError(404, "Нет такого действия");
}

const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export function uploadFile(name) {
  const file = `/data/uploads/${decodeURIComponent(name)}`;
  if (name.includes("..") || !fs.existsSync(file)) throw new HttpError(404, "Нет файла");
  const type = IMAGE_TYPES[name.split(".").pop().toLowerCase()] || "application/octet-stream";
  return new Response(fs.readFileSync(file), { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
}

// Каталог с ценами панели - для калькулятора, подбора и форм на страницах внутри демо.
const carsFile = prices => new Response(catalogSource(prices), { headers: headers("text/javascript; charset=utf-8") });

// Ссылки страницы считаются от адреса base: в редакторе - от стенда, в предпросмотре - от адреса внутри демо.
const fixPage = (html, route, base) => html
  .replace(`<base href="${route}">`, `<base href="${base}${route.slice(1)}">`)
  .replaceAll('"/assets/uploads/', `"${SCOPE}uploads/`);

function preview(rest, url) {
  const pageRoute = "/" + rest.replace(/^\/+/, "");
  const mode = url.searchParams.get("mode") === "edit" ? "edit" : "preview";
  const { html } = applyPage(readBase(pageRoute), pageDraft(pageRoute), {
    mode, route: pageRoute, assets: `${SCOPE}static/`, rates: rateReader(draftPrices()), carsUrl: `${SCOPE}cars.js`
  });
  return sendHtml(200, fixPage(html, pageRoute, SITE));
}

// Сайт внутри демо: site-preview/ - с черновиками, live/ - с опубликованными правками.
async function sitePage(request, prefix, rest, drafts) {
  if (rest === "api/leads") return leadFromSite(request);
  // Service Worker стенда здесь не нужен: он перехватил бы страницы демо.
  if (/(^|\/)sw\.js$/.test(rest)) throw new HttpError(404, "Нет файла");
  if (rest.startsWith("assets/uploads/")) return uploadFile(rest.slice(15));
  const prices = drafts ? draftPrices() : publishedPrices();
  if (rest === "assets/js/cars.js") return carsFile(prices);
  if (/\.[a-z0-9]+$/i.test(rest)) return net(new Request(SITE + rest, { headers: request.headers }));
  if (rest && !rest.endsWith("/")) return Response.redirect(`${SCOPE}${prefix}${rest}/`, 301);
  const pageRoute = "/" + rest;
  let html = null;
  const articleId = /^\/blog\/([^/]+)\/$/.exec(pageRoute)?.[1];
  if (articleId) {
    const article = articles(drafts).find(item => item.id === articleId);
    if (article?.deleted || (article && !drafts && article.status === "draft")) throw new HttpError(404, "Статья не опубликована");
    if (article) html = articlePage(article, pageRoute);
  }
  if (!html) {
    if (!fs.existsSync(`/data/base${pageRoute}index.html`)) throw new HttpError(404, "Страница не найдена");
    const page = drafts ? pageDraft(pageRoute) : { ...emptyPage(), ...(publishedOf(`page:${pageRoute}`) || {}) };
    html = applyPage(readBase(pageRoute), page, { mode: "preview", route: pageRoute, rates: rateReader(prices) }).html;
  }
  return sendHtml(200, fixPage(html, pageRoute, SCOPE + prefix));
}

// Заявка с формы сайта внутри демо сразу попадает в CRM демо.
async function leadFromSite(request) {
  if (request.method !== "POST") throw new HttpError(405, "Метод не поддерживается");
  const body = await readJson({ request, headers: Object.fromEntries(request.headers) }, 16 * 1024);
  const { id } = acceptLead(body, { ip: IP, userAgent: request.headers.get("user-agent") });
  return new Response(JSON.stringify({ ok: true, id }), { status: 201, headers: headers("application/json; charset=utf-8") });
}

// Статья в демо: страница статьи со стенда как шаблон, текст - из черновика или опубликованной версии.
// На сервере статью собирает генератор сайта, здесь - упрощенная копия его разметки.
function articleBlock(block) {
  if (block.type === "h2") return `<h2 id="${esc(block.id)}">${esc(block.text)}</h2>`;
  if (block.type === "p") return `<p>${block.html}</p>`;
  if (block.type === "box") return `<div class="article__box"><h3>${esc(block.title)}</h3><ul>${(block.items || []).map(item => `<li>${item}</li>`).join("")}</ul></div>`;
  if (block.type === "figure") return `<figure class="article__figure"><img src="${esc(siteAsset(block.src))}" alt="${esc(block.alt)}" width="${block.width}" height="${block.height}" loading="lazy" decoding="async">${block.caption && block.caption !== block.alt ? `<figcaption>${esc(block.caption)}</figcaption>` : ""}</figure>`;
  return "";
}
const siteAsset = src => /^assets\//.test(src || "") ? `../../${src}` : src || "";

function articlePage(article, pageRoute) {
  const shell = fs.readdirSync("/data/base/blog", { withFileTypes: true }).find(entry => entry.isDirectory() && fs.existsSync(`/data/base/blog/${entry.name}/index.html`));
  if (!shell) return null;
  const { document } = parseHTML(fs.readFileSync(`/data/base/blog/${shell.name}/index.html`, "utf8"));
  const $ = selector => document.querySelector(selector);
  const title = $("title");
  if (title) title.textContent = `${article.title} | Таксимания`;
  $('meta[name="description"]')?.setAttribute("content", article.intro || "");
  document.querySelectorAll('script[type="application/ld+json"]').forEach(el => el.remove());
  const accent = article.accent && esc(article.accent);
  const heading = esc(article.title);
  const h1 = $(".post-hero__title");
  if (h1) h1.innerHTML = accent && heading.includes(accent) ? heading.replace(accent, `<span class="tone">${accent}</span>`) : heading;
  const meta = $(".post-hero__meta");
  if (meta) meta.textContent = article.meta || "";
  const cover = $(".post-hero__cover img");
  if (cover && article.cover?.src) {
    cover.setAttribute("src", siteAsset(article.cover.src));
    cover.setAttribute("alt", article.cover_alt || "");
    cover.removeAttribute("srcset");
    cover.closest("picture")?.querySelectorAll("source").forEach(source => source.remove());
  }
  const body = $(".article__body");
  if (body) {
    const blocks = article.blocks || [];
    const faq = (article.faq || []).filter(item => item?.q);
    const toc = blocks.filter(block => block.type === "h2").map(block => `<li><a href="#${esc(block.id)}"><span>${esc(block.text)}</span></a></li>`);
    if (faq.length) toc.push('<li><a href="#faq"><span>Вопросы водителей</span></a></li>');
    const back = body.querySelector(".article__back")?.outerHTML || "";
    const tocNav = body.querySelector(".article__toc");
    if (tocNav) tocNav.querySelector("ul, ol")?.replaceChildren();
    const tocHtml = tocNav ? tocNav.outerHTML.replace(/<(ul|ol)([^>]*)><\/\1>/, `<$1$2>${toc.join("")}</$1>`) : "";
    const faqHtml = faq.length ? `<section class="article__faq" id="faq" aria-labelledby="faq-title"><h2 id="faq-title">Вопросы водителей</h2>${faq.map(item => `<div class="article__qa"><h3>${esc(item.q)}</h3><p>${item.a}</p></div>`).join("")}</section>` : "";
    body.innerHTML = `<p class="article__lead">${article.lead || ""}</p>${tocHtml}${blocks.map(articleBlock).join("\n")}${faqHtml}${back}`;
  }
  return applyPage("<!doctype html>\n" + document.documentElement.outerHTML, emptyPage(), { mode: "preview", route: pageRoute }).html;
}

