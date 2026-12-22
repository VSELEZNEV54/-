// Сервер админки «Таксимании»: панель по секретному адресу, прием заявок с сайта, публикация.
// Публичные страницы отдает nginx из готовой папки; этот процесс слушает только 127.0.0.1.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { confirmEnroll, createUser, currentUser, enrollInfo, login, logout, requireUser, resetTotp, ROLES, setPassword, verifyTotp, checkPassword } from "./lib/auth.mjs";
import { config } from "./lib/config.mjs";
import { articleList, deleteArticle, discardDraft, getArticle, listPages, pageDetails, pageDraft, pendingChanges, readBase, saveArticle, slugify } from "./lib/content.mjs";
import { audit, db } from "./lib/db.mjs";
import { clientIp, HttpError, privateHeaders, rateLimit, readBody, readJson, sendHtml, sendJson, serveFile } from "./lib/http.mjs";
import { findTelegramChats, listIntegrations, saveIntegration, testIntegration } from "./lib/integrations.mjs";
import { acceptLead, deleteLead, exportCsv, getLead, listLeads, retryDelivery, STATUSES, updateLead } from "./lib/leads.mjs";
import { catalogSource } from "./lib/catalog.mjs";
import { applyPage } from "./lib/overrides.mjs";
import { pageOp } from "./lib/page-ops.mjs";
import { discardPrices, draftPrices, priceChanges, priceList, rateReader, savePrices } from "./lib/prices.mjs";
import { previewBuild, previewRoot, publish, publishHistory, publishState } from "./lib/publish.mjs";
import { listUploads, MAX_UPLOAD, saveUpload } from "./lib/uploads.mjs";

const ADMIN = config.adminPath;
const PUBLIC = path.join(import.meta.dirname, "public");
const SITE = ["admin", "editor"];
const CRM = ["admin", "manager"];
const ADMIN_ONLY = ["admin"];

// Маршруты API: [метод, шаблон, роли или null для входа, обработчик].
const routes = [];
const route = (method, pattern, roles, handler) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, key) => (keys.push(key), "([^/]+)")) + "$");
  routes.push({ method, re, keys, roles, handler });
};

/* ---------- Вход ---------- */
route("GET", "me", null, ({ req }) => {
  const user = currentUser(req);
  if (!user) return { user: null };
  return { user: { ...user, sessionId: undefined }, roles: ROLES, statuses: STATUSES, newLeads: db.prepare("SELECT COUNT(*) AS n FROM leads WHERE status = 'new'").get().n, pending: pendingChanges().length, siteUrl: config.siteUrl };
});
route("POST", "auth/login", null, async ({ req, res, ip }) => login(req, res, ip, await readJson(req)));
route("POST", "auth/totp", null, async ({ req, res, ip }) => verifyTotp(req, res, ip, await readJson(req)));
route("GET", "auth/enroll", null, ({ req }) => enrollInfo(req));
route("POST", "auth/enroll", null, async ({ req, res, ip }) => confirmEnroll(req, res, ip, await readJson(req)));
route("POST", "auth/logout", null, ({ req, res }) => (logout(req, res), { ok: true }));

/* ---------- CRM ---------- */
route("GET", "leads", CRM, ({ query }) => listLeads(query));
route("GET", "leads/:id", CRM, ({ params }) => getLead(params.id));
route("PATCH", "leads/:id", CRM, async ({ req, params, user, ip }) => {
  const body = await readJson(req);
  const lead = updateLead(params.id, user, body);
  if (body.status) audit(user, "lead.status", { id: lead.id, status: body.status }, ip);
  return lead;
});
route("DELETE", "leads/:id", ADMIN_ONLY, ({ params, user, ip }) => (deleteLead(params.id), audit(user, "lead.delete", { id: params.id }, ip), { ok: true }));
route("POST", "leads/:id/retry/:integration", CRM, ({ params }) => retryDelivery(params.id, params.integration));

