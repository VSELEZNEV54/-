// Статические страницы парка. Каталог и условия программ берем из одного набора данных.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const vm = require("node:vm");

const OUT = path.resolve(__dirname, "..", process.env.TAXIMANIA_OUT || "taksimaniya-demo");
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8");
const ctx = { window: {} };
const carsFile = path.join(OUT, "assets/js/cars.js");
let carsSource = fs.readFileSync(carsFile, "utf8");
// Цены из панели управления: дописываем их в cars.js собранного сайта. Дальше все страницы строятся уже по новым ценам.
if (process.env.TAXIMANIA_CMS_PRICES) {
  const prices = fs.readFileSync(process.env.TAXIMANIA_CMS_PRICES, "utf8");
  carsSource = `${carsSource.split("\n/* Цены из панели */")[0].trimEnd()}\n\n/* Цены из панели */\nwindow.TAXI_SET_PRICES(${JSON.stringify(JSON.parse(prices))});\n`;
  fs.writeFileSync(carsFile, carsSource);
}
vm.runInNewContext(carsSource, ctx);
const { TAXI_CARS: cars, TAXI_CLASSES: classes, TAXI_PLANS: plansFor, TAXI_MODEL_URL: carUrl, TAXI_EARNINGS: earnings, TAXI_MONTH: monthly } = ctx.window;
const rentalUrl = "/arenda-avto/";
const buyoutUrl = "/vykup-avto/";
const catalogUrl = format => format === "buyout" ? buyoutUrl : rentalUrl;
const earningsUrl = "/zarabotok-v-taksi/";
const blogUrl = "/blog/";
// Служебные страницы: открываются по ссылке, но закрыты от поиска и не попадают в sitemap.
const thanksUrl = "/thanks/";
const closedPages = new Set([thanksUrl]);
const byFormat = format => cars.filter(car => format === "buyout" ? car.buyout.length : car.rent);
const byClass = key => byFormat("rent").filter(car => car.cls === key);
const forOffer = (car, format) => plansFor(car).filter(plan => !format || plan.format === format);
const seoConfig = require("./seo");
const { site, production: publishUrl } = seoConfig.siteConfig(process.env.TAXIMANIA_SITE_URL);
const absolute = route => new URL(route.replace(/^\//, ""), site).href;
const robots = publishUrl ? "index, follow, max-image-preview:large" : "noindex, nofollow";
const money = number => Math.round(number).toLocaleString("ru-RU").replace(/\u00a0/g, " ");
// Цена с ключом из cars.js (TAXI_RATE): по ключу панель находит эту цену на любой странице. "/plain" - без пробела между разрядами.
// Для title, description и других мест без разметки берем число: money(price(key)).
const price = key => {
  const found = ctx.window.TAXI_RATE(key);
  if (!found) throw Error(`Нет цены ${key}`);
  return found.price;
};
const rate = key => {
  const value = price(key.replace("/plain", ""));
  return `<data data-rate="${key}" value="${value}">${key.endsWith("/plain") ? value : money(value)}</data>`;
};
const plural = new Intl.PluralRules("ru");
const models = n => `${n} ${({ one: "модель", few: "модели", many: "моделей" })[plural.select(n)]}`;
const esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const arrow = `<span class="btn__icon">${icon("arrow")}${icon("arrow")}</span>`;
const regularPlan = car => plansFor(car).find(plan => plan.key === "rent-later") || plansFor(car)[0];
// Ключ цены, которую показывает карточка. По ней же каталог сортируется от дешевых к дорогим.
const cardRate = (car, onHome, format) => `${car.id}:${format === "buyout" || !car.rent ? "buyout" : onHome ? regularPlan(car).key : "rent"}`;
const cheapFirst = (list, onHome, format) => [...list].sort((a, b) => price(cardRate(a, onHome, format)) - price(cardRate(b, onHome, format)));
const priceDay = key => price(`min:rent:${key}`);

function actions(car, withArrow = false, format) {
  const size = withArrow ? "" : " btn--sm btn--plain";
  const button = (format, label, theme = "") => `<button type="button" class="btn${size}${theme}" data-enquiry data-car="${car.id}" data-format="${format}">${label}${withArrow ? arrow : ""}</button>`;
  const withRent = Boolean(car.rent && format !== "buyout");
  return [
    withRent ? button("rent", "Арендовать") : "",
    car.buyout.length && format !== "rent" ? button("buyout", "Выкупить", withRent ? " btn--dark" : "") : ""
  ].join("");
}

// Срок выкупа одной строкой: «4 года» или «2-3 года».
function buyoutSpan(car) {
  const years = car.buyout.map(offer => parseFloat(offer.term.replace(",", "."))).sort((a, b) => a - b);
  const format = value => String(value).replace(".", ",");
  return years.length > 1 ? `${format(years[0])}-${format(years.at(-1))} года` : car.buyout[0].term;
}

function card(car, onHome, format) {
  const name = esc(car.name);
  const cls = esc(classes[car.cls].name);
  const dailyKey = cardRate(car, onHome, format);
  const images = car.img.slice(0, 3);
  const photos = images.map((src, i) => `<img${i ? "" : ' class="is-active"'} src="${esc(src)}" alt="${name} под такси - ${format === "buyout" ? "выкуп" : "аренда"} в Москве, фото ${i + 1}" loading="lazy" decoding="async" width="1100" height="733">`);
  const tags = [`<span class="tag">${cls}</span>`];
  // «Лучшая цена» остается, только пока дешевле в парке ничего нет.
  const badge = car.badge === "Лучшая цена" && car.rent > price("min:rent") ? "" : car.badge;
  if (badge && badge !== classes[car.cls].name && badge !== "Бизнес-класс") tags.push(`<span class="tag tag--orange">${esc(badge)}</span>`);
  // В карточке характеристики идут в два столбца, поэтому запас хода пишем коротко.
  const specs = [["gear", car.gearbox], ["engine", car.engine], [car.fuel === "electro" ? "bolt" : "fuel", car.fuelLabel], ["route", car.usage.replace(" на заряде", "")]];
  const prices = [];
  if (car.rent && format !== "buyout") {
    let label = "Аренда", note = "";
    if (car.rentLater) {
      label += onHome ? " со 2-й недели" : ", 1-я неделя";
      const otherRate = onHome ? `1-я неделя - ${rate(`${car.id}:rent`)} ₽/сут` : `далее ${rate(`${car.id}:rent-later`)} ₽`;
      note = `<div class="price__note">${otherRate}</div>`;
    }
    prices.push(`<div class="price"><div class="price__label">${label}</div><div class="price__value">${rate(dailyKey)} ₽<small>/сут</small></div>${note}</div>`);
  }
  if (car.buyout.length && format !== "rent") prices.push(`<div class="price price--buyout"><div class="price__label">С выкупом на ${esc(buyoutSpan(car))}</div><div class="price__value">${car.buyout.length > 1 ? "от " : ""}${rate(`${car.id}:buyout`)} ₽<small>/сут</small></div></div>`);
  return `<article class="car-card" id="car-${car.id}" data-car="${car.id}" data-cls="${car.cls}" data-body="${car.body}" data-fuel="${car.fuel}" data-price="${price(dailyKey)}" data-price-key="${dailyKey}" data-order="${cars.indexOf(car)}">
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
  const list = cheapFirst(key ? byClass(key) : byFormat(format), false, format);
  const links = [["", { name: "Все классы", url: rentalUrl }], ...Object.entries(classes)];
  const filters = links.map(([id, tariff]) => `<a class="chip" data-catalog-link href="${tariff.url}#catalog"${id === key ? ' aria-current="page"' : ""}>${esc(tariff.name)}</a>`);
  return {
    // В каталоге аренды карточка как на главной: если у модели есть выкуп, рядом с арендой видны его ставка и кнопка «Выкупить».
    offer_format: format, catalog_class: key, catalog_cards: cardsHtml(list, false, format === "rent" ? undefined : format),
    catalog_count: `В каталоге <b>${models(list.length)}</b>`,
    catalog_enquiry: `data-format="${format}"${key ? ` data-tariff="${key}"` : ""}`,
    tariff_filters: format === "rent" ? `<div class="filters__group" role="group" aria-label="Класс">${filters.join("\n")}</div><span class="filters__sep" aria-hidden="true"></span>` : ""
  };
}

// Короткая подпись программы для нижней плашки: «первая неделя», «на 2 года».
const planTerm = plan => plan.label.split(" · ").pop().replace(/^Выкуп на /, "на ");

function calcVars(car, format) {
  const key = car ? car.cls : "comfort";
  const tariff = classes[key];
  const plans = car ? forOffer(car, format) : [];
  // show - как вывести цену по ключу: разметкой или, внутри <option>, числом.
  const terms = (plan, show) => `${show(`${car.id}:${plan.key}`)} ₽/сутки${plan.laterDaily && plan.laterDaily !== plan.daily ? `, далее ${show(`${car.id}:rent-later`)} ₽` : ""}`;
  const options = plans.filter(plan => plan.key !== "rent-later")
    .map(plan => `<option value="${plan.key}" data-rate-text="${esc(plan.label)} · ${terms(plan, key => `{${key}}`)}">${esc(plan.label)} · ${terms(plan, key => money(price(key)))}</option>`).join("");
  const buttons = Object.entries(classes).map(([id, cl]) => `<button type="button" data-tariff="${id}" aria-pressed="${id === key}">${esc(cl.name)}</button>`).join("");
  return {
    calc_model: car?.id || "", calc_tariff_name: esc(tariff.name),
    calc_week: money(earnings(key, 6, 10)), calc_month: money(monthly(earnings(key, 6, 10))), calc_shift: money(earnings(key, 1, 10)),
    calc_intro: car ? `Укажите график смен на ${esc(car.name)} - калькулятор покажет примерную выручку за неделю, месяц и одну смену.` : "Выберите тариф, количество рабочих дней и длительность смены. Калькулятор покажет примерную выручку за неделю и за месяц.",
    ...(car ? { calc_title: `Сколько можно заработать <span class="tone">на ${esc(car.name)}</span>` } : {}),
    calc_controls: car
      ? `<label class="calc__label" for="calc-plan">Условия для ${esc(car.name)}</label><select class="select" id="calc-plan" data-calc-plan>${options}</select>`
      : `<p class="calc__label" id="calc-tariff">Тариф</p><div class="seg" role="group" aria-labelledby="calc-tariff">${buttons}</div>`,
    calc_cta_attrs: `data-tariff="${key}"${car ? ` data-car="${car.id}" data-format="${plans[0].format}" data-plan="${plans[0].key}"` : ""}`,
    calc_rate_row: car ? `<div class="calc__rate"><dt>Плата за машину</dt><dd data-out="rate">${terms(plans[0], rate)}</dd></div>` : "",
    calc_cta_label: car ? `Заявка на ${plans[0].format === "rent" ? "аренду" : "выкуп"}` : "Подобрать автомобиль"
  };
}

// Обложка для соцсетей: фирменный JPEG 1200 × 630 на каждую страницу (assets/img/og/<адрес>.jpg).
// Тексты и фото для них build.js пишет в og-sources.json, картинки рисует og-images.py (npm run og).
const OG_SIZE = [1200, 630];
const ogSources = new Map();
function ogCover(route, image, spec) {
  if (closedPages.has(route)) return { image: esc(absolute(image)), image_meta: "" };
  const slug = route === "/" ? "glavnaya" : route.replace(/^\/|\/$/g, "").replaceAll("/", "-").replace(/\.html$/, "");
  const cover = `assets/img/og/${slug}.jpg`;
  ogSources.set(cover, { file: cover, image: image.split("?")[0], ...spec });
  if (!fs.existsSync(path.join(OUT, cover))) {
    if (!process.env.TAXIMANIA_OG_SOURCES) console.warn(`Нет обложки ${cover}: запустите npm run og`);
    return { image: esc(absolute(image)), image_meta: "" };
  }
  const digest = createHash("sha256").update(fs.readFileSync(path.join(OUT, cover))).digest("hex").slice(0, 12);
  return {
    image: esc(absolute(`${cover}?v=${digest}`)),
    image_meta: `\n<meta property="og:image:type" content="image/jpeg">\n<meta property="og:image:width" content="${OG_SIZE[0]}">\n<meta property="og:image:height" content="${OG_SIZE[1]}">\n<meta property="og:image:alt" content="${esc(spec.title)}">`
  };
}

// og: текст обложки — { title, eyebrow, chip }; по умолчанию заголовок страницы без «| Таксимания» и раздел из крошек.
function seo(title, description, image, crumbs = [], ogType = "website", og = {}) {
  const items = [["Главная", "/"], ...crumbs];
  const current = items.at(-1)[1];
  const spec = {
    eyebrow: og.eyebrow || (crumbs.length > 1 ? crumbs[0][0] : "Аренда и выкуп авто под такси"),
    title: og.title || title.replace(/\s*[|—]\s*Таксимания$/, ""),
    chip: og.chip || ""
  };
  return {
    robots, title: esc(title), description: esc(description), ...ogCover(current, image, spec),
    og_type: ogType, canonical: esc(absolute(current)),
    breadcrumbs: `<nav aria-label="Хлебные крошки"><ol class="crumbs">${items.map(([name, url], i) =>
      i === items.length - 1 ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${esc(url)}">${esc(name)}</a></li>`
    ).join("")}</ol></nav>`,
    breadcrumbs_json: items.length > 1 ? `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: absolute(url) }))
    }).replace(/</g, "\\u003c")}</script>` : ""
  };
}

function filmFiles(slug, posterDir = "assets/img/cars") {
  return {
    src: `assets/video/${slug}.mp4`, portraitSrc: `assets/video/${slug}-portrait.mp4`,
    poster: `${posterDir}/${slug}-poster.webp`, portraitPoster: `${posterDir}/${slug}-portrait.webp`
  };
}

// Каждому ролику и обложке - метка по содержимому файла, чтобы браузер не показывал старую версию из кэша.
const versionFilm = film => Object.fromEntries(Object.entries(film).map(([key, file]) => [key, versionedFilmAsset(file.split("?")[0])]));
cars.forEach(car => { if (car.video && car.video !== true) car.video = versionFilm(car.video); });
const modelFilm = car => car.video === true ? versionFilm(filmFiles(car.id)) : car.video;

function filmVars(film) {
  const sources = [["data-src", film.src], ["data-mobile-src", film.mobileSrc], ["data-portrait-src", film.portraitSrc]];
  const posters = [
    ["(max-width: 760px) and (orientation: portrait)", film.mobilePoster],
    ["(max-aspect-ratio: 3/4)", film.portraitPoster]
  ];
  return {
    film_poster: esc(film.poster),
    video_sources: sources.filter(([, src]) => src).map(([attr, src]) => `${attr}="${esc(src)}"`).join(" "),
    film_covers: posters.filter(([, src]) => src)
      .map(([media, src]) => `\n    <source media="${media}" srcset="${esc(src)}">`)
      .join("")
  };
}

// Варианты ролика для main.js: ключ - значение фильтра каталога (body или fuel), all - ролик без фильтра.
function filmVariants(films) {
  const list = Object.fromEntries(Object.entries(films).filter(([, film]) => film)
    .map(([key, film]) => [key, { src: film.src, portraitSrc: film.portraitSrc, poster: film.poster, portraitPoster: film.portraitPoster }]));
  return ` data-variants="${esc(JSON.stringify(list))}"`;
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
  const mediaDescription = film ? "Видео проезда, фотографии и характеристики." : "Фотографии, характеристики и расчет дохода.";
  const description = `${car.name} для тарифа «${tariff.name}» в Москве. ${plans.map(p => `${p.label} - ${money(p.daily)} ₽/сутки`).join(". ")}. ${mediaDescription}`;
  const photoThumbs = car.img.map((src, i) => `<button type="button" data-thumb="${i}" aria-label="Фото ${i + 1} из ${car.img.length}" aria-current="${i === 0}"><img src="${esc(src)}" alt="" width="300" height="200" loading="lazy"></button>`);
  const specs = [["Кузов", car.body === "crossover" ? "Кроссовер" : "Седан"], ["Коробка передач", car.gearbox], ["Двигатель", car.engine], [car.fuel === "electro" ? "Запас хода" : "Расход топлива", car.usage]];
  if (car.year) specs.unshift(["Год выпуска", car.year]);
  specs.push(["Тип топлива", car.fuelLabel]);
  const benefit = (pic, heading, body) => `<article><span class="model-benefit-icon">${icon(pic)}</span><h3>${esc(heading)}</h3><p>${esc(body)}</p></article>`;
  const advantage = car.advantage || { title: car.body === "crossover" ? "Кроссовер для смен в такси" : "Седан для смен в такси", text: `${car.name} доступен для работы в тарифе «${tariff.name}» в Москве.` };
  const practical = car.fuel === "electro"
    ? ["bolt", "Без расходов на бензин", "При планировании смены учитывайте стоимость зарядки и расположение станций на маршруте."]
    : ["fuel", "Планирование затрат на бензин", `Расход ${car.name} - ${car.usage}. По нему можно заранее оценить расходы на топливо для своего пробега.`];
  const related = byFormat(format).filter(item => item !== car).sort((a, b) => Number(b.cls === car.cls) - Number(a.cls === car.cls) || Number(b.body === car.body) - Number(a.body === car.body)).slice(0, 3);
  const prices = plans.map(p => `<div class="detail__price${p.format === "buyout" ? " detail__price--buyout" : ""}"><span>${esc(p.label)}</span><b>${rate(`${car.id}:${p.key}`)} ₽/сутки</b></div>`).join("");
  const heroRate = (label, price) => `<div><dt>${esc(label)}</dt><dd>${price} <small>₽/сутки</small></dd></div>`;
  const heroRates = plans.filter(p => !buyout || plans.length === 1).map(p => heroRate(p.label, rate(`${car.id}:${p.key}`)));
  if (buyout && plans.length > 1) heroRates.push(heroRate("С выкупом", `от ${rate(`${car.id}:buyout`)}`));
  return {
    ...seo(`${headline} | Таксимания`, description, car.img[0], crumbs, "website", {
      title: `${verb} ${car.name.replaceAll(" ", "\u00a0")} под такси`, eyebrow: `${parent[0]} · ${tariff.name}`,
      chip: `${plans.length > 1 ? "от " : ""}${money(Math.min(...plans.map(p => p.daily)))} ₽/сутки`
    }), meta: metaFor.model(car, format),
    ...calcVars(car, format), ...faqVars(faqSets.model(car, format)), model_verb: verb, offer_format: format, model_id: car.id, model_name: name, cur: format, gallery_alt: `${name} под такси - ${format === "buyout" ? "выкуп" : "аренда"} в Москве`,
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
      ${car.rent && car.buyout.length ? `<a class="link-arrow detail__switch" href="${carUrl(car, buyout ? "rent" : "buyout")}">${buyout ? "Посмотреть обычную аренду" : "Посмотреть условия выкупа"} ${icon("arrow")}</a>` : ""}`,
    benefits: [benefit("car", advantage.title, advantage.text), benefit(...practical), benefit("wrench", "Обслуживание в парке", `Плановое обслуживание ${car.name} проходит в сервисе Таксимании. С вопросами по машине можно обратиться в поддержку парка круглосуточно.`)].join(""),
    related: cardsHtml(related, false, format),
    float_label: `${name} · <b>${rate(`${car.id}:${plans[0].key}`)} ₽/сутки</b>${plans.length > 1 ? ` · ${esc(planTerm(plans[0]))}` : ""}`,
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
    .replace(/\{\{rate:([\w:/-]+)\}\}/g, (_, key) => rate(key))
    .replace(/\{\{url:([\w-]+)\}\}/g, (_, key) => classes[key].url)
    .replace(/\{\{i:([\w-]+)\}\}/g, (_, name) => icon(name))
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(vars, key)) throw Error(`Отсутствует значение {{${key}}} для ${template}`);
      return vars[key];
    });
  if (html.includes("{{")) throw Error(`Незаполненный шаблон: ${template}`);
  return html.replace(/^[ \t]+$/gm, "");
}

