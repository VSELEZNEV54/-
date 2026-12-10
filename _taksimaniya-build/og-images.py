#!/usr/bin/env python3
"""Обложки для соцсетей и мессенджеров и фавиконы.

Обложки: фирменный JPEG 1200 × 630 для каждой страницы: оранжевый фон, знак «Такси Мания», раздел,
заголовок страницы, плашка с ценой и фото справа. Список с текстами пишет build.js в og-sources.json.
Обложка пересобирается, только если изменились текст, фото или шаблон (метки в og-state.json).
Фавиконы: favicon.ico в корне, PNG 96 × 96 и apple-touch-icon 180 × 180 из assets/img/favicon.png.
Запуск: npm run og (python3 _taksimaniya-build/og-images.py), затем npm run build. Нужны Pillow и fontTools с brotli.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SITE = ROOT.parent / "taksimaniya-demo"
OG = SITE / "assets" / "img" / "og"
STATE = ROOT / "og-state.json"
TEMPLATE = "brand-4"  # меняйте при правке шаблона, чтобы пересобрать все обложки

W, H = 1200, 630
S = 2  # рисуем в 2× и уменьшаем, чтобы края и текст были гладкими
ORANGE = (255, 67, 0)
WHITE = (255, 255, 255)
SOFT = (255, 222, 206)
NBSP = "\u00a0"


# ---------- Шрифт сайта: Inter Tight (переменный, кириллица и латиница в разных файлах) ----------
def load_fonts():
    faces = []
    for name in ("inter-tight-cyrillic.woff2", "inter-tight-latin.woff2"):
        font = TTFont(SITE / "assets" / "fonts" / name)
        cmap = set(font.getBestCmap())
        font.flavor = None
        data = io.BytesIO()
        font.save(data)
        faces.append((data.getvalue(), cmap))
    return faces


FACES = load_fonts()
_cache = {}


def font_for(char, size, weight):
    code = ord(char)
    index = next((i for i, (_, cmap) in enumerate(FACES) if code in cmap), 1)
    key = (index, size, weight)
    if key not in _cache:
        face = ImageFont.truetype(io.BytesIO(FACES[index][0]), size * S)
        face.set_variation_by_axes([weight])
        _cache[key] = face
    return _cache[key]


def runs(text, size, weight):
    """Разбивает строку на куски с одним файлом шрифта. Неразрывный пробел рисуем обычным."""
    out = []
    for char in text.replace(NBSP, " "):
        face = font_for(char, size, weight)
        if out and out[-1][1] is face:
            out[-1][0] += char
        else:
            out.append([char, face])
    return out


def width(text, size, weight, tracking=0):
    text = text.replace("₽", "Р")
    return sum(face.getlength(part) for part, face in runs(text, size, weight)) + tracking * S * max(len(text) - 1, 0)


def ruble(draw, x, y, face, fill):
    """Знака ₽ нет в подмножестве шрифта: рисуем «Р» той же гарнитуры и добавляем перекладину."""
    draw.text((x, y), "Р", font=face, fill=fill)
    left, top, right, bottom = draw.textbbox((x, y), "Р", font=face)
    stem = (right - left) * 0.2
    bar = (bottom - top) * 0.11
    level = top + (bottom - top) * 0.74
    draw.rectangle((left - stem * 0.55, level - bar / 2, left + (right - left) * 0.62, level + bar / 2), fill=fill)
    return face.getlength("Р")


def draw_text(draw, xy, text, size, weight, fill, tracking=0):
    x, y = xy[0] * S, xy[1] * S
    for part, face in runs(text, size, weight):
        if "₽" in part:
            for piece in part.split("₽")[:-1]:
                draw.text((x, y), piece, font=face, fill=fill)
                x += face.getlength(piece)
                x += ruble(draw, x, y, font_for("Р", size, weight), fill)
            tail = part.split("₽")[-1]
            draw.text((x, y), tail, font=face, fill=fill)
            x += face.getlength(tail)
        elif tracking:
            for char in part:
                draw.text((x, y), char, font=face, fill=fill)
                x += face.getlength(char) + tracking * S
        else:
            draw.text((x, y), part, font=face, fill=fill)
            x += face.getlength(part)


def wrap(text, size, weight, limit):
    """Перенос по словам. Короткие слова (в, на, для, под…) не оставляем в конце строки,
    неразрывные пробелы из build.js (названия моделей) не рвём."""
    words = []
    for word in text.split(" "):
        if words and len(words[-1]) <= 3 and words[-1].isalpha():
            words[-1] += NBSP + word
        else:
            words.append(word)
    # Связка шире строки (длинное название модели) — разрешаем перенос внутри неё.
    words = [part for word in words for part in (word.split(NBSP) if width(word, size, weight) > limit * S else [word])]
    lines, line = [], ""
    for word in words:
        trial = f"{line} {word}".strip()
        if line and width(trial, size, weight) > limit * S:
            lines.append(line)
            line = word
        else:
            line = trial
    return lines + [line] if line else lines


# ---------- Знак «Такси Мания» в векторе (геометрия как в partials/preloader.html, viewBox 270 × 424) ----------
def bezier(p0, p1, p2, p3, steps=40):
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d
                  for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i / steps for i in range(steps + 1))]


def stroke(draw, points, w, fill):
    r = w / 2
    draw.line(points, fill=fill, width=round(w), joint="curve")
    for x, y in (points[0], points[-1]):
        draw.ellipse((x - r, y - r, x + r, y + r), fill=fill)


def sign(draw, x0, y0, height):
    k = height * S / 424
    p = lambda x, y: (x0 * S + x * k, y0 * S + y * k)
    for top in (18, 342):
        draw.rounded_rectangle((*p(18, top), *p(252, top + 64)), radius=4 * k, fill=WHITE)
    for word, base in (("ТАКСИ", 18), ("МАНИЯ", 342)):
        size = round(50 * k / S)
        target = 204 * k
        natural = width(word, size, 700)
        gap = (target - natural) / max(len(word) - 1, 1)
        x = p(33, 0)[0]
        face_y = p(0, base + 7)[1]
        for char in word:
            face = font_for(char, size, 700)
            draw.text((x, face_y), char, font=face, fill=ORANGE)
            x += face.getlength(char) + gap
    left = bezier(p(37, 172), p(45, 222), p(71, 253), p(111, 253)) + [p(192, 253)]
    right = [p(76, 172), p(150, 172)] + bezier(p(150, 172), p(196, 172), p(229, 206), p(231, 253))
    stroke(draw, left, 23 * k, WHITE)
    stroke(draw, right, 23 * k, WHITE)


# ---------- Обложка ----------
def photo_panel(source, box_w, box_h):
    image = Image.open(source).convert("RGB")
    ratio = box_w / box_h
    iw, ih = image.size
    if iw / ih > ratio:
        crop = round(ih * ratio)
        left = (iw - crop) // 2
        image = image.crop((left, 0, left + crop, ih))
    else:
        crop = round(iw / ratio)
        top = (ih - crop) // 2
        image = image.crop((0, top, iw, top + crop))
    return image.resize((box_w, box_h), Image.LANCZOS)


def render(spec, target):
    canvas = Image.new("RGB", (W * S, H * S), ORANGE)
    draw = ImageDraw.Draw(canvas)

    # Фото справа во всю высоту, со скруглением слева.
    px = 640
    panel = photo_panel(SITE / spec["image"], (W - px) * S, H * S)
    mask = Image.new("L", panel.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, panel.size[0] + 80 * S, panel.size[1]), radius=44 * S, fill=255)
    canvas.paste(panel, (px * S, 0), mask)

    # Шапка: знак и название.
    left, column = 64, px - 64 - 56
    sign(draw, left, 52, 92)
    draw_text(draw, (left + 76, 64), "Таксимания", 32, 700, WHITE)
    draw_text(draw, (left + 76, 106), "Официальный таксопарк в Москве", 20, 450, SOFT)

    # Заголовок: самый крупный кегль, при котором раздел и заголовок помещаются между шапкой и плашкой.
    chip = spec.get("chip") or ""
    top, bottom = 172, (458 if chip else 534)
    for size in (58, 54, 50, 46, 42, 38):
        lines = wrap(spec["title"], size, 700, column)
        lead = round(size * 1.08)
        block = 34 + len(lines) * lead
        if block <= bottom - top and max(width(line, size, 700) for line in lines) <= column * S:
            break
    y = top + (bottom - top - block) // 2
    draw_text(draw, (left, y), spec["eyebrow"].upper(), 18, 600, SOFT, tracking=2)
    y += 34
    for line in lines:
        draw_text(draw, (left, y), line, size, 700, WHITE, tracking=-1)
        y += lead

    # Цена в белой плашке и адрес сайта.
    if chip:
        cw = width(chip, 28, 700) / S + 48
        draw.rounded_rectangle((left * S, 478 * S, (left + cw) * S, 534 * S), radius=28 * S, fill=WHITE)
        draw_text(draw, (left + 24, 489), chip, 28, 700, ORANGE)
    draw_text(draw, (left, 562), "таксимания.рф", 22, 600, WHITE)

    canvas.resize((W, H), Image.LANCZOS).save(target, "JPEG", quality=86, optimize=True, progressive=True)


def icons():
    source = SITE / "assets" / "img" / "favicon.png"
    mark = Image.open(source).convert("RGBA")
    targets = {
        SITE / "favicon.ico": None,
        SITE / "assets" / "img" / "favicon-96.png": 96,
        SITE / "assets" / "img" / "apple-touch-icon.png": 180,
    }
    for target, size in targets.items():
        if target.exists() and target.stat().st_mtime >= source.stat().st_mtime:
            continue
        if size is None:
            mark.save(target, sizes=[(16, 16), (32, 32), (48, 48)])
        elif size == 180:
            # iOS заливает прозрачные углы чёрным, поэтому кладём знак на белый фон с полями.
            canvas = Image.new("RGB", (size, size), "white")
            inner = mark.resize((148, 148), Image.LANCZOS)
            canvas.paste(inner, (16, 16), inner)
            canvas.save(target, optimize=True)
        else:
            mark.resize((size, size), Image.LANCZOS).save(target, optimize=True)
        print(f"Иконка: {target.relative_to(SITE)}")


def main():
    """Без аргументов работает с taksimaniya-demo. Админка при публикации передаёт свою папку сборки:
    --site <папка> --sources <список> --state <метки> --no-icons."""
    global SITE, OG
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, default=SITE)
    parser.add_argument("--sources", type=Path, default=ROOT / "og-sources.json")
    parser.add_argument("--state", type=Path, default=STATE)
    parser.add_argument("--no-icons", action="store_true")
    args = parser.parse_args()
    SITE, OG = args.site.resolve(), args.site.resolve() / "assets" / "img" / "og"

    OG.mkdir(parents=True, exist_ok=True)
    specs = json.loads(args.sources.read_text(encoding="utf-8"))
    state = json.loads(args.state.read_text(encoding="utf-8")) if args.state.exists() else {}
    made = 0
    for spec in specs:
        target = SITE / spec["file"]
        source = SITE / spec["image"]
        if not source.exists():
            print(f"Нет фото {spec['image']} для {spec['file']}, обложка пропущена")
            continue
        photo = hashlib.sha256(source.read_bytes()).hexdigest()
        stamp = hashlib.sha256(json.dumps([TEMPLATE, spec, photo], ensure_ascii=False).encode()).hexdigest()[:16]
        if target.exists() and state.get(spec["file"]) == stamp:
            continue
        # В сборке админки файлы связаны жёсткими ссылками с исходниками: сначала отвязываем, потом пишем.
        target.unlink(missing_ok=True)
        render(spec, target)
        state[spec["file"]] = stamp
        made += 1
    # Обложки страниц, которых больше нет.
    known = {spec["file"] for spec in specs}
    for old in OG.glob("*.jpg"):
        rel = str(old.relative_to(SITE))
        if rel not in known:
            old.unlink()
            state.pop(rel, None)
    args.state.write_text(json.dumps(dict(sorted(state.items())), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Обложек обновлено: {made} из {len(specs)}")
    if not args.no_icons:
        icons()


if __name__ == "__main__":
    main()
