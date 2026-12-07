const productionOrigin = "https://xn--80aaxbhni2ag2l.xn--p1ai";
const release = process.env.TAXIMANIA_RELEASE === "1";
const origin = release ? new URL(process.env.TAXIMANIA_SITE_URL || productionOrigin) : new URL("https://vseleznev54.github.io");
const base = process.env.TAXIMANIA_BASE_PATH || "/";
const metrikaId = process.env.TAXIMANIA_METRIKA_ID;

if (release && (origin.href !== `${productionOrigin}/` || base !== "/")) {
  throw new Error("Релиз собирается для корня рабочего домена https://таксимания.рф.");
}
if (!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$/.test(base)) {
  throw new Error("TAXIMANIA_BASE_PATH должен быть абсолютным путём, например /-/.");
}
if (release && metrikaId && !/^[1-9]\d{0,11}$/.test(metrikaId)) {
  throw new Error("TAXIMANIA_METRIKA_ID должен содержать номер счётчика Яндекс Метрики.");
}

export const siteBase = base;
export const deployment = { release, origin: origin.origin, metrikaId: metrikaId ? Number(metrikaId) : null };