/* ---------- Страницы ---------- */
route("GET", "pages", SITE, () => listPages());
route("GET", "pages/detail", SITE, ({ query }) => ({ ...pageDetails(String(query.route || "/")), prices_pending: priceChanges().length > 0 }));
route("POST", "pages/op", SITE, async ({ req, user }) => {
  const { route: pageRoute, op } = await readJson(req);
  const page = pageOp(String(pageRoute), op || {}, user);
  return { ok: true, draft: page, pending: pendingChanges().length };
});
route("POST", "pages/discard", SITE, async ({ req, user, ip }) => {
  const { route: pageRoute } = await readJson(req);
  discardDraft(`page:${pageRoute}`);
  audit(user, "page.discard", { route: pageRoute }, ip);
  return { ok: true, pending: pendingChanges().length };
});

/* ---------- Цены ---------- */
route("GET", "prices", SITE, () => priceList());
route("POST", "prices", SITE, async ({ req, user, ip }) => {
  const log = savePrices((await readJson(req)).changes, user);
  if (log.length) audit(user, "price.save", log.join("; "), ip);
  return { ...priceList(), pending: pendingChanges().length };
});
route("POST", "prices/discard", SITE, ({ user, ip }) => {
  discardPrices();
  audit(user, "price.discard", "", ip);
  return { ...priceList(), pending: pendingChanges().length };
});

/* ---------- Блог ---------- */
route("GET", "articles", SITE, () => ({ items: articleList() }));
route("GET", "articles/slug", SITE, ({ query }) => ({ slug: slugify(query.title || "") }));
route("GET", "articles/:id", SITE, ({ params }) => getArticle(params.id));
route("POST", "articles", SITE, async ({ req, user, ip }) => {
  const article = saveArticle(null, await readJson(req, 512 * 1024), user);
  audit(user, "article.create", { id: article.id }, ip);
  return article;
});
route("PUT", "articles/:id", SITE, async ({ req, params, user, ip }) => {
  getArticle(params.id);
  const article = saveArticle(params.id, await readJson(req, 512 * 1024), user);
  audit(user, "article.save", { id: article.id }, ip);
  return article;
});
route("DELETE", "articles/:id", SITE, ({ params, user, ip }) => (deleteArticle(params.id, user), audit(user, "article.delete", { id: params.id }, ip), { ok: true }));
route("POST", "articles/:id/discard", SITE, ({ params }) => (discardDraft(`article:${params.id}`), { ok: true }));

/* ---------- Картинки ---------- */
route("GET", "uploads", SITE, () => ({ items: listUploads() }));
route("POST", "uploads", SITE, async ({ req, user, query }) => saveUpload(await readBody(req, MAX_UPLOAD), query.name, user));

/* ---------- Публикация ---------- */
route("GET", "publish", SITE, () => ({ state: publishState(), pending: pendingChanges(), prices: priceChanges(), history: publishHistory() }));
route("POST", "publish", SITE, async ({ user, ip }) => {
  audit(user, "publish", "", ip);
  return publish(user);
});
route("POST", "preview-build", SITE, () => previewBuild());

/* ---------- Интеграции ---------- */
route("GET", "integrations", ADMIN_ONLY, () => ({ items: listIntegrations() }));
route("PUT", "integrations/:id", ADMIN_ONLY, async ({ req, params, user, ip }) => {
  saveIntegration(params.id, await readJson(req));
  audit(user, "integration.save", { id: params.id }, ip);
  return { items: listIntegrations() };
});
route("POST", "integrations/:id/test", ADMIN_ONLY, async ({ req, params }) => testIntegration(params.id, (await readJson(req)).settings));
route("POST", "integrations/telegram/chats", ADMIN_ONLY, async ({ req }) => ({ chats: await findTelegramChats((await readJson(req)).settings) }));

