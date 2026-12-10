// Сжатие роликов сайта перед публикацией.
// Каждый assets/video/**/*.mp4 получает два файла:
//   .webm — AV1, основной формат (Chrome, Edge, Firefox, Android, новые Safari): в 8–12 раз меньше исходника;
//   .mp4  — H.264, запасной для браузеров без AV1 (старые iPhone и Mac).
// Исходник сохраняется в Медиа/Видео-мастера/ (папка не в git), повторное сжатие всегда идёт из него.
// Новый ролик достаточно положить в assets/video/ как обычно и запустить `npm run video`:
// скрипт заметит, что файл изменился, сохранит его как мастер и пережмёт.
// FFmpeg: TAXIMANIA_FFMPEG, иначе ffmpeg из PATH, иначе Docker-образ linuxserver/ffmpeg.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const project = path.resolve(import.meta.dirname, "..");
const videoDir = path.join(project, "taksimaniya-demo/assets/video");
const mastersDir = path.join(project, "Медиа/Видео-мастера");
const stateFile = path.join(import.meta.dirname, "video-encoded.json");
const force = process.argv.includes("--force");
const DOCKER_IMAGE = "linuxserver/ffmpeg:latest";

const SETTINGS = {
  // CRF 34 на пробном ролике: 543 КБ вместо 6,2 МБ, VMAF 94 — разница с исходником на глаз не видна.
  webm: ["-c:v", "libsvtav1", "-preset", "4", "-crf", "34", "-g", "48", "-pix_fmt", "yuv420p", "-f", "webm"],
  mp4: ["-c:v", "libx264", "-preset", "veryslow", "-crf", "24", "-profile:v", "high", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", "-f", "mp4"]
};
const settingsHash = createHash("sha256").update(JSON.stringify(SETTINGS)).digest("hex").slice(0, 12);

const sha = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
const rel = file => path.relative(videoDir, file).split(path.sep).join("/");

function runner() {
  const local = bin => ({ map: file => file, run: args => execFileSync(bin, args, { stdio: ["ignore", "ignore", "inherit"] }) });
  if (process.env.TAXIMANIA_FFMPEG) return local(process.env.TAXIMANIA_FFMPEG);
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return local("ffmpeg");
  } catch { /* нет в PATH — пробуем Docker */ }
  execFileSync("docker", ["image", "inspect", DOCKER_IMAGE], { stdio: "ignore" });
  return {
    map: file => "/p/" + path.relative(project, file).split(path.sep).join("/"),
    run: args => execFileSync("docker", ["run", "--rm", "-v", `${project}:/p`, "--entrypoint", "ffmpeg", DOCKER_IMAGE, ...args],
      { stdio: ["ignore", "ignore", "inherit"] })
  };
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(file);
    return entry.name.endsWith(".mp4") && !entry.name.includes(".tmp") ? [file] : [];
  });
}

const ff = runner();
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : { files: {} };
const files = walk(videoDir).sort();
let encoded = 0;
let before = 0;
let after = 0;

for (const file of files) {
  const key = rel(file);
  const webm = file.replace(/\.mp4$/, ".webm");
  const master = path.join(mastersDir, key);
  let entry = state.files[key];
  const current = sha(file);
  const upToDate = entry && entry.mp4 === current && fs.existsSync(webm) && sha(webm) === entry.webm;

  if (upToDate && !(force || entry.settings !== settingsHash)) continue;
  if (!entry || entry.mp4 !== current) {
    // Файл в assets/video новый или заменён — это и есть исходник.
    fs.mkdirSync(path.dirname(master), { recursive: true });
    fs.copyFileSync(file, master);
    entry = { master: current };
  }
  if (!fs.existsSync(master)) {
    console.warn(`Пропуск ${key}: нет исходника в ${path.relative(project, master)}`);
    continue;
  }

  const started = Date.now();
  for (const [kind, out] of [["webm", webm], ["mp4", file]]) {
    const tmp = out.replace(/\.(mp4|webm)$/, `.tmp.$1`);
    ff.run(["-v", "error", "-y", "-i", ff.map(master), "-an", "-map_metadata", "-1", ...SETTINGS[kind], ff.map(tmp)]);
    // H.264 бывает больше исходника, если тот уже был лёгким, — тогда оставляем исходник.
    if (kind === "mp4" && fs.statSync(tmp).size >= fs.statSync(master).size) {
      fs.rmSync(tmp);
      fs.copyFileSync(master, out);
    } else {
      fs.renameSync(tmp, out);
    }
  }
  Object.assign(entry, { mp4: sha(file), webm: sha(webm), settings: settingsHash });
  state.files[key] = entry;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");
  encoded++;
  const kb = f => Math.round(fs.statSync(f).size / 1024);
  before += fs.statSync(master).size;
  after += fs.statSync(webm).size;
  console.log(`${key}: исходник ${kb(master)} КБ → webm ${kb(webm)} КБ, mp4 ${kb(file)} КБ (${((Date.now() - started) / 1000).toFixed(0)} с)`);
}

// Ролики, которых больше нет: убираем запись и осиротевший .webm.
const known = new Set(files.map(rel));
for (const key of Object.keys(state.files)) {
  if (known.has(key)) continue;
  delete state.files[key];
  fs.rmSync(path.join(videoDir, key.replace(/\.mp4$/, ".webm")), { force: true });
}
fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");

if (encoded) console.log(`Сжато роликов: ${encoded}. Исходники ${(before / 2 ** 20).toFixed(1)} МБ → WebM ${(after / 2 ** 20).toFixed(1)} МБ.`);
else console.log("Все ролики уже сжаты.");
