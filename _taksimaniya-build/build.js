// Статические страницы парка. Каталог и условия программ берём из одного набора данных.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const vm = require("node:vm");

const OUT = path.resolve(__dirname, "../taksimaniya-demo");
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8");
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(OUT, "assets/js/cars.js"), "utf8"), ctx);
const { TAXI_CARS: cars, TAXI_CLASSES: classes, TAXI_PLANS: plansFor, TAXI_MODEL_URL: carUrl } = ctx.window;
const rentalUrl = "/arenda-avto/";
const buyoutUrl = "/vykup-avto/";
const catalogUrl = format => format === "buyout" ? buyoutUrl : rentalUrl;
const byFormat = format => cars.filter(car => format === "buyout" ? car.buyout.length : car.rent);
const byClass = key => byFormat("rent").filter(car => car.cls === key);
const forOffer = (car, format) => plansFor(car).filter(plan => !format || plan.format === format);
const publishUrl = process.env.TAXIMANIA_SITE_URL;
const site = new URL(publishUrl || "https://vseleznev54.github.io/-/");
if (!/^https?:$/.test(site.protocol) || site.search || site.hash || site.username || site.password) {
  throw Error("TAXIMANIA_SITE_URL должен быть адресом сайта без параметров и фрагмента.");
}
if (!site.pathname.endsWith("/")) site.pathname += "/";
const absolute = route => new URL(route.replace(/^\//, ""), site).href;
const robots = publishUrl ? "index, follow" : "noindex, nofollow";
const money = number => Math.round(number).toLocaleString("ru-RU").replace(/\u00a0/g, " ");
const plural = new Intl.PluralRules("ru");
const models = n => `${n} ${({ one: "модель", few: "модели", many: "моделей" })[plural.select(n)]}`;
const esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const arrow = `<span class="btn__icon">${icon("arrow")}${icon("arrow")}</span>`;
const featuredHomeId = "tenet-t7";
const regularDailyPrice = car => car.rentLater || plansFor(car)[0].daily;
function priceDay(key) {
  const list = byClass(key);
  const rents = list.map(car => car.rent).filter(Boolean);
  return rents.length ? Math.min(...rents) : 0;
}

function actions(car, withArrow = false, format) {
  const size = withArrow ? "" : " btn--sm btn--plain";
  const button = (format, label, theme = "") => `<button type="button" class="btn${size}${theme}" data-enquiry data-car="${car.id}" data-format="${format}">${label}${withArrow ? arrow : ""}</button>`;
  return [
    car.rent && format !== "buyout" ? button("rent", "Заявка на аренду") : "",
    car.buyout.length && format !== "rent" ? button("buyout", "Заявка на выкуп", " btn--dark") : ""
  ].join("");
}

function card(car, onHome, format) {
  const name = esc(car.name);
  const cls = esc(classes[car.cls].name);
  const buyPrice = Math.min(...car.buyout.map(offer => offer.price));
  const dailyPrice = format === "buyout" ? buyPrice : onHome ? regularDailyPrice(car) : car.rent || buyPrice;
  const cardClass = onHome && car.id === featuredHomeId ? "car-card car-card--featured" : "car-card";
  const images = car.img.slice(0, 3);
  const photos = images.map((src, i) => `<img${i ? "" : ' class="is-active"'} src="${esc(src)}" alt="${name} — фото ${i + 1}" loading="lazy" decoding="async" width="1100" height="733">`);
  const tags = [`<span class="tag">${cls}</span>`];
  if (car.badge && car.badge !== classes[car.cls].name && car.badge !== "Бизнес-класс") tags.push(`<span class="tag tag--orange">${esc(car.badge)}</span>`);
  const specs = [["gear", car.gearbox], ["engine", car.engine], [car.fuel === "electro" ? "bolt" : "fuel", car.fuelLabel], ["route", car.usage]];
  const prices = [];
  if (car.rent && format !== "buyout") {
    let label = "Аренда", note = "";
    if (car.rentLater) {
      label += onHome ? " со 2-й недели" : ", 1-я неделя";
      const otherRate = onHome ? `1-я неделя — ${money(car.rent)} ₽/сут` : `далее ${money(car.rentLater)} ₽`;
      note = `<div class="price__note">${otherRate}</div>`;
    }
    prices.push(`<div class="price"><div class="price__label">${label}</div><div class="price__value">${money(dailyPrice)} ₽<small>/сут</small></div>${note}</div>`);
  }
  if (car.buyout.length && format !== "rent") prices.push(`<div class="price price--buyout"><div class="price__label">С выкупом</div><div class="price__value">${car.buyout.length > 1 ? "от " : ""}${money(buyPrice)} ₽<small>/сут</small></div><div class="price__note">${car.buyout.map(b => esc(b.term)).join(" или ")}</div></div>`);
  return `<article class="${cardClass}" id="car-${car.id}" data-car="${car.id}" data-cls="${car.cls}" data-body="${car.body}" data-fuel="${car.fuel}" data-price="${dailyPrice}" data-order="${cars.indexOf(car)}">
    <a class="car-card__media" href="${carUrl(car, format)}" aria-label="Подробнее о ${name}" tabindex="-1">
      ${photos.join("\n      ")}
      <div class="car-card__dots" aria-hidden="true">${images.map((_, i) => `<i${i ? "" : ' class="is-active"'}></i>`).join("")}</div>
      <div class="car-card__tags">${tags.join("")}</div>
    </a>
    <div class="car-card__body">
      <h3 class="car-card__name"><a href="${carUrl(car, format)}">${name}</a></h3>
      <ul class="car-card__specs" aria-label="Характеристики">${specs.map(([pic, value]) => `<li>${icon(pic)}<span>${esc(value)}</span></li>`).join("")}</ul>
      <div class="car-card__prices">${prices.join("")}</div>
      <div class="car-card__actions">${actions(car, false, format)}</div>
    </div>
  </article>`;
}
const cardsHtml = (list, onHome = false, format) => list.map(car => card(car, onHome, format)).join("\n");

function catalogVars(format, key = "") {
  const list = key ? byClass(key) : byFormat(format);
  const links = [["", { name: "Все классы", url: rentalUrl }], ...Object.entries(classes)];
  const filters = links.map(([id, tariff]) => `<a class="chip" data-catalog-link href="${tariff.url}#catalog"${id === key ? ' aria-current="page"' : ""}>${esc(tariff.name)}</a>`);
  return {
    offer_format: format, catalog_class: key, catalog_cards: cardsHtml(list, false, format),
    catalog_count: `В каталоге <b>${models(list.length)}</b>`,
    catalog_enquiry: `data-format="${format}"${key ? ` data-tariff="${key}"` : ""}`,
    tariff_filters: format === "rent" ? `<div class="filters__group" role="group" aria-label="Класс">${filters.join("\n")}</div><span class="filters__sep" aria-hidden="true"></span>` : ""
  };
}

function calcVars(car, format) {
  const key = car ? car.cls : "comfort";
  const tariff = classes[key];
  const plans = car ? forOffer(car, format) : [];
  const daily = car ? plans[0].daily : priceDay(key);
  const gross = tariff.hour * 10 * 6, weekly = daily * 7;
  const later = plans[0]?.laterDaily || daily;
  const title = `Оставить заявку на тариф «${tariff.name}»`;
  const options = plans.map(plan => `<option value="${plan.key}">${esc(plan.label)} · ${money(plan.daily)} ₽/сутки</option>`).join("");
  const buttons = Object.entries(classes).map(([id, cl]) => `<button type="button" data-tariff="${id}" aria-pressed="${id === key}">${esc(cl.name)}</button>`).join("");
  return {
    calc_model: car?.id || "", calc_tariff_name: esc(tariff.name), calc_net: money(gross - weekly),
    calc_gross: money(gross), calc_rent: "− " + money(weekly), calc_month: "≈ " + money(gross * 4.3 - weekly - later * 7 * 3.3),
    calc_intro: car ? `Выберите график смен для ${esc(car.name)}. В расчёте учтём ежедневный платёж по выбранным условиям.` : "Выберите тариф и график смен. Посчитаем выручку за неделю и вычтем плату за автомобиль.",
    calc_controls: car
      ? `<label class="calc__label" for="calc-plan">Условия для ${esc(car.name)}</label><select class="select" id="calc-plan" data-calc-plan>${options}</select>`
      : `<p class="calc__label" id="calc-tariff">Тариф</p><div class="seg" role="group" aria-labelledby="calc-tariff">${buttons}</div>`,
    calc_cta_attrs: `data-tariff="${key}"${car ? ` data-car="${car.id}" data-format="${plans[0].format}" data-plan="${plans[0].key}"` : ""}`,
    calc_cta_label: car ? `Заявка на ${plans[0].format === "rent" ? "аренду" : "выкуп"}` : title
  };
}

function seo(title, description, image, crumbs = [], ogType = "website") {
  const items = [["Главная", "/"], ...crumbs];
  const current = items.at(-1)[1];
  return {
    robots, title: esc(title), description: esc(description), image: esc(absolute(image)),
    og_type: ogType, canonical: esc(absolute(current)),
    breadcrumbs: `<nav aria-label="Хлебные крошки"><ol class="crumbs">${items.map(([name, url], i) =>
      i === items.length - 1 ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${esc(url)}">${esc(name)}</a></li>`
    ).join("")}</ol></nav>`,
    breadcrumbs_json: JSON.stringify({
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: absolute(url) }))
    }).replace(/</g, "\\u003c")
  };
}

function filmFiles(slug, posterDir = "assets/img/cars") {
  return {
    src: `assets/video/${slug}.mp4`, portraitSrc: `assets/video/${slug}-portrait.mp4`,
    poster: `${posterDir}/${slug}-poster.webp`, portraitPoster: `${posterDir}/${slug}-portrait.webp`
  };
}

const modelFilm = car => car.video === true ? filmFiles(car.id) : car.video;

function filmVars(film) {
  const sources = [["data-src", film.src], ["data-mobile-src", film.mobileSrc], ["data-portrait-src", film.portraitSrc]];
  return {
    film_poster: esc(film.poster),
    video_sources: sources.filter(([, src]) => src).map(([attr, src]) => `${attr}="${esc(src)}"`).join(" "),
    portrait_cover: film.portraitPoster ? `\n    <source media="(max-aspect-ratio: 3/4)" srcset="${esc(film.portraitPoster)}">` : ""
  };
}

function modelMedia(car, film = modelFilm(car)) {
  if (film) return { partials: { "model-media": "film-media" }, ...filmVars(film) };
  return { partials: { "model-media": "photo-media" }, hero_photo: esc(car.img[0]) };
}

function modelVars(car, format) {
  const tariff = classes[car.cls];
  const film = modelFilm(car);
  const name = esc(car.name);
  const buyout = format === "buyout";
  const verb = buyout ? "Выкуп авто" : "Аренда авто";
  const headline = `${verb} ${car.name} под такси в Москве`;
  const plans = forOffer(car, format);
  const parent = buyout ? ["Выкуп авто", buyoutUrl] : ["Аренда авто", rentalUrl];
  const crumbs = [parent, ...(buyout ? [] : [[tariff.name, tariff.url]]), [car.name, carUrl(car, format)]];
  const mediaDescription = film ? "Видео проезда, фотографии и характеристики." : "Фотографии, характеристики и расчёт дохода.";
  const description = `${car.name} для тарифа «${tariff.name}» в Москве. ${plans.map(p => `${p.label} — ${money(p.daily)} ₽/сутки`).join(". ")}. ${mediaDescription}`;
  const photoThumbs = car.img.map((src, i) => `<button type="button" data-thumb="${i}" aria-label="Фото ${i + 1} из ${car.img.length}" aria-current="${i === 0}"><img src="${esc(src)}" alt="" width="300" height="200" loading="lazy"></button>`);
  const specs = [["Кузов", car.body === "crossover" ? "Кроссовер" : "Седан"], ["Коробка передач", car.gearbox], ["Двигатель", car.engine], [car.fuel === "electro" ? "Запас хода" : "Расход топлива", car.usage]];
  if (car.year) specs.unshift(["Год выпуска", car.year]);
  specs.push(["Тип топлива", car.fuelLabel]);
  const benefit = (pic, heading, body) => `<article><span class="model-benefit-icon">${icon(pic)}</span><h3>${esc(heading)}</h3><p>${esc(body)}</p></article>`;
  const advantage = car.advantage || { title: car.body === "crossover" ? "Кроссовер для смен в такси" : "Седан для смен в такси", text: `${car.name} доступен для работы в тарифе «${tariff.name}» в Москве.` };
  const practical = car.fuel === "electro"
    ? ["bolt", "Без расходов на бензин", "При планировании смены учитывайте стоимость зарядки и расположение станций на маршруте."]
    : ["fuel", "Планирование затрат на бензин", `Расход ${car.name} — ${car.usage}. По нему можно заранее оценить расходы на топливо для своего пробега.`];
  const related = byFormat(format).filter(item => item !== car).sort((a, b) => Number(b.cls === car.cls) - Number(a.cls === car.cls) || Number(b.body === car.body) - Number(a.body === car.body)).slice(0, 3);
  const prices = plans.map(p => `<div class="detail__price${p.format === "buyout" ? " detail__price--buyout" : ""}"><span>${esc(p.label)}</span><b>${money(p.daily)} ₽/сутки</b></div>`).join("");
  const heroRate = (label, price) => `<div><dt>${esc(label)}</dt><dd>${price} <small>₽/сутки</small></dd></div>`;
  const heroRates = plans.filter(p => !buyout || plans.length === 1).map(p => heroRate(p.label, money(p.daily)));
  if (buyout && plans.length > 1) heroRates.push(heroRate("С выкупом", "от " + money(Math.min(...car.buyout.map(b => b.price)))));
  return {
    ...seo(`${headline} — Таксимания`, description, film?.poster || car.img[0], crumbs),
    ...calcVars(car, format), model_verb: verb, offer_format: format, model_id: car.id, model_name: name, cur: format,
    ...modelMedia(car, film), gallery_image: esc(car.img[0]), photo_count: car.img.length,
    hero_rates: heroRates.join(""),
    hero_actions: actions(car, true, format),
    model_tariff: `<div><dt>Тариф</dt><dd>${buyout ? esc(tariff.name) : `<a href="${tariff.url}">${esc(tariff.name)} ${icon("arrow-ur")}</a>`}</dd></div>`,
    catalog_url: catalogUrl(format), related_title: buyout ? "Другие машины с выкупом" : "Другие машины в аренду",
    thumbs: photoThumbs.join(""),
    specs: specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join(""),
    offer_details: `<h3 class="h3 detail__terms-title">${buyout ? "Сроки и платежи по выкупу" : "Ставка аренды"}</h3>
      <div class="detail__prices">${prices}</div>
      ${buyout ? '<p class="detail__note">Первый взнос, график, общую сумму и порядок перехода собственности уточняйте по договору.</p>' : ""}
      ${car.rent && car.buyout.length ? `<a class="link-arrow" href="${carUrl(car, buyout ? "rent" : "buyout")}">${buyout ? "Посмотреть обычную аренду" : "Посмотреть условия выкупа"} ${icon("arrow")}</a>` : ""}`,
    benefits: [benefit("car", advantage.title, advantage.text), benefit(...practical), benefit("wrench", "Обслуживание в парке", `Плановое обслуживание ${car.name} проходит в сервисе Таксимании. С вопросами по машине можно обратиться в поддержку парка круглосуточно.`)].join(""),
    related: cardsHtml(related, false, format),
    float_label: `${name} · <b>${money(plans[0].daily)} ₽/сутки</b>`,
    float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-car="${car.id}" data-format="${plans[0].format}">Заявка на ${buyout ? "выкуп" : "аренду"} ${arrow}</button>`
  };
}

