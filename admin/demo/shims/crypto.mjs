// node:crypto для браузера. Хеш нужен демо только для имени загруженного файла, поэтому без криптостойкости.
import { Buffer } from "./buffer.mjs";

function fnv(bytes, seed) {
  let hash = 0x811c9dc5 ^ seed;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash;
}

export function createHash() {
  const parts = [];
  return {
    update(value) { parts.push(typeof value === "string" ? new TextEncoder().encode(value) : value); return this; },
    digest(encoding = "hex") {
      const bytes = Buffer.concat(parts);
      const hex = Array.from({ length: 8 }, (_, i) => fnv(bytes, i * 0x9e3779b1).toString(16).padStart(8, "0")).join("");
      return encoding === "hex" ? hex : Buffer.from(hex);
    }
  };
}

// Подпись вебхука: в демо отправка во внешние сервисы выключена, подпись не уходит никуда.
export const createHmac = () => createHash();

export function randomBytes(size) {
  const buf = Buffer.alloc(size);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export default { createHash, createHmac, randomBytes };
