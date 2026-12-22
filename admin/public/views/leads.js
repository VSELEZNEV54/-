// CRM: все заявки с форм сайта - резервная копия на случай, если внешняя CRM недоступна.
import { $, $$, ago, api, BASE, busy, confirmDialog, esc, fail, icon, overlay, toast, when } from "../lib.js";

const PAGE = 50;

export async function render({ view, query, state, refreshMe }) {
  let filter = { status: query.status || "", q: query.q || "", format: "" };
  let mode = localStorage.getItem("tm-leads-view") || "list";
  let items = [], total = 0, counts = {}, stats = {};
  const statusName = id => state.statuses.find(s => s.id === id)?.name || id;

  view.innerHTML = `<div class="page">
    <div class="head"><div><h1>Заявки</h1><p>Все обращения с форм сайта. Копия хранится здесь, даже если CRM или Telegram недоступны.</p></div>
      <div class="head__actions"><a class="btn btn--light" data-csv href="#">${icon("download")} Выгрузить в Excel</a></div></div>
    <div class="stats" data-stats></div>
    <div class="toolbar">
      <div class="toolbar__chips" data-chips role="group" aria-label="Статус"></div>
      <div class="toolbar__end">
        <label class="search"><span class="sr-only">Поиск</span>${icon("search")}<input class="input" type="search" placeholder="Имя, телефон, модель" value="${esc(filter.q)}" data-q></label>
        <div class="seg" role="group" aria-label="Вид"><button type="button" data-mode="list" aria-pressed="${mode === "list"}">${icon("list")}<span class="hide-sm">Список</span></button><button type="button" data-mode="kanban" aria-pressed="${mode === "kanban"}">${icon("kanban")}<span class="hide-sm">Канбан</span></button></div>
      </div>
    </div>
    <div data-list></div>
  </div>`;

  const list = $("[data-list]", view);

  function syncUrl() {
    const params = new URLSearchParams();
    if (filter.status) params.set("status", filter.status);
    if (filter.q) params.set("q", filter.q);
    history.replaceState(null, "", `${BASE}leads${params.size ? "?" + params : ""}`);
  }

  async function load(append = false) {
    const params = new URLSearchParams({ limit: mode === "kanban" ? 300 : PAGE, offset: append ? items.length : 0 });
    if (filter.status && mode === "list") params.set("status", filter.status);
    if (filter.q) params.set("q", filter.q);
    try {
      const data = await api(`leads?${params}`);
      items = append ? [...items, ...data.items] : data.items;
      ({ total, counts, stats } = data);
      draw();
    } catch (error) {
      if (error.status !== 401) list.innerHTML = `<div class="empty"><b>Не удалось загрузить заявки</b>${esc(error.message)}</div>`;
    }
  }

  function drawStats() {
    $("[data-stats]", view).innerHTML = `
      <div class="stat stat--orange"><b>${stats.today}</b><span>заявок сегодня</span></div>
      <div class="stat"><b>${stats.week}</b><span>за 7 дней</span></div>
      <div class="stat"><b>${counts.new || 0}</b><span>ждут звонка</span></div>
      <div class="stat${stats.failed ? " stat--alert" : ""}"><b>${stats.failed}</b><span>${stats.failed ? "не дошли в CRM или Telegram" : "ошибок доставки нет"}</span></div>`;
    const all = Object.entries(counts).filter(([id]) => id !== "spam").reduce((sum, [, n]) => sum + n, 0);
    $("[data-chips]", view).innerHTML = [["", "Все", all], ...state.statuses.map(s => [s.id, s.name, counts[s.id] || 0])]
      .map(([id, name, n]) => `<button class="chip" type="button" data-status="${id}" aria-pressed="${filter.status === id}">${esc(name)} <small>${n}</small></button>`).join("");
    $("[data-chips]", view).hidden = mode === "kanban";
  }

  const what = lead => [lead.car_name, lead.format_name, lead.tariff_name && !lead.car_name ? lead.tariff_name : ""].filter(Boolean).join(" · ");

  function draw() {
    drawStats();
    if (!items.length) {
      list.innerHTML = `<div class="empty"><b>${filter.q || filter.status ? "Ничего не нашлось" : "Заявок пока нет"}</b>${filter.q || filter.status ? "Измените фильтр или поиск." : "Как только посетитель отправит форму на сайте, заявка появится здесь."}</div>`;
      return;
    }
    if (mode === "kanban") return drawKanban();
    list.innerHTML = `<table class="table">
      <thead><tr><th>Дата</th><th>Клиент</th><th>Что интересует</th><th>Откуда</th><th>Статус</th></tr></thead>
      <tbody>${items.map(lead => `<tr data-id="${lead.id}" class="${lead.status === "new" ? "lead-new" : ""}" tabindex="0">
        <td class="nowrap">${esc(ago(lead.created_at))}<span class="sub">№${lead.id}</span></td>
        <td><b>${esc(lead.name || "Без имени")}</b><span class="sub nowrap">${esc(lead.phone)}${lead.repeat ? ` · повторная (${lead.repeat + 1}-я)` : ""}</span></td>
        <td>${esc(what(lead) || "—")}${lead.plan_name ? `<span class="sub">${esc(lead.plan_name)}</span>` : ""}</td>
        <td>${esc(lead.form || "Форма")}<span class="sub">${esc(lead.page || "")}${lead.utm.utm_source ? ` · ${esc(lead.utm.utm_source)}` : ""}</span></td>
        <td data-cell="status"><span class="pill pill--${lead.status}">${esc(statusName(lead.status))}</span></td>
      </tr>`).join("")}</tbody></table>
      ${items.length < total ? `<div class="more"><button class="btn btn--light" data-more>Показать еще (${total - items.length})</button></div>` : ""}`;
  }

  function drawKanban() {
    const columns = state.statuses.filter(s => s.id !== "spam");
    list.innerHTML = `<div class="kanban">${columns.map(s => {
      const cards = items.filter(lead => lead.status === s.id);
      return `<section class="kanban__col" data-col="${s.id}" aria-label="${esc(s.name)}">
        <div class="kanban__head"><span class="pill pill--${s.id}">${esc(s.name)}</span><small>${cards.length}</small></div>
        ${cards.map(lead => `<button class="kcard" type="button" draggable="true" data-id="${lead.id}"><b>${esc(lead.name || "Без имени")}</b><span>${esc(lead.phone)}</span><span>${esc(what(lead) || lead.form || "")}</span><span>${esc(ago(lead.created_at))}</span></button>`).join("")}
      </section>`;
    }).join("")}</div>`;
  }

  // Перетаскивание карточки в другую колонку меняет статус.
  list.addEventListener("dragstart", event => {
    const card = event.target.closest(".kcard");
    if (card) event.dataTransfer.setData("text/plain", card.dataset.id);
  });
  list.addEventListener("dragover", event => {
    const col = event.target.closest(".kanban__col");
    if (!col) return;
    event.preventDefault();
    $$(".kanban__col", list).forEach(c => c.classList.toggle("is-over", c === col));
  });
  list.addEventListener("dragleave", event => { if (!event.relatedTarget?.closest?.(".kanban__col")) $$(".kanban__col", list).forEach(c => c.classList.remove("is-over")); });
  list.addEventListener("drop", async event => {
    const col = event.target.closest(".kanban__col");
    $$(".kanban__col", list).forEach(c => c.classList.remove("is-over"));
    const id = event.dataTransfer.getData("text/plain");
    const lead = items.find(item => String(item.id) === id);
    if (!col || !lead || lead.status === col.dataset.col) return;
    event.preventDefault();
    lead.status = col.dataset.col;
    drawKanban();
    try {
      await api(`leads/${id}`, { method: "PATCH", body: { status: col.dataset.col } });
      refreshMe().catch(() => {});
      load();
    } catch (error) { fail(error); load(); }
  });

  list.addEventListener("click", event => {
    if (event.target.closest("[data-more]")) return load(true);
    const row = event.target.closest("[data-id]");
    if (row) openLead(row.dataset.id);
  });
  list.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.matches("tr[data-id]")) openLead(event.target.dataset.id);
  });
  $("[data-chips]", view).addEventListener("click", event => {
    const chip = event.target.closest("[data-status]");
    if (!chip) return;
    filter.status = chip.dataset.status;
    syncUrl();
    load();
  });
  let timer;
  $("[data-q]", view).addEventListener("input", event => {
    clearTimeout(timer);
    timer = setTimeout(() => { filter.q = event.target.value.trim(); syncUrl(); load(); }, 250);
  });
  $$("[data-mode]", view).forEach(button => button.addEventListener("click", () => {
    mode = button.dataset.mode;
    localStorage.setItem("tm-leads-view", mode);
    $$("[data-mode]", view).forEach(b => b.setAttribute("aria-pressed", b === button));
    load();
  }));
  $("[data-csv]", view).addEventListener("click", event => {
    event.preventDefault();
    const params = new URLSearchParams({ status: filter.status || "", q: filter.q || "" });
    location.href = `${BASE}api/leads.csv?${params}`;
  });

  async function openLead(id) {
    let lead;
    try { lead = await api(`leads/${id}`); } catch (error) { return fail(error); }
    const drawer = overlay(leadHtml(lead), { wide: true, onClose: () => load() });
    bindLead(drawer.box, lead, drawer);
  }

  function leadHtml(lead) {
    const digits = lead.phone.replace(/\D/g, "");
    const utm = Object.entries(lead.utm || {});
    const rows = [
      ["Форма", lead.form], ["Страница", lead.page ? `<a href="${esc(lead.page)}" target="_blank" rel="noopener">${esc(lead.page_title || lead.page)}</a>` : ""],
      ["Автомобиль", esc(lead.car_name)], ["Формат", esc(lead.format_name)], ["Тариф", esc(lead.tariff_name)], ["Условия", esc(lead.plan_name)],
      ["График", esc(lead.schedule)], ["Сообщение", esc(lead.message)]
    ].filter(([, v]) => v);
    return `
      <div class="drawer__head"><div><h2>${esc(lead.name || "Без имени")}</h2><p>Заявка №${lead.id} · ${esc(when(lead.created_at))}${lead.repeat ? ` · повторная, ${lead.repeat + 1}-я с этого номера` : ""}</p></div>
        <button class="btn btn--icon btn--light" data-close aria-label="Закрыть">${icon("x")}</button></div>
      <div class="drawer__body">
        <section class="card">
          <a class="phone-big" href="tel:+${digits}">${esc(lead.phone)}</a>
          <div class="contact">
            <a class="btn btn--sm" href="tel:+${digits}">${icon("phone")} Позвонить</a>
            <a class="btn btn--sm btn--light" href="https://wa.me/${digits}" target="_blank" rel="noopener">WhatsApp</a>
            <a class="btn btn--sm btn--light" href="https://t.me/+${digits}" target="_blank" rel="noopener">Telegram</a>
            <button class="btn btn--sm btn--light" type="button" data-copy="${esc(lead.phone)}">Скопировать</button>
          </div>
        </section>
        <section class="card">
          <h2>Статус</h2>
          <div class="toolbar__chips" style="flex-wrap:wrap">${state.statuses.map(s => `<button class="chip" type="button" data-set-status="${s.id}" aria-pressed="${lead.status === s.id}">${esc(s.name)}</button>`).join("")}</div>
        </section>
        <section class="card"><h2>Заявка</h2><dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("") || "<dd class='muted'>Только имя и телефон</dd>"}</dl></section>
        <section class="card"><h2>Источник</h2><dl class="dl">
          ${utm.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}
          <dt>Откуда пришел</dt><dd>${esc(lead.referrer || "прямой заход")}</dd>
          <dt>Согласие на обработку</dt><dd>${lead.consent ? "дано при отправке" : "не отмечено"}</dd>
          <dt>Устройство</dt><dd class="muted" style="font-size:13px">${esc(lead.user_agent || "")}</dd>
        </dl></section>
        ${lead.deliveries.length ? `<section class="card"><h2>Передача в сервисы</h2><div class="grid">${lead.deliveries.map(d => `
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="min-width:110px">${esc(d.title)}</b>
            <span class="pill pill--${d.status === "ok" ? "ok" : "error"}">${d.status === "ok" ? "Доставлено" : "Ошибка"}</span>
            <span class="muted" style="font-size:13px;flex:1">${esc(d.response)}</span>
            ${d.status !== "ok" ? `<button class="btn btn--sm btn--light" data-retry="${esc(d.integration)}">${icon("refresh")} Повторить</button>` : ""}</div>`).join("")}</div></section>` : ""}
        ${lead.others.length ? `<section class="card"><h2>Другие заявки с этого номера</h2><ul class="timeline">${lead.others.map(o => `<li><a href="#" data-open="${o.id}">№${o.id} · ${esc(when(o.created_at))}</a><small>${esc(o.form)} · ${esc(statusName(o.status))}</small></li>`).join("")}</ul></section>` : ""}
        <section class="card">
          <h2>История и комментарии</h2>
          <ul class="timeline" data-events>${lead.events.map(e => `<li class="${e.type === "note" ? "is-note" : ""}"><small>${esc(when(e.at))}${e.login ? ` · ${esc(e.login)}` : ""}</small><p>${esc(e.text)}</p></li>`).join("")}</ul>
          <form data-note style="display:grid;gap:10px;margin-top:16px">
            <textarea class="textarea" name="note" placeholder="Комментарий: о чем договорились, когда перезвонить" maxlength="3000"></textarea>
            <div><button class="btn btn--sm btn--dark" type="submit">Добавить комментарий</button></div>
          </form>
        </section>
      </div>
      ${state.me.role === "admin" ? `<div class="drawer__foot"><button class="btn btn--sm btn--danger" data-delete>${icon("trash")} Удалить заявку</button></div>` : ""}`;
  }

  function bindLead(box, lead, drawer) {
    const rerender = next => {
      lead = next;
      const scroll = $(".drawer__body", box).scrollTop;
      box.innerHTML = leadHtml(lead);
      $(".drawer__body", box).scrollTop = scroll;
    };
    box.addEventListener("click", async event => {
      const status = event.target.closest("[data-set-status]");
      const copy = event.target.closest("[data-copy]");
      const retry = event.target.closest("[data-retry]");
      const other = event.target.closest("[data-open]");
      if (status && status.dataset.setStatus !== lead.status) {
        try { rerender(await api(`leads/${lead.id}`, { method: "PATCH", body: { status: status.dataset.setStatus } })); refreshMe().catch(() => {}); toast("Статус обновлен"); } catch (error) { fail(error); }
      } else if (copy) {
        navigator.clipboard?.writeText(copy.dataset.copy).then(() => toast("Телефон скопирован"));
      } else if (retry) {
        busy(retry, true);
        try { rerender(await api(`leads/${lead.id}/retry/${retry.dataset.retry}`, { method: "POST" })); } catch (error) { fail(error); busy(retry, false); }
      } else if (other) {
        event.preventDefault();
        drawer.close();
        openLead(other.dataset.open);
      } else if (event.target.closest("[data-delete]")) {
        if (!await confirmDialog("Удалить заявку?", "Заявка и вся ее история будут удалены без возможности восстановления. Для ненужных обращений лучше поставить статус «Спам».")) return;
        try { await api(`leads/${lead.id}`, { method: "DELETE" }); drawer.close(); toast("Заявка удалена"); } catch (error) { fail(error); }
      }
    });
    box.addEventListener("submit", async event => {
      if (!event.target.matches("[data-note]")) return;
      event.preventDefault();
      const note = event.target.note.value.trim();
      if (!note) return;
      try { rerender(await api(`leads/${lead.id}`, { method: "PATCH", body: { note } })); } catch (error) { fail(error); }
    });
  }

  await load();
  const timerId = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector(".drawer")) load(); }, 30_000);
  return () => clearInterval(timerId);
}