function relativeLinks(html, filename) {
  const depth = filename.split("/").length - 1;
  const prefix = "../".repeat(depth) || "./";
  return html.replace(/(\s(?:href|src|srcset|poster|data-(?:src|mobile-src|portrait-src))=")(assets\/[^"]+|\/(?!\/)[^"]*)/g,
    (_, attr, url) => attr + prefix + url.replace(/^\//, ""));
}

function render(template, vars) {
  const include = text => text.replace(/\{\{> ([\w-]+)\}\}/g, (_, name) => include(read(`partials/${vars.partials?.[name] || name}.html`)));
  const html = include(read(`pages/${template}.html`).replace("{{content}}", () => vars.content || ""))
    .replace(/\{\{cur:(\w+)\}\}/g, (_, key) => key === vars.cur ? ' aria-current="page"' : "")
    .replace(/\{\{count:([\w-]+)\}\}/g, (_, key) => models(byClass(key).length))
    .replace(/\{\{price:([\w-]+)\}\}/g, (_, key) => money(priceDay(key)))
    .replace(/\{\{url:([\w-]+)\}\}/g, (_, key) => classes[key].url)
    .replace(/\{\{i:([\w-]+)\}\}/g, (_, name) => icon(name))
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(vars, key)) throw Error(`Отсутствует значение {{${key}}} для ${template}`);
      return vars[key];
    });
  if (html.includes("{{")) throw Error(`Незаполненный шаблон: ${template}`);
  return html.replace(/^[ \t]+$/gm, "");
}

