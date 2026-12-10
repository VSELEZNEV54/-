// node:fs для браузера: файлы демо живут в памяти. Сайт приходит из data.json, загруженные фото - из IndexedDB.
import path from "./path.mjs";
import { Buffer } from "./buffer.mjs";

const files = new Map();
const dirs = new Set(["/"]);

function addParents(file) {
  let dir = path.dirname(file);
  while (!dirs.has(dir)) { dirs.add(dir); dir = path.dirname(dir); }
}

function missing(file) {
  const error = new Error(`ENOENT: нет файла ${file}`);
  error.code = "ENOENT";
  return error;
}

export function putFile(file, data) {
  file = path.resolve(file);
  files.set(file, data);
  addParents(file);
}

export function filesUnder(dir) {
  dir = path.resolve(dir) + "/";
  return Array.from(files).filter(([file]) => file.startsWith(dir)).map(([file, data]) => [file.slice(dir.length), data]);
}

export function existsSync(file) {
  file = path.resolve(file);
  return files.has(file) || dirs.has(file);
}

export function readFileSync(file, encoding) {
  file = path.resolve(file);
  if (!files.has(file)) throw missing(file);
  const data = files.get(file);
  const enc = typeof encoding === "string" ? encoding : encoding?.encoding;
  if (enc) return typeof data === "string" ? data : new TextDecoder().decode(data);
  return typeof data === "string" ? Buffer.from(data) : Buffer.fromBytes(data);
}

export function writeFileSync(file, data) {
  putFile(file, typeof data === "string" ? data : new Uint8Array(data));
}

export function mkdirSync(dir) {
  dir = path.resolve(dir);
  dirs.add(dir);
  addParents(dir);
}

export function statSync(file, options = {}) {
  file = path.resolve(file);
  if (files.has(file)) {
    const data = files.get(file);
    return { isFile: () => true, isDirectory: () => false, mtimeMs: 1, size: typeof data === "string" ? data.length : data.length };
  }
  if (dirs.has(file)) return { isFile: () => false, isDirectory: () => true, mtimeMs: 1, size: 0 };
  if (options.throwIfNoEntry === false) return undefined;
  throw missing(file);
}

export function readdirSync(dir, options = {}) {
  dir = path.resolve(dir);
  const entries = new Map();
  for (const file of files.keys()) if (path.dirname(file) === dir) entries.set(path.basename(file), false);
  for (const sub of dirs) if (sub !== dir && path.dirname(sub) === dir) entries.set(path.basename(sub), true);
  const list = Array.from(entries).sort(([a], [b]) => a.localeCompare(b));
  if (!options.withFileTypes) return list.map(([name]) => name);
  return list.map(([name, isDir]) => ({ name, isDirectory: () => isDir, isFile: () => !isDir }));
}

export function rmSync(target) {
  target = path.resolve(target);
  files.delete(target);
  dirs.delete(target);
  for (const file of Array.from(files.keys())) if (file.startsWith(target + "/")) files.delete(file);
  for (const dir of Array.from(dirs)) if (dir.startsWith(target + "/")) dirs.delete(dir);
}

export default { existsSync, readFileSync, writeFileSync, mkdirSync, statSync, readdirSync, rmSync };