const footerModelLinks = format => byFormat(format)
  .map(car => `<li><a href="${carUrl(car, format)}">${esc(car.name)}</a></li>`).join("\n");
const rentStart = price("min:rent");
const buyoutStart = price("min:buyout");
const metaFor = require("./meta")({ cars, classes, byClass, byFormat, forOffer, money, models, priceDay, rentStart, buyoutStart });
const pageSeo = require("./seo-pages.json");
const legal = require("./legal.json");
// Версия в адресе: nginx кэширует /assets/ на неделю, без нее браузер покажет старые стили.
const legalStyles = `\n<link rel="stylesheet" href="${versionedFilmAsset("assets/css/legal.css")}">`;
const faqSets = require("./faq")({
  money, rate, esc, classes, byClass, byFormat, forOffer, carUrl, earnings,
  urls: { rental: rentalUrl, buyout: buyoutUrl, earnings: earningsUrl, rules: "/pravila-arendy/", contacts: "/kontakty/", reviews: "/otzyvy/" }
});
const plainText = html => html.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const ldJson = data => JSON.stringify(data).replace(/</g, "\\u003c");
function faqVars(set) {
  return {
    faq_title: set.title,
    faq_items: set.items.map(([question, answer]) => `          <details>
            <summary>${esc(question)}<span class="faq__plus" aria-hidden="true"></span></summary>
            <div class="faq__body"><p>${answer}</p></div>
          </details>`).join("\n"),
    faq_json: ldJson({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: set.items.map(([question, answer]) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: plainText(answer) } }))
    })
  };
}
// Счетчик Яндекс Метрики. Работает только на основном домене: тестовый адрес отдает те же файлы,
// а предпросмотр в панели открывает страницы внутри ее закрытого адреса, и он не должен уходить в отчеты.
// В прежнем уведомлении о cookie можно было отказаться от статистики (tm-cookie=no): у этих посетителей счетчик не загружается.
function metrikaScript() {
  if (!publishUrl) return "";
  const id = seoConfig.yandex.metrika;
  return `
<!-- Yandex.Metrika counter -->
<script>(function(){try{if(localStorage.getItem("tm-cookie")==="no")return}catch(e){}if(location.hostname!==${JSON.stringify(site.hostname)}||/\\/(site-)?preview\\//.test(location.pathname))return;(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();k=e.createElement(t);a=e.getElementsByTagName(t)[0];k.async=1;k.src=r;a.parentNode.insertBefore(k,a)})(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");ym(${id},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:true});window.tmGoal=function(goal,done){ym(${id},"reachGoal",goal,{},done)}})()</script>
<noscript><img src="https://mc.yandex.ru/watch/${id}" style="position:absolute;left:-9999px" alt=""></noscript>
<!-- /Yandex.Metrika counter -->`;
}