const defaults = {
  arrow, cur: "", rental_count: models(byFormat("rent").length), buyout_count: models(byFormat("buyout").length), float_label: "Аренда от <b>1 600 ₽/сутки</b> · без залога",
  float_cta: `<button class="btn btn--sm" type="button" data-enquiry>Оставить заявку ${arrow}</button>`
};
const pages = new Map();
const add = (route, template, vars) => {
  const file = route.slice(1) + "index.html";
  pages.set(file, relativeLinks(render(template, { ...defaults, ...vars }), file));
};
const homeCars = [
  ...cars.filter(car => car.id === featuredHomeId),
  ...cars.filter(car => car.id !== featuredHomeId).sort((a, b) => regularDailyPrice(b) - regularDailyPrice(a))
];
const fleetFiles = { ...filmFiles("fleet-drive", "assets/img"), mobileSrc: "assets/video/taksimaniya-drive-mobile.mp4" };
const fleetFilm = Object.fromEntries(Object.entries(fleetFiles).map(([key, file]) => {
  const digest = createHash("sha256").update(fs.readFileSync(path.join(OUT, file))).digest("hex");
  return [key, `${file}?v=${digest.slice(0, 12)}`];
}));
const coverImage = "assets/img/cars/tiggo8-1.webp";
const homeTitle = "Таксимания — таксопарк в Москве";
const articles = require("./articles");
const articleUrl = article => `/stati/${article.id}/`;
const articleCards = articles.map((article, i) => `<a class="post" href="${articleUrl(article)}">
  <span class="post__img"><img src="assets/img/blog-${i + 1}.webp" alt="" loading="lazy" width="760" height="428"></span>
  <span class="post__body"><span class="post__cat">${esc(article.category)}</span>
    <span class="h4" style="margin-top:10px;font-size:22px;font-weight:500;letter-spacing:-.02em">${esc(article.title)}</span>
    <span class="text-muted" style="margin-top:10px;font-size:15px">${esc(article.intro)}</span>
    <span class="post__more">Читать ${icon("arrow")}</span>
  </span></a>`).join("\n");

