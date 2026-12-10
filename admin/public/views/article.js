// Редактор статьи: заголовок, вступление, блоки (подзаголовок, абзац, список, фото), FAQ и настройки публикации.
import { $, $$, api, BASE, busy, confirmDialog, esc, fail, icon, pickFile, toast, uploadImage, uploadUrl } from "../lib.js";

const today = () => new Date().toISOString().slice(0, 10);
const blank = () => ({
  id: "", title: "", accent: "", card_title: "", category: "Аренда", intro: "", lead: "", archive: false, status: "published",
  blocks: [{ type: "h2", text: "" }, { type: "p", html: "" }], faq: [], cover: null, card: null, cover_alt: "",
  published: today(), modified: today(), keywords: []
});

export async function render({ view, query, navigate, setPending }) {
  const isNew = !query.id;
  let article;
  try { article = isNew ? blank() : await api(`articles/${encodeURIComponent(query.id)}`); } catch (error) {
    view.innerHTML = `<div class="page"><div class="empty"><b>Статья не найдена</b>${esc(error.message)}</div></div>`;
    return;
  }
  article = { ...blank(), ...article, keywords: article.keywords || [] };
  let dirty = false, idTouched = !isNew;

  view.innerHTML = `<div class="page">
    <div class="crumbs"><a href="blog" data-nav>Блог</a> / <span>${isNew ? "Новая статья" : esc(article.card_title || article.title)}</span></div>
    <div class="head"><div><h1>${isNew ? "Новая статья" : "Редактирование статьи"}</h1><p data-state>${isNew ? "Заполните текст и настройки справа, затем сохраните и опубликуйте." : `Адрес на сайте: /blog/${esc(article.id)}/`}</p></div>
      <div class="head__actions">
        ${isNew ? "" : `<button class="btn btn--light" type="button" data-preview>${icon("eye")} Предпросмотр</button>`}
        <button class="btn btn--dark" type="button" data-save>${icon("check")} Сохранить черновик</button>
      </div></div>
    <div class="aed">
      <div class="aed__main">
        <textarea class="aed-title" rows="1" placeholder="Заголовок статьи" data-f="title" maxlength="160">${esc(article.title)}</textarea>
        <div class="aed-lead rich" contenteditable="true" data-placeholder="Вступление: о чем статья и кому она поможет" data-rich="lead">${article.lead}</div>
        <div data-blocks></div>
        <div class="adds">
          <button class="btn btn--sm btn--light" type="button" data-add="h2">${icon("heading")} Подзаголовок</button>
          <button class="btn btn--sm btn--light" type="button" data-add="p">${icon("para")} Абзац</button>
          <button class="btn btn--sm btn--light" type="button" data-add="box">${icon("box")} Список в рамке</button>
          <button class="btn btn--sm btn--light" type="button" data-add="figure">${icon("image")} Фото</button>
        </div>
        <h2 class="section-title" style="margin-top:40px">Вопросы водителей</h2>
        <p class="muted" style="margin:-8px 0 16px;font-size:14px">Блок FAQ в конце статьи. Попадет и в разметку для поиска.</p>
        <div class="grid" data-faq></div>
        <button class="btn btn--sm btn--light" type="button" data-add-faq style="margin-top:12px">${icon("plus")} Добавить вопрос</button>
      </div>
      <aside class="aed__side">
        <section class="card grid">
          <h2 style="margin:0">Обложка</h2>
          <div class="cover-up" data-cover tabindex="0" role="button" aria-label="Загрузить обложку"></div>
          <label class="field"><span class="field__label">SEO-описание фото (alt) — посетитель его не видит</span><input class="input" data-f="cover_alt" value="${esc(article.cover_alt)}" placeholder="Что на фото + тема статьи, например: Kia Rio такси у Кремля — аренда авто с выкупом"></label>
        </section>
        <section class="card grid">
          <h2 style="margin:0">Публикация</h2>
          <label class="check"><input class="switch" type="checkbox" data-f="visible" ${article.status !== "hidden" ? "checked" : ""}><span>Показывать на сайте</span></label>
          <label class="check"><input class="switch" type="checkbox" data-f="archive" ${article.archive ? "checked" : ""}><span>В разделе «Ранее в блоге»</span></label>
          <label class="field"><span class="field__label">Адрес страницы</span><input class="input" data-f="id" value="${esc(article.id)}" placeholder="kak-vybrat-avto" pattern="[a-z0-9-]+"><span class="field__hint">/blog/<b data-slug>${esc(article.id || "…")}</b>/</span></label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <label class="field"><span class="field__label">Опубликована</span><input class="input" type="date" data-f="published" value="${esc(article.published)}"></label>
            <label class="field"><span class="field__label">Обновлена</span><input class="input" type="date" data-f="modified" value="${esc(article.modified)}"></label>
          </div>
        </section>
        <section class="card grid">
          <h2 style="margin:0">Карточка и поиск</h2>
          <label class="field"><span class="field__label">Рубрика</span><input class="input" data-f="category" value="${esc(article.category)}" list="tm-cats"></label>
          <datalist id="tm-cats"><option>Аренда</option><option>Выкуп</option><option>Устройство выкупа</option><option>Работа в такси</option><option>Автомобили</option></datalist>
          <label class="field"><span class="field__label">Короткий заголовок для карточки</span><input class="input" data-f="card_title" value="${esc(article.card_title)}" maxlength="120"></label>
          <label class="field"><span class="field__label">Выделить оранжевым (часть заголовка)</span><input class="input" data-f="accent" value="${esc(article.accent)}" maxlength="80"></label>
          <label class="field"><span class="field__label">Описание для поиска и карточки <span data-intro-count></span></span><textarea class="textarea" data-f="intro" rows="3" maxlength="300">${esc(article.intro)}</textarea></label>
          <label class="field"><span class="field__label">Ключевые слова через запятую</span><input class="input" data-f="keywords" value="${esc(article.keywords.join(", "))}"></label>
        </section>
        ${isNew ? "" : `<button class="btn btn--danger" type="button" data-delete>${icon("trash")} Удалить статью</button>`}
      </aside>
    </div></div>`;

  const field = name => $(`[data-f="${name}"]`, view);
  const title = field("title");
  const autosize = el => { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; };
  autosize(title);

  /* ---------- Блоки ---------- */
  const kinds = { h2: "Подзаголовок", p: "Абзац", box: "Список в рамке", figure: "Фото" };
  function blockHtml(block, i) {
    let body = "";
    if (block.type === "h2") body = `<input class="ah2" data-k="text" value="${esc(block.text)}" placeholder="Подзаголовок раздела">`;
    if (block.type === "p") body = `<div class="rich" contenteditable="true" data-k="html" data-placeholder="Текст абзаца. Выделите слово, чтобы сделать его жирным или ссылкой.">${block.html || ""}</div>`;
    if (block.type === "box") body = `<div class="abox"><input data-k="title" value="${esc(block.title || "")}" placeholder="Заголовок списка"><ul>${(block.items?.length ? block.items : [""]).map(item => `<li class="rich" contenteditable="true" data-item data-placeholder="Пункт списка, Enter - новый пункт">${item}</li>`).join("")}</ul></div>`;
    if (block.type === "figure") body = `<figure class="afig" style="margin:0">${block.src ? `<img src="${esc(uploadUrl(block.src))}" alt="">` : `<div class="cover-up" data-fig-upload>${icon("upload")} Загрузить фото</div>`}
      <input class="input" data-k="caption" value="${esc(block.caption || "")}" placeholder="Подпись под фото — видна посетителю, обычно не нужна">
      <input class="input" data-k="alt" value="${esc(block.alt || "")}" placeholder="SEO-описание (alt), посетитель не видит: что на фото + тема статьи" style="margin-top:6px"></figure>`;
    return `<div class="ablock" data-i="${i}"><div class="ablock__kind">${kinds[block.type]}</div>
      <div class="ablock__tools"><button type="button" data-move="-1" aria-label="Выше">${icon("up")}</button><button type="button" data-move="1" aria-label="Ниже">${icon("down")}</button>${block.type === "figure" && block.src ? `<button type="button" data-fig-upload aria-label="Заменить фото">${icon("image")}</button>` : ""}<button type="button" data-remove aria-label="Удалить блок">${icon("trash")}</button></div>
      ${body}</div>`;
  }
  const blocksEl = $("[data-blocks]", view);
  const drawBlocks = () => { blocksEl.innerHTML = article.blocks.map(blockHtml).join(""); };

  // Перед любым изменением набора блоков забираем текущий текст из полей.
  function collect() {
    $$(".ablock", blocksEl).forEach(el => {
      const block = article.blocks[Number(el.dataset.i)];
      if (!block) return;
      $$("[data-k]", el).forEach(input => { block[input.dataset.k] = input.isContentEditable ? input.innerHTML : input.value; });
      if (block.type === "box") block.items = $$("[data-item]", el).map(li => li.innerHTML.trim()).filter(Boolean);
    });
    article.lead = $("[data-rich=lead]", view).innerHTML;
    article.faq = $$("[data-faq] .faq-item", view).map(item => ({ q: $("[data-q]", item).value.trim(), a: $("[data-a]", item).innerHTML.trim() }));
    for (const name of ["title", "id", "category", "card_title", "accent", "intro", "cover_alt", "published", "modified"]) article[name] = field(name).value.trim();
    article.archive = field("archive").checked;
    article.status = field("visible").checked ? "published" : "hidden";
    article.keywords = field("keywords").value.split(",").map(k => k.trim()).filter(Boolean);
  }

  function drawFaq() {
    $("[data-faq]", view).innerHTML = article.faq.map((item, i) => `<div class="faq-item" data-fi="${i}">
      <div style="display:flex;gap:8px"><input class="input" data-q value="${esc(item.q)}" placeholder="Вопрос водителя"><button class="btn btn--icon btn--ghost" type="button" data-rm-faq aria-label="Удалить вопрос">${icon("trash")}</button></div>
      <div class="rich input" contenteditable="true" data-a data-placeholder="Ответ" style="min-height:70px">${item.a}</div></div>`).join("") || `<p class="muted" style="margin:0;font-size:14px">Без своих вопросов в статье будут общие вопросы блога.</p>`;
  }

  function drawCover() {
    const box = $("[data-cover]", view);
    box.innerHTML = article.cover?.src ? `<img src="${esc(uploadUrl(article.cover.src))}" alt="">` : `<span>${icon("upload")} Загрузить обложку 16:9</span>`;
  }
  drawBlocks(); drawFaq(); drawCover();

  const introCount = () => { $("[data-intro-count]", view).textContent = `${field("intro").value.length} / 160`; };
  introCount();

  view.addEventListener("input", event => {
    dirty = true;
    if (event.target === title) {
      autosize(title);
      if (!idTouched) {
        clearTimeout(view._slug);
        view._slug = setTimeout(async () => {
          const { slug } = await api(`articles/slug?title=${encodeURIComponent(title.value)}`).catch(() => ({ slug: "" }));
          if (!idTouched) { field("id").value = slug; $("[data-slug]", view).textContent = slug || "…"; }
        }, 300);
      }
    }
    if (event.target === field("id")) { idTouched = true; field("id").value = field("id").value.toLowerCase().replace(/[^a-z0-9-]/g, ""); $("[data-slug]", view).textContent = field("id").value || "…"; }
    if (event.target === field("intro")) introCount();
  });

  // Enter в пункте списка - новый пункт; в абзаце - перенос строки.
  view.addEventListener("keydown", event => {
    const li = event.target.closest?.("[data-item]");
    if (li && event.key === "Enter") {
      event.preventDefault();
      const next = document.createElement("li");
      next.className = "rich"; next.contentEditable = "true"; next.dataset.item = ""; next.dataset.placeholder = "Пункт списка";
      li.after(next);
      next.focus();
    } else if (li && event.key === "Backspace" && !li.textContent && li.parentElement.children.length > 1) {
      event.preventDefault();
      const prev = li.previousElementSibling || li.nextElementSibling;
      li.remove();
      prev?.focus();
    } else if (event.target.isContentEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
      event.preventDefault();
      document.execCommand("bold");
    } else if (event.target.isContentEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      addLink();
    }
  });
  view.addEventListener("paste", event => {
    if (!event.target.closest?.("[contenteditable]")) return;
    event.preventDefault();
    document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
  });

  // Панель форматирования над выделенным текстом: жирный и ссылка.
  const toolbar = document.createElement("div");
  toolbar.className = "rich-toolbar";
  toolbar.hidden = true;
  toolbar.innerHTML = `<button type="button" data-fmt="bold" title="Жирный (Ctrl+B)">Ж</button><button type="button" data-fmt="link" title="Ссылка (Ctrl+K)">${icon("link")}</button><button type="button" data-fmt="clear" title="Убрать оформление">×</button>`;
  document.body.append(toolbar);
  function addLink() {
    const url = prompt("Адрес ссылки: страница сайта (/arenda-avto/) или полный адрес");
    if (!url) return;
    if (!/^(https?:\/\/|\/|tel:|mailto:)/.test(url.trim())) return toast("Ссылка должна начинаться с /, https://, tel: или mailto:", true);
    document.execCommand("createLink", false, url.trim());
  }
  const onSelection = () => {
    const selection = document.getSelection();
    const node = selection.anchorNode?.parentElement;
    if (!selection.isCollapsed && node?.closest(".aed .rich")) {
      const r = selection.getRangeAt(0).getBoundingClientRect();
      toolbar.hidden = false;
      Object.assign(toolbar.style, { top: `${r.top - 42}px`, left: `${r.left + r.width / 2 - 50}px` });
    } else toolbar.hidden = true;
  };
  document.addEventListener("selectionchange", onSelection);
  toolbar.addEventListener("mousedown", event => event.preventDefault());
  toolbar.addEventListener("click", event => {
    const fmt = event.target.closest("[data-fmt]")?.dataset.fmt;
    if (fmt === "bold") document.execCommand("bold");
    if (fmt === "link") addLink();
    if (fmt === "clear") document.execCommand("removeFormat"), document.execCommand("unlink");
    dirty = true;
  });

  async function uploadInto(apply, maxWidth) {
    const file = await pickFile();
    if (!file) return;
    toast("Загружаю фото…");
    try {
      const up = await uploadImage(file, maxWidth);
      apply({ src: up.src, width: up.width, height: up.height });
      dirty = true;
    } catch (error) { fail(error); }
  }

  view.addEventListener("click", async event => {
    const add = event.target.closest("[data-add]");
    const ab = event.target.closest(".ablock");
    if (add) {
      collect();
      const type = add.dataset.add;
      article.blocks.push(type === "h2" ? { type, text: "" } : type === "p" ? { type, html: "" } : type === "box" ? { type, title: "", items: [] } : { type, src: "", alt: "", caption: "" });
      drawBlocks();
      dirty = true;
      const last = blocksEl.lastElementChild;
      if (type === "figure") uploadInto(img => { collect(); Object.assign(article.blocks.at(-1), img); drawBlocks(); }, 1600);
      else last.querySelector("input, [contenteditable]")?.focus();
      return;
    }
    if (ab && event.target.closest("[data-move]")) {
      collect();
      const i = Number(ab.dataset.i), to = i + Number(event.target.closest("[data-move]").dataset.move);
      if (to < 0 || to >= article.blocks.length) return;
      [article.blocks[i], article.blocks[to]] = [article.blocks[to], article.blocks[i]];
      drawBlocks(); dirty = true;
      return;
    }
    if (ab && event.target.closest("[data-remove]")) {
      collect();
      article.blocks.splice(Number(ab.dataset.i), 1);
      drawBlocks(); dirty = true;
      return;
    }
    if (ab && event.target.closest("[data-fig-upload]")) {
      const i = Number(ab.dataset.i);
      uploadInto(img => { collect(); Object.assign(article.blocks[i], img); drawBlocks(); }, 1600);
      return;
    }
    if (event.target.closest("[data-cover]")) {
      uploadInto(img => { article.cover = img; article.card = null; drawCover(); }, 1280);
      return;
    }
    if (event.target.closest("[data-add-faq]")) { collect(); article.faq.push({ q: "", a: "" }); drawFaq(); $$("[data-faq] [data-q]", view).at(-1)?.focus(); return; }
    const rmFaq = event.target.closest("[data-rm-faq]");
    if (rmFaq) { collect(); article.faq.splice(Number(rmFaq.closest("[data-fi]").dataset.fi), 1); drawFaq(); dirty = true; return; }
    if (event.target.closest("[data-save]")) return save(event.target.closest("[data-save]"));
    if (event.target.closest("[data-preview]")) return preview(event.target.closest("[data-preview]"));
    if (event.target.closest("[data-delete]")) {
      if (!await confirmDialog("Удалить статью?", "Статья пропадет с сайта после публикации. Если она уже в поиске, лучше снять ее с сайта переключателем и настроить переадресацию.")) return;
      try {
        await api(`articles/${encodeURIComponent(article.id)}`, { method: "DELETE" });
        dirty = false;
        toast("Статья удалена из черновика сайта");
        navigate("blog");
      } catch (error) { fail(error); }
    }
  });
  $("[data-cover]", view).addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.target.click(); } });

  async function save(button) {
    collect();
    const payload = { ...article, card: article.card?.src === article.cover?.src ? null : article.card };
    busy(button, true);
    try {
      const saved = await api(isNew ? "articles" : `articles/${encodeURIComponent(query.id)}`, { method: isNew ? "POST" : "PUT", body: payload });
      dirty = false;
      const { pending } = await api("publish");
      setPending(pending.length);
      toast("Сохранено. Нажмите «Опубликовать», чтобы статья появилась на сайте.");
      if (isNew || saved.id !== query.id) navigate(`blog/edit?id=${encodeURIComponent(saved.id)}`, { replace: true });
      else busy(button, false);
    } catch (error) {
      busy(button, false);
      fail(error);
      // Показываем поле, из-за которого не сохранилось: на узком экране панель настроек ниже текста.
      const field = { "Описание": "intro", "Заголовок статьи": "title", "Адрес статьи": "id", "Статья с таким адресом": "id" };
      const key = Object.keys(field).find(start => String(error.message).startsWith(start));
      const input = key && view.querySelector(`[data-f="${field[key]}"]`);
      if (input) { input.scrollIntoView({ block: "center", behavior: "smooth" }); input.focus({ preventScroll: true }); }
    }
  }

  async function preview(button) {
    if (dirty) return toast("Сначала сохраните черновик", true);
    const tab = window.open("about:blank", "_blank");
    busy(button, true);
    try {
      await api("preview-build", { method: "POST" });
      if (tab) tab.location.href = `${BASE}site-preview/blog/${encodeURIComponent(article.id)}/`;
    } catch (error) { tab?.close(); fail(error); }
    busy(button, false);
  }

  const beforeUnload = event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
  window.addEventListener("beforeunload", beforeUnload);
  document.title = `${isNew ? "Новая статья" : article.card_title} · Блог`;
  return () => {
    window.removeEventListener("beforeunload", beforeUnload);
    document.removeEventListener("selectionchange", onSelection);
    toolbar.remove();
  };
}
