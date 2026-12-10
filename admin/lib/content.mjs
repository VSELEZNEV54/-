// Черновики и опубликованные версии правок. Каждая запись - страница (page:/адрес/) или статья (article:slug).
// Черновик виден только в панели, на сайт он попадает по кнопке «Опубликовать».
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.mjs";
import { db, json, now } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { emptyPage, pageInfo, sanitizeInline } from "./overrides.mjs";

const BLOG_SOURCE = path.resolve(ROOT, process.env.TM_BLOG_SOURCE || "_taksimaniya-build/blog.json");

export function getRow(scope) {
  return db.prepare("SELECT * FROM content WHERE scope = ?").get(scope) || null;
}
export const draftOf = scope => json(getRow(scope)?.draft, null);
export const publishedOf = scope => json(getRow(scope)?.published, null);

export function saveDraft(scope, value, user) {
  db.prepare(`INSERT INTO content (scope, draft, updated_at, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET draft = excluded.draft, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(scope, JSON.stringify(value), now(), user?.login || "");
}

export function discardDraft(scope) {
  const row = getRow(scope);
  if (!row) return;
  if (row.published === null) db.prepare("DELETE FROM content WHERE scope = ?").run(scope);
  else db.prepare("UPDATE content SET draft = published, updated_at = ? WHERE scope = ?").run(now(), scope);
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isEmptyPage = page => !page || same({ ...emptyPage(), ...page, order: null }, emptyPage()) && !page.order?.length;

export function pendingChanges() {
  return db.prepare("SELECT scope, draft, published, updated_at, updated_by FROM content").all()
    .filter(row => row.draft !== row.published && !(row.scope.startsWith("page:") && isEmptyPage(json(row.draft, null)) && isEmptyPage(json(row.published, null))))
    .map(row => ({ scope: row.scope, updated_at: row.updated_at, updated_by: row.updated_by }));
}

// Снимок для сборки: опубликованные правки, а при публикации - черновики.
export function snapshot(useDrafts) {
  const pages = {}, articles = {};
  for (const row of db.prepare("SELECT scope, draft, published FROM content").all()) {
    const value = json(useDrafts ? row.draft : row.published, null);
    if (!value) continue;
    if (row.scope.startsWith("page:")) pages[row.scope.slice(5)] = value;
    else if (row.scope.startsWith("article:")) articles[row.scope.slice(8)] = value;
  }
  return { pages, articles };
}

export function promoteDrafts() {
  db.prepare("UPDATE content SET published = draft, published_at = ? WHERE draft IS NOT published").run(now());
}

/* ---------- Страницы ---------- */

export function basePath(route) {
  if (!/^\/([a-z0-9-]+\/)*$/.test(route)) throw new HttpError(400, "Некорректный адрес страницы");
  return path.join(config.paths.base, route.slice(1), "index.html");
}

export function readBase(route) {
  const file = basePath(route);
  if (!fs.existsSync(file)) throw new HttpError(404, "Страницы нет в последней сборке. Нажмите «Опубликовать», чтобы собрать сайт.");
  return fs.readFileSync(file, "utf8");
}

export const pageDraft = route => ({ ...emptyPage(), ...(draftOf(`page:${route}`) || {}) });

const GROUPS = [
  [/^\/$/, "Главная"],
  [/^\/arenda-avto\/$/, "Аренда"], [/^\/arenda-avto\/(ekonom|komfort|komfort-plus|biznes)\/$/, "Аренда: тарифы"], [/^\/arenda-avto\//, "Аренда: модели"],
  [/^\/vykup-avto\/$/, "Выкуп"], [/^\/vykup-avto\//, "Выкуп: модели"],
  [/^\/blog\/$/, "Блог"], [/^\/blog\//, "Блог: статьи"],
  [/^\/(privacy|personaldata|offer-agreement|refundpolicy|filescookie)\//, "Документы"]
];
const groupOf = route => GROUPS.find(([re]) => re.test(route))?.[1] || "Информация";

let pagesCache = { stamp: "", list: [] };

// Список страниц - по последней сборке: каждая страница сайта, кроме технических переадресаций.
export function listPages() {
  const stamp = fs.existsSync(path.join(config.paths.base, ".stamp")) ? fs.readFileSync(path.join(config.paths.base, ".stamp"), "utf8") : "";
  if (!stamp) return { built: false, pages: [] };
  if (pagesCache.stamp !== stamp) {
    const list = [];
    const walk = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== "assets") walk(full); continue; }
        if (entry.name !== "index.html") continue;
        const html = fs.readFileSync(full, "utf8");
        if (html.includes("новый адрес страницы")) continue;
        const rel = path.relative(config.paths.base, path.dirname(full)).split(path.sep).join("/");
        const route = rel ? `/${rel}/` : "/";
        list.push({ route, group: groupOf(route), ...pageInfo(html) });
      }
    };
    walk(config.paths.base);
    const order = GROUPS.map(([, name]) => name);
    list.sort((a, b) => (order.indexOf(a.group) + 1 || 99) - (order.indexOf(b.group) + 1 || 99) || a.route.localeCompare(b.route));
    pagesCache = { stamp, list };
  }
  const pending = new Set(pendingChanges().map(change => change.scope));
  return {
    built: true, builtAt: stamp,
    // Без адреса сайта генератор собирает стенд, где закрыты все страницы: бейдж тогда только для страниц, скрытых в панели.
    stand: !config.siteUrl,
    pages: pagesCache.list.map(page => {
      const draft = pageDraft(page.route);
      return {
        ...page, blocks: undefined, blockCount: page.blocks.length,
        title: draft.seo.title || page.title, description: draft.seo.description || page.description,
        image: draft.seo.image || page.image, noindex: Boolean(draft.seo.noindex) || (Boolean(config.siteUrl) && /noindex/.test(page.robots)),
        hiddenBlocks: draft.hidden.length + draft.deleted.length, pending: pending.has(`page:${page.route}`)
      };
    })
  };
}

export function pageDetails(route) {
  const html = readBase(route);
  const info = pageInfo(html);
  const draft = pageDraft(route);
  const published = { ...emptyPage(), ...(publishedOf(`page:${route}`) || {}) };
  return { route, base: info, draft, pending: !same(draft, published) && !(isEmptyPage(draft) && isEmptyPage(published)) };
}

// Заголовки и описания не должны повторяться: Яндекс склеивает такие страницы.
export function checkSeoUnique(route, seo) {
  const { pages } = listPages();
  for (const page of pages) {
    if (page.route === route) continue;
    if (seo.title && page.title === seo.title) throw new HttpError(409, `Такой же title уже у страницы ${page.route}`);
    if (seo.description && page.description === seo.description) throw new HttpError(409, `Такое же description уже у страницы ${page.route}`);
  }
}

/* ---------- Статьи блога ---------- */

function repoArticles() {
  try {
    return JSON.parse(fs.readFileSync(BLOG_SOURCE, "utf8"));
  } catch {
    return [];
  }
}

// Статьи в git - основа, правки из панели заменяют статью целиком, новые статьи добавляются в начало.
export function articles(useDrafts = true) {
  const repo = repoArticles();
  const own = new Map(db.prepare("SELECT scope, draft, published, updated_at FROM content WHERE scope LIKE 'article:%'").all()
    .map(row => [row.scope.slice(8), { value: json(useDrafts ? row.draft : row.published, null), row }]));
  const list = [];
  for (const [id, { value }] of own) if (value && !repo.some(a => a.id === id)) list.push({ ...value, origin: "panel" });
  list.sort((a, b) => String(b.published).localeCompare(String(a.published)));
  for (const article of repo) {
    const override = own.get(article.id)?.value;
    list.push(override ? { ...override, origin: "repo" } : { ...article, status: "published", origin: "repo" });
  }
  return list;
}

export function articleList() {
  const pending = new Set(pendingChanges().map(change => change.scope));
  return articles(true).filter(a => !a.deleted).map(a => ({
    id: a.id, title: a.title, card_title: a.card_title, category: a.category, intro: a.intro, cover: a.card?.src || a.cover?.src,
    published: a.published, modified: a.modified, status: a.status || "published", archive: Boolean(a.archive), origin: a.origin,
    pending: pending.has(`article:${a.id}`), isNew: a.origin === "panel" && !publishedOf(`article:${a.id}`)
  }));
}

export function getArticle(id) {
  const article = articles(true).find(a => a.id === id && !a.deleted);
  if (!article) throw new HttpError(404, "Статья не найдена");
  return article;
}

const ruDate = iso => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso)).replace(/\sг\.$/, "");
const plain = html => String(html || "").replace(/<[^>]+>/g, " ");
const str = (value, max) => String(value ?? "").trim().slice(0, max);
const imagePath = value => {
  const src = str(value, 300);
  if (!/^assets\/[\w./-]+\.(webp|jpe?g|png|avif)$/i.test(src) || src.includes("..")) throw new HttpError(400, `Неверный путь к картинке: ${src || "пусто"}`);
  return src;
};
const dim = value => Math.max(1, Math.min(10000, Math.round(Number(value) || 0)));

export function slugify(text) {
  const map = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
  return String(text).toLowerCase().split("").map(ch => map[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "");
}

// Приводим статью к формату blog.json, который читает сборка сайта.
export function normalizeArticle(input, previousId) {
  const id = str(input.id, 80) || slugify(input.title);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length < 3) throw new HttpError(400, "Адрес статьи: латиница, цифры и дефисы, от 3 символов");
  if (id !== previousId && articles(true).some(a => a.id === id && !a.deleted)) throw new HttpError(409, "Статья с таким адресом уже есть");
  const title = str(input.title, 160);
  if (title.length < 10) throw new HttpError(400, "Заголовок статьи - от 10 символов");
  const intro = str(input.intro, 300);
  if (intro.length < 50) throw new HttpError(400, "Описание для поиска и карточки - от 50 символов");
  let n = 0;
  const blocks = (Array.isArray(input.blocks) ? input.blocks : []).slice(0, 200).map(block => {
    if (block.type === "h2") return { type: "h2", text: str(block.text, 200), id: `s${++n}` };
    if (block.type === "p") return { type: "p", html: sanitizeInline(block.html) };
    if (block.type === "box") return { type: "box", title: str(block.title, 200), items: (block.items || []).map(item => sanitizeInline(item)).filter(Boolean).slice(0, 30) };
    if (block.type === "figure") return { type: "figure", src: imagePath(block.src), width: dim(block.width), height: dim(block.height), alt: str(block.alt, 200), caption: str(block.caption, 300) };
    throw new HttpError(400, `Неизвестный блок статьи: ${block.type}`);
  }).filter(block => (block.type === "h2" && block.text) || (block.type === "p" && block.html) || (block.type === "box" && block.items.length) || block.type === "figure");
  if (!blocks.some(block => block.type === "p")) throw new HttpError(400, "В статье нужен хотя бы один абзац текста");
  const published = /^\d{4}-\d{2}-\d{2}$/.test(input.published) ? input.published : new Date().toISOString().slice(0, 10);
  const modified = /^\d{4}-\d{2}-\d{2}$/.test(input.modified) && input.modified >= published ? input.modified : published;
  const words = plain([input.lead, ...blocks.map(b => b.html || b.text || (b.items || []).join(" "))].join(" ")).split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / 160));
  if (!input.cover?.src) throw new HttpError(400, "Загрузите обложку статьи");
  const cover = { src: imagePath(input.cover.src), width: dim(input.cover.width), height: dim(input.cover.height) };
  const card = input.card?.src ? { src: imagePath(input.card.src), width: dim(input.card.width), height: dim(input.card.height) } : cover;
  const accent = str(input.accent, 80);
  return {
    id, category: str(input.category, 60) || "Статья", card_title: str(input.card_title, 120) || title, intro,
    archive: Boolean(input.archive), blocks,
    faq: (Array.isArray(input.faq) ? input.faq : []).map(item => ({ q: str(item.q, 300), a: sanitizeInline(item.a) })).filter(item => item.q && item.a).slice(0, 20),
    cover, cover_alt: str(input.cover_alt, 200) || title, card, title, accent: accent && title.includes(accent) ? accent : "",
    meta: `${ruDate(modified)} · ${minutes} мин чтения`, published, modified, minutes, lead: sanitizeInline(input.lead) || intro,
    status: input.status === "hidden" ? "hidden" : "published", keywords: (Array.isArray(input.keywords) ? input.keywords : []).map(k => str(k, 80)).filter(Boolean).slice(0, 15)
  };
}

export function saveArticle(previousId, input, user) {
  const article = normalizeArticle(input, previousId);
  if (previousId && previousId !== article.id) {
    // Смена адреса: старую запись помечаем удаленной, чтобы статья не задвоилась.
    const old = getArticle(previousId);
    saveDraft(`article:${previousId}`, { ...old, deleted: true }, user);
  }
  saveDraft(`article:${article.id}`, article, user);
  return article;
}

export function deleteArticle(id, user) {
  const article = getArticle(id);
  const wasPublished = publishedOf(`article:${id}`) || repoArticles().some(a => a.id === id);
  if (!wasPublished) db.prepare("DELETE FROM content WHERE scope = ?").run(`article:${id}`);
  else saveDraft(`article:${id}`, { ...article, deleted: true }, user);
}

// Статьи для сборки: формат blog.json, без снятых с публикации и удаленных.
export function exportBlog(useDrafts) {
  return articles(useDrafts).filter(a => !a.deleted && a.status !== "hidden").map(({ origin, status, deleted, keywords, ...article }) => article);
}

export function exportSeo(useDrafts) {
  const seo = {};
  for (const a of articles(useDrafts)) if (a.keywords?.length && !a.deleted) seo[`/blog/${a.id}/`] = { keywords: a.keywords };
  return seo;
}