add("/", "index", {
  ...seo(homeTitle, "Таксимания — московский таксопарк. Автомобили в аренду и с выкупом, условия выдачи и контакты.", coverImage),
  ...calcVars(), ...filmVars(fleetFilm), cur: "home", fleet_count: models(cars.length),
  fleet_cards: cardsHtml(homeCars, true), article_cards: articleCards,
  quiz_classes: Object.entries(classes).map(([key, cl]) => `<label class="quiz-choice"><input type="radio" name="tariff" value="${key}"><span><b>${esc(cl.name)}</b></span></label>`).join(""),
  float_cta: `<a class="btn btn--sm" href="${rentalUrl}">Выбрать автомобиль ${arrow}</a>`
});
const rentalClasses = Object.entries(classes).filter(([key]) => byClass(key).length).map(([key, tariff]) => {
  const group = byClass(key), initial = group.find(car => car.rent === priceDay(key));
  return `<a class="class-tile" href="${tariff.url}"><img src="${esc(initial.img[0])}" alt="" width="1100" height="733"><span><b>${esc(tariff.name)}</b><span>${models(group.length)} · от ${money(priceDay(key))} ₽</span></span></a>`;
}).join("\n");
const rentalCover = byFormat("rent").find(car => car.id === "kia-rio") || byFormat("rent")[0];
add(rentalUrl, "avtopark", {
  ...seo("Аренда авто под такси в Москве — Таксимания", "Каталог машин в обычную аренду. Ставки по моделям и классы Эконом, Комфорт, Комфорт+ и Бизнес.", rentalCover.img[0], [["Аренда авто", rentalUrl]]),
  ...catalogVars("rent"), ...modelMedia(rentalCover), cur: "rent", rental_classes: rentalClasses
});
const buyoutStart = Math.min(...byFormat("buyout").flatMap(car => forOffer(car, "buyout").map(plan => plan.daily)));
add(buyoutUrl, "buyout", {
  ...seo("Выкуп авто под такси в Москве — Таксимания", "Автомобили для такси с правом выкупа. Сравните модели, платёж за сутки и срок выкупа.", coverImage, [["Выкуп авто", buyoutUrl]]),
  ...catalogVars("buyout"), ...filmVars(fleetFilm), cur: "buyout",
  float_label: `Выкуп авто от <b>${money(buyoutStart)} ₽/сутки</b>`,
  float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="buyout">Заявка на выкуп ${arrow}</button>`,
  start_buyout: money(buyoutStart)
});

for (const [key, tariff] of Object.entries(classes)) {
  const list = byClass(key);
  if (!list.length) continue;
  const price = priceDay(key);
  const cover = list.find(car => car.video) || list.find(car => car.rent === price) || list[0];
  add(tariff.url, "tariff", {
    ...catalogVars("rent", key), ...seo(`Аренда авто под такси «${tariff.name}» в Москве — Таксимания`,
      `Аренда автомобилей для работы в тарифе «${tariff.name}» в Москве. В каталоге ${models(list.length)}, от ${money(price)} ₽ в сутки.`, cover.img[0], [["Аренда авто", rentalUrl], [tariff.name, tariff.url]]),
    ...modelMedia(cover), cur: "rent", tariff_name: esc(tariff.name), tariff_intro: esc(tariff.intro), price_day: money(price), count_models: models(list.length),
    float_label: `${esc(tariff.name)} · <b>от ${money(price)} ₽/сутки</b>`,
    float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="rent" data-tariff="${key}">Заявка на тариф ${arrow}</button>`
  });
}
for (const format of ["rent", "buyout"]) {
  for (const car of byFormat(format)) add(carUrl(car, format), "model", modelVars(car, format));
}

