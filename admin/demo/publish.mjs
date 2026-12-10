// Публикация в демо: правки становятся опубликованными и видны по ссылке «Открыть сайт» внутри демо.
// Настоящий сайт не пересобирается: на сервере здесь работает admin/lib/publish.mjs.
import { pendingChanges, promoteDrafts } from "../lib/content.mjs";
import { db, now } from "../lib/db.mjs";

export const publishState = () => ({ running: false });

export async function publish(user) {
  const count = pendingChanges().length;
  const id = Number(db.prepare("INSERT INTO publishes (login) VALUES (?)").run(user?.login || "demo").lastInsertRowid);
  promoteDrafts();
  const log = [
    `Демо-версия: опубликовано правок - ${count}.`,
    "Посмотреть результат: меню профиля → «Открыть сайт».",
    "Настоящий сайт не меняется. На сервере панель здесь собирает сайт и заменяет папку, которую раздает nginx."
  ].join("\n");
  db.prepare("UPDATE publishes SET status = 'ok', finished_at = ?, log = ? WHERE id = ?").run(now(), log, id);
  return { ok: true, id, seconds: 0.1 };
}

export async function previewBuild() {
  return { ok: true };
}

export const previewRoot = () => "/data/build/preview";

export function publishHistory() {
  return db.prepare("SELECT id, started_at, finished_at, status, login, substr(log, -1500) AS log FROM publishes ORDER BY id DESC LIMIT 20").all();
}