/* ---------- Пользователи и журнал ---------- */
route("GET", "users", ADMIN_ONLY, () => ({
  items: db.prepare("SELECT id, login, name, role, totp_enabled, disabled, created_at, last_login FROM users ORDER BY id").all(), roles: ROLES
}));
route("POST", "users", ADMIN_ONLY, async ({ req, user, ip }) => {
  const body = await readJson(req);
  const id = createUser({ login: body.login, password: body.password, role: body.role, displayName: body.name });
  audit(user, "user.create", { id, login: body.login, role: body.role }, ip);
  return { id };
});
route("PATCH", "users/:id", ADMIN_ONLY, async ({ req, params, user, ip }) => {
  const body = await readJson(req);
  const id = Number(params.id);
  if (id === user.id && (body.disabled || (body.role && body.role !== "admin"))) throw new HttpError(400, "Нельзя отключить себя или снять с себя роль администратора");
  if (body.role !== undefined) {
    if (!ROLES[body.role]) throw new HttpError(400, "Неизвестная роль");
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(body.role, id);
  }
  if (body.disabled !== undefined) {
    db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(body.disabled ? 1 : 0, id);
    if (body.disabled) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }
  if (typeof body.name === "string") db.prepare("UPDATE users SET name = ? WHERE id = ?").run(body.name.slice(0, 80), id);
  audit(user, "user.update", { id, ...body }, ip);
  return { ok: true };
});
route("POST", "users/:id/reset-totp", ADMIN_ONLY, ({ params, user, ip }) => {
  if (Number(params.id) === user.id) throw new HttpError(400, "Свой аутентификатор сбрасывают через другого администратора или консоль сервера");
  resetTotp(Number(params.id));
  audit(user, "user.reset_totp", { id: params.id }, ip);
  return { ok: true };
});
route("POST", "users/:id/password", ADMIN_ONLY, async ({ req, params, user, ip }) => {
  setPassword(Number(params.id), (await readJson(req)).password);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(Number(params.id));
  audit(user, "user.password", { id: params.id }, ip);
  return { ok: true };
});
route("POST", "me/password", null, async ({ req, ip }) => {
  const user = requireUser(req);
  const { current, password } = await readJson(req);
  const row = db.prepare("SELECT pass_hash FROM users WHERE id = ?").get(user.id);
  if (!checkPassword(String(current || ""), row.pass_hash)) throw new HttpError(400, "Текущий пароль указан неверно");
  setPassword(user.id, password);
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(user.id, user.sessionId);
  audit(user, "me.password", "", ip);
  return { ok: true };
});
route("GET", "audit", ADMIN_ONLY, () => ({ items: db.prepare("SELECT at, login, action, details, ip FROM audit ORDER BY id DESC LIMIT 300").all() }));

/* ---------- Обработчики ---------- */

// Изменяющие запросы панели: только со своей страницы. Заголовок X-TM-Admin браузер не пошлет с чужого сайта без CORS.
function checkCsrf(req) {
  if (["GET", "HEAD"].includes(req.method)) return;
  if (req.headers["x-tm-admin"] !== "1") throw new HttpError(403, "Запрос отклонен");
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, "Запрос отклонен");
}