function addInfo(route, { nav, name, intro, content, cta = "", crumbs, image = coverImage, ogType }) {
  add(route, "information", {
    ...seo(`${name} — Таксимания`, intro, image, [...(crumbs || []), [name, route]], ogType),
    cur: nav, heading: esc(name), intro: esc(intro), content, cta, ...calcVars()
  });
}

const companyLinks = [
  ["Отзывы", "/otzyvy/"], ["Статьи", "/stati/"], ["Контакты", "/kontakty/"]
].map(([title, route]) => `<a class="btn btn--outline" href="${route}">${title} ${arrow}</a>`).join("\n");
const quote = (label, text) => `<article class="inc"><h3>${esc(label)}</h3><p>${esc(text)}</p></article>`;
const costRows = Object.entries(classes).flatMap(([key, tariff]) => byClass(key).map(car => `<tr><th scope="row"><a class="link-arrow" href="${carUrl(car, "rent")}">${esc(car.name)} ${icon("arrow-ur")}</a></th><td>${esc(tariff.name)}</td><td>${money(car.rent)} ₽/сутки${car.rentLater ? ` в первую неделю, далее ${money(car.rentLater)} ₽/сутки` : ""}</td></tr>`)).join("\n");

addInfo("/pravila-arendy/", {
  nav: "rules", name: "Правила аренды",
  intro: "Что понадобится для получения автомобиля, как зафиксировать ставку и куда обратиться по вопросам оплаты, обслуживания и возврата.",
  cta: '<a class="btn btn--outline" href="#requirements">Список документов</a>',
  content: `{{> requirements}}<section class="section section--tight" aria-labelledby="payment-heading"><div class="container">
    <div class="sec-head"><h2 class="h2" id="payment-heading">Оплата, обслуживание и возврат</h2></div>
    <div class="included">
      ${quote("Первый платёж и график", "Перед выдачей проверьте ставку по модели и согласуйте сумму первого платежа. Порядок оплаты фиксируется в договоре.")}
      ${quote("Обслуживание и ДТП", "По вопросам обслуживания, неисправностей и ДТП обращайтесь в поддержку парка. Номер поддержки указан на странице контактов.")}
      ${quote("Возврат", "Согласуйте дату и место возврата заранее. Уточните, какие документы и комплект принадлежностей нужно вернуть с автомобилем.")}
    </div></div></section>{{> faq}}`
});

