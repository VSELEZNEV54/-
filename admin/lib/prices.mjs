// Цены парка. У каждой модели и программы одна цена: от нее зависят карточки, страницы моделей и классов,
// таблица ставок, калькулятор, подбор, вопросы и ответы, описания для поиска и обложки для соцсетей.
// Хранятся только отличия от cars.js: { "kia-rio": { "rent": 1700, "buyout-0": 2100 } }, ключи - из TAXI_PLANS.
import { catalog, PRICES } from "./catalog.mjs";
import { articles, discardDraft, draftOf, publishedOf, saveDraft } from "./content.mjs";
import { HttpError } from "./http.mjs";

const MIN = 100, MAX = 100_000;
const money = value => value.toLocaleString("ru-RU").replace(/\u00a0|\u202f/g, " ");

export const draftPrices = () => draftOf(PRICES) || {};
export const publishedPrices = () => publishedOf(PRICES) || {};
// Функция «ключ - цена» для разметки страниц.
export const rateReader = prices => {
  const { rate } = catalog(prices);
  return key => rate(key)?.price;
};

function fields() {
  const base = catalog({}), live = catalog(publishedPrices()), draft = catalog(draftPrices());
  return base.cars.map(car => {
    const at = cat => cat.plans(cat.cars.find(item => item.id === car.id));
    const livePlans = at(live), draftPlans = at(draft);
    return {
      id: car.id, name: car.name, cls: car.cls, class_name: base.classes[car.cls]?.name || "", fuel: car.fuel, image: `/${car.img?.[0] || ""}`,
      fields: base.plans(car).map((plan, i) => ({
        key: plan.key, format: plan.format, label: plan.label, value: draftPlans[i].daily, published: livePlans[i].daily, base: plan.daily
      }))
    };
  });
}

// Цены всех ключей, которые бывают на страницах: редактор обновляет по ним открытую страницу без перезагрузки.
function rates() {
  const { cars, classes, plans, rate } = catalog(draftPrices());
  const groups = [...Object.keys(classes), ...new Set(cars.map(car => car.fuel))];
  const keys = [
    ...cars.flatMap(car => [...plans(car).map(plan => `${car.id}:${plan.key}`), `${car.id}:buyout`]),
    "min:rent", "min:buyout", ...groups.map(group => `min:rent:${group}`)
  ];
  return Object.fromEntries(keys.map(key => [key, rate(key)?.price]).filter(([, price]) => price));
}

const changed = items => items.flatMap(car => car.fields.filter(field => field.value !== field.published).map(field => ({ car, field })));

// Строки для окна публикации: что именно изменится на сайте.
export const priceChanges = () => changed(fields()).map(({ car, field }) => `${car.name}, ${field.label.toLowerCase()}: ${money(field.published)} → ${money(field.value)} ₽`);

// Цены, написанные словами в статьях блога, сами не меняются: показываем статьи, где осталась прежняя.
function staleArticles(items) {
  const old = items.flatMap(car => car.fields.flatMap(field =>
    [...new Set([field.base, field.published])].filter(price => price !== field.value).map(price => ({ car, price }))))
    .filter(({ car, price }) => !car.fields.some(field => field.value === price));
  if (!old.length) return [];
  return articles(true).filter(article => !article.deleted).map(article => {
    const text = JSON.stringify([article.title, article.intro, article.lead, article.blocks, article.faq]);
    const plain = text.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;|[\u00a0\u202f]/g, " ");
    const found = old.filter(({ car, price }) => (plain.includes(car.name) || text.includes(`/${car.id}/`))
      && new RegExp(`(^|[^\\d ]|[^\\d] )${money(price).replace(" ", " ?")}(?! ?\\d)`).test(plain));
    return found.length ? { id: article.id, title: article.title, prices: [...new Set(found.map(({ car, price }) => `${car.name} - ${money(price)} ₽`))] } : null;
  }).filter(Boolean);
}

export function priceList() {
  const items = fields();
  return { items, rates: rates(), changed: changed(items).length, articles: staleArticles(items) };
}

export function savePrices(changes, user) {
  const base = catalog({});
  const next = structuredClone(draftPrices());
  const before = catalog(draftPrices());
  const log = [];
  for (const [id, values] of Object.entries(changes || {})) {
    const car = base.cars.find(item => item.id === id);
    if (!car) throw new HttpError(404, "Такой модели нет в каталоге. Обновите страницу.");
    for (const [key, raw] of Object.entries(values || {})) {
      const plan = base.plans(car).find(item => item.key === key);
      if (!plan) throw new HttpError(404, `У ${car.name} нет такой цены. Обновите страницу.`);
      const price = Number(raw);
      if (!Number.isInteger(price) || price < MIN || price > MAX) throw new HttpError(400, `${car.name}: цена в сутки - целое число от ${money(MIN)} до ${money(MAX)} ₽`);
      const was = before.rate(`${id}:${key}`).price;
      if (was !== price) log.push(`${car.name}, ${plan.label.toLowerCase()}: ${money(was)} → ${money(price)} ₽`);
      next[id] = { ...next[id], [key]: price };
      if (price === plan.daily) delete next[id][key];
    }
  }
  // Порядок ключей - как в каталоге: одинаковые цены всегда дают одинаковую запись.
  const value = {};
  for (const car of base.cars) {
    const own = base.plans(car).filter(plan => next[car.id]?.[plan.key]).map(plan => [plan.key, next[car.id][plan.key]]);
    if (own.length) value[car.id] = Object.fromEntries(own);
  }
  saveDraft(PRICES, value, user);
  if (JSON.stringify(value) === JSON.stringify(publishedPrices())) discardDraft(PRICES);
  return log;
}

export const discardPrices = () => discardDraft(PRICES);
