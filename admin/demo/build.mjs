// Сборка демо-версии панели для GitHub Pages: панель работает в браузере, без сервера.
//   node admin/demo/build.mjs <папка-результата> [папка-сайта]
// Результат кладется рядом со стендом, например _pages/panel-demo/, и открывается по адресу стенда + panel-demo/.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, "../..");
const LIB = path.join(ROOT, "admin/lib");
const out = path.resolve(process.argv[2] || path.join(ROOT, "admin/data/panel-demo"));
const siteDir = path.resolve(process.argv[3] || path.join(ROOT, "taksimaniya-demo"));
const started = Date.now();

// Модули Node заменяются браузерными: файлы в памяти, SQLite в WebAssembly.
const NODE_SHIMS = { "node:fs": "fs.mjs", "node:path": "path.mjs", "node:crypto": "crypto.mjs", "node:vm": "vm.mjs", "node:sqlite": "sqlite.mjs" };
const SWAP = {
  [path.join(LIB, "config.mjs")]: path.join(HERE, "shims/config.mjs"),
  [path.join(LIB, "http.mjs")]: path.join(HERE, "shims/http.mjs"),
  [path.join(LIB, "mail.mjs")]: path.join(HERE, "shims/mail.mjs")
};
const shims = {
  name: "panel-demo-shims",
  setup(b) {
    b.onResolve({ filter: /^node:/ }, args => NODE_SHIMS[args.path]
      ? { path: path.join(HERE, "shims", NODE_SHIMS[args.path]) }
      : { errors: [{ text: `${args.path} недоступен в демо-версии (импорт из ${path.relative(ROOT, args.importer)})` }] });
    b.onResolve({ filter: /^\.\.?\// }, args => {
      const full = path.resolve(args.resolveDir, args.path);
      return SWAP[full] ? { path: SWAP[full] } : undefined;
    });
  }
};

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(HERE, "sw.mjs")],
  outfile: path.join(out, "sw.js"),
  bundle: true, format: "iife", platform: "browser", target: "es2022",
  plugins: [shims], inject: [path.join(HERE, "shims/buffer.mjs")],
  define: { "process.env.TM_BLOG_SOURCE": "undefined" },
  minify: true, legalComments: "none", logLevel: "warning",
  banner: { js: "/* Таксимания: демо-версия панели управления. Исходники - admin/demo и admin/lib. */" }
});

// Интерфейс панели - те же файлы, что на сервере. Шрифты в CSS указаны от корня домена, а стенд лежит в подпапке.
fs.cpSync(path.join(ROOT, "admin/public"), path.join(out, "static"), { recursive: true });
const css = path.join(out, "static/admin.css");
fs.writeFileSync(css, fs.readFileSync(css, "utf8").replaceAll('url("/assets/', 'url("../../assets/'));
fs.copyFileSync(path.join(HERE, "index.html"), path.join(out, "index.html"));
fs.copyFileSync(path.join(ROOT, "node_modules/sql.js/dist/sql-wasm-browser.js"), path.join(out, "sql-wasm.js"));
fs.copyFileSync(path.join(ROOT, "node_modules/sql.js/dist/sql-wasm-browser.wasm"), path.join(out, "sql-wasm.wasm"));

// Страницы стенда - основа для редактора, как admin/data/base на сервере. Технические переадресации не нужны.
const pages = {};
const walk = dir => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!["assets", "panel-demo"].includes(entry.name) && full !== out) walk(full);
      continue;
    }
    if (entry.name !== "index.html") continue;
    const html = fs.readFileSync(full, "utf8");
    if (html.includes("новый адрес страницы")) continue;
    const rel = path.relative(siteDir, dir).split(path.sep).join("/");
    pages[rel ? `/${rel}/` : "/"] = html;
  }
};
walk(siteDir);
fs.writeFileSync(path.join(out, "data.json"), JSON.stringify({
  stamp: new Date().toISOString(),
  pages,
  blog: fs.readFileSync(path.join(ROOT, "_taksimaniya-build/blog.json"), "utf8"),
  cars: fs.readFileSync(path.join(siteDir, "assets/js/cars.js"), "utf8")
}));

// Прямая ссылка на раздел (panel-demo/leads) без Service Worker попадает на 404 стенда: оттуда - в панель.
const notFound = path.join(path.dirname(out), "404.html");
const folder = path.basename(out);
if (fs.existsSync(notFound)) {
  const redirect = `<script>(function(){var m=location.pathname.match(/^(.*\\/${folder}\\/)(.+)$/);if(m)location.replace(m[1]+"?to="+encodeURIComponent(m[2]+location.search));})();</script>`;
  const html = fs.readFileSync(notFound, "utf8");
  if (!html.includes(`/${folder}\\/`)) fs.writeFileSync(notFound, html.replace("<head>", `<head>\n${redirect}`));
}

const size = file => `${(fs.statSync(path.join(out, file)).size / 1024).toFixed(0)} КБ`;
console.log(`Демо-версия панели: ${path.relative(ROOT, out) || out} · страниц ${Object.keys(pages).length} · sw.js ${size("sw.js")} · data.json ${size("data.json")} · ${((Date.now() - started) / 1000).toFixed(1)} с`);
