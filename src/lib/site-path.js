export function sitePath(path) {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  return base + path.replace(/^\//, "");
}

export function localizeLinks(html) {
  return html.replace(/(\s(?:href|src|srcset|poster)=")(\/(?!\/)[^"]*|assets\/[^"\s]*)/g,
    (_, attr, path) => attr + sitePath(path));
}
