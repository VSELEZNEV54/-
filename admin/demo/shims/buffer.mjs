// Минимальный Buffer для кода панели в браузере: только то, чем пользуются uploads.mjs и чтение запросов.
export class Buffer extends Uint8Array {
  static from(value) {
    if (typeof value === "string") return Buffer.fromBytes(new TextEncoder().encode(value));
    return Buffer.fromBytes(value);
  }
  static fromBytes(bytes) {
    const buf = new Buffer(bytes.length);
    buf.set(bytes);
    return buf;
  }
  static alloc(size) { return new Buffer(size); }
  static byteLength(text) { return new TextEncoder().encode(String(text)).length; }
  static concat(list) {
    const out = new Buffer(list.reduce((sum, item) => sum + item.length, 0));
    let at = 0;
    for (const item of list) { out.set(item, at); at += item.length; }
    return out;
  }
  view() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
  readUInt32BE(at) { return this.view().getUint32(at); }
  readUInt32LE(at) { return this.view().getUint32(at, true); }
  readUInt16BE(at) { return this.view().getUint16(at); }
  readUInt16LE(at) { return this.view().getUint16(at, true); }
  readUIntLE(at, length) {
    let value = 0;
    for (let i = length - 1; i >= 0; i--) value = value * 256 + this[at + i];
    return value;
  }
  equals(other) {
    if (!other || other.length !== this.length) return false;
    for (let i = 0; i < this.length; i++) if (this[i] !== other[i]) return false;
    return true;
  }
  toString(encoding = "utf8", start = 0, end = this.length) {
    const part = this.subarray(start, end);
    if (encoding === "ascii" || encoding === "latin1" || encoding === "binary") return Array.from(part, byte => String.fromCharCode(byte)).join("");
    if (encoding === "hex") return Array.from(part, byte => byte.toString(16).padStart(2, "0")).join("");
    return new TextDecoder().decode(part);
  }
}