async function handleApi(req, res, sub, url) {
  privateHeaders(res, { csp: false });
  checkCsrf(req);
  const ip = clientIp(req);
  const query = Object.fromEntries(url.searchParams);
  if (req.method === "GET" && sub === "leads.csv") {
    requireUser(req, CRM);
    const csv = exportCsv(query);
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="zayavki-${new Date().toISOString().slice(0, 10)}.csv"` });
    return res.end(csv);
  }
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.re.exec(sub);
    if (!match) continue;
    const params = Object.fromEntries(r.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
    if (!r.roles && sub.startsWith("auth/") && !rateLimit(`auth:${ip}`, 30, 60_000)) throw new HttpError(429, "Слишком много запросов");
    const user = r.roles ? requireUser(req, r.roles) : null;
    const result = await r.handler({ req, res, params, query, user, ip });
    return sendJson(res, 200, result ?? { ok: true });
  }
  throw new HttpError(404, "Нет такого действия");
}

// Предпросмотр страницы с черновиком. mode=edit - разметка для визуального редактора.
function handlePreview(req, res, rest, url) {
  requireUser(req, SITE);
  const pageRoute = "/" + rest.replace(/^\/+/, "");
  const mode = url.searchParams.get("mode") === "edit" ? "edit" : "preview";
  const { html } = applyPage(readBase(pageRoute), pageDraft(pageRoute), {
    mode, route: pageRoute, assets: `${ADMIN}static/`, rates: rateReader(draftPrices()), carsUrl: `${ADMIN}cars.js`
  });
  privateHeaders(res, { csp: false });
  res.setHeader("Content-Security-Policy", "frame-ancestors 'self'; base-uri 'self'; form-action 'none'");
  sendHtml(res, 200, html.replaceAll('"/assets/uploads/', `"${ADMIN}uploads/`));
}

const indexHtml = () => fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8").replace("<head>", `<head>\n<base href="${ADMIN}">`);

async function handleAdmin(req, res, url) {
  const rest = url.pathname.slice(ADMIN.length);
  if (rest.startsWith("api/")) return handleApi(req, res, rest.slice(4), url);
  privateHeaders(res);
  if (rest.startsWith("static/")) {
    if (!serveFile(req, res, PUBLIC, rest.slice(7), { cache: "no-cache" })) throw new HttpError(404, "Нет файла");
    return;
  }
  if (rest.startsWith("uploads/")) {
    requireUser(req, SITE);
    if (!serveFile(req, res, config.paths.uploads, rest.slice(8), { cache: "private, max-age=3600" })) throw new HttpError(404, "Нет файла");
    return;
  }
  // Каталог с ценами черновика - для калькулятора и подбора в предпросмотре.
  if (rest === "cars.js") {
    requireUser(req, SITE);
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    return res.end(catalogSource(draftPrices()));
  }
  if (rest.startsWith("preview/")) return handlePreview(req, res, rest.slice(8), url);
  if (rest.startsWith("site-preview/")) {
    requireUser(req, SITE);
    res.removeHeader("Content-Security-Policy");
    if (!serveFile(req, res, previewRoot(), rest.slice(13))) throw new HttpError(404, "Сначала соберите предпросмотр");
    return;
  }
  // Любой другой адрес внутри панели - приложение, маршрут разбирает браузер.
  if (!["GET", "HEAD"].includes(req.method)) throw new HttpError(405, "Метод не поддерживается");
  sendHtml(res, 200, indexHtml());
}

// Прием заявок с форм сайта. Отвечаем быстро: рассылка в интеграции идет после ответа.
async function handleLead(req, res) {
  privateHeaders(res, { csp: false });
  if (req.method !== "POST") throw new HttpError(405, "Метод не поддерживается");
  const ip = clientIp(req);
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, "Запрос отклонен");
  if (!rateLimit(`lead:${ip}`, 6, 60_000) || !rateLimit(`lead-h:${ip}`, 40, 3_600_000)) throw new HttpError(429, "Слишком много заявок подряд. Позвоните нам: +7 (495) 085-16-16");
  const body = await readJson(req, 16 * 1024);
  const { id } = acceptLead(body, { ip, userAgent: req.headers["user-agent"] });
  sendJson(res, 201, { ok: true, id });
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/leads") return await handleLead(req, res);
    if (url.pathname === "/api/health") return sendJson(res, 200, { ok: true });
    if (url.pathname === ADMIN.slice(0, -1)) {
      res.writeHead(301, { Location: ADMIN, "X-Robots-Tag": "noindex, nofollow" });
      return res.end();
    }
    if (url.pathname.startsWith(ADMIN)) return await handleAdmin(req, res, url);
    // Локально панель сама раздает собранный сайт. На сервере это делает nginx, сюда такие запросы не приходят.
    if (config.serveSite && ["GET", "HEAD"].includes(req.method)) {
      if (serveFile(req, res, config.siteRoot, url.pathname, { fallback404: path.join(config.siteRoot, "404.html") })) return;
    }
    throw new HttpError(404, "Страница не найдена");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    if (res.headersSent) return res.end();
    privateHeaders(res, { csp: false });
    const wantsJson = url && (url.pathname.startsWith("/api/") || url.pathname.startsWith(ADMIN + "api/"));
    if (wantsJson) sendJson(res, status, { error: status === 500 ? "Ошибка сервера" : error.message, ...(error.extra || {}) });
    else sendHtml(res, status, `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>${status}</title><p style="font:16px system-ui;padding:40px">${status === 404 ? "Страница не найдена" : error.message}</p>`);
  } finally {
    if (process.env.TM_LOG) console.log(req.method, req.url, res.statusCode, `${Date.now() - started}ms`);
  }
});

server.listen(config.port, config.host, () => {
  const local = `http://${config.host}:${config.port}`;
  console.log(`Админка Таксимании: ${local}${ADMIN}`);
  if (config.serveSite) console.log(`Сайт (локальная сборка): ${local}/`);
  if (!db.prepare("SELECT 1 FROM users LIMIT 1").get()) console.log("Пользователей пока нет. Создайте первого: npm run admin:setup");
  if (!fs.existsSync(path.join(config.paths.base, ".stamp"))) console.log("Сайт еще не собран панелью: войдите и нажмите «Опубликовать» или запустите npm run admin:publish");
});
