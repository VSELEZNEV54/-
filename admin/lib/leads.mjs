// Заявки с сайта: прием из форм, список и карточка в CRM панели.
import { describeLead } from "./catalog.mjs";
import { db, json, now } from "./db.mjs";
import { HttpError } from "./http.mjs";
import { dispatchLead, INTEGRATIONS } from "./integrations.mjs";

export const STATUSES = [
  { id: "new", name: "Новая" },
  { id: "work", name: "В работе" },
  { id: "meeting", name: "Встреча назначена" },
  { id: "won", name: "Автомобиль выдан" },
  { id: "lost", name: "Отказ" },
  { id: "spam", name: "Спам" }
];
const statusIds = new Set(STATUSES.map(s => s.id));

const str = (value, max) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);

// Права принимаем российские, белорусские и киргизские, поэтому номер бывает не только с +7.
// Номер с плюсом и другим кодом страны сохраняется целиком; для Беларуси и Кыргызстана - с проверкой длины.
const PHONE_GROUPS = { "375": [2, 3, 2, 2], "996": [3, 3, 3] };
const phoneCode = digits => Object.keys(PHONE_GROUPS).find(code => digits.startsWith(code));

export function normalizePhone(value) {
  const raw = String(value ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+") && digits && !/^[78]/.test(digits)) {
    const code = phoneCode(digits);
    if (code) return digits.length === code.length + PHONE_GROUPS[code].reduce((a, b) => a + b, 0) ? digits : "";
    return digits.length >= 10 && digits.length <= 15 ? digits : "";
  }
  if (digits.length === 10) digits = "7" + digits;
  if (digits.length === 11 && digits[0] === "8") digits = "7" + digits.slice(1);
  return digits.length === 11 && digits[0] === "7" ? digits : "";
}

export function formatPhone(digits) {
  if (digits.length === 11 && digits[0] === "7") return `+7 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
  const code = phoneCode(digits);
  if (!code) return `+${digits}`;
  let rest = digits.slice(code.length);
  const parts = PHONE_GROUPS[code].map(len => { const part = rest.slice(0, len); rest = rest.slice(len); return part; });
  return `+${code} (${parts[0]}) ${parts[1]}-${parts.slice(2).join("-")}`;
}

// Условия с ценой запоминаем в заявке: если цену потом поменяют, в карточке останется та, которую видел клиент.
const planSnapshot = lead => {
  const { planName } = describeLead(lead);
  return JSON.stringify(lead.plan && planName !== lead.plan ? { planName } : {});
};
for (const lead of db.prepare("SELECT * FROM leads WHERE plan != '' AND extra = '{}'").all()) {
  db.prepare("UPDATE leads SET extra = ? WHERE id = ?").run(planSnapshot(lead), lead.id);
}

// Прием заявки из публичной формы. Проверяем только то, без чего с заявкой нельзя работать: телефон. Имя необязательное.
export function acceptLead(input, { ip, userAgent }) {
  const digits = normalizePhone(input.phone);
  if (!digits) throw new HttpError(400, "Введите номер телефона полностью", { field: "phone" });
  const name = str(input.name, 100);
  const utm = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "yclid", "gclid"]) {
    if (input.utm?.[key]) utm[key] = str(input.utm[key], 200);
  }
  let page = str(input.page, 300);
  if (!page.startsWith("/")) page = "";
  // Скрытое поле-ловушка: человек его не видит и не заполняет.
  const spam = Boolean(str(input.website, 200));
  const lead = {
    status: spam ? "spam" : "new", name, phone: formatPhone(digits), phone_digits: digits,
    form: str(input.form, 120), page, page_title: str(input.title, 200),
    car: str(input.car, 60), format: ["rent", "buyout"].includes(input.format) ? input.format : "",
    tariff: str(input.tariff, 40), plan: str(input.plan, 60), schedule: str(input.schedule, 100), message: str(input.message, 2000),
    utm: JSON.stringify(utm), referrer: str(input.referrer, 500), ip: str(ip, 64), user_agent: str(userAgent, 300),
    consent: input.consent === true ? 1 : 0
  };
  lead.extra = planSnapshot(lead);
  const columns = Object.keys(lead);
  const result = db.prepare(`INSERT INTO leads (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...Object.values(lead));
  const id = Number(result.lastInsertRowid);
  db.prepare("INSERT INTO lead_events (lead_id, type, text) VALUES (?, 'create', ?)").run(id, lead.form ? `Заявка из формы «${lead.form}»` : "Заявка с сайта");
  const saved = db.prepare("SELECT * FROM leads WHERE id = ?").get(id);
  if (!spam) dispatchLead(saved).catch(() => {});
  return { id, spam };
}

function shape(row, withCounts = true) {
  const info = describeLead(row);
  const repeat = withCounts && row.phone_digits
    ? db.prepare("SELECT COUNT(*) AS n FROM leads WHERE phone_digits = ? AND id < ? AND status != 'spam'").get(row.phone_digits, row.id).n
    : 0;
  return {
    id: row.id, created_at: row.created_at, updated_at: row.updated_at, status: row.status, name: row.name, phone: row.phone,
    form: row.form, page: row.page, page_title: row.page_title, car: row.car, car_name: info.carName, format: row.format,
    format_name: info.formatName, tariff: row.tariff, tariff_name: info.tariffName, plan: row.plan, plan_name: info.planName,
    schedule: row.schedule, message: row.message, utm: json(row.utm), referrer: row.referrer, consent: Boolean(row.consent),
    repeat
  };
}

