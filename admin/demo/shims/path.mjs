// node:path для браузера: только POSIX-пути виртуальной файловой системы демо.
export const sep = "/";

export function normalize(value) {
  const absolute = value.startsWith("/");
  const parts = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const joined = parts.join("/");
  return absolute ? "/" + joined : joined || ".";
}

export const join = (...parts) => normalize(parts.filter(Boolean).join("/"));

export function resolve(...parts) {
  let out = "";
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!parts[i]) continue;
    out = out ? `${parts[i]}/${out}` : parts[i];
    if (parts[i].startsWith("/")) break;
  }
  return normalize(out.startsWith("/") ? out : "/" + out);
}

export function dirname(value) {
  const full = normalize(value);
  const at = full.lastIndexOf("/");
  return at <= 0 ? (full.startsWith("/") ? "/" : ".") : full.slice(0, at);
}

export function basename(value, ext) {
  let name = normalize(value).split("/").pop();
  if (ext && name.endsWith(ext)) name = name.slice(0, -ext.length);
  return name;
}

export function extname(value) {
  const name = basename(value);
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at) : "";
}

export function relative(from, to) {
  const a = resolve(from).split("/").filter(Boolean);
  const b = resolve(to).split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
}

export default { sep, normalize, join, resolve, dirname, basename, extname, relative };
