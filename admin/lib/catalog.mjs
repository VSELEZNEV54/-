// Модели, классы, программы и цены - из того же cars.js, что и у сайта.
// Цены, измененные в панели, накладываются сверху той же функцией TAXI_SET_PRICES, что и при сборке сайта.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { config } from "./config.mjs";
import { publishedOf } from "./content.mjs";
import { json } from "./db.mjs";

export const PRICES = "prices";
const carsFile = () => path.join(config.siteSource, "assets/js/cars.js");
const cache = new Map();

// cars.js с ценами панели: для предпросмотра, где работают калькулятор и подбор.
export function catalogSource(prices) {
  return `${fs.readFileSync(carsFile(), "utf8")}\nwindow.TAXI_SET_PRICES?.(${JSON.stringify(prices || {})});\n`;
}

// Без аргумента - цены, которые сейчас на сайте. {} - исходные цены из кода.
export function catalog(prices = publishedOf(PRICES)) {
  const stat = fs.statSync(carsFile(), { throwIfNoEntry: false });
  if (!stat) return { cars: [], classes: {}, plans: () => [], rate: () => null };
  const key = `${stat.mtimeMs} ${JSON.stringify(prices || {})}`;
  if (cache.has(key)) return cache.get(key);
  const ctx = { window: {} };
  vm.runInNewContext(catalogSource(prices), ctx, { timeout: 1000 });
  const { TAXI_CARS: cars = [], TAXI_CLASSES: classes = {}, TAXI_PLANS: plans = () => [], TAXI_RATE: rate = () => null } = ctx.window;
  if (cache.size > 8) cache.clear();
  cache.set(key, { cars, classes, plans, rate });
  return cache.get(key);
}

export function describeLead(lead) {
  const { cars, classes, plans } = catalog();
  const car = cars.find(item => item.id === lead.car);
  const plan = car ? plans(car).find(item => item.key === lead.plan) : null;
  return {
    carName: car?.name || lead.car || "",
    tariffName: classes[lead.tariff]?.name || lead.tariff || "",
    formatName: { rent: "Аренда", buyout: "Выкуп" }[lead.format] || lead.format || "",
    // Цена в заявке - та, что была на сайте, когда ее оставили.
    planName: json(lead.extra).planName || (plan ? `${plan.label} · ${plan.daily.toLocaleString("ru-RU")} ₽/сутки` : lead.plan || "")
  };
}
