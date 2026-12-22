// Цены: одна цена на модель и программу. Здесь - все сразу, в редакторе страниц - та же цена по щелчку.
import { openPublish } from "../app.js";
import { $, $$, api, busy, confirmDialog, esc, fail, icon, overlay, plural, toast } from "../lib.js";

const money = value => String(value).replace(/\B(?=(\d{3})+$)/g, " ");
const digits = value => Number(String(value).replace(/\D/g, ""));
const short = field => field.format === "buyout" ? field.label.replace("Выкуп на ", "") : field.label.replace(/^Аренда( · )?/, "") || "в сутки";

const input = (car, field, label = short(field)) => `<label class="price-field${field.value !== field.published ? " is-changed" : ""}">
  <span class="price-field__label">${esc(label)}</span>
  <span class="price-field__box"><input class="input" inputmode="numeric" autocomplete="off" maxlength="7" value="${money(field.value)}" data-car="${esc(car.id)}" data-key="${esc(field.key)}" data-was="${field.value}" aria-label="${esc(`${car.name}: ${field.label}, ₽ в сутки`)}"><i>₽</i></span>
  <small>${field.value !== field.published ? `на сайте ${money(field.published)} ₽` : ""}</small></label>`;

// Пока человек печатает, разряды разделяются пробелом, а курсор остается на своем месте.
function format(el) {
  const right = el.value.length - el.selectionEnd;
  el.value = el.value.replace(/\D/g, "") ? money(digits(el.value)) : "";
  const at = Math.max(0, el.value.length - right);
  el.setSelectionRange(at, at);
}

const edited = root => {
  const changes = {};
  for (const el of $$("[data-car][data-key]", root)) {
    if (digits(el.value) !== Number(el.dataset.was)) (changes[el.dataset.car] ||= {})[el.dataset.key] = digits(el.value);
  }
  return changes;
};

export async function render({ view, setPending }) {
  let data;
  const draw = () => {
    const column = (car, name) => {
      const list = car.fields.filter(field => field.format === name);
      return list.length ? list.map(field => input(car, field)).join("") : `<span class="muted">${name === "rent" ? "не сдается" : "без выкупа"}</span>`;
    };
    view.innerHTML = `<div class="page">
      <div class="head"><div><h1>Цены</h1><p>За сутки. Одна цена действует на весь сайт: карточки, страницы машин и тарифов, калькулятор, подбор, описания в поиске.</p></div></div>
      <div data-state></div>
      <div class="ptable">
        <div class="ptable__head" aria-hidden="true"><span>Модель</span><span>Аренда</span><span>Выкуп</span></div>
        ${data.items.map(car => `<section class="ptable__row" aria-label="${esc(car.name)}">
          <div class="ptable__car"><img src="${esc(car.image)}" alt="" loading="lazy" width="72" height="48"><div><b>${esc(car.name)}</b><small>${esc(car.class_name)}</small></div></div>
          <div class="ptable__cell" data-title="Аренда">${column(car, "rent")}</div>
          <div class="ptable__cell" data-title="Выкуп">${column(car, "buyout")}</div>
        </section>`).join("")}
      </div>
      <p class="muted ptable__note">Цены «от …» считаются сами: сайт берет самую низкую ставку в каталоге или тарифе.</p>
      <div data-articles></div></div>`;
    drawState();
  };
  const drawState = () => {
    $("[data-state]", view).innerHTML = data.changed ? `<div class="note price-note"><span>${plural(data.changed, ["Изменена", "Изменены", "Изменено"])} ${data.changed} ${plural(data.changed, ["цена", "цены", "цен"])}. На сайте ${data.changed === 1 ? "она появится" : "они появятся"} после публикации.</span>
      <span class="price-note__end"><button class="btn btn--sm btn--ghost" type="button" data-discard>Отменить</button><button class="btn btn--sm" type="button" data-publish>${icon("rocket")} Опубликовать</button></span></div>` : "";
    $("[data-articles]", view).innerHTML = data.articles.length ? `<section class="card"><h2>Прежняя цена осталась в статьях</h2>
      <p class="muted" style="margin:-8px 0 14px">В статьях цены написаны текстом, иногда вместе с расчетами. Их нужно поправить вручную.</p>
      <ul class="timeline">${data.articles.map(a => `<li><a href="blog/edit?id=${encodeURIComponent(a.id)}" data-nav>${esc(a.title)}</a><small>${esc(a.prices.join(", "))}</small></li>`).join("")}</ul></section>` : "";
  };
  const refresh = next => {
    data = next;
    // Обновляем поля на месте, чтобы не сбить фокус при переходе клавишей Tab.
    for (const car of data.items) for (const field of car.fields) {
      const el = $(`[data-car="${car.id}"][data-key="${field.key}"]`, view);
      if (document.activeElement !== el) el.value = money(field.value);
      el.dataset.was = field.value;
      const box = el.closest(".price-field");
      box.classList.toggle("is-changed", field.value !== field.published);
      box.querySelector("small").textContent = field.value !== field.published ? `на сайте ${money(field.published)} ₽` : "";
    }
    drawState();
  };

  try { data = await api("prices"); draw(); } catch (error) {
    view.innerHTML = `<div class="page"><div class="empty"><b>Не удалось загрузить цены</b>${esc(error.message)}</div></div>`;
    return;
  }
  const isPrice = target => target.matches?.("[data-car][data-key]");
  view.addEventListener("input", event => { if (isPrice(event.target)) format(event.target); });
  view.addEventListener("focusin", event => { if (isPrice(event.target)) event.target.select(); });
  view.addEventListener("keydown", event => {
    if (!isPrice(event.target)) return;
    if (event.key === "Enter") event.target.blur();
    if (event.key === "Escape") { event.target.value = money(event.target.dataset.was); event.target.blur(); }
  });
  view.addEventListener("change", async event => {
    const el = event.target;
    if (!isPrice(el) || digits(el.value) === Number(el.dataset.was)) return;
    try {
      const result = await api("prices", { method: "POST", body: { changes: { [el.dataset.car]: { [el.dataset.key]: digits(el.value) } } } });
      setPending(result.pending);
      refresh(result);
      toast("Сохранено в черновик");
    } catch (error) {
      el.value = money(el.dataset.was);
      fail(error);
    }
  });
  view.addEventListener("click", async event => {
    if (event.target.closest("[data-publish]")) return openPublish();
    if (!event.target.closest("[data-discard]")) return;
    if (!await confirmDialog("Отменить новые цены?", "Все цены вернутся к тем, что сейчас на сайте.", { ok: "Отменить цены" })) return;
    try {
      const result = await api("prices/discard", { method: "POST" });
      setPending(result.pending);
      refresh(result);
    } catch (error) { fail(error); }
  });
  const onPublished = () => api("prices").then(refresh).catch(() => {});
  window.addEventListener("tm:published", onPublished);
  return () => window.removeEventListener("tm:published", onPublished);
}

