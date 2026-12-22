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

// Старые адреса сайта на Тильде: три карты сайта, robots.txt и обход страниц 22 декабря 2026 года.
// Статьи блога и документы сохранили адреса и получают 301 на версию со слешем от самого nginx.
// Адрес без расширения сборка дублирует со слешем на конце: Тильда открывала оба варианта.
const legacyRedirects = [
  ["/blog", "/blog/"],
  ["/contact", "/kontakty/"],
  ["/test", "/"],
  // Копии главной и служебные шапка с подвалом.
  ["/page72204317.html", "/"],
  ["/page86379026.html", "/"],
  ["/page169777309.html", "/"],
  ["/page402476609.html", "/"],
  // Лента отзывов.
  ["/tpost/no1ilmrmt1-otziv-1", "/otzyvy/"],
  // Карточки каталога: настоящая модель и шаблонные товары Тильды («Apples», «Bananas», «Pears»), которые были в карте сайта.
  ["/t/tproduct/389378654861-dongfeng-shine-max", "/arenda-avto/dongfeng-shine-max/"],
  ["/t/tproduct/406021530251-copy-bananas", "/arenda-avto/"],
  ["/t/tproduct/442625063381-copy-apples", "/arenda-avto/"],
  ["/t/tproduct/673075087721-pears", "/arenda-avto/"],
  ["/t/tproduct/707907519441-copy-apples", "/arenda-avto/"],
  ["/t/tproduct/844938875081-copy-bananas", "/arenda-avto/"],
  ["/t/tproduct/922089823191-copy-apples", "/arenda-avto/"],
  ["/t/tproduct/984228484651-bananas", "/arenda-avto/"]
];

// Счетчик и подтверждение прав попадают только в сборку для основного домена. Значения публичные: они видны в коде страницы.
// Счетчик тот же, что был на Тильде, поэтому история посещений сохраняется.
const yandex = { metrika: 95995784, verification: "c3c7eed39d702e11" };

module.exports = { PRODUCTION_ORIGIN, siteConfig, company, legacyRedirects, yandex };