addInfo("/ceny/", {
  nav: "prices", name: "Цены и заработок",
  intro: "Ставки обычной аренды по моделям, условия первой недели и ориентировочный расчёт заработка за смены.",
  cta: '<a class="btn btn--outline" href="#calc">Открыть калькулятор</a>',
  content: `<section class="section section--tight" aria-labelledby="rates-title"><div class="container">
    <div class="sec-head"><h2 class="h2" id="rates-title">Ставки аренды</h2><a class="link-arrow" href="${buyoutUrl}">Платежи по выкупу ${icon("arrow")}</a></div>
    <div class="compare"><div class="compare__wrap" role="region" tabindex="0" aria-label="Таблица ставок аренды"><table><thead><tr><th scope="col">Модель</th><th scope="col">Класс</th><th scope="col">Аренда</th></tr></thead><tbody>${costRows}</tbody></table></div></div>
    <p class="text-muted" style="margin-top:20px">Перед выдачей уточняйте наличие, ставку и порядок платежей. Калькулятор вычитает плату за автомобиль. Расходы на топливо или зарядку считайте отдельно.</p>
  </div></section>{{> calculator}}`
});

addInfo("/o-kompanii/", {
  nav: "company", name: "О компании",
  intro: "«Таксимания» — московский парк для водителей такси. Помогаем выбрать автомобиль, оформить аренду и получить машину в офисе.",
  cta: `<a class="btn" href="${rentalUrl}">Выбрать авто ${arrow}</a>`,
  content: `<section class="section section--tight" aria-labelledby="park-title"><div class="container">
    <div class="sec-head"><h2 class="h2" id="park-title">Таксимания в Москве</h2></div>
    <div class="included">
      ${quote("Четыре класса", "В каталоге есть обычная аренда от Эконома до Бизнеса. Формат выкупа доступен для части моделей.")}
      ${quote("Оформление в офисе", "Офис выдачи находится на Загородном шоссе. До визита уточните наличие выбранной машины и список документов.")}
      ${quote("Поддержка водителей", "Вопросы о выдаче и машине можно задать по телефону или в мессенджере.")}
    </div><div class="hero__actions" style="margin-top:28px">${companyLinks}</div>
  </div></section>`
});
addInfo("/otzyvy/", {
  nav: "reviews", name: "Отзывы водителей",
  intro: "Что водители рассказывают о выборе машин, выдаче и работе с парком. Полную ленту отзывов можно открыть на Яндекс Картах.",
  cta: '<a class="btn btn--outline" href="https://yandex.ru/maps/org/taksimaniya/178258624214/reviews/" target="_blank" rel="noopener">Отзывы на Яндекс Картах</a>',
  content: "{{> reviews}}"
});
addInfo("/stati/", {
  nav: "articles", name: "Статьи для водителей",
  intro: "Как сравнить обычную аренду и выкуп, прочитать график платежей и выбрать программу под свои смены.",
  content: `<section class="section section--tight" aria-label="Материалы об аренде и выкупе"><div class="container">
    <div class="blog">${articleCards}</div>
  </div></section>`
});
addInfo("/kontakty/", {
  nav: "contacts", name: "Контакты и выдача автомобилей",
  intro: "Офис «Таксимании» в Москве, адрес выдачи и способы связаться с парком перед визитом.",
  cta: '<a class="btn" href="tel:+74950851616">+7 (495) 085-16-16</a>',
  content: "{{> contacts}}"
});