function filters(query) {
  const where = [], args = [];
  if (query.status && statusIds.has(query.status)) { where.push("status = ?"); args.push(query.status); }
  else if (query.status !== "all") { where.push("status != 'spam'"); }
  if (query.q) {
    const q = String(query.q).trim().slice(0, 100);
    const digits = q.replace(/\D/g, "");
    where.push(`(name LIKE ? OR form LIKE ? OR car LIKE ? OR page LIKE ?${digits.length >= 3 ? " OR phone_digits LIKE ?" : ""})`);
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    if (digits.length >= 3) args.push(`%${digits}%`);
  }
  if (query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from)) { where.push("created_at >= ?"); args.push(query.from); }
  if (query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to)) { where.push("created_at < date(?, '+1 day')"); args.push(query.to); }
  if (query.format && ["rent", "buyout"].includes(query.format)) { where.push("format = ?"); args.push(query.format); }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", args };
}

export function listLeads(query) {
  const { sql, args } = filters(query);
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 500);
  const offset = Math.max(Number(query.offset) || 0, 0);
  const rows = db.prepare(`SELECT * FROM leads ${sql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM leads ${sql}`).get(...args).n;
  const counts = Object.fromEntries(db.prepare("SELECT status, COUNT(*) AS n FROM leads GROUP BY status").all().map(r => [r.status, r.n]));
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const stats = {
    today: db.prepare("SELECT COUNT(*) AS n FROM leads WHERE created_at >= ? AND status != 'spam'").get(day.toISOString()).n,
    week: db.prepare("SELECT COUNT(*) AS n FROM leads WHERE created_at >= ? AND status != 'spam'").get(new Date(Date.now() - 7 * 864e5).toISOString()).n,
    total: db.prepare("SELECT COUNT(*) AS n FROM leads WHERE status != 'spam'").get().n,
    failed: db.prepare("SELECT COUNT(DISTINCT lead_id) AS n FROM deliveries WHERE status = 'error'").get().n
  };
  return { items: rows.map(row => shape(row)), total, counts, stats, statuses: STATUSES };
}

export function getLead(id) {
  const row = db.prepare("SELECT * FROM leads WHERE id = ?").get(Number(id));
  if (!row) throw new HttpError(404, "Заявка не найдена");
  const history = db.prepare("SELECT id, phone_digits, created_at, status, form FROM leads WHERE phone_digits = ? AND id != ? ORDER BY created_at DESC LIMIT 20").all(row.phone_digits, row.id);
  return {
    ...shape(row), ip: row.ip, user_agent: row.user_agent,
    events: db.prepare("SELECT id, at, login, type, text FROM lead_events WHERE lead_id = ? ORDER BY at, id").all(row.id),
    deliveries: db.prepare("SELECT integration, status, response, attempts, at FROM deliveries WHERE lead_id = ?").all(row.id)
      .map(d => ({ ...d, title: INTEGRATIONS[d.integration]?.title || d.integration })),
    others: history
  };
}

export function updateLead(id, user, { status, note }) {
  const row = db.prepare("SELECT * FROM leads WHERE id = ?").get(Number(id));
  if (!row) throw new HttpError(404, "Заявка не найдена");
  if (status !== undefined && status !== row.status) {
    if (!statusIds.has(status)) throw new HttpError(400, "Неизвестный статус");
    db.prepare("UPDATE leads SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), row.id);
    const from = STATUSES.find(s => s.id === row.status)?.name, to = STATUSES.find(s => s.id === status).name;
    db.prepare("INSERT INTO lead_events (lead_id, login, type, text) VALUES (?, ?, 'status', ?)").run(row.id, user.login, `${from} → ${to}`);
  }
  const text = str(note, 3000);
  if (text) {
    db.prepare("INSERT INTO lead_events (lead_id, login, type, text) VALUES (?, ?, 'note', ?)").run(row.id, user.login, text);
    db.prepare("UPDATE leads SET updated_at = ? WHERE id = ?").run(now(), row.id);
  }
  return getLead(row.id);
}

export function deleteLead(id) {
  db.prepare("DELETE FROM leads WHERE id = ?").run(Number(id));
}

export async function retryDelivery(id, integration) {
  const row = db.prepare("SELECT * FROM leads WHERE id = ?").get(Number(id));
  if (!row) throw new HttpError(404, "Заявка не найдена");
  if (!INTEGRATIONS[integration]) throw new HttpError(404, "Нет такой интеграции");
  db.prepare("UPDATE deliveries SET attempts = 1 WHERE lead_id = ? AND integration = ?").run(row.id, integration);
  await dispatchLead(row, integration);
  return getLead(row.id);
}

const csvCell = value => {
  const text = String(value ?? "");
  // Формулы в начале ячейки Excel выполнит, поэтому экранируем их апострофом.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\n,]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function exportCsv(query) {
  const { sql, args } = filters(query);
  const rows = db.prepare(`SELECT * FROM leads ${sql} ORDER BY created_at DESC`).all(...args).map(row => shape(row, false));
  const header = ["№", "Дата", "Статус", "Имя", "Телефон", "Форма", "Страница", "Автомобиль", "Формат", "Тариф", "Условия", "График", "Сообщение", "utm_source", "utm_medium", "utm_campaign", "Откуда пришел"];
  const lines = rows.map(r => [r.id, r.created_at, STATUSES.find(s => s.id === r.status)?.name, r.name, r.phone, r.form, r.page, r.car_name, r.format_name, r.tariff_name, r.plan_name, r.schedule, r.message, r.utm.utm_source, r.utm.utm_medium, r.utm.utm_campaign, r.referrer].map(csvCell).join(";"));
  return "﻿" + [header.join(";"), ...lines].join("\r\n");
}
