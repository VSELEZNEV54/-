// Title, description и keywords для страниц, которые строятся из каталога: цены, сроки и характеристики берутся из cars.js.
// Формулировки опираются на запросы из docs/data/yandex-moscow-2026-11-26.csv. Ручные значения для отдельных адресов - в seo-pages.json.
module.exports = function meta({ cars, classes, byClass, byFormat, forOffer, money, models, priceDay, rentStart, buyoutStart }) {
  // Как модели называют в запросах по-русски.
  const spoken = {
    "tenet-t7": "тенет т7", "hongqi-h5": "хончи н5", "dongfeng-shine-max": "донгфенг шайн макс",
    "geely-coolray": "джили кулрей", "faw-bestune-b70": "фав бестун б70", "evolute-i-pro": "эволют ай про",
    "kia-optima": "киа оптима", "chery-tiggo-8-pro-max": "чери тигго 8 про макс", "chery-tiggo-7-pro": "чери тигго 7 про",
    "kia-rio": "киа рио", "kia-k5": "киа к5"
  };
  // Название класса в запросах водителей.
  const classQuery = { econom: "эконом", comfort: "комфорт", "comfort-plus": "комфорт плюс", business: "бизнес" };
  const classKeywords = {
    econom: ["аренда такси эконом Москва", "аренда авто под такси эконом без залога", "аренда такси эконом недорого", "взять машину эконом класса под такси", "сколько стоит аренда авто эконом под такси"],
    comfort: ["аренда такси комфорт Москва", "аренда машины под такси комфорт без залога", "аренда такси комфорт на сутки", "аренда авто комфорт под Яндекс Такси", "аренда электромобиля под такси"],
    "comfort-plus": ["аренда такси комфорт плюс Москва", "аренда такси комфорт плюс без залога", "аренда такси комфорт плюс цена", "аренда авто под такси комфорт+", "кроссовер под такси комфорт плюс"],
    business: ["аренда бизнес такси Москва", "аренда авто бизнес класса под такси цена", "аренда бизнес такси без залога", "таксопарк аренда авто под Яндекс Ultima", "аренда машины бизнес под такси посуточно"]
  };
  const list = names => names.length > 1 ? `${names.slice(0, -1).join(", ")} и ${names.at(-1)}` : names[0];
  const years = term => Number(term.replace(",", ".").match(/[\d.]+/)[0]);
  // «АКПП» остается как есть, «Робот DCT7» внутри фразы пишем со строчной.
  const gearbox = car => /^[А-ЯA-Z]{2,}/.test(car.gearbox) ? car.gearbox : car.gearbox[0].toLowerCase() + car.gearbox.slice(1);
  const specs = car => car.fuel === "electro"
    ? `электромобиль, ${gearbox(car)}, запас хода ${car.usage}`
    : `${car.engine}, ${gearbox(car)}, расход ${car.usage.replace(" / ", "/")}`;
  const shortList = names => names.length > 3 ? `${names.slice(0, 3).join(", ")} и еще ${models(names.length - 3)}` : list(names);
  const minRent = car => Math.min(...forOffer(car, "rent").map(plan => plan.daily));
  const minBuyout = car => Math.min(...car.buyout.map(offer => offer.price));

  const home = () => {
    const start = rentStart;
    return {
      title: `Аренда авто под такси в Москве без залога от ${money(start)} ₽/сутки | Таксимания`,
      description: `Таксопарк «Таксимания»: аренда машин под Яндекс Такси в Москве без залога - ${models(cars.length)} от Эконома до Бизнеса от ${money(start)} ₽/сутки, выкуп от ${money(buyoutStart)} ₽/сутки. Официальный партнер Яндекс Go.`,
      keywords: ["аренда авто под такси", "аренда авто под такси в Москве", "аренда машины под такси", "аренда такси без залога", "аренда авто под Яндекс Такси", "аренда авто под такси с выкупом", "таксопарк Москва", "Таксимания"]
    };
  };

  const rentCatalog = () => {
    const offers = byFormat("rent");
    const start = Math.min(...offers.map(minRent));
    return {
      title: `Аренда машины под такси в Москве: ${models(offers.length)} от ${money(start)} ₽/сутки | Таксимания`,
      description: `Взять авто в аренду для работы в такси в Москве: седаны, кроссоверы и электромобиль для Эконома, Комфорта, Комфорт+ и Бизнеса. Без залога, от ${money(start)} ₽ в сутки.`,
      keywords: ["аренда машины под такси в Москве", "взять авто в аренду для работы в такси", "аренда авто под такси посуточно", "аренда такси без залога", "цены на аренду авто под такси", "автопарк такси Москва"]
    };
  };

  const buyoutCatalog = () => {
    const offers = byFormat("buyout");
    const terms = offers.flatMap(car => car.buyout.map(offer => offer.term)).sort((a, b) => years(a) - years(b));
    const featured = offers.slice(0, 3).map(car => car.name);
    return {
      title: `Аренда авто под такси с выкупом в Москве от ${money(buyoutStart)} ₽/сутки | Таксимания`,
      description: `Выкуп авто под такси в Москве: ${models(offers.length)} с правом выкупа, среди них ${list(featured)}. Платеж от ${money(buyoutStart)} ₽ в сутки, срок выкупа от ${terms[0].replace(/\s.*$/, "")} до ${terms.at(-1).replace(/\s.*$/, "")} лет.`,
      keywords: ["аренда авто под такси с выкупом", "выкуп авто под такси Москва", "авто под такси с выкупом", "аренда с правом выкупа для такси", "машина под такси с последующим выкупом", "выкуп машины для работы в такси"]
    };
  };

  const tariff = key => {
    const tariffName = classes[key].name;
    const names = byClass(key).map(car => car.name);
    const start = priceDay(key);
    const ultima = key === "business" ? " (линейка Ultima)" : "";
    return {
      title: `Аренда авто под такси ${tariffName} в Москве от ${money(start)} ₽/сутки | Таксимания`,
      description: `Машины для тарифа «${tariffName}»${ultima} в Яндекс Такси: ${shortList(names)}. Аренда без залога от ${money(start)} ₽ в сутки, выдача в офисе у метро и МЦК на Загородном шоссе.`,
      keywords: [...classKeywords[key], `аренда авто под такси ${classQuery[key]} Москва`]
    };
  };

  const model = (car, format) => {
    const cls = classes[car.cls].name;
    const year = car.year ? ` ${car.year}` : "";
    if (format === "buyout") {
      const offers = [...car.buyout].sort((a, b) => years(b.term) - years(a.term))
        .map(offer => `за ${offer.term} - ${money(offer.price)} ₽/сутки`);
      return {
        title: `${car.name} под такси с выкупом в Москве от ${money(minBuyout(car))} ₽/сутки | Таксимания`,
        description: `Аренда ${car.name}${year} с правом выкупа для такси «${cls}» в Москве: выкуп ${offers.join(", ")}. ${specs(car)[0].toUpperCase()}${specs(car).slice(1)}. Видео, фото и расчет дохода.`,
        keywords: [`${car.name} под такси с выкупом`, `аренда ${car.name} с выкупом`, `${spoken[car.id]} под такси с выкупом`, `${car.name} в выкуп для такси Москва`, "аренда авто под такси с выкупом", `выкуп авто под такси ${classQuery[car.cls]}`]
      };
    }
    const plans = forOffer(car, "rent");
    const price = plans.length > 1
      ? `${money(plans[0].daily)} ₽/сутки первую неделю, далее ${money(plans[1].daily)} ₽`
      : `${money(plans[0].daily)} ₽ в сутки`;
    const buyout = car.buyout.length ? ` Есть выкуп от ${money(minBuyout(car))} ₽/сутки.` : "";
    return {
      title: `Аренда ${car.name} под такси в Москве от ${money(minRent(car))} ₽/сутки | Таксимания`,
      description: `${car.name}${year} в аренду под такси «${cls}» в Москве: ${price}, без залога. ${specs(car)[0].toUpperCase()}${specs(car).slice(1)}.${buyout} Видео, фото и калькулятор дохода.`,
      keywords: [`аренда ${car.name} под такси`, `аренда ${spoken[car.id]} под такси`, `${car.name} под такси Москва`, `${car.name} в аренду для такси`, `аренда такси ${classQuery[car.cls]} Москва`, "аренда авто под такси без залога"]
    };
  };

  for (const car of cars) if (!spoken[car.id]) throw Error(`meta.js: нет русского названия для ${car.id}`);
  return { home, rentCatalog, buyoutCatalog, tariff, model };
};