articles.forEach((article, i) => addInfo(articleUrl(article), {
  nav: "articles", name: article.title, intro: article.intro, crumbs: [["Статьи", "/stati/"]],
  image: `assets/img/blog-${i + 1}.webp`, ogType: "article",
  content: `<article class="section section--tight"><div class="container">
    <div class="seo">
      <img src="assets/img/blog-${i + 1}.webp" alt="" width="760" height="428">
      <div class="seo__text">${article.sections.map(([title, body]) => `<h2 class="h3" style="margin:0 0 12px">${esc(title)}</h2><p style="margin-bottom:24px">${esc(body)}</p>`).join("")}
        <a class="link-arrow" href="${article.cta[1]}">${esc(article.cta[0])} ${icon("arrow")}</a>
      </div>
    </div></div></article>`
}));

const legacyModels = Object.fromEntries(cars.map(car => [car.id, {
  rent: car.rent ? carUrl(car, "rent") : null,
  buyout: car.buyout.length ? carUrl(car, "buyout") : null
}]));
const oldClasses = Object.fromEntries(Object.entries(classes).map(([key, tariff]) => [key, tariff.url]));
function addAlias(file, route, legacyCatalog = false) {
  const canonical = esc(absolute(route));
  const initial = JSON.stringify(route);
  const redirect = legacyCatalog ? `
    const params = new URLSearchParams(location.search);
    const withBuyout = params.get("format") === "buyout";
    const model = location.hash.startsWith("#car-") ? location.hash.slice(5) : "";
    const modelPaths = ${JSON.stringify(legacyModels)};
    const classPaths = ${JSON.stringify(oldClasses)};
    const found = Object.hasOwn(modelPaths, model) ? modelPaths[model] : null;
    const selected = found && (withBuyout ? found.buyout || found.rent : found.rent || found.buyout);
    const classId = params.get("class");
    const catalog = withBuyout ? ${JSON.stringify(buyoutUrl)} :
      (Object.hasOwn(classPaths, classId) ? classPaths[classId] : ${initial});
    const target = new URL("." + (selected || catalog), location.href);
    params.delete("format");
    params.delete("class");
    if (!selected) {
      target.search = params;
      target.hash = location.hash;
    }
    location.replace(target.href);
  ` : `location.replace(new URL("." + ${initial}, location.href).href + location.search + location.hash);`;
  fs.writeFileSync(path.join(OUT, file), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Таксимания — новый адрес страницы</title><meta name="robots" content="noindex, follow"><link rel="canonical" href="${canonical}">
<script>${redirect}</script></head><body><p><a href=".${route}">Перейти на новый адрес</a></p></body></html>
`);
}

for (const [filename, html] of pages) {
  const target = path.join(OUT, filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== html) fs.writeFileSync(target, html);
}
addAlias("avtopark.html", rentalUrl, true);
for (const tariff of Object.values(classes)) addAlias(`tarif-${tariff.url.split("/").at(-2)}.html`, tariff.url);
for (const car of cars) addAlias(`avto-${car.id}.html`, carUrl(car));

const sitemap = Array.from(pages.keys(), filename => `  <url><loc>${esc(absolute(filename.replace(/index\.html$/, "")))}</loc></url>`);
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.join("\n")}
</urlset>
`);
console.log(`Собрано уникальных страниц: ${pages.size}, карточек аренды: ${byFormat("rent").length}, карточек выкупа: ${byFormat("buyout").length}`);
