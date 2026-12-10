// Названия моделей, классов и программ для карточек заявок берем из того же cars.js, что и сайт.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { config } from "./config.mjs";

let cache = { mtime: 0, data: null };

export function catalog() {
  const file = path.join(config.siteSource, "assets/js/cars.js");
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return { cars: [], classes: {}, plans: () => [] };
  if (cache.data && cache.mtime === stat.mtimeMs) return cache.data;
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), ctx, { timeout: 1000 });
  const { TAXI_CARS: cars = [], TAXI_CLASSES: classes = {}, TAXI_PLANS: plans = () => [] } = ctx.window;
  cache = { mtime: stat.mtimeMs, data: { cars, classes, plans } };
  return cache.data;
}

export function describeLead(lead) {
  const { cars, classes, plans } = catalog();
  const car = cars.find(item => item.id === lead.car);
  const plan = car ? plans(car).find(item => item.key === lead.plan) : null;
  return {
    carName: car?.name || lead.car || "",
    tariffName: classes[lead.tariff]?.name || lead.tariff || "",
    formatName: { rent: "Аренда", buyout: "Выкуп" }[lead.format] || lead.format || "",
    planName: plan ? `${plan.label} · ${plan.daily.toLocaleString("ru-RU")} ₽/сутки` : lead.plan || ""
  };
}
