// HTTP-помощники панели в демо: запрос приходит в Service Worker как Request, а не как поток Node.
import { Buffer } from "./buffer.mjs";

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif"
};

export const clientIp = () => "этот браузер";

export async function readBody(req, limit = 64 * 1024) {
  const bytes = new Uint8Array(await req.request.arrayBuffer());
  if (bytes.length > limit) throw new HttpError(413, "Слишком большой запрос");
  return Buffer.fromBytes(bytes);
}

export async function readJson(req, limit) {
  const type = String(req.headers["content-type"] || "");
  if (!type.includes("application/json") && !type.includes("text/plain")) throw new HttpError(415, "Ожидается JSON");
  const raw = (await readBody(req, limit)).toString("utf8");
  try {
    const value = JSON.parse(raw || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error();
    return value;
  } catch {
    throw new HttpError(400, "Некорректный JSON");
  }
}

export const parseCookies = () => ({});
export function setCookie() {}
export function privateHeaders() {}
export const rateLimit = () => true;