// Окно цены в редакторе страницы. key - ключ цены, по которой щелкнули: "kia-rio:rent" или "min:rent:comfort".
export async function openPrice(key, onSave) {
  let data;
  try { data = await api("prices"); } catch (error) { return fail(error); }
  const [owner, name, group] = key.split(":");
  const fits = field => field.key === name || (name === "buyout" && field.format === "buyout");
  let title, text, rows, focus;
  if (owner === "min") {
    const cars = data.items.filter(car => (!group || car.cls === group || car.fuel === group) && car.fields.some(fits));
    const all = cars.flatMap(car => car.fields.filter(fits).map(field => ({ car, field }))).sort((a, b) => a.field.value - b.field.value);
    title = `Цена от ${money(all[0].field.value)} ₽`;
    text = `Считается сама: это самая низкая ставка ${group ? "среди этих машин" : name === "buyout" ? "по выкупу" : "аренды"}. Сейчас ее дает ${all[0].car.name}. Измените цену машины, и «от» обновится.`;
    rows = all.map(({ car, field }) => input(car, field, name === "buyout" ? `${car.name}, ${short(field)}` : car.name));
    focus = all[0];
  } else {
    const car = data.items.find(item => item.id === owner);
    title = car.name;
    text = "Новая цена появится на всех страницах, где есть эта машина.";
    rows = car.fields.map(field => input(car, field, field.label.replace(" · ", ", ")));
    focus = { car, field: car.fields.filter(fits).sort((a, b) => a.value - b.value)[0] };
  }
  const { box, close } = overlay(`<h2>${esc(title)}</h2><p class="muted">${esc(text)}</p>
    <form class="price-form${owner === "min" ? " price-form--list" : ""}" novalidate>${rows.join("")}
      <div class="modal__actions"><button class="btn btn--light" type="button" data-close>Закрыть</button><button class="btn" type="submit">Сохранить</button></div></form>`, { kind: "modal" });
  const target = $(`[data-car="${focus.car.id}"][data-key="${focus.field.key}"]`, box);
  target.setAttribute("autofocus", "");
  setTimeout(() => target.select(), 60);
  box.addEventListener("input", event => format(event.target));
  $("form", box).addEventListener("submit", async event => {
    event.preventDefault();
    const changes = edited(box);
    if (!Object.keys(changes).length) return close();
    const button = $("[type=submit]", box);
    busy(button, true);
    try {
      const result = await api("prices", { method: "POST", body: { changes } });
      close();
      onSave(result);
      toast("Цена сохранена в черновик");
    } catch (error) { busy(button, false); fail(error); }
  });
}
