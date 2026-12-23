// Интеграции: каждая заявка с сайта сохраняется в базе панели и дублируется в подключенные сервисы.
import { createHmac } from "node:crypto";
import { config } from "./config.mjs";
import { describeLead } from "./catalog.mjs";
import { db, json, now } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { sendMail } from "./mail.mjs";

const TIMEOUT = 10_000;

async function request(url, { method = "POST", headers = {}, body } = {}) {
  const response = await fetch(url, {
    method, headers: { "User-Agent": "Taximania-Admin/1.0", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT), redirect: "error"
  });
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (!response.ok) throw Error(`HTTP ${response.status}: ${(data?.description || data?.error_description || data?.title || data?.detail || text).toString().slice(0, 300)}`);
  return data ?? text;
}

const httpsUrl = (value, label) => {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { throw new HttpError(400, `${label}: укажите полный адрес, начиная с https://`); }
  if (url.protocol !== "https:") throw new HttpError(400, `${label}: адрес должен начинаться с https://`);
  return url;
};

function leadLines(lead) {
  const info = describeLead(lead);
  const utm = json(lead.utm);
  const site = config.siteUrl || "";
  return [
    ["Имя", lead.name], ["Телефон", lead.phone], ["Форма", lead.form],
    ["Автомобиль", [info.carName, info.formatName].filter(Boolean).join(" · ")],
    ["Тариф", info.tariffName], ["Условия", info.planName], ["График", lead.schedule], ["Сообщение", lead.message],
    ["Страница", lead.page ? (site ? new URL(lead.page, site).href : lead.page) : ""],
    ["Источник", [utm.utm_source, utm.utm_medium, utm.utm_campaign].filter(Boolean).join(" / ") || lead.referrer]
  ].filter(([, value]) => value);
}