const defaults = {
  ...faqVars(faqSets.general),
  // Кнопка обратного звонка: одна короткая форма рядом с каждым номером телефона.
  callback: `type="button" data-enquiry data-enquiry-short data-callback data-heading="Заказать обратный звонок" data-text="Оставьте номер телефона. Менеджер перезвонит в ближайшее время, обычно в течение 10 минут."`,
  // Подписи меню считаются по тем же машинам, которые покажет фильтр каталога аренды.
  menu_crossover: models(byFormat("rent").filter(car => car.body === "crossover").length),
  menu_sedan: models(byFormat("rent").filter(car => car.body === "sedan").length),
  menu_electro: models(byFormat("rent").filter(car => car.fuel === "electro").length),
  arrow, cur: "", rental_count: models(byFormat("rent").length), buyout_count: models(byFormat("buyout").length), float_label: `Аренда от <b>${rate("min:rent")} ₽/сутки</b> · без залога`,
  footer_rent_links: footerModelLinks("rent"), footer_buyout_links: footerModelLinks("buyout"),
  requirements_portrait: `<figure class="req__portrait">
    <img src="assets/img/driver-portrait.webp" alt="" width="1448" height="1086" loading="lazy" decoding="async">
  </figure>`,
  lead_title: "Решение по выдаче авто за 10 минут",
  lead_text: "Оставьте имя и телефон. Менеджер подберет машину под ваш тариф и договорится о встрече в офисе.",
  eyebrow: "Таксимания", head_extra: "", verification: "", metrika: metrikaScript(), keywords_meta: "", film_variants: "",
  calc_title: 'Сколько можно <span class="tone">заработать за неделю</span>',
  float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="rent" data-heading="Аренда автомобиля">Арендовать авто ${arrow}</button>`
};
const pages = new Map();
// Дата существенного изменения для sitemap: только там, где она хранится в данных (статьи блога).
const lastmod = new Map();
// Метаданные: ручное значение из seo-pages.json → шаблон страницы из meta.js → значение, переданное в seo().
const seenMeta = new Map();
const add = (route, template, vars) => {
  const file = route.slice(1) + "index.html";
  const own = { ...(vars.meta || {}), ...(pageSeo[route] || {}) };
  const meta = { keywords_meta: own.keywords?.length ? `\n<meta name="keywords" content="${esc(own.keywords.join(", "))}">` : "" };
  if (own.title) meta.title = esc(own.title);
  if (own.description) meta.description = esc(own.description);
  const page = { ...defaults, ...vars, ...meta };
  for (const field of ["title", "description"]) {
    const key = `${field}:${page[field]}`;
    if (seenMeta.has(key)) throw Error(`Повторяется ${field} у ${route} и ${seenMeta.get(key)}`);
    seenMeta.set(key, route);
  }
  if (publishUrl && !meta.keywords_meta && !closedPages.has(route)) console.warn(`Нет keywords: ${route}`);
  pages.set(file, relativeLinks(render(template, page), file));
};
const fleetFiles = filmFiles("fleet-drive", "assets/img");
function versionedFilmAsset(file) {
  const hash = createHash("sha256").update(fs.readFileSync(path.join(OUT, file)));
  // У ролика одна метка на пару .mp4 + .webm: main.js меняет расширение, не трогая ?v=.
  const webm = path.join(OUT, file.replace(/\.mp4$/, ".webm"));
  if (file.endsWith(".mp4") && fs.existsSync(webm)) hash.update(fs.readFileSync(webm));
  return `${file}?v=${hash.digest("hex").slice(0, 12)}`;
}
const fleetFilm = Object.fromEntries(Object.entries(fleetFiles).map(([key, file]) => [key, versionedFilmAsset(file)]));
const homeFilm = {
  ...fleetFilm,
  mobileSrc: versionedFilmAsset("assets/video/taksimaniya-home-mobile.mp4"),
  mobilePoster: versionedFilmAsset("assets/img/taksimaniya-home-mobile-poster.jpg")
};
const buyoutReel = {
  src: versionedFilmAsset("assets/video/fleet-reel-portrait.mp4"),
  poster: versionedFilmAsset("assets/img/fleet-reel-portrait.webp")
};
const buyoutFilm = {
  ...fleetFilm,
  mobileSrc: buyoutReel.src, portraitSrc: buyoutReel.src,
  mobilePoster: buyoutReel.poster, portraitPoster: buyoutReel.poster
};

// Список роликов для фоновой загрузки (assets/js/films.js) и Service Worker (sw.js).
// wide - ролики для широкого экрана, portrait - для вертикального, как их выбирает main.js.
// Ролик в шапке каталога аренды меняется вместе с фильтром: кроссоверы и седаны - склейки проездов, электромобили - проезд электромобиля.
const montageFilm = (slug, posterCar) => versionFilm({
  src: `assets/video/${slug}.mp4`, portraitSrc: `assets/video/${slug}-portrait.mp4`,
  poster: `assets/img/cars/${posterCar}-proezd.webp`, portraitPoster: `assets/img/cars/${posterCar}-proezd-portrait.webp`
});
const rentalFilms = {
  crossover: montageFilm("arenda-krossovery", "chery-tiggo-7-pro"),
  sedan: montageFilm("arenda-sedany", "kia-optima"),
  electro: modelFilm(cars.find(car => car.fuel === "electro" && car.rent && car.video))
};
const preloadFilms = [homeFilm, buyoutFilm, ...cars.map(car => modelFilm(car)).filter(Boolean), ...Object.values(rentalFilms).filter(Boolean)];
// Строка списка: [путь к .mp4, размер .mp4, размер .webm]; без .webm - размер .mp4.
const fileSize = file => fs.existsSync(path.join(OUT, file)) ? fs.statSync(path.join(OUT, file)).size : 0;
const preloadList = pick => [...new Set(preloadFilms.map(pick).filter(Boolean))].map(url => {
  const file = url.split("?")[0];
  return [url, fileSize(file), fileSize(file.replace(/\.mp4$/, ".webm")) || fileSize(file)];
});
const preloadManifest = {
  wide: preloadList(film => film.src),
  portrait: preloadList(film => film === homeFilm ? film.mobileSrc : film.portraitSrc || film.mobileSrc || film.src)
};
fs.writeFileSync(path.join(OUT, "preload.json"), JSON.stringify(preloadManifest) + "\n");
// Ролики перед публикацией: у каждого .mp4 должен быть сжатый .webm от npm run video, иначе релиз не собирается.
const usedVideos = new Set(preloadFilms.flatMap(film => Object.values(film))
  .filter(url => /\.mp4(\?|$)/.test(url)).map(url => url.split("?")[0]));
const videoStateFile = path.join(__dirname, "video-encoded.json");
const videoState = fs.existsSync(videoStateFile) ? JSON.parse(fs.readFileSync(videoStateFile, "utf8")).files : {};
const shortSha = file => createHash("sha256").update(fs.readFileSync(path.join(OUT, file))).digest("hex").slice(0, 16);
const rawVideos = [...usedVideos].filter(file => {
  const entry = videoState[file.replace(/^assets\/video\//, "")];
  const webm = file.replace(/\.mp4$/, ".webm");
  return !entry || !fs.existsSync(path.join(OUT, webm)) || entry.mp4 !== shortSha(file) || entry.webm !== shortSha(webm);
});
if (rawVideos.length) {
  const message = `Не сжаты ролики (${rawVideos.length}): ${rawVideos.join(", ")}. Запустите npm run video.`;
  if (publishUrl) throw Error(message);
  console.warn(message);
}
// В релизную копию не берем ролики, которые сайт не использует.
if (OUT !== path.resolve(__dirname, "..", "taksimaniya-demo")) {
  const keep = new Set([...usedVideos].flatMap(file => [file, file.replace(/\.mp4$/, ".webm")]));
  const prune = dir => fs.readdirSync(path.join(OUT, dir), { withFileTypes: true }).forEach(entry => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) prune(file);
    else if (!keep.has(file)) fs.rmSync(path.join(OUT, file));
  });
  prune("assets/video");
}
const coverImage = "assets/img/cars/tiggo8-1.webp";
// Организация описана один раз; статьи ссылаются на нее по @id.
const orgId = absolute("/") + "#organization";
const { company } = seoConfig;
const organizationLd = {
  "@context": "https://schema.org", "@type": "AutoRental", "@id": orgId,
  name: company.name, legalName: company.legalName, taxID: company.taxID,
  url: absolute("/"), logo: absolute("assets/img/logo.webp"), image: absolute(coverImage),
  telephone: company.telephone, email: company.email,
  address: { "@type": "PostalAddress", ...company.address },
  geo: { "@type": "GeoCoordinates", ...company.geo },
  location: company.offices.map(({ name, streetAddress, latitude, longitude }) => ({
    "@type": "Place", name,
    address: { "@type": "PostalAddress", streetAddress, addressLocality: "Москва", addressCountry: "RU" },
    geo: { "@type": "GeoCoordinates", latitude, longitude }
  })),
  areaServed: { "@type": "City", name: "Москва" },
  contactPoint: {
    "@type": "ContactPoint", contactType: "customer support", telephone: company.telephone, availableLanguage: "ru",
    hoursAvailable: { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], opens: "00:00", closes: "23:59" }
  },
  sameAs: company.sameAs
};
const organizationScript = `<script type="application/ld+json">${JSON.stringify(organizationLd).replace(/</g, "\\u003c")}</script>`;
const verificationMeta = [["yandex-verification", process.env.TAXIMANIA_YANDEX_VERIFICATION || seoConfig.yandex.verification], ["google-site-verification", process.env.TAXIMANIA_GOOGLE_VERIFICATION]]
  .filter(([, value]) => publishUrl && value).map(([name, value]) => `\n<meta name="${name}" content="${esc(value)}">`).join("");
const homeTitle = `Аренда авто под такси в Москве от ${rentStart} ₽ в сутки | Таксимания`;
// Статьи: blog.json из git, а при публикации из админки - его копия с правками и новыми статьями панели.
const articles = process.env.TAXIMANIA_CMS_BLOG ? JSON.parse(fs.readFileSync(process.env.TAXIMANIA_CMS_BLOG, "utf8")) : require("./blog.json");
const reviews = require("./reviews");
function reviewCards(items) {
  return items.map(({ name, date, text }) => {
    const initials = name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
    const dateLabel = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(date)).replace(/\sг\.$/, "");
    return `<article class="review">
      <header class="review__head">
        <span class="review__ava" aria-hidden="true">${esc(initials)}</span>
        <div><p class="review__name">${esc(name)}</p><time class="review__date" datetime="${date}">${dateLabel}</time></div>
        <span class="rating__stars" role="img" aria-label="5 из 5">${icon("star").repeat(5)}</span>
      </header>
      <p class="review__text">${esc(text).replace(/\n/g, "<br>")}</p>
    </article>`;
  }).join("\n");
}

const electroCars = byFormat("rent").filter(car => car.fuel === "electro");
const homeTariffs = [
  ...Object.entries(classes).map(([key, tariff]) => ({ ...tariff, group: key, cars: byClass(key) })),
  { name: "Электромобили", url: "/arenda-avto/?fuel=electro#catalog", group: "electro", cars: electroCars }
].filter(tariff => tariff.cars.length).map(tariff => {
  const photo = tariff.cars[0].img[0];
  return `<a class="tariff-card" href="${tariff.url}">
    <span class="tariff-card__photo"><img src="${esc(photo)}" alt="" loading="lazy" width="1100" height="733"></span>
    <span class="tariff-card__body">
      <strong>${esc(tariff.name)}</strong>
      <small>от ${rate(`min:rent:${tariff.group}`)} ₽/сутки</small>
      <span class="tariff-card__arrow">${icon("arrow-ur")}</span>
    </span>
  </a>`;
}).join("\n");

const articleUrl = article => `${blogUrl}${article.id}/`;
const articleCards = list => list.map(article => `<a class="post" href="${articleUrl(article)}">
  <span class="post__img"><img src="${esc(article.card.src)}" alt="" loading="lazy" width="${article.card.width}" height="${article.card.height}"></span>
  <span class="post__body"><span class="post__cat">${esc(article.category)}</span>
    <span class="post__title">${esc(article.card_title)}</span>
    <span class="post__intro">${esc(article.intro)}</span>
    <span class="btn btn--block post__btn">Читать статью ${arrow}</span>
  </span></a>`).join("\n");
const freshArticles = articles.filter(article => !article.archive);
defaults.tariff_cards = homeTariffs;

// SEO-текст внизу страницы: свой для каждого адреса, тексты в seo-texts.js.
const seoTextByRoute = require("./seo-texts")({ cars, classes, byClass, byFormat, rate, money, models, earnings });
function seoBlock(route) {
  const text = seoTextByRoute[route];
  if (!text) return "";
  return `<section class="section section--tight" id="seo-text" aria-labelledby="seo-title">
    <div class="container">
      <div class="seo">
        <div>
          <p class="eyebrow" data-reveal>${text.eyebrow}</p>
          <h2 class="h2" id="seo-title" data-split>${text.title}</h2>
        </div>
        <div class="seo__text" data-reveal>
          <div class="seo__clip" id="seo-clip">
            ${text.body}
          </div>
          <button class="link-arrow seo__toggle" type="button" data-seo-toggle aria-controls="seo-clip" aria-expanded="false"><span data-label>Читать полностью</span>${icon("chevron")}</button>
        </div>
      </div>
    </div>
  </section>`;
}

add("/", "index", {
  seo_block: seoBlock("/"),
  ...seo(homeTitle, `Аренда от ${rentStart} ₽ в сутки. Подберите автомобиль под свой тариф Яндекс Такси, посмотрите ставки и оставьте заявку в московский таксопарк «Таксимания».`, coverImage, [], "website", {
    title: "Аренда и выкуп авто под такси в Москве", eyebrow: "Официальный партнер Яндекс Go",
    chip: `аренда от ${money(rentStart)} ₽/сутки`
  }),
  ...calcVars(), ...filmVars(homeFilm), cur: "home", fleet_count: models(cars.length), meta: metaFor.home(),
  head_extra: organizationScript, verification: verificationMeta,
  float_label: `Аренда от <b>${rate("min:rent")} ₽/сутки</b>`,
  fleet_cards: cardsHtml(cheapFirst(cars, true), true), article_cards: articleCards(freshArticles.slice(0, 6)),
  review_cards: reviewCards(reviews.slice(0, 9)),
  reviews_cta: `<a class="btn" href="/otzyvy/">Все отзывы ${arrow}</a>`,
  quiz_classes: Object.entries(classes).map(([key, cl]) => `<label class="quiz-choice"><input type="radio" name="tariff" value="${key}"><span><b>${esc(cl.name)}</b></span></label>`).join(""),
  float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="rent" data-heading="Аренда автомобиля">Оставить заявку ${arrow}</button>`
});
const rentalCover = byFormat("rent").find(car => car.id === "kia-rio") || byFormat("rent")[0];
add(rentalUrl, "avtopark", {
  ...seo("Аренда авто под такси в Москве | Таксимания", `Аренда авто под такси в Москве без залога: ${models(byFormat("rent").length)} от ${money(rentStart)} ₽ в сутки. Ставки по моделям для классов Эконом, Комфорт, Комфорт+ и Бизнес.`, rentalCover.img[0], [["Аренда авто", rentalUrl]], "website", {
    eyebrow: `${models(byFormat("rent").length)} в автопарке`, chip: `от ${money(rentStart)} ₽/сутки`
  }),
  ...catalogVars("rent"), ...modelMedia(rentalCover), film_variants: filmVariants({ all: modelFilm(rentalCover), ...rentalFilms }), cur: "rent", seo_block: seoBlock(rentalUrl), ...faqVars(faqSets.rent), meta: metaFor.rentCatalog()
});
function buyoutTerms() {
  const years = byFormat("buyout").flatMap(car => car.buyout.map(offer => parseFloat(offer.term.replace(",", "."))));
  const format = value => String(value).replace(".", ",");
  return `${format(Math.min(...years))}-${format(Math.max(...years))} года`;
}
add(buyoutUrl, "buyout", {
  ...seo("Выкуп авто под такси в Москве | Таксимания", `Аренда авто под такси с правом выкупа в Москве: ${models(byFormat("buyout").length)}, платеж от ${money(buyoutStart)} ₽ в сутки. Сравните сроки выкупа и ставки по моделям.`, coverImage, [["Выкуп авто", buyoutUrl]], "website", {
    eyebrow: "Аренда с правом выкупа", chip: `от ${money(buyoutStart)} ₽/сутки`
  }),
  ...catalogVars("buyout"), ...filmVars(buyoutFilm), cur: "buyout", seo_block: seoBlock(buyoutUrl), ...faqVars(faqSets.buyout), meta: metaFor.buyoutCatalog(),
  float_label: `Выкуп авто от <b>${rate("min:buyout")} ₽/сутки</b>`,
  float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="buyout">Заявка на выкуп ${arrow}</button>`,
  buyout_terms: buyoutTerms(),
  buyout_models: models(byFormat("buyout").length)
});

for (const [key, tariff] of Object.entries(classes)) {
  const list = byClass(key);
  if (!list.length) continue;
  const start = priceDay(key);
  const cover = list.find(car => car.rent === start) || list.find(car => car.video) || list[0];
  add(tariff.url, "tariff", {
    ...catalogVars("rent", key), ...seo(`Аренда авто под такси «${tariff.name}» в Москве | Таксимания`,
      `Аренда автомобилей для работы в тарифе «${tariff.name}» в Москве. В каталоге ${models(list.length)}, от ${money(start)} ₽ в сутки.`, cover.img[0], [["Аренда авто", rentalUrl], [tariff.name, tariff.url]], "website", {
        title: `Аренда авто под такси - тариф «${tariff.name}»`, eyebrow: models(list.length), chip: `от ${money(start)} ₽/сутки`
      }),
    ...modelMedia(cover), cur: "rent", seo_block: seoBlock(tariff.url), ...faqVars(faqSets.tariff(key)), meta: metaFor.tariff(key), tariff_name: esc(tariff.name), tariff_intro: esc(tariff.intro), price_day: rate(`min:rent:${key}`), count_models: models(list.length),
    float_label: `${esc(tariff.name)} · <b>от ${rate(`min:rent:${key}`)} ₽/сутки</b>`,
    float_cta: `<button class="btn btn--sm" type="button" data-enquiry data-format="rent" data-tariff="${key}">Заявка на тариф ${arrow}</button>`
  });
}
for (const format of ["rent", "buyout"]) {
  for (const car of byFormat(format)) add(carUrl(car, format), "model", modelVars(car, format));
}

function addInfo(route, { nav, name, title, description, crumb, intro, content, after = "", cta = "", crumbs, image = coverImage, ogType, faq = faqSets.general, vars = {} }) {
  add(route, "information", {
    ...seo(title || `${name} | Таксимания`, description || intro, image, [...(crumbs || []), [crumb || name, route]], ogType, { title: name }),
    cur: nav, heading: esc(name), intro: esc(intro), content: content + (faq ? "{{> faq}}" : "") + after + seoBlock(route), cta,
    ...calcVars(), ...(faq ? faqVars(faq) : {}), ...vars
  });
}

if (!publishUrl) {
  const downloadRows = cars.filter(car => car.video?.portraitSrc).map(car => {
    const name = esc(car.name);
    return `<li class="downloads__row">
      <a class="downloads__model" href="${carUrl(car)}">${name}</a>
      <div class="downloads__links">
        <a class="btn btn--sm btn--outline" href="${esc(car.video.src)}" download aria-label="Скачать ${name} для компьютера, 16:9">16:9 для ПК</a>
        <a class="btn btn--sm btn--outline" href="${esc(car.video.portraitSrc)}" download aria-label="Скачать ${name} для телефона, 9:16">9:16 для телефона</a>
      </div>
    </li>`;
  }).join("\n");
  addInfo("/downloads/", {
    name: "Видео автопарка",
    intro: "Проезды в формате MP4 для компьютера и телефона.",
    image: fleetFiles.poster,
    faq: null,
    content: `<section class="section section--tight" aria-label="Скачать видео">
      <div class="container"><ul class="downloads">${downloadRows}</ul></div>
    </section>`
  });
}

const externalIcon = `<span class="btn__icon">${icon("arrow-ur")}${icon("arrow-ur")}</span>`;
const quote = (label, text) => `<article class="inc"><h3>${esc(label)}</h3><p>${esc(text)}</p></article>`;
const costRows = Object.entries(classes).flatMap(([key, tariff]) => byClass(key).map(car => {
  const first = `<span class="rate__amount">${rate(`${car.id}:rent`)} ₽/сутки</span>`;
  const cell = car.rentLater
    ? `${first}<small class="rate__period">Первая неделя</small><span class="rate__amount">${rate(`${car.id}:rent-later`)} ₽/сутки</span><small class="rate__period">Со второй недели</small>`
    : first;
  return `<tr><th scope="row"><a class="link-arrow" href="${carUrl(car, "rent")}">${esc(car.name)} ${icon("arrow-ur")}</a></th><td>${esc(tariff.name)}</td><td>${cell}</td></tr>`;
})).join("\n");

addInfo("/pravila-arendy/", {
  nav: "rules", name: "Правила аренды", faq: faqSets.rules,
  title: "Правила аренды авто под такси в Москве: документы, оплата и возврат | Таксимания",
  intro: "Что понадобится для получения автомобиля, как зафиксировать ставку и куда обратиться по вопросам оплаты, обслуживания и возврата.",
  cta: `<a class="btn btn--outline" href="#requirements">Список документов ${arrow}</a>`,
  content: `{{> requirements}}<section class="section section--tight" aria-labelledby="payment-heading"><div class="container">
    <div class="sec-head"><h2 class="h2" id="payment-heading">Оплата, обслуживание и возврат</h2></div>
    <div class="included">
      ${quote("Первый платеж и график", "Перед выдачей проверьте ставку по модели и согласуйте сумму первого платежа. Порядок оплаты фиксируется в договоре.")}
      ${quote("Обслуживание и ДТП", "По вопросам обслуживания, неисправностей и ДТП обращайтесь в поддержку парка. Номер поддержки указан на странице контактов.")}
      ${quote("Возврат", "Согласуйте дату и место возврата заранее. Уточните, какие документы и комплект принадлежностей нужно вернуть с автомобилем.")}
    </div></div></section>`,
  after: "{{> lead}}"
});

addInfo(earningsUrl, {
  nav: "prices", name: "Сколько можно заработать в такси", crumb: "Заработок в такси",
  title: "Сколько можно заработать в такси в Москве - калькулятор дохода водителя | Таксимания",
  description: `Рассчитайте выручку водителя такси в Москве по тарифу и графику смен. Аренда авто от ${money(rentStart)} ₽ в сутки, требования к водителю и выход на линию за 4 шага.`,
  intro: "Посчитайте выручку за смену и за неделю на своем тарифе, сравните ставки аренды и узнайте, что нужно, чтобы выйти на линию.",
  faq: faqSets.earnings,
  cta: `<a class="btn" href="#calc">Рассчитать доход ${arrow}</a><a class="btn btn--outline" href="${rentalUrl}">Каталог машин ${arrow}</a>`,
  content: `{{> calculator}}
  <section class="section" id="rates" aria-labelledby="rates-title"><div class="container">
    <div class="sec-head"><h2 class="h2" id="rates-title">Ставки <span class="tone">аренды</span></h2><a class="link-arrow" href="${buyoutUrl}">Платежи по выкупу ${icon("arrow")}</a></div>
    <div class="compare compare--rates"><table aria-label="Таблица ставок аренды"><thead><tr><th scope="col">Модель</th><th scope="col">Класс</th><th scope="col">Аренда</th></tr></thead><tbody>${costRows}</tbody></table></div>
    <p class="text-muted" style="margin-top:20px">Ставка фиксируется в договоре. Перед выдачей уточните наличие автомобиля и порядок платежей.</p>
  </div></section>
  {{> tariffs}}
  {{> requirements}}
  {{> why}}
  {{> steps}}`,
  after: "{{> lead}}",
  vars: { calc_title: 'Калькулятор <span class="tone">дохода водителя</span>', lead_title: "Выйдите на линию уже на этой неделе", lead_text: "Оставьте имя и телефон. Менеджер подберет машину под ваш тариф и график смен и пригласит в офис." }
});

// Марки считаем по каталогу, чтобы текст о парке не расходился с карточками машин.
const fleetBrands = [...new Set(cars.map(car => car.name.split(" ")[0]))];
const brandsLabel = n => `${n} ${({ one: "марки", few: "марок", many: "марок" })[plural.select(n)]}`;

// Сюда форма переводит после отправки заявки (main.js). По этому адресу рекламные системы считают конверсию.
addInfo(thanksUrl, {
  nav: "", name: "Спасибо, заявка отправлена", crumb: "Заявка отправлена", faq: null,
  title: "Заявка отправлена | Таксимания",
  description: "Заявка на аренду или выкуп автомобиля отправлена. Менеджер «Таксимании» перезвонит вам.",
  intro: "Менеджер перезвонит в ближайшее время, обычно в течение 10 минут. А пока проверьте, какие документы понадобятся для выдачи.",
  cta: `<a class="btn" href="tel:${seoConfig.company.telephone.replace(/[^+\d]/g, "")}">Позвонить самому ${arrow}</a><a class="btn btn--outline" href="${rentalUrl}#catalog">Смотреть автомобили ${arrow}</a>`,
  content: "{{> requirements}}{{> contact-cards}}",
  vars: { eyebrow: "Заявка принята", robots: "noindex, follow" }
});

addInfo("/o-kompanii/", {
  nav: "company", name: "О компании",
  title: "О таксопарке «Таксимания» в Москве - официальный партнер Яндекс Go",
  intro: `13 лет выдаем машины водителям такси в Москве. В парке больше 1 000 автомобилей - ${models(cars.length)} ${brandsLabel(fleetBrands.length)}, рейтинг 5,0 на Яндекс Картах. Решение по выдаче - за 10 минут, без залога.`,
  description: "Таксопарк «Таксимания» в Москве: 13 лет на рынке, больше 1 000 машин, рейтинг 5,0 на Яндекс Картах. Официальный партнер Яндекс Go Такси.",
  faq: faqSets.company,
  cta: `<a class="btn" href="${rentalUrl}">Выбрать авто ${arrow}</a><button class="btn btn--outline" type="button" data-enquiry data-enquiry-short data-heading="Подобрать автомобиль">Подобрать с менеджером ${arrow}</button>`,
  content: `<section class="section" id="about-company" aria-labelledby="about-title">
    <div class="container">
      <div class="about">
        <div>
          <p class="eyebrow" data-reveal>О нас</p>
          <h2 class="h2" id="about-title" data-split>Кто мы <span class="tone">и почему нам доверяют</span></h2>
        </div>
        <div class="about__text" data-reveal>
          <p><strong>«Таксимания» - таксопарк в Москве с опытом 13 лет и официальный партнер Яндекс Go Такси.</strong> В автопарке больше 1 000 машин: ${models(cars.length)} ${brandsLabel(fleetBrands.length)} - ${fleetBrands.join(", ")} - в четырех классах от Эконома до Бизнеса, есть электромобиль и новые машины 2025 года. ${models(byFormat("rent").length)} доступны в аренду, ${byFormat("buyout").length} - с правом выкупа.</p>
          <p><strong>Безупречная репутация.</strong> За 13 лет у парка сложилась большая база постоянных водителей, а новые приходят по их рекомендациям. Рейтинг 5,0 и больше 500 отзывов на Яндекс Картах.</p>
          <p><strong>Почему выбирают нас.</strong> Решаем по выдаче за 10 минут и не берем залог. Ставку фиксируем в договоре, дополнительных комиссий за аренду нет. Обслуживаем машины в своем сервисе с быстрой записью на ТО. Офис и сервис - на Загородном шоссе, в 20 минутах пешком от метро «Тульская» и МЦК «Крымская».</p>
          <ul class="about__points">
            <li>${icon("clock")}Решение по выдаче за 10 минут</li>
            <li>${icon("shield")}Без залога и комиссий</li>
            <li>${icon("car")}1 000+ машин, ${models(cars.length)}</li>
            <li>${icon("wrench")}Быстрая запись на ТО</li>
            <li>${icon("pin")}20 минут пешком от м. «Тульская» и МЦК «Крымская»</li>
            <li>${icon("wallet")}Вывод денег 24/7</li>
          </ul>
        </div>
      </div>
    </div>
    <div class="about-figures">{{> figures}}</div>
  </section>
  {{> why}}
  {{> steps}}
  {{> lead}}`,
  vars: { lead_title: "Остались вопросы о парке?", lead_text: "Оставьте имя и телефон - менеджер расскажет об условиях, подберет автомобиль и договорится о встрече в офисе." }
});

addInfo("/otzyvy/", {
  nav: "reviews", name: "Отзывы водителей", faq: faqSets.reviews,
  title: "Отзывы водителей о таксопарке «Таксимания» в Москве",
  intro: "Настоящие отзывы водителей о «Таксимании» с Яндекс Карт: рейтинг 5,0 и больше 500 отзывов.",
  cta: `<a class="btn" href="/arenda-avto/">Выбрать авто ${arrow}</a>`,
  content: "{{> reviews}}{{> lead}}",
  vars: {
    review_cards: reviewCards(reviews),
    reviews_cta: "",
    lead_title: "Присоединяйтесь к водителям Таксимании",
    lead_text: "Оставьте имя и телефон. Менеджер подберет машину под ваш тариф и пригласит в офис на Загородном шоссе."
  }
});

addInfo(blogUrl, {
  nav: "articles", name: "Блог Таксимании", crumb: "Блог", title: "Блог Таксимании - аренда и выкуп автомобилей для такси",
  intro: "Аренда, выкуп и работа на машине таксопарка. Разборы для водителей такси в Москве.",
  faq: null, vars: { heading: 'Блог <span class="tone">Таксимании</span>', eyebrow: "Статьи для водителей" },
  content: `<section class="section" aria-label="Статьи блога"><div class="container">
    <div class="blog-group"><div class="blog">${articleCards(freshArticles)}</div></div>
    <div class="blog-group"><h2 class="blog-group__title">Ранее в блоге</h2><div class="blog">${articleCards(articles.filter(article => article.archive))}</div></div>
  </div></section>`,
  after: "{{> lead}}"
});

addInfo("/kontakty/", {
  nav: "contacts", name: "Контакты и выдача автомобилей", faq: faqSets.contacts,
  title: "Контакты таксопарка «Таксимания» в Москве - адреса офисов и телефон",
  description: "Офисы «Таксимании» в Москве: Загородное шоссе, 1, корп. 2, стр. 10 и Салтыковская улица, 5, корп. 2. Телефон +7 (495) 085-16-16, работаем круглосуточно.",
  intro: "Офисы «Таксимании» в Москве, адреса и способы связаться с парком перед визитом.",
  vars: { head_extra: organizationScript + legalStyles },
  content: `{{> contact-cards}}
  <section class="section section--tight" id="rekvizity" aria-labelledby="rekvizity-title"><div class="container">
    <div class="legal article__body">
      <h2 id="rekvizity-title">Реквизиты</h2>
      <dl class="requisites">${legal.requisites.map(([label, value]) => `<dt>${esc(label === "E-mail" ? "E-mail для претензий и возврата денег" : label)}</dt><dd>${esc(value)}</dd>`).join("")}</dl>
    </div>
  </div></section>`
});

// Юридические документы перенесены со старого сайта без изменения текста (редакция legal.json → published).
const legalDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
  .format(new Date(legal.published)).replace(/\sг\.$/, " года");
const legalBlock = block => {
  if (block.type === "h2") return `<h2>${esc(block.text)}</h2>`;
  if (block.type === "p") return `<p>${esc(block.text)}</p>`;
  if (block.type === "ul" || block.type === "ol") return `<${block.type}>${block.items.map(item => `<li>${esc(item)}</li>`).join("")}</${block.type}>`;
  throw Error(`legal.json: неизвестный блок ${block.type}`);
};
for (const doc of legal.documents) {
  addInfo(doc.route, {
    nav: "", name: doc.name, title: `${doc.name} | Таксимания`, description: doc.description,
    intro: `${doc.lead}. Редакция от ${legalDate}, г. Москва.`,
    faq: null,
    content: `<section class="section section--tight" aria-label="Текст документа"><div class="container">
      <div class="legal article__body"><p class="legal__meta">${esc(doc.subtitle[0].toUpperCase() + doc.subtitle.slice(1))}</p>${doc.blocks.map(legalBlock).join("\n        ")}</div>
    </div></section>`,
    vars: { eyebrow: "Документы", head_extra: legalStyles }
  });
}

function articleBlock(block) {
  if (block.type === "h2") return `<h2 id="${esc(block.id)}">${esc(block.text)}</h2>`;
  if (block.type === "p") return `<p>${block.html}</p>`;
  if (block.type === "box") return `<div class="article__box"><h3>${esc(block.title)}</h3><ul>${block.items.map(item => `<li>${item}</li>`).join("")}</ul></div>`;
  if (block.type === "figure") return `<figure class="article__figure"><img src="${esc(block.src)}" alt="${esc(block.alt)}" width="${block.width}" height="${block.height}" loading="lazy" decoding="async">${block.caption && block.caption !== block.alt ? `<figcaption>${esc(block.caption)}</figcaption>` : ""}</figure>`;
  throw Error(`Неизвестный блок статьи: ${block.type}`);
}

function accentTitle(article) {
  const title = esc(article.title);
  const accent = article.accent && esc(article.accent);
  return accent && title.includes(accent) ? title.replace(accent, `<span class="tone">${accent}</span>`) : title;
}

articles.forEach(article => {
  const route = articleUrl(article);
  const group = articles.filter(other => other.archive === article.archive);
  const at = group.indexOf(article);
  const related = [1, 2, 3].map(step => group[(at + step) % group.length]);
  const toc = article.blocks.filter(block => block.type === "h2").map(block => `<li><a href="#${esc(block.id)}">${icon("arrow")}<span>${esc(block.text)}</span></a></li>`);
  const faq = article.faq.length ? article.faq : faqSets.blog.items.map(([q, a]) => ({ q, a }));
  if (faq.length) toc.push(`<li><a href="#faq">${icon("arrow")}<span>Вопросы водителей</span></a></li>`);
  const faqHtml = faq.length ? `<section class="article__faq" id="faq" aria-labelledby="faq-title">
            <h2 id="faq-title">Вопросы водителей</h2>
            ${faq.map(item => `<div class="article__qa"><h3>${esc(plainText(item.q))}</h3><p>${item.a}</p></div>`).join("\n            ")}
          </section>` : "";
  const ld = [{
    "@context": "https://schema.org", "@type": "Article", headline: article.title, description: pageSeo[route]?.description || article.intro,
    ...(pageSeo[route]?.keywords ? { keywords: pageSeo[route].keywords.join(", ") } : {}),
    image: absolute(article.cover.src), datePublished: article.published, dateModified: article.modified,
    author: { "@type": "Organization", "@id": orgId, name: company.name, url: absolute("/") },
    publisher: { "@type": "Organization", "@id": orgId, name: company.name, logo: { "@type": "ImageObject", url: absolute("assets/img/logo.webp") } },
    mainEntityOfPage: absolute(route)
  }];
  if (faq.length) ld.push({
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: faq.map(item => ({ "@type": "Question", name: plainText(item.q), acceptedAnswer: { "@type": "Answer", text: plainText(item.a) } }))
  });
  lastmod.set(route, article.modified);
  add(route, "article", {
    ...seo(`${article.title} | Таксимания`, article.intro, article.cover.src, [["Блог", blogUrl], [article.card_title, route]], "article", {
      title: article.title, eyebrow: `Блог · ${article.category}`
    }),
    cur: "articles", eyebrow: esc(article.category),
    article_title: accentTitle(article), article_card_title: esc(article.card_title),
    article_meta: esc(article.meta), article_modified: article.modified,
    article_cover: esc(article.cover.src), article_cover_alt: esc(article.cover_alt),
    article_cover_w: article.cover.width, article_cover_h: article.cover.height,
    article_lead: article.lead, article_toc: toc.join(""),
    article_blocks: article.blocks.map(articleBlock).join("\n          "),
    article_faq: faqHtml,
    article_related: `<section class="section" aria-labelledby="related-title"><div class="container">
      <div class="sec-head"><h2 class="h2" id="related-title">Читайте также</h2><a class="link-arrow" href="${blogUrl}">Все статьи ${icon("arrow")}</a></div>
      <div class="blog">${articleCards(related)}</div>
    </div></section>`,
    head_extra: ld.map(item => `<script type="application/ld+json">${ldJson(item)}</script>`).join("\n")
  });
});

const legacyModels = Object.fromEntries(cars.map(car => [car.id, {
  rent: car.rent ? carUrl(car, "rent") : null,
  buyout: car.buyout.length ? carUrl(car, "buyout") : null
}]));
const oldClasses = Object.fromEntries(Object.entries(classes).map(([key, tariff]) => [key, tariff.url]));
const aliasFiles = new Map();
function addAlias(file, route, legacyCatalog = false) {
  aliasFiles.set(file, route);
  const canonical = esc(absolute(route));
  const initial = JSON.stringify(route);
  const up = "../".repeat(file.split("/").length - 1) || "./";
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
  ` : `location.replace(new URL(${JSON.stringify(up + route.slice(1))}, location.href).href + location.search + location.hash);`;
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  fs.writeFileSync(path.join(OUT, file), `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Таксимания: новый адрес страницы</title><meta name="robots" content="noindex, follow"><link rel="canonical" href="${canonical}">
<script>${redirect}</script></head><body><p><a href="${up}${route.slice(1)}">Перейти на новый адрес</a></p></body></html>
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
addAlias("ceny/index.html", earningsUrl);
addAlias("stati/index.html", blogUrl);
for (const [oldId, newId] of [["kak-ustroen-vykup", "kak-rabotaet-arenda-s-vykupom"], ["arenda-ili-vykup", "arenda-ili-vykup"], ["komu-podoydet-vykup", "komu-podhodit-vykup"]]) {
  addAlias(`stati/${oldId}/index.html`, `${blogUrl}${newId}/`);
}

// Страница 404: ссылки от корня сайта, потому что сервер отдает ее по любому отсутствующему адресу.
const rootLinks = html => html.replace(/(\s(?:href|src|srcset|poster|data-(?:src|mobile-src|portrait-src))=")(assets\/[^"]+|\/(?!\/)[^"]*)/g,
  (_, attr, url) => attr + site.pathname + url.replace(/^\//, ""));
const notFound = rootLinks(render("information", {
  ...defaults, ...seo("Страница не найдена | Таксимания", "Такой страницы нет на сайте «Таксимании». Перейдите в каталог аренды, выкупа или на главную.", coverImage, [["Страница не найдена", "/404.html"]]),
  robots: "noindex, follow", cur: "", heading: "Страница не найдена", eyebrow: "Ошибка 404",
  intro: "Возможно, адрес изменился или страница удалена. Выберите раздел ниже или вернитесь на главную.",
  cta: `<a class="btn" href="/">На главную ${arrow}</a><a class="btn btn--outline" href="${rentalUrl}">Аренда авто ${arrow}</a><a class="btn btn--outline" href="${buyoutUrl}">Выкуп авто ${arrow}</a>`,
  content: "{{> tariffs}}"
})).replace(/\n<link rel="canonical"[^>]*>|\n<meta property="og:url"[^>]*>|<script type="application\/ld\+json">[^<]*<\/script>/g, "");
fs.writeFileSync(path.join(OUT, "404.html"), notFound);

// Удаляем HTML страниц, которых больше нет в сборке: снятые статьи, сменившие адрес модели, демо-страницы в релизе.
// Трогаем только index.html во вложенных папках, файлы в корне (например, подтверждения поисковиков) не удаляем.
const keep = new Set([...pages.keys(), ...aliasFiles.keys()]);
(function clean(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(OUT, full).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (rel === "assets") continue;
      clean(full);
      if (!fs.readdirSync(full).length) fs.rmdirSync(full);
    } else if (entry.name === "index.html" && rel.includes("/") && !keep.has(rel)) {
      fs.unlinkSync(full);
      console.log(`Удалена устаревшая страница: /${rel.replace(/index\.html$/, "")}`);
    }
  }
})(OUT);

const publicPages = [...pages].filter(([filename]) => !closedPages.has("/" + filename.replace(/index\.html$/, "")));
const sitemap = publicPages.map(([filename]) => {
  const route = "/" + filename.replace(/index\.html$/, "");
  const date = lastmod.get(route);
  return `  <url><loc>${esc(absolute(route))}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`;
});
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.join("\n")}
</urlset>
`);

// Стенд закрыт meta robots, поэтому обход не запрещаем: иначе роботы не прочитают noindex.
fs.writeFileSync(path.join(OUT, "robots.txt"), publishUrl ? `User-agent: *
Allow: /
Clean-param: utm_source&utm_medium&utm_campaign&utm_content&utm_term&yclid&gclid&fbclid&_openstat
Clean-param: body&fuel /arenda-avto/

Sitemap: ${absolute("sitemap.xml")}
` : `User-agent: *
Allow: /
`);

// Правила 301 для nginx на основном домене. Файл подключается в deploy/nginx/taksimaniya.conf.
const productionUrl = route => new URL(route, seoConfig.PRODUCTION_ORIGIN).href;
const nginxLines = [
  ...seoConfig.legacyRedirects.flatMap(([from, to]) => from.endsWith(".html") || `${from}/` === to ? [[from, to]] : [[from, to], [`${from}/`, to]]),
  ...Array.from(aliasFiles, ([file, route]) => ["/" + file.replace(/index\.html$/, ""), route])
].map(([from, to]) => `location = ${from} { return 301 ${productionUrl(to)}$is_args$args; }`);
// Сборка из панели управления (TAXIMANIA_CMS_BLOG) не трогает файлы репозитория: правила nginx меняются только с кодом.
if (!process.env.TAXIMANIA_CMS_BLOG) {
  fs.mkdirSync(path.resolve(__dirname, "../deploy/nginx"), { recursive: true });
  fs.writeFileSync(path.resolve(__dirname, "../deploy/nginx/redirects.conf"), `# Создается командой npm run build из старых адресов Тильды (_taksimaniya-build/seo.js) и демо. Не редактируйте вручную.
${nginxLines.join("\n")}
`);
}

// Подтверждение прав в Яндекс Вебмастере файлом: вместе с метатегом на главной подходит любой из двух способов.
if (publishUrl) {
  const code = seoConfig.yandex.verification;
  fs.writeFileSync(path.join(OUT, `yandex_${code}.html`), `<html>
    <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
    </head>
    <body>Verification: ${code}</body>
</html>
`);
}

// Манифест публичных страниц для IndexNow: адрес и хеш HTML. Скрипт indexnow.mjs сравнивает его с опубликованной версией.
if (publishUrl) {
  const manifest = Object.fromEntries(publicPages.map(([filename, html]) =>
    [absolute("/" + filename.replace(/index\.html$/, "")), createHash("sha256").update(html).digest("hex").slice(0, 16)]));
  fs.writeFileSync(path.join(OUT, "seo-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const key = process.env.INDEXNOW_KEY;
  if (key) {
    if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) throw Error("INDEXNOW_KEY: от 8 до 128 латинских букв, цифр и дефисов.");
    fs.writeFileSync(path.join(OUT, `${key}.txt`), key);
  }
}
// Сборка из админки не меняет файлы в git: список обложек обновляют только сборки из исходников.
// Список обложек: для taksimaniya-demo — в og-sources.json, для сборки админки — в файл из TAXIMANIA_OG_SOURCES.
// Релиз (dist) список не пишет: обложки для него уже нарисованы в taksimaniya-demo.
const ogList = process.env.TAXIMANIA_OG_SOURCES
  || (!process.env.TAXIMANIA_CMS_BLOG && OUT === path.resolve(__dirname, "..", "taksimaniya-demo") ? path.join(__dirname, "og-sources.json") : "");
if (ogList) fs.writeFileSync(ogList, JSON.stringify([...ogSources.values()].sort((a, b) => a.file.localeCompare(b.file)), null, 2) + "\n");
console.log(`Собрано уникальных страниц: ${pages.size}, карточек аренды: ${byFormat("rent").length}, карточек выкупа: ${byFormat("buyout").length}${publishUrl ? `, индексация для ${site.href}` : ", режим стенда (noindex)"}`);
