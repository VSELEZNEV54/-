// Действия визуального редактора над черновиком страницы.
import { checkSeoUnique, pageDraft, readBase, saveDraft } from "./content.mjs";
import { HttpError } from "./http.mjs";
import { baseImage, baseUnit, blankRates, blockList, effectiveOrder, parse, sanitizeInline, sanitizeText } from "./overrides.mjs";

const str = (value, max) => String(value ?? "").trim().slice(0, max);
const comparable = html => blankRates(html).replace(/&#160;|&nbsp;/g, " ").trim();
const same = (a, b) => comparable(a) === comparable(b);

export function pageOp(route, op, user) {
  const html = readBase(route);
  const keys = blockList(parse(html)).map(block => block.key);
  const page = pageDraft(route);
  const block = str(op.block, 120);
  if (op.block !== undefined && !keys.includes(block)) throw new HttpError(404, "Блок не найден. Обновите редактор.");

  switch (op.type) {
    case "text": {
      const unit = baseUnit(html, block, op.t);
      if (!unit) throw new HttpError(404, "Текст не найден. Обновите редактор.");
      const value = unit.kind === "html" ? sanitizeInline(op.value) : sanitizeText(op.value);
      page.texts[block] = page.texts[block] || {};
      if (same(value, unit.from) || (unit.kind === "text" && value.trim() === unit.from.trim())) delete page.texts[block][op.t];
      else page.texts[block][op.t] = { kind: unit.kind, from: unit.from, to: unit.kind === "text" ? keepSpaces(unit.from, value) : value };
      if (!Object.keys(page.texts[block]).length) delete page.texts[block];
      break;
    }
    case "image": {
      const image = baseImage(html, block, op.i);
      if (!image) throw new HttpError(404, "Картинка не найдена");
      const src = str(op.src, 300);
      if (!/^\/assets\/uploads\/[\w.-]+\.(webp|jpe?g|png)$/.test(src)) throw new HttpError(400, "Картинку нужно загрузить через панель");
      page.images[block] = page.images[block] || {};
      page.images[block][op.i] = { from: image.from, to: src, width: Number(op.width) || 0, height: Number(op.height) || 0, alt: str(op.alt ?? image.alt, 200) };
      break;
    }
    case "image-reset": {
      if (page.images[block]) delete page.images[block][op.i];
      if (page.images[block] && !Object.keys(page.images[block]).length) delete page.images[block];
      break;
    }
    case "move": {
      const order = effectiveOrder(keys, page).filter(key => !page.deleted.includes(key));
      const at = order.indexOf(block);
      const to = at + (op.dir < 0 ? -1 : 1);
      if (at < 0 || to < 0 || to >= order.length) throw new HttpError(400, op.dir < 0 ? "Блок уже первый" : "Блок уже последний");
      [order[at], order[to]] = [order[to], order[at]];
      page.order = [...order, ...page.deleted.filter(key => keys.includes(key))];
      if (page.order.join() === keys.join()) page.order = null;
      break;
    }
    case "hide":
      page.hidden = op.hidden ? [...new Set([...page.hidden, block])] : page.hidden.filter(key => key !== block);
      break;
    case "delete":
      page.deleted = [...new Set([...page.deleted, block])];
      page.hidden = page.hidden.filter(key => key !== block);
      break;
    case "restore":
      page.deleted = page.deleted.filter(key => key !== block);
      break;
    case "reset-block":
      delete page.texts[block];
      delete page.images[block];
      break;
    case "reset-page":
      saveDraft(`page:${route}`, { seo: page.seo, order: null, hidden: [], deleted: [], texts: {}, images: {} }, user);
      return pageDraft(route);
    case "seo": {
      const seo = {
        title: str(op.seo?.title, 200), description: str(op.seo?.description, 400),
        keywords: Array.isArray(op.seo?.keywords) ? op.seo.keywords.map(k => str(k, 80)).filter(Boolean).slice(0, 20) : undefined,
        image: str(op.seo?.image, 300), imageWidth: Number(op.seo?.imageWidth) || undefined, imageHeight: Number(op.seo?.imageHeight) || undefined,
        noindex: Boolean(op.seo?.noindex)
      };
      if (seo.image && !/^\/assets\/[\w./-]+\.(webp|jpe?g|png)$/.test(seo.image)) throw new HttpError(400, "Обложку нужно загрузить через панель");
      if (seo.title && seo.title.length < 10) throw new HttpError(400, "Title - от 10 символов");
      if (seo.description && seo.description.length < 50) throw new HttpError(400, "Description - от 50 символов");
      checkSeoUnique(route, seo);
      page.seo = Object.fromEntries(Object.entries(seo).filter(([, value]) => value !== undefined && value !== "" && value !== false));
      break;
    }
    default:
      throw new HttpError(400, "Неизвестное действие");
  }
  saveDraft(`page:${route}`, page, user);
  return page;
}

// В текстовом узле сохраняем исходные пробелы по краям, иначе слова склеятся с соседними элементами.
function keepSpaces(from, value) {
  const lead = from.match(/^\s*/)[0], trail = from.match(/\s*$/)[0];
  return lead + value.trim() + trail;
}