const EMAIL = /^[^\s@<>",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const emailList = value => [...new Set(String(value || "").split(/[\s,;]+/).filter(Boolean))];

const escHtml = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const INTEGRATIONS = {
  telegram: {
    title: "Telegram",
    summary: "Мгновенное уведомление о каждой заявке в чат менеджеров.",
    openUrl: () => "https://t.me/BotFather",
    openLabel: "Открыть BotFather",
    fields: [
      { key: "token", label: "Токен бота", secret: true, placeholder: "123456789:AA..." },
      { key: "chatId", label: "ID чата", placeholder: "-1001234567890", help: "Нажмите «Найти чат», когда бот уже добавлен в группу и в ней есть новое сообщение." }
    ],
    steps: [
      "Откройте @BotFather в Telegram, отправьте /newbot и придумайте имя бота.",
      "Скопируйте токен, который пришлет BotFather, и вставьте его в поле «Токен бота».",
      "Добавьте бота в рабочую группу менеджеров и напишите в группе любое сообщение.",
      "Нажмите «Найти чат», выберите группу и сохраните настройки.",
      "Нажмите «Проверить» - в группу придет тестовая заявка."
    ],
    validate(settings) {
      if (!/^\d{5,15}:[\w-]{30,60}$/.test(settings.token || "")) throw new HttpError(400, "Токен бота выглядит иначе: 123456789:AA...");
      if (!/^-?\d{3,20}$/.test(String(settings.chatId || ""))) throw new HttpError(400, "Укажите ID чата - число, для групп начинается с минуса");
    },
    async findChats(settings) {
      if (!/^\d{5,15}:[\w-]{30,60}$/.test(settings.token || "")) throw new HttpError(400, "Сначала вставьте токен бота");
      const data = await request(`https://api.telegram.org/bot${settings.token}/getUpdates`, { method: "GET" });
      const chats = new Map();
      for (const update of data.result || []) {
        const chat = (update.message || update.my_chat_member || update.channel_post || {}).chat;
        if (chat) chats.set(String(chat.id), chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.username || String(chat.id));
      }
      return [...chats].map(([id, title]) => ({ id, title }));
    },
    async send(settings, lead, test = false) {
      const lines = leadLines(lead).map(([label, value]) => `<b>${escHtml(label)}:</b> ${escHtml(value)}`);
      const text = `${test ? "🧪 Тестовая заявка" : `🚕 Новая заявка №${lead.id}`}\n\n${lines.join("\n")}`;
      const data = await request(`https://api.telegram.org/bot${settings.token}/sendMessage`, {
        headers: { "Content-Type": "application/json" },
        body: { chat_id: settings.chatId, text, parse_mode: "HTML", disable_web_page_preview: true }
      });
      return `Сообщение ${data.result?.message_id ?? ""} отправлено`;
    }
  },

  email: {
    title: "Почта",
    summary: "Письмо с заявкой на один или несколько адресов: менеджерам, рекламному агентству.",
    openUrl: () => "https://id.yandex.ru/security/app-passwords",
    openLabel: "Пароли приложений Яндекса",
    fields: [
      { key: "to", label: "Кому отправлять", placeholder: "manager@example.ru, agency@example.ru", help: "Несколько адресов через запятую. Получатели видят адреса друг друга." },
      { key: "login", label: "Ящик, с которого уходят письма", placeholder: "taksimania@yandex.ru" },
      { key: "password", label: "Пароль приложения", secret: true, placeholder: "не основной пароль от почты" },
      { key: "host", label: "Сервер SMTP", placeholder: "smtp.yandex.ru", help: "Пусто - smtp.yandex.ru. Для Mail.ru укажите smtp.mail.ru." },
      { key: "port", label: "Порт", placeholder: "465", help: "Пусто - 465." }
    ],
    steps: [
      "Возьмите отдельный почтовый ящик, с которого будут уходить письма, например на Яндексе.",
      "В настройках этого ящика разрешите почтовые программы и создайте пароль приложения для почты.",
      "Впишите адреса получателей, ящик и пароль приложения в поля ниже.",
      "Нажмите «Проверить» - на все адреса придет тестовая заявка. Проверьте и папку «Спам».",
      "Если панель пишет, что порт недоступен, попросите поддержку хостинга открыть исходящий порт 465 для этого сервера."
    ],
    validate(settings) {
      const to = emailList(settings.to);
      if (!to.length) throw new HttpError(400, "Укажите, кому отправлять письма");
      const wrong = to.find(address => !EMAIL.test(address));
      if (wrong) throw new HttpError(400, `Проверьте адрес получателя: ${wrong}`);
      if (to.length > 10) throw new HttpError(400, "Не больше 10 получателей");
      if (!EMAIL.test(settings.login || "")) throw new HttpError(400, "Ящик отправителя: полный адрес, например taksimania@yandex.ru");
      if (!settings.password) throw new HttpError(400, "Вставьте пароль приложения");
      if (settings.host && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(settings.host)) throw new HttpError(400, "Сервер SMTP: например, smtp.yandex.ru");
      if (settings.port && !["465", "587", "2525"].includes(settings.port)) throw new HttpError(400, "Порт: 465, 587 или 2525");
    },
    async send(settings, lead, test = false) {
      const info = describeLead(lead);
      const to = emailList(settings.to);
      await sendMail({
        host: settings.host || "smtp.yandex.ru", port: Number(settings.port || 465),
        login: settings.login, password: settings.password, from: settings.login, to,
        client: config.siteUrl ? new URL(config.siteUrl).hostname : "localhost",
        subject: `${test ? "Тестовая заявка" : `Заявка №${lead.id}`} с сайта${info.carName ? ` - ${info.carName}` : ""}`,
        text: leadLines(lead).map(([label, value]) => `${label}: ${value}`).join("\n") + "\n"
      });
      return `Письмо отправлено: ${to.join(", ")}`;
    }
  },

  bitrix24: {
    title: "Битрикс24",
    summary: "Заявка с сайта сразу становится лидом в CRM Битрикс24.",
    openUrl: settings => {
      try { return `${new URL(settings.webhook).origin}/devops/section/standard/`; } catch { return "https://www.bitrix24.ru/"; }
    },
    openLabel: "Открыть Битрикс24",
    fields: [
      { key: "webhook", label: "Адрес входящего вебхука", secret: true, placeholder: "https://ваш-портал.bitrix24.ru/rest/1/abc123xyz/" },
      { key: "responsibleId", label: "ID ответственного (необязательно)", placeholder: "1" }
    ],
    steps: [
      "Откройте свой Битрикс24 и перейдите в «Разработчикам» → «Другое» → «Входящий вебхук».",
      "В правах доступа отметьте «CRM (crm)» и нажмите «Сохранить».",
      "Скопируйте адрес вебхука целиком - он заканчивается на /rest/<номер>/<код>/.",
      "Вставьте адрес в поле ниже, при необходимости укажите ID ответственного менеджера.",
      "Нажмите «Проверить» - в CRM появится тестовый лид, его можно удалить."
    ],
    validate(settings) {
      const url = httpsUrl(settings.webhook, "Вебхук");
      if (!/\/rest\/\d+\/[\w]+\/?$/.test(url.pathname)) throw new HttpError(400, "Вебхук должен заканчиваться на /rest/<номер>/<код>/");
      if (settings.responsibleId && !/^\d+$/.test(settings.responsibleId)) throw new HttpError(400, "ID ответственного - число");
    },
    async send(settings, lead, test = false) {
      const base = settings.webhook.replace(/\/?$/, "/");
      const utm = json(lead.utm);
      const info = describeLead(lead);
      const fields = {
        TITLE: `${test ? "Тест: " : ""}Заявка с сайта${info.carName ? ` - ${info.carName}` : ""}`,
        NAME: lead.name, PHONE: [{ VALUE: lead.phone, VALUE_TYPE: "WORK" }],
        SOURCE_ID: "WEB", SOURCE_DESCRIPTION: lead.form || "Сайт таксимания.рф",
        COMMENTS: leadLines(lead).map(([label, value]) => `${label}: ${value}`).join("\n"),
        UTM_SOURCE: utm.utm_source || "", UTM_MEDIUM: utm.utm_medium || "", UTM_CAMPAIGN: utm.utm_campaign || "",
        UTM_CONTENT: utm.utm_content || "", UTM_TERM: utm.utm_term || ""
      };
      if (settings.responsibleId) fields.ASSIGNED_BY_ID = Number(settings.responsibleId);
      const data = await request(`${base}crm.lead.add.json`, { headers: { "Content-Type": "application/json" }, body: { fields, params: { REGISTER_SONET_EVENT: "Y" } } });
      if (data?.error) throw Error(data.error_description || data.error);
      return `Лид ${data.result} создан`;
    }
  },

  amocrm: {
    title: "amoCRM",
    summary: "Сделка с контактом и подробностями заявки в выбранной воронке amoCRM.",
    openUrl: settings => settings.domain ? `https://${settings.domain}/settings/widgets/` : "https://www.amocrm.ru/",
    openLabel: "Открыть amoCRM",
    fields: [
      { key: "domain", label: "Адрес аккаунта", placeholder: "taksimania.amocrm.ru" },
      { key: "token", label: "Долгосрочный токен", secret: true, placeholder: "eyJ0eXAiOiJKV1Qi..." },
      { key: "pipelineId", label: "ID воронки (необязательно)", placeholder: "1234567" }
    ],
    steps: [
      "В amoCRM откройте «Настройки» → «Интеграции» и нажмите «Создать интеграцию» → «Внешняя интеграция».",
      "Отметьте доступ «Сделки» и «Контакты», укажите название «Сайт Таксимании» и сохраните.",
      "Откройте вкладку «Ключи и доступы» и нажмите «Сгенерировать долгосрочный токен», срок - максимальный.",
      "Вставьте адрес аккаунта (например, taksimania.amocrm.ru) и токен в поля ниже.",
      "ID воронки можно взять из адреса страницы воронки. Без него сделки попадут в основную.",
      "Нажмите «Проверить» - в amoCRM появится тестовая сделка."
    ],
    validate(settings) {
      if (!/^[a-z0-9-]+\.(amocrm\.ru|amocrm\.com|kommo\.com)$/.test(settings.domain || "")) throw new HttpError(400, "Адрес аккаунта: например, taksimania.amocrm.ru");
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(settings.token || "")) throw new HttpError(400, "Долгосрочный токен - длинная строка из трех частей через точку");
      if (settings.pipelineId && !/^\d+$/.test(settings.pipelineId)) throw new HttpError(400, "ID воронки - число");
    },
    async send(settings, lead, test = false) {
      const api = `https://${settings.domain}/api/v4`;
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${settings.token}` };
      const info = describeLead(lead);
      const deal = {
        name: `${test ? "Тест: " : ""}Заявка с сайта${info.carName ? ` - ${info.carName}` : ""}`,
        _embedded: {
          // Без имени контакт в amoCRM называем номером телефона.
          contacts: [{ ...(lead.name ? { first_name: lead.name } : { name: lead.phone }), custom_fields_values: [{ field_code: "PHONE", values: [{ value: lead.phone, enum_code: "WORK" }] }] }],
          tags: [{ name: "Сайт" }]
        }
      };
      if (settings.pipelineId) deal.pipeline_id = Number(settings.pipelineId);
      const created = await request(`${api}/leads/complex`, { headers, body: [deal] });
      const id = created?.[0]?.id;
      if (id) {
        const text = leadLines(lead).map(([label, value]) => `${label}: ${value}`).join("\n");
        await request(`${api}/leads/${id}/notes`, { headers, body: [{ note_type: "common", params: { text } }] }).catch(() => {});
      }
      return `Сделка ${id ?? ""} создана`;
    }
  },

  webhook: {
    title: "Вебхук",
    summary: "JSON с заявкой на любой адрес: Albato, Make, n8n, своя CRM.",
    openUrl: () => "",
    fields: [
      { key: "url", label: "Адрес вебхука", placeholder: "https://example.ru/hooks/taximania" },
      { key: "secret", label: "Секрет для подписи (необязательно)", secret: true, placeholder: "длинная случайная строка" }
    ],
    steps: [
      "Создайте в сервисе автоматизации или своей системе адрес для входящих запросов.",
      "Вставьте адрес ниже. Каждая заявка придет POST-запросом в формате JSON.",
      "Если указать секрет, в заголовке X-Taximania-Signature придет подпись HMAC-SHA256 тела запроса.",
      "Нажмите «Проверить» - на адрес уйдет тестовая заявка с полем test: true."
    ],
    validate(settings) {
      httpsUrl(settings.url, "Адрес вебхука");
    },
    async send(settings, lead, test = false) {
      const info = describeLead(lead);
      const body = JSON.stringify({
        test, id: lead.id, created_at: lead.created_at, name: lead.name, phone: lead.phone, form: lead.form,
        page: lead.page, car: lead.car, car_name: info.carName, format: lead.format, tariff: lead.tariff, plan: lead.plan,
        schedule: lead.schedule, message: lead.message, utm: json(lead.utm), referrer: lead.referrer
      });
      const headers = { "Content-Type": "application/json" };
      if (settings.secret) headers["X-Taximania-Signature"] = createHmac("sha256", settings.secret).update(body).digest("hex");
      await request(settings.url, { headers, body });
      return "Доставлено";
    }
  }
};

export function integrationRow(id) {
  const row = db.prepare("SELECT * FROM integrations WHERE id = ?").get(id);
  return { id, enabled: Boolean(row?.enabled), settings: json(row?.settings), updated_at: row?.updated_at || null };
}

const mask = value => value ? `${"•".repeat(8)}${String(value).slice(-4)}` : "";

export function listIntegrations() {
  return Object.entries(INTEGRATIONS).map(([id, def]) => {
    const row = integrationRow(id);
    const settings = Object.fromEntries(def.fields.map(field => [field.key, field.secret ? mask(row.settings[field.key]) : row.settings[field.key] || ""]));
    const stats = db.prepare("SELECT status, COUNT(*) AS n FROM deliveries WHERE integration = ? GROUP BY status").all(id);
    return {
      id, title: def.title, summary: def.summary, steps: def.steps, openLabel: def.openLabel || "", openUrl: def.openUrl(row.settings) || "",
      fields: def.fields.map(({ key, label, placeholder, help, secret }) => ({ key, label, placeholder, help: help || "", secret: Boolean(secret) })),
      enabled: row.enabled, configured: def.fields.some(field => row.settings[field.key]), settings, updated_at: row.updated_at,
      delivered: stats.find(s => s.status === "ok")?.n || 0, failed: stats.find(s => s.status === "error")?.n || 0
    };
  });
}

// Секретные поля приходят из формы замаскированными: если значение не меняли, оставляем сохраненное.
export function saveIntegration(id, { enabled, settings = {} }) {
  const def = INTEGRATIONS[id];
  if (!def) throw new HttpError(404, "Нет такой интеграции");
  const current = integrationRow(id).settings;
  const next = {};
  for (const field of def.fields) {
    const value = String(settings[field.key] ?? "").trim().slice(0, 500);
    next[field.key] = field.secret && value.startsWith("••••") ? current[field.key] || "" : value;
  }
  if (enabled) def.validate(next);
  db.prepare(`INSERT INTO integrations (id, enabled, settings, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, settings = excluded.settings, updated_at = excluded.updated_at`)
    .run(id, enabled ? 1 : 0, JSON.stringify(next), now());
  return next;
}

export async function testIntegration(id, settings) {
  const def = INTEGRATIONS[id];
  if (!def) throw new HttpError(404, "Нет такой интеграции");
  const current = integrationRow(id).settings;
  const merged = Object.fromEntries(def.fields.map(f => {
    const value = String(settings?.[f.key] ?? "").trim();
    return [f.key, f.secret && value.startsWith("••••") ? current[f.key] || "" : value];
  }));
  def.validate(merged);
  const sample = {
    id: 0, created_at: now(), name: "Тестовый Водитель", phone: "+7 (900) 000-00-00", form: "Проверка интеграции из панели",
    page: "/arenda-avto/", car: "kia-rio", format: "rent", tariff: "econom", plan: "", schedule: "", message: "", utm: "{}", referrer: ""
  };
  try {
    return { ok: true, message: await def.send(merged, sample, true) };
  } catch (error) {
    throw new HttpError(502, `Сервис ответил ошибкой: ${error.message}`);
  }
}

export async function findTelegramChats(settings) {
  const current = integrationRow("telegram").settings;
  const token = String(settings?.token || "").startsWith("••••") ? current.token : settings?.token;
  try {
    return await INTEGRATIONS.telegram.findChats({ token });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, `Telegram: ${error.message}`);
  }
}

async function deliver(lead, id) {
  const def = INTEGRATIONS[id];
  const { enabled, settings } = integrationRow(id);
  if (!enabled) return;
  const attempts = (db.prepare("SELECT attempts FROM deliveries WHERE lead_id = ? AND integration = ?").get(lead.id, id)?.attempts || 0) + 1;
  let status = "ok", response;
  try {
    response = await def.send(settings, lead);
  } catch (error) {
    status = "error";
    response = error.message;
  }
  db.prepare(`INSERT INTO deliveries (lead_id, integration, status, response, attempts, at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(lead_id, integration) DO UPDATE SET status = excluded.status, response = excluded.response, attempts = excluded.attempts, at = excluded.at`)
    .run(lead.id, id, status, String(response).slice(0, 500), attempts, now());
  // Одна автоматическая повторная попытка через минуту, дальше - кнопкой в карточке заявки.
  if (status === "error" && attempts === 1) setTimeout(() => deliver(lead, id).catch(() => {}), 60_000).unref();
}

export async function dispatchLead(lead, only) {
  const ids = only ? [only] : Object.keys(INTEGRATIONS);
  await Promise.allSettled(ids.map(id => deliver(lead, id)));
}
