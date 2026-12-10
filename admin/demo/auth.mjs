// Вход в демо не нужен: все запросы идут от демо-администратора. Пароли и коды не хранятся.
import { db } from "../lib/db.mjs";
import { HttpError } from "../lib/http.mjs";

export const ROLES = { admin: "Администратор", editor: "Редактор сайта", manager: "Менеджер заявок" };

export function ensureDemoUser() {
  if (db.prepare("SELECT 1 FROM users WHERE login = 'demo'").get()) return;
  db.prepare("INSERT INTO users (login, name, role, pass_hash, totp_enabled, last_login) VALUES ('demo', 'Демо-администратор', 'admin', 'demo', 1, ?)")
    .run(new Date().toISOString());
}

export function currentUser() {
  const user = db.prepare("SELECT * FROM users WHERE login = 'demo'").get();
  return { id: user.id, login: user.login, name: user.name, role: user.role, sessionId: null, demo: true };
}

export function requireUser(req, roles) {
  const user = currentUser();
  if (roles && !roles.includes(user.role)) throw new HttpError(403, "Недостаточно прав");
  return user;
}

export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < 10) return "Пароль - не короче 10 символов";
  if (password.length > 200) return "Пароль слишком длинный";
  if (!/\d/.test(password) || !/\p{L}/u.test(password)) return "В пароле нужны буквы и цифры";
  return "";
}

export function createUser({ login: name, password, role = "admin", displayName = "" }) {
  name = String(name || "").trim();
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(name)) throw new HttpError(400, "Логин: 3-32 латинских буквы, цифры, точка, дефис");
  if (!ROLES[role]) throw new HttpError(400, "Неизвестная роль");
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem);
  if (db.prepare("SELECT 1 FROM users WHERE login = ?").get(name)) throw new HttpError(409, "Такой логин уже есть");
  const result = db.prepare("INSERT INTO users (login, name, role, pass_hash) VALUES (?, ?, ?, 'demo')")
    .run(name, String(displayName || name).slice(0, 80), role);
  return Number(result.lastInsertRowid);
}

export function setPassword(userId, password) {
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem);
}

export function resetTotp(userId) {
  db.prepare("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0 WHERE id = ?").run(userId);
}
