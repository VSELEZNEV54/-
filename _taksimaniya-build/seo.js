// SEO-настройки публикации: основной домен, данные компании для разметки .
const PRODUCTION_ORIGIN = "https://таксимания.рф";

// Сборка с TAXIMANIA_SITE_URL индексируется, поэтому адрес должен совпадать с подтвержденным доменом.
// Стенды и GitHub Pages собираются без переменной и получают noindex.
function siteConfig(value) {
  const production = Boolean(value);
  const site = new URL(value || "https://vseleznev54.github.io/-/");
  if (!/^https?:$/.test(site.protocol) || site.search || site.hash || site.username || site.password) {
    throw Error("TAXIMANIA_SITE_URL должен быть адресом сайта без параметров и фрагмента.");
  }
  if (!site.pathname.endsWith("/")) site.pathname += "/";
  if (production) {
    const expected = new URL(PRODUCTION_ORIGIN);
    if (site.origin !== expected.origin || site.pathname !== "/") {
      throw Error(`Индексируемая сборка разрешена только для ${PRODUCTION_ORIGIN}/ (получено ${value}). Для стенда соберите сайт без TAXIMANIA_SITE_URL.`);
    }
  }
  return { site, production };
}

// Факты взяты из шапки, подвала и страницы контактов. Часы работы офиса не подтверждены, поэтому
// круглосуточный режим указан только для телефона поддержки.
const company = {
  name: "Таксимания",
  legalName: "ООО «Рокет Логистик»",
  taxID: "7733311578",
  telephone: "+7-495-085-16-16",
  email: "maniatax@yandex.ru",
  address: { streetAddress: "Загородное шоссе, 1, корп. 2, стр. 10", addressLocality: "Москва", addressCountry: "RU" },
  geo: { latitude: 55.697884, longitude: 37.614931 },
  // Оба офиса парка. Второй адрес дал клиент, точка взята с Яндекс Карт.
  offices: [
    { name: "Офис выдачи на Загородном шоссе", streetAddress: "Загородное шоссе, 1, корп. 2, стр. 10", latitude: 55.697884, longitude: 37.614931 },
    { name: "Офис на Салтыковской улице", streetAddress: "Салтыковская улица, 5, корп. 2", latitude: 55.732692, longitude: 37.859543 }
  ],
  sameAs: ["https://yandex.ru/maps/org/taksimaniya/178258624214/", "https://t.me/taxinazagorodnom"]
};

// Адреса действующего сайта на Тильде (sitemap.xml, sitemap-store.xml на 8 декабря 2026 года) без пары в новой структуре.
// Статьи блога сохранили slug и получают 301 на версию со слешем от самого nginx.
const legacyRedirects = [
  ["/blog", "/blog/"],
  ["/contact", "/kontakty/"],
  ["/test", "/"],
  ["/page72204317.html", "/"],
  ["/t/tproduct/389378654861-dongfeng-shine-max", "/arenda-avto/dongfeng-shine-max/"]
];
// Служебная страница и шаблонные товары Тильды («Apples», «Bananas», «Pears») без содержательной замены.
const legacyGone = [
  "/page86379026.html",
  "/t/tproduct/406021530251-copy-bananas",
  "/t/tproduct/442625063381-copy-apples",
  "/t/tproduct/673075087721-pears",
  "/t/tproduct/707907519441-copy-apples",
  "/t/tproduct/844938875081-copy-bananas",
  "/t/tproduct/922089823191-copy-apples",
  "/t/tproduct/984228484651-bananas"
];

module.exports = { PRODUCTION_ORIGIN, siteConfig, company, legacyRedirects, legacyGone };
