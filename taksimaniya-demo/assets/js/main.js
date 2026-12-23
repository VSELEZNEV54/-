/* Таксимания: скрипты сайта. Заявки с форм уходят на /api/leads сервера панели. */
(() => {
  "use strict";
  window.__taxiReady = true;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = document.documentElement;
  const siteRoot = new URL("../../", document.currentScript.src);
  const siteUrl = path => new URL(path.replace(/^\//, ""), siteRoot).href;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const CARS = window.TAXI_CARS || [];

  // Карта офисов. Центр и масштаб считаются по размеру карты, чтобы обе метки попали в видимую часть
  // и на широком экране не ушли под карточку контактов. Адрес карты задается, когда она подходит к экрану.
  const officeMaps = $$("iframe[data-offices]");
  if (officeMaps.length && "IntersectionObserver" in window) {
    const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
    const showMap = frame => {
      const points = frame.dataset.offices.split("~").map(point => point.split(",").map(Number));
      const lons = points.map(([lon]) => lon), lats = points.map(([, lat]) => lat);
      const box = frame.getBoundingClientRect();
      const card = getComputedStyle(frame).position === "absolute" && $(".contacts__card", frame.parentElement);
      const covered = card ? Math.min(box.width / 2, Math.max(0, card.getBoundingClientRect().right - box.left)) : 0;
      const spanX = (Math.max(...lons) - Math.min(...lons)) / 360;
      const spanY = mercator(Math.max(...lats)) - mercator(Math.min(...lats));
      // Запас по краям: сами метки, кнопки масштаба справа и рекламная полоса виджета снизу.
      const fits = zoom => 256 * 2 ** zoom * spanX <= box.width - covered - 160 && 256 * 2 ** zoom * spanY <= box.height - 240;
      let zoom = 9;
      while (zoom < 14 && fits(zoom + 1)) zoom += 1;
      const lon = (Math.max(...lons) + Math.min(...lons)) / 2 - covered / 2 / (256 * 2 ** zoom) * 360;
      const lat = (Math.max(...lats) + Math.min(...lats)) / 2;
      frame.src = `https://yandex.ru/map-widget/v1/?ll=${lon.toFixed(6)},${lat.toFixed(6)}&z=${zoom}&pt=${frame.dataset.offices}`;
    };
    const watcher = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
      if (!isIntersecting) return;
      watcher.unobserve(target);
      showMap(target);
    }), { rootMargin: "800px 0px" });
    officeMaps.forEach(frame => watcher.observe(frame));
  }
  const CLASSES = window.TAXI_CLASSES || {};
  const byId = id => CARS.find(c => c.id === id);
  const money = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const plural = (n, f) => f[(n % 10 === 1 && n % 100 !== 11) ? 0 : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 1 : 2];

  /* ---------- Scroll-driven bits (single rAF loop) ---------- */
  const scrollHandlers = [];
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; scrollHandlers.forEach(fn => fn()); });
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);

  const plansFor = car => window.TAXI_PLANS(car).filter(plan => plan.key !== "rent-later");
  const laterRate = plan => plan.laterDaily && plan.laterDaily !== plan.daily ? `, далее ${money(plan.laterDaily)} ₽` : "";
  const earnings = window.TAXI_EARNINGS;

  function bestOffer(tariff, format) {
    let best = null;
    for (const car of CARS.filter(item => item.cls === tariff)) {
      for (const plan of plansFor(car)) {
        if (plan.format === format && (!best || plan.daily < best.plan.daily)) best = { car, plan };
      }
    }
    return best;
  }

  function setRangeFill(range) {
    range.style.setProperty("--p", `${(range.value - range.min) / (range.max - range.min) * 100}%`);
  }

  function fillModels(select, candidates, selected = "", fixed = false) {
    select.replaceChildren();
    if (!fixed) select.add(new Option("Пока не выбрал - нужна консультация", ""));
    for (const [key, tariff] of Object.entries(CLASSES)) {
      const group = document.createElement("optgroup");
      group.label = tariff.name;
      candidates.filter(car => car.cls === key).forEach(car => group.append(new Option(car.name, car.id)));
      if (group.children.length) select.append(group);
    }
    if (candidates.some(car => car.id === selected)) select.value = selected;
  }


  /* ---------- Mega menu ---------- */
  $$("[data-mega]").forEach(item => {
    const trigger = $("[data-mega-trigger]", item);
    const menu = $(".mega", item);
    const pointerHover = matchMedia("(hover: hover) and (pointer: fine)");
    let timer;

    function setOpen(open, instant = false) {
      clearTimeout(timer);
      item.toggleAttribute("data-instant", instant);
      item.classList.toggle("is-open", open);
      trigger.setAttribute("aria-expanded", String(open));
      menu.inert = !open;
    }

    item.addEventListener("mouseenter", () => {
      if (pointerHover.matches) setOpen(true);
    });
    item.addEventListener("mouseleave", () => {
      if (!pointerHover.matches || menu.contains(document.activeElement)) return;
      timer = setTimeout(() => setOpen(false), 140);
    });
    item.addEventListener("focusin", e => setOpen(true, e.target.matches(":focus-visible")));
    item.addEventListener("focusout", e => {
      if (!item.contains(e.relatedTarget)) setOpen(false, e.target.matches(":focus-visible"));
    });
    trigger.addEventListener("keydown", e => {
      if (e.key !== "ArrowDown") return;
      e.preventDefault();
      setOpen(true, true);
      $("a[href]", menu)?.focus();
    });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape" || !item.classList.contains("is-open")) return;
      if (item.contains(document.activeElement)) trigger.focus();
      setOpen(false, true);
    });
  });

  /* ---------- Mobile menu ---------- */
  const burger = $(".burger");
  const mobile = $("#mobile-menu");
  function setMenu(open, instant = false) {
    mobile.toggleAttribute("data-instant", instant);
    if (!open) burger.focus({ preventScroll: true });
    mobile.inert = !open;
    mobile.classList.toggle("is-open", open);
    mobile.setAttribute("aria-hidden", String(!open));
    burger.setAttribute("aria-expanded", String(open));
    root.classList.toggle("lock", open);
    if (open) $("[data-menu-close]", mobile).focus({ preventScroll: true });
  }

  if (mobile && burger) {
    burger.addEventListener("click", e => setMenu(true, e.detail === 0));
    mobile.addEventListener("click", e => {
      if (e.target.closest("[data-menu-close], a[href]")) setMenu(false, e.detail === 0);
    });
    mobile.addEventListener("keydown", e => {
      if (e.key === "Escape") setMenu(false, true);
      if (e.key !== "Tab") return;
      const f = $$("a[href], button:not([disabled])", mobile);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    matchMedia("(min-width: 1141px)").addEventListener("change", e => {
      if (e.matches && mobile.classList.contains("is-open")) setMenu(false, true);
    });
  }

  /* ---------- Inline films ---------- */
  // Основной формат - AV1 в WebM (в разы легче), запасной - H.264 в MP4 для браузеров без AV1.
  const av1 = document.createElement("video").canPlayType('video/webm; codecs="av01.0.08M.08"') === "probably";
  function setupLoop(video) {
    let webm = av1;
    const canAnimate = matchMedia("(prefers-reduced-motion: no-preference)");
    const isHomeFilm = Boolean(video.closest(".home-hero"));
    const mobileFilm = matchMedia(isHomeFilm ? "(max-width: 760px) and (orientation: portrait)" : "(max-width: 760px)");
    const portraitFilm = video.dataset.portraitSrc && matchMedia("(max-aspect-ratio: 3/4)");
    let inView = !("IntersectionObserver" in window);
    // Ролик не спорит за канал с текстом, шрифтами и картинками: до загрузки страницы видна обложка.
    // Если что-то на странице грузится долго (например, счетчик), больше трех секунд не ждем.
    let pageReady = document.readyState === "complete";
    const startFilm = () => { if (!pageReady) { pageReady = true; syncLoop(); } };

    function syncLoop() {
      if (!pageReady) return;
      const autoplay = canAnimate.matches && !navigator.connection?.saveData;
      if (!autoplay) video.classList.remove("is-ready");
      if (document.hidden || !inView || !autoplay) {
        video.pause();
        return;
      }
      let source = video.dataset.src;
      if (mobileFilm.matches && video.dataset.mobileSrc) source = video.dataset.mobileSrc;
      if (portraitFilm?.matches && !(isHomeFilm && mobileFilm.matches)) source = video.dataset.portraitSrc;
      if (webm) source = source.replace(/\.mp4(?=\?|$)/, ".webm");
      if (video.getAttribute("src") !== source) {
        video.classList.remove("is-ready");
        video.src = source;
      }
      video.play().catch(() => { /* The cover stays visible if autoplay is unavailable. */ });
    }

    video.addEventListener("playing", () => video.classList.add("is-ready"));
    video.addEventListener("error", () => {
      video.classList.remove("is-ready");
      // WebM не открылся (нет файла или декодера) - переключаемся на MP4.
      if (webm) {
        webm = false;
        syncLoop();
      }
    });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        syncLoop();
      }).observe(video.parentElement);
    }
    canAnimate.addEventListener("change", syncLoop);
    mobileFilm.addEventListener("change", syncLoop);
    portraitFilm?.addEventListener("change", syncLoop);
    navigator.connection?.addEventListener("change", syncLoop);
    document.addEventListener("visibilitychange", syncLoop);
    addEventListener("load", startFilm, { once: true });
    setTimeout(startFilm, 3000);
    video.addEventListener("tm:film", syncLoop);
    syncLoop();
  }
  const heroLoop = $("[data-hero-loop]");
  if (heroLoop) setupLoop(heroLoop);

  /* ---------- Enquiry dialog ---------- */
  const dlg = $("#dlg");
  let opener = null;

  function openDialog(trigger, animate) {
    opener = trigger;
    dlg.toggleAttribute("data-motion", animate && !matchMedia("(prefers-reduced-motion: reduce)").matches);
    dlg.showModal();
    root.classList.add("lock");
    dlg.scrollTop = 0;
    $("[data-title]", dlg).focus({ preventScroll: true });
  }

  function resetForms(scope) {
    $$("form[data-demo-form]", scope).forEach(f => {
      f.reset(); f.hidden = false;
      $$("[aria-invalid]", f).forEach(el => el.removeAttribute("aria-invalid"));
      const box = f.closest("[data-form-box]");
      const ok = box && $("[data-success]", box);
      if (ok) ok.hidden = true;
    });
  }

  let enquiryTrigger;
  const FUNNEL_TEXT = {
    rent: "Менеджер перезвонит, подберет машину под ваш тариф и график смен и пригласит в офис на выдачу.",
    buyout: "Менеджер перезвонит и расскажет о первом взносе, графике платежей и сроке выкупа выбранной машины."
  };
  function syncEnquiry() {
    const form = $("form", dlg);
    const select = form.elements.model;
    const fixedCar = byId(enquiryTrigger.dataset.car);
    const tariff = enquiryTrigger.dataset.tariff || fixedCar?.cls || "";
    const pool = fixedCar ? [fixedCar] : CARS.filter(car => !tariff || car.cls === tariff);
    const format = form.elements.format.value;
    const allowed = pool.filter(car => plansFor(car).some(plan => plan.format === format));
    fillModels(select, allowed, fixedCar?.id || select.value, Boolean(fixedCar));
    const car = byId(select.value);
    const plans = car ? plansFor(car).filter(p => p.format === format) : [];
    const plan = plans.find(p => p.key === enquiryTrigger.dataset.plan) || plans[0];
    form.elements.tariff.value = tariff || car?.cls || "";
    form.elements.schedule.value = enquiryTrigger.dataset.schedule || "";
    form.elements.plan.value = plan?.key || "";
    const cls = CLASSES[form.elements.tariff.value];
    if (!dlg.dataset.question) $("[data-dialog-text]", dlg).textContent = car && format === "rent"
      ? "Менеджер перезвонит, проверит, свободна ли эта машина, и согласует время осмотра в офисе."
      : enquiryTrigger.dataset.text || FUNNEL_TEXT[format];
    const heading = $("[data-title]", dlg);
    const funnelHeading = format === "buyout" ? "Заявка на выкуп" : "Заявка на аренду";
    if (car) heading.textContent = funnelHeading;
    else if (enquiryTrigger.dataset.heading) heading.textContent = enquiryTrigger.dataset.heading;
    else if (cls && format === "rent") heading.textContent = `Заявка на тариф «${cls.name}»`;
    else heading.textContent = funnelHeading;
    const context = $("[data-context]", dlg);
    context.replaceChildren();
    context.hidden = !cls && !car && !form.elements.schedule.value;
    if (context.hidden) return;
    if (car) {
      const photo = new Image();
      photo.src = siteUrl(car.img[0]); photo.alt = "";
      context.append(photo);
    }
    const box = document.createElement("div");
    const name = document.createElement("b");
    name.textContent = car ? car.name : `Тариф «${cls.name}»`;
    const details = document.createElement("span");
    details.textContent = [car && cls?.name, plan && `${plan.label} · ${money(plan.daily)} ₽/сутки${laterRate(plan)}`, form.elements.schedule.value].filter(Boolean).join(" · ");
    box.append(name, details);
    context.append(box);
  }

  function setupEnquiry(trigger) {
    resetForms(dlg);
    enquiryTrigger = trigger;
    const car = byId(trigger.dataset.car);
    // Аренда и выкуп - разные воронки: формат задает кнопка или страница, в форме его не переключают.
    let format = trigger.dataset.format || document.body.dataset.offerFormat || "rent";
    if (car && !plansFor(car).some(plan => plan.format === format)) format = car.rent ? "rent" : "buyout";
    dlg.dataset.funnel = format;
    const question = trigger.hasAttribute("data-enquiry-question");
    if (question) dlg.dataset.question = "1"; else delete dlg.dataset.question;
    $("[data-dialog-text]", dlg).textContent = question ? "Напишите вопрос и оставьте телефон. Менеджер перезвонит и ответит." : FUNNEL_TEXT[format];
    const short = question || trigger.hasAttribute("data-enquiry-short");
    $("[data-enquiry-options]", dlg).hidden = short;
    $("[data-enquiry-question]", dlg).hidden = !question;
    $("select[name=model]", dlg).value = "";
    $("input[name=format]", dlg).value = format;
    syncEnquiry();
    // Обратный звонок заказывают не ради аренды или выкупа: формат в заявке не указываем.
    if (trigger.hasAttribute("data-callback")) $("input[name=format]", dlg).value = "";
  }

  const gallery = $("[data-model-gallery]");
  if (gallery) {
    const car = byId(gallery.dataset.modelGallery);
    const thumbs = $$("[data-thumb]", gallery);
    const photo = $("[data-gallery-photo]", gallery);
    let index = 0;
    const show = next => {
      index = (next + thumbs.length) % thumbs.length;
      photo.src = siteUrl(car.img[index]);
      photo.alt = `${photo.alt.split(", фото ")[0]}, фото ${index + 1} из ${car.img.length}`;
      thumbs.forEach((thumb, i) => thumb.setAttribute("aria-current", String(i === index)));
    };
    gallery.addEventListener("click", e => {
      const thumb = e.target.closest("[data-thumb]");
      const nav = e.target.closest("[data-gal]");
      if (thumb) show(thumbs.indexOf(thumb));
      else if (nav) show(index + (nav.dataset.gal === "next" ? 1 : -1));
    });
    gallery.addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      show(index + (e.key === "ArrowRight" ? 1 : -1));
      thumbs[index].focus();
    });
  }


  if (dlg) {
    document.addEventListener("click", e => {
      const enq = e.target.closest("[data-enquiry]");
      if (enq) {
        e.preventDefault();
        const inMenu = mobile?.classList.contains("is-open");
        const keyboard = e.detail === 0;
        if (inMenu) setMenu(false, keyboard);
        const widget = enq.closest(".contact-widget");
        widget?.close();
        setupEnquiry(enq);
        openDialog(inMenu ? burger : widget ? $("[data-contact-launcher]") : enq, !keyboard);
      }
    });
    dlg.addEventListener("click", e => {
      if (e.target !== dlg && !e.target.closest("[data-close]")) return;
      if (e.detail === 0) dlg.removeAttribute("data-motion");
      dlg.close();
    });
    dlg.addEventListener("cancel", () => dlg.removeAttribute("data-motion"));
    dlg.addEventListener("change", e => {
      if (e.target.matches('select[name="model"]')) syncEnquiry();
    });
    dlg.addEventListener("close", () => {
      if (dlg.open) return;
      root.classList.remove("lock");
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    });
    dlg.addEventListener("keydown", e => {
      if (e.key !== "Tab") return;
      const fields = $$('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea, [tabindex]:not([tabindex="-1"])', dlg)
        .filter(el => el.getClientRects().length && !el.closest("[hidden]"));
      if (!fields.length) return;
      const first = fields[0], last = fields[fields.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement) || document.activeElement.matches("[data-title]"))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ---------- Forms (local only) ---------- */
  // Права принимаем российские, белорусские и киргизские: номер с плюсом и кодом +375, +996 или другой страны не переделываем в +7.
  const PHONE_GROUPS = { "375": [2, 3, 2, 2], "996": [3, 3, 3] };
  const isForeignPhone = v => { const d = v.replace(/\D/g, ""); return v.trim().startsWith("+") && Boolean(d) && !/^[78]/.test(d); };
  function maskForeign(d) {
    const code = Object.keys(PHONE_GROUPS).find(c => d.startsWith(c));
    if (!code) return "+" + d.slice(0, 15);
    let rest = d.slice(code.length), r = "+" + code;
    PHONE_GROUPS[code].forEach((len, i) => {
      const part = rest.slice(0, len); rest = rest.slice(len);
      if (part) r += i === 0 ? ` (${part}${part.length === len ? ")" : ""}` : (i === 1 ? " " : "-") + part;
    });
    return r;
  }
  function phoneValid(v) {
    const d = v.replace(/\D/g, "");
    if (!isForeignPhone(v)) return d.length === 11;
    const code = Object.keys(PHONE_GROUPS).find(c => d.startsWith(c));
    return code ? d.length === code.length + PHONE_GROUPS[code].reduce((a, b) => a + b, 0) : d.length >= 10 && d.length <= 15;
  }
  function maskPhone(v) {
    if (v.trim() === "+") return "+";
    if (isForeignPhone(v)) return maskForeign(v.replace(/\D/g, ""));
    let d = v.replace(/\D/g, "");
    if (!d) return "";
    if (d[0] === "8") d = "7" + d.slice(1);
    if (d[0] !== "7") d = "7" + d;
    d = d.slice(0, 11);
    let r = "+7";
    if (d.length > 1) r += " (" + d.slice(1, 4);
    if (d.length >= 4) r += ")";
    if (d.length > 4) r += " " + d.slice(4, 7);
    if (d.length > 7) r += "-" + d.slice(7, 9);
    if (d.length > 9) r += "-" + d.slice(9, 11);
    return r;
  }
  document.addEventListener("input", e => {
    const el = e.target;
    if (el.matches("input[type=tel]") && !(e.inputType || "").startsWith("delete")) el.value = maskPhone(el.value);
    if (el.hasAttribute("aria-invalid")) el.removeAttribute("aria-invalid");
  });
  document.addEventListener("change", e => { if (e.target.hasAttribute("aria-invalid")) e.target.removeAttribute("aria-invalid"); });

  function validate(form) {
    let firstBad = null;
    $$("[required]:not(:disabled)", form).forEach(el => {
      let ok = true;
      if (el.type === "checkbox") ok = el.checked;
      else if (el.type === "tel") ok = phoneValid(el.value);
      else ok = el.value.trim().length >= 2;
      if (ok) el.removeAttribute("aria-invalid");
      else { el.setAttribute("aria-invalid", "true"); firstBad = firstBad || el; }
    });
    if (firstBad) firstBad.focus();
    return !firstBad;
  }
  /* ---------- Отправка заявок ----------
     Заявка уходит на /api/leads сервера панели: там она сохраняется в CRM и пересылается в Telegram и CRM.
     На стенде без сервера (GitHub Pages) адрес отвечает 404, и форма ведет себя как демо. */
  const LEAD_URL = siteUrl("/api/leads");
  const UTM_KEY = "tm-utm";
  try {
    const params = new URLSearchParams(location.search);
    const utm = {};
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "yclid", "gclid"]) if (params.get(key)) utm[key] = params.get(key);
    const external = document.referrer && new URL(document.referrer).host !== location.host;
    if (Object.keys(utm).length || (external && !sessionStorage.getItem(UTM_KEY))) {
      sessionStorage.setItem(UTM_KEY, JSON.stringify({ utm, referrer: external ? document.referrer : "", landing: location.pathname }));
    }
  } catch (e) {}

  // Имя, телефон и переписка не попадают в записи Вебвизора при любых настройках счетчика.
  $$("form input, form textarea").forEach(field => field.classList.add("ym-disable-keys"));
  $("[data-contact-messages]")?.classList.add("ym-hide-content");

  // Поле-ловушка для ботов: человек его не видит и не заполняет.
  $$("form[data-demo-form], form[data-contact-details]").forEach(form => {
    const trap = document.createElement("input");
    Object.assign(trap, { type: "text", name: "website", tabIndex: -1, autocomplete: "off" });
    trap.setAttribute("aria-hidden", "true");
    trap.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0";
    form.append(trap);
  });

  function formTitle(form) {
    const dialog = form.closest("dialog");
    // Заголовок блока с формой, а не сообщения об успехе внутри него.
    const heading = dialog ? $("[data-title]", dialog) : form.closest("section, aside, .contact-chat")?.querySelector("h2, .contact-chat__title");
    return (form.elements.source?.value || heading?.textContent || document.title).trim().slice(0, 120);
  }

  // На стенде без сервера заявка остается в этом браузере: ее покажет демо-версия панели (panel-demo/ рядом со стендом).
  function keepDemoLead(body) {
    try {
      const list = JSON.parse(localStorage.getItem("tm-demo-leads") || "[]");
      list.push({ ...body, at: new Date().toISOString() });
      localStorage.setItem("tm-demo-leads", JSON.stringify(list.slice(-30)));
    } catch (e) {}
  }

  // Цель в Яндекс Метрике. Ждем, пока счетчик ее отправит, но недолго: дальше страница меняется на «Спасибо».
  // На стенде и после отказа от cookie счетчика нет, и функции тоже.
  const reachGoal = goal => new Promise(resolve => {
    if (!window.tmGoal) return resolve();
    setTimeout(resolve, 800);
    window.tmGoal(goal, resolve);
  });

  // Возвращает "sent", "demo" (на стенде нет сервера) или "error".
  async function sendLead(form, extra = {}) {
    const el = name => form.elements[name]?.value?.trim() || "";
    let first = {};
    try { first = JSON.parse(sessionStorage.getItem(UTM_KEY)) || {}; } catch (e) {}
    const body = {
      name: el("name"), phone: el("phone"), form: formTitle(form), page: location.pathname, title: document.title,
      car: el("model"), format: el("format"), tariff: el("tariff"), plan: el("plan"), schedule: el("schedule"), message: el("message"),
      utm: first.utm || {}, referrer: first.referrer || "", website: el("website"), consent: Boolean(form.elements.agree?.checked), ...extra
    };
    try {
      const response = await fetch(LEAD_URL, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        credentials: "omit", keepalive: true, signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined
      });
      if (response.ok) {
        await reachGoal("lead");
        return "sent";
      }
      if ([404, 405, 501].includes(response.status)) {
        keepDemoLead(body);
        return "demo";
      }
      return "error";
    } catch (e) {
      return "error";
    }
  }

  function showLeadError(form, show) {
    let note = $(".form__fail", form);
    if (!show) {
      if (note) note.hidden = true;
      return;
    }
    if (!note) {
      note = document.createElement("p");
      note.className = "form__fail";
      note.setAttribute("role", "alert");
      $('button[type="submit"]', form).before(note);
    }
    note.hidden = false;
    note.textContent = "Не удалось отправить заявку. Проверьте интернет и попробуйте еще раз или позвоните: +7 (495) 085-16-16.";
  }

  // На стенде без сервера честно говорим, что заявка никуда не ушла.
  const DEMO_NOTE = "Это демонстрационная копия сайта, отсюда заявки не уходят менеджеру. Позвоните: +7 (495) 085-16-16.";
  function markDemo(box) {
    const title = $("[data-success-title]", box);
    const text = $("[data-success] p", box);
    if (title) title.textContent = "Заявка не отправлена";
    if (text) text.textContent = DEMO_NOTE;
  }

  document.addEventListener("submit", async e => {
    const form = e.target.closest("form[data-demo-form]");
    if (!form) return;
    e.preventDefault();
    if (!validate(form) || form.dataset.sending) return;
    const box = form.closest("[data-form-box]");
    const ok = box && $("[data-success]", box);
    const button = $('button[type="submit"]', form);
    form.dataset.sending = "1";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    const result = await sendLead(form);
    if (result === "sent") {
      form.reset();
      location.assign(siteUrl("/thanks/"));
      return;
    }
    delete form.dataset.sending;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    showLeadError(form, result === "error");
    if (result === "error") return;
    if (box) markDemo(box);
    form.reset();
    if (ok) {
      form.hidden = true; ok.hidden = false;
      const t = $("[data-success-title]", ok); t && t.focus({ preventScroll: true });
    }
  });
  // Посетитель вернулся со страницы «Спасибо» кнопкой «Назад»: форма снова свободна.
  addEventListener("pageshow", e => {
    if (!e.persisted) return;
    $$("form[data-sending]").forEach(form => {
      delete form.dataset.sending;
      const button = $('button[type="submit"]', form);
      button.disabled = false;
      button.removeAttribute("aria-busy");
    });
    if (dlg?.open) dlg.close();
  });
  document.addEventListener("click", e => {
    const again = e.target.closest("[data-form-again]");
    if (!again) return;
    const box = again.closest("[data-form-box]");
    resetForms(box);
    $("input:not([type=hidden])", box).focus();
  });

  /* ---------- Keep the last three words together when they fit ---------- */
  function keepTextTail(paragraph) {
    const tail = paragraph.lastChild;
    if (tail?.nodeType !== Node.TEXT_NODE) return;
    const words = Array.from(tail.data.matchAll(/\S*[\p{L}\p{N}]\S*/gu));
    if (words.length < 3) return;
    const start = words.at(-3).index;
    if (start === 0 && tail === paragraph.firstChild) return;
    const phrase = document.createElement("span");
    phrase.className = "prose-tail";
    phrase.append(tail.splitText(start));
    paragraph.append(phrase);
  }
  $$("p:not(.eyebrow), .sec-head__side").forEach(keepTextTail);

  /* ---------- Split headings into words ---------- */
  function splitWords(el) {
    let wi = 0;
    const walk = node => {
      Array.from(node.childNodes).forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(" "); return; }
            const w = document.createElement("span"); w.className = "w";
            const s = document.createElement("span"); s.textContent = part; s.style.setProperty("--wi", wi++);
            w.append(s); frag.append(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== "BR") walk(n);
      });
    };
    walk(el);
  }
  if (!reduce) $$("[data-split]").forEach(splitWords);

  /* ---------- Stagger groups ---------- */
  $$("[data-stagger]").forEach(g => {
    const step = +(g.dataset.step || 90);
    Array.from(g.children).forEach((c, i) => {
      if (!c.hasAttribute("data-reveal")) c.setAttribute("data-reveal", g.dataset.stagger || "");
      c.style.setProperty("--d", i * step);
    });
  });

  /* ---------- Reveal on scroll ---------- */
  const revealEls = $$("[data-reveal], [data-split]");
  if (!reduce && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0 });
    revealEls.forEach(el => { if (el.hasAttribute("data-split-now")) setTimeout(() => el.classList.add("is-in"), 250); else io.observe(el); });
  } else revealEls.forEach(el => el.classList.add("is-in"));

  /* ---------- Count-up numbers ---------- */
  const counters = $$("[data-count]");
  if (!reduce && "IntersectionObserver" in window) {
    const fmtNum = (v, dec, separator) => dec ? v.toFixed(dec).replace(".", separator) : money(v);
    const cio = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        cio.unobserve(en.target);
        const el = en.target, end = parseFloat(el.dataset.count), dec = +(el.dataset.decimals || 0);
        const separator = el.dataset.decimalSeparator || ",";
        const t0 = performance.now(), dur = 1600;
        const tick = now => {
          const p = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(2, -10 * p);
          el.textContent = fmtNum(p === 1 ? end : end * e, dec, separator);
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }, { threshold: .4 });
    counters.forEach(el => { el.textContent = "0"; cio.observe(el); });
  }

  /* ---------- Parallax ---------- */
  const pEls = reduce ? [] : $$("[data-parallax]");
  if (pEls.length) scrollHandlers.push(() => {
    const vh = innerHeight;
    pEls.forEach(el => {
      const host = el.parentElement.getBoundingClientRect();
      if (host.bottom < -200 || host.top > vh + 200) return;
      const speed = parseFloat(el.dataset.parallax) || .15;
      const offset = (host.top + host.height / 2 - vh / 2) * -speed;
      el.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0) scale(${el.dataset.scale || 1.15})`;
    });
  });

  /* ---------- Sliders ---------- */
  $$("[data-slider]").forEach(sl => {
    const track = $(".slider__track", sl);
    if (!track) return;
    // drag to scroll with mouse
    let down = false, sx = 0, sl0 = 0, moved = false;
    track.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") return; down = true; moved = false; sx = e.clientX; sl0 = track.scrollLeft; });
    addEventListener("pointermove", e => {
      if (!down) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 5) { moved = true; track.style.scrollSnapType = "none"; track.scrollLeft = sl0 - dx; }
    });
    addEventListener("pointerup", () => { if (!down) return; down = false; track.style.scrollSnapType = ""; });
    track.addEventListener("click", e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    track.addEventListener("dragstart", e => e.preventDefault());
  });

  /* ---------- Card hover galleries ---------- */
  function bindCardGallery(card) {
    const media = $(".car-card__media", card);
    const imgs = media ? $$("img", media) : [];
    const dots = media ? $$(".car-card__dots i", media) : [];
    if (imgs.length < 2) return;
    let cur = 0;
    const set = i => {
      if (i === cur) return;
      imgs[cur].classList.remove("is-active"); dots[cur] && dots[cur].classList.remove("is-active");
      cur = i;
      if (imgs[cur].loading === "lazy") imgs[cur].loading = "eager";
      imgs[cur].classList.add("is-active"); dots[cur] && dots[cur].classList.add("is-active");
    };
    card.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      const r = media.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom) return;
      set(clamp(Math.floor((e.clientX - r.left) / r.width * imgs.length), 0, imgs.length - 1));
    });
    card.addEventListener("pointerleave", () => set(0));
  }
  $$(".car-card").forEach(bindCardGallery);

  /* ---------- FAQ smooth accordion ---------- */
  $$(".faq details").forEach(d => {
    const s = $("summary", d), body = $(".faq__body", d);
    if (!s || !body || reduce || !body.animate) return;
    let anim = null;
    s.addEventListener("click", e => {
      e.preventDefault();
      if (anim) anim.cancel();
      if (d.open) {
        anim = body.animate({ height: [`${body.offsetHeight}px`, "0px"], opacity: [1, 0] }, { duration: 380, easing: "cubic-bezier(.22,.8,.2,1)" });
        anim.onfinish = () => { d.open = false; anim = null; };
      } else {
        d.open = true;
        anim = body.animate({ height: ["0px", `${body.offsetHeight}px`], opacity: [0, 1] }, { duration: 480, easing: "cubic-bezier(.16,1,.3,1)" });
        anim.onfinish = () => { anim = null; };
      }
    });
  });

  /* ---------- SEO text expand ---------- */
  $$("[data-seo-toggle]").forEach(btn => {
    const clip = document.getElementById(btn.getAttribute("aria-controls"));
    if (!clip) return;
    btn.addEventListener("click", () => {
      const open = !clip.classList.contains("is-open");
      clip.classList.toggle("is-open", open);
      clip.style.maxHeight = open ? `${clip.scrollHeight + 40}px` : "";
      btn.setAttribute("aria-expanded", String(open));
      $("[data-label]", btn).textContent = open ? "Свернуть" : "Читать полностью";
    });
  });

  /* ---------- Калькулятор дохода ---------- */
  const calc = $("[data-calc]");
  if (calc) {
    const car = byId(calc.dataset.model);
    const choice = $("[data-calc-plan]", calc);
    const buttons = $$(".seg [data-tariff]", calc);
    const days = $("[name=days]", calc), hours = $("[name=hours]", calc);
    const cta = $("[data-calc-cta]", calc);
    let tariff = car?.cls || "comfort";
    function update() {
      const plan = car ? plansFor(car).find(p => p.key === choice.value) : null;
      for (const [key, value] of Object.entries({
        days: days.value, hours: hours.value, tariff: CLASSES[tariff].name,
        shift: `${money(earnings(tariff, 1, Number(hours.value)))} ₽`,
        week: money(earnings(tariff, Number(days.value), Number(hours.value))),
        month: money(window.TAXI_MONTH(earnings(tariff, Number(days.value), Number(hours.value))))
      })) $(`[data-out="${key}"]`, calc).textContent = value;
      buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tariff === tariff)));
      [days, hours].forEach(setRangeFill);
      cta.dataset.tariff = tariff;
      cta.dataset.format = plan?.format || "rent";
      cta.dataset.schedule = `${days.value} ${plural(+days.value, ["смена", "смены", "смен"])} в неделю по ${hours.value} ч`;
      if (plan) {
        $('[data-out="rate"]', calc).textContent = `${money(plan.daily)} ₽/сутки${laterRate(plan)}`;
        cta.dataset.plan = plan.key;
        $("[data-calc-label]", cta).textContent = plan.format === "rent" ? "Заявка на аренду" : "Заявка на выкуп";
        syncPlan(plan);
      }
    }
    // Выбранная в калькуляторе программа доходит до всех кнопок заявки на странице и до нижней плашки.
    function syncPlan(plan) {
      $$(`[data-enquiry][data-car="${car.id}"]`).forEach(button => {
        if (button.dataset.format === plan.format) button.dataset.plan = plan.key;
      });
      const price = $(".float-cta__price");
      if (!price) return;
      const plans = plansFor(car).filter(p => p.format === plan.format);
      const rate = document.createElement("b");
      rate.textContent = `${money(plan.daily)} ₽/сутки`;
      price.replaceChildren(`${car.name} · `, rate, plans.length > 1 || laterRate(plan) ? ` · ${plan.label.split(" · ").pop().replace(/^Выкуп на /, "на ")}` : "");
    }
    buttons.forEach(button => button.addEventListener("click", () => { tariff = button.dataset.tariff; update(); }));
    [days, hours].forEach(input => input.addEventListener("input", update));
    choice?.addEventListener("change", update);
    update();
  }

  /* ---------- Подбор по формату, тарифу и графику ---------- */
  const quiz = $("[data-quiz]");
  if (quiz) {
    const intro = $("[data-quiz-intro]", quiz);
    const start = $("[data-quiz-start]", intro);
    const form = $("[data-quiz-form]", quiz);
    const steps = $$("[data-quiz-step]", form);
    const result = $("[data-quiz-result]", quiz);
    const contact = $("form[data-demo-form]", result);
    const photo = $("[data-quiz-photo]", quiz);
    const days = form.elements.days;
    const tariffs = $$('input[name="tariff"]', form);
    let step = 0;
    const showCar = car => {
      const image = $("img", photo);
      image.src = siteUrl(car.img[0]);
      image.alt = `${car.name} из парка Таксимании`;
      $("figcaption strong", photo).textContent = car.name;
      $("figcaption span", photo).textContent = `Тариф «${CLASSES[car.cls].name}»`;
    };
    const updateClasses = () => {
      for (const radio of tariffs) {
        radio.disabled = !bestOffer(radio.value, form.elements.format.value);
        radio.closest("label").hidden = radio.disabled;
      }
      if (!tariffs.some(radio => radio.checked && !radio.disabled)) tariffs.find(radio => !radio.disabled).checked = true;
    };
    const go = next => {
      step = next;
      intro.hidden = true;
      form.hidden = false;
      result.hidden = true;
      steps.forEach((panel, i) => { panel.hidden = i !== step; });
      $("[data-quiz-progress]", form).textContent = `Шаг ${step + 1} из 3`;
      $("progress", form).value = step + 1;
      $("[data-quiz-back]", form).hidden = step === 0;
      $("[data-quiz-next]", form).textContent = step === 2 ? "Подобрать машину" : "Далее";
      $("legend", steps[step]).focus({ preventScroll: true });
    };
    days.addEventListener("input", () => {
      $("[data-quiz-days]", form).textContent = days.value;
      setRangeFill(days);
    });
    form.addEventListener("submit", e => {
      e.preventDefault();
      updateClasses();
      if (step < 2) { go(step + 1); return; }
      const tariff = form.elements.tariff.value, format = form.elements.format.value;
      const { car, plan } = bestOffer(tariff, format);
      const total = earnings(tariff, Number(days.value), 10);
      const schedule = `${days.value} ${plural(+days.value, ["смена", "смены", "смен"])} в неделю по 10 ч`;
      $("[data-quiz-name]", result).textContent = car.name;
      $("[data-quiz-link]", result).href = siteUrl(window.TAXI_MODEL_URL(car, format));
      const summary = $("[data-quiz-summary]", result);
      summary.textContent = `${CLASSES[tariff].name} · ${plan.label}. ${schedule}.`;
      keepTextTail(summary);
      const later = document.createElement("small");
      if (plan.laterDaily && plan.laterDaily !== plan.daily) later.textContent = `со 2-й недели ${money(plan.laterDaily)} ₽`;
      $("[data-quiz-price]", result).replaceChildren(`${money(plan.daily)} ₽`, later);
      $("[data-quiz-income]", result).textContent = `≈ ${money(total)} ₽`;
      resetForms(result);
      for (const [name, value] of Object.entries({ model: car.id, tariff, format, plan: plan.key, schedule })) {
        contact.elements[name].value = value;
      }
      showCar(car);
      form.hidden = true;
      result.hidden = false;
      $("[data-quiz-name]", result).focus({ preventScroll: true });
    });
    $("[data-quiz-back]", quiz).addEventListener("click", () => go(step - 1));
    $("[data-quiz-edit]", result).addEventListener("click", () => {
      showCar(byId(photo.dataset.quizPhoto));
      go(0);
    });
    start.hidden = false;
    start.addEventListener("click", () => go(0));
  }


  /* ---------- Floating CTA ---------- */
  const float = $(".float-cta");
  if (float) {
    const header = $(".header");
    const heroAction = $("main > section:first-child .btn");
    const blockers = $$("[data-hide-float]");

    function updateFloat() {
      const headerBottom = header.getBoundingClientRect().bottom;
      const heroActionPassed = heroAction
        ? heroAction.getBoundingClientRect().bottom <= headerBottom
        : scrollY >= headerBottom + 32;
      const dockTop = innerHeight - float.offsetHeight - 24;
      const dockBlocked = blockers.some(section => {
        const box = section.getBoundingClientRect();
        return box.top < innerHeight && box.bottom > dockTop;
      });
      const show = scrollY > 0 && heroActionPassed && !dockBlocked;
      float.classList.toggle("is-visible", show);
      float.inert = !show;
    }

    scrollHandlers.push(updateFloat);
    onScroll();
  }

  /* ---------- Cookie ----------
     Ответ хранится в этом браузере, повторно плашка не появляется. */
  const cookieNote = $("[data-cookie-note]");
  if (cookieNote && !/\/(site-)?preview\//.test(location.pathname)) {
    let seen = null;
    try { seen = localStorage.getItem("tm-cookie"); } catch (e) {}
    const show = visible => {
      cookieNote.hidden = !visible;
      document.documentElement.classList.toggle("has-cookie-note", visible);
    };
    show(!seen);
    $("button", cookieNote).addEventListener("click", () => {
      try { localStorage.setItem("tm-cookie", "yes"); } catch (e) {}
      show(false);
    });
  }

  /* ---------- Contact widget ---------- */
  const contact = $("#contact-widget");
  const contactLauncher = $("[data-contact-launcher]");
  if (contact && contactLauncher) {
    const homeHero = $(".home-hero");
    const options = $("[data-contact-options]", contact);
    const conversation = $("[data-contact-conversation]", contact);
    const chatButton = $("[data-contact-chat]", contact);
    const thread = $("[data-contact-thread]", contact);
    const messages = $("[data-contact-messages]", contact);
    const typing = $("[data-contact-typing]", contact);
    const details = $("[data-contact-details]", contact);
    const confirmation = $("[data-contact-confirmation]", contact);
    const form = $("[data-contact-form]", contact);
    const input = form.elements.message;
    const send = $('button[type="submit"]', form);
    const storageKey = "taximania.chat.preview";
    const viewport = window.visualViewport;
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let history = [], replyAfter = null, detailsSubmitted = false, reply;

    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey));
      const savedMessages = Array.isArray(saved) ? saved : saved?.messages;
      if (Array.isArray(savedMessages)) history = savedMessages.filter(message => typeof message === "string").slice(-30);
      if (history.length) {
        replyAfter = Number.isInteger(saved?.replyAfter) ? clamp(saved.replyAfter, 0, history.length) : history.length;
        detailsSubmitted = saved?.detailsSubmitted === true;
      }
    } catch { /* The chat can still be previewed if storage is unavailable. */ }

    function saveConversation() {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ messages: history, replyAfter, detailsSubmitted }));
      } catch { /* The current conversation stays available until the page is closed. */ }
    }

    function addMessage(text, outgoing = false) {
      const bubble = document.createElement("p");
      bubble.className = "contact-chat__bubble";
      if (outgoing) bubble.classList.add("contact-chat__bubble--outgoing");
      bubble.textContent = text;
      typing.before(bubble);
      return bubble;
    }

    function showReply() {
      reply = addMessage("Спасибо, записали ваш вопрос. Как к вам обращаться и на какой номер перезвонить?");
      details.hidden = detailsSubmitted;
      confirmation.hidden = !detailsSubmitted;
    }

    function scrollThread(toReply = false) {
      if (conversation.hidden || !contact.open) return;
      if (toReply && reply) {
        thread.scrollTop += reply.getBoundingClientRect().top - thread.getBoundingClientRect().top - 12;
      } else {
        thread.scrollTop = thread.scrollHeight;
      }
    }

    function setView(chat, animate = false) {
      contact.toggleAttribute("data-chat-open", chat);
      contact.toggleAttribute("data-view-motion", animate && !reduceMotion.matches);
      contact.setAttribute("aria-labelledby", chat ? "contact-chat-title" : "contact-widget-title");
      options.hidden = chat;
      conversation.hidden = !chat;
      if (chat) scrollThread(!details.hidden);
    }

    function syncPosition() {
      if (!contact.open || !viewport) return;
      const offset = Math.max(0, innerHeight - viewport.height - viewport.offsetTop);
      contact.style.setProperty("--contact-keyboard-offset", offset + "px");
    }

    if (replyAfter === 0) showReply();
    history.forEach((text, index) => {
      addMessage(text, true);
      if (index + 1 === replyAfter) showReply();
    });

    function updateContactLauncher() {
      contactLauncher.hidden = homeHero ? homeHero.getBoundingClientRect().bottom > 0 : scrollY <= 0;
    }

    scrollHandlers.push(updateContactLauncher);
    updateContactLauncher();

    contactLauncher.addEventListener("click", event => {
      setView(false);
      contact.toggleAttribute("data-motion", event.detail > 0 && !reduceMotion.matches);
      contact.showModal();
      root.classList.add("lock");
      contactLauncher.setAttribute("aria-expanded", "true");
      syncPosition();
    });

    chatButton.addEventListener("click", event => {
      setView(true, event.detail > 0);
      const target = matchMedia("(pointer: coarse)").matches ? $("#contact-chat-title") : input;
      target.focus({ preventScroll: true });
    });
    $("[data-contact-back]", contact).addEventListener("click", event => {
      setView(false, event.detail > 0);
      chatButton.focus({ preventScroll: true });
    });
    contact.addEventListener("click", event => {
      if (event.target !== contact && !event.target.closest("[data-contact-close]")) return;
      if (event.detail === 0) contact.removeAttribute("data-motion");
      contact.close();
    });
    contact.addEventListener("cancel", () => contact.removeAttribute("data-motion"));
    contact.addEventListener("close", () => {
      if (contact.open) return;
      contactLauncher.setAttribute("aria-expanded", "false");
      if (dlg?.open) return; // из окна связи открыли форму звонка
      root.classList.remove("lock");
      contactLauncher.focus({ preventScroll: true });
    });

    input.addEventListener("input", () => { send.disabled = !input.value.trim(); });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const message = input.value.trim().slice(0, input.maxLength);
      if (!message) return;

      history.push(message);
      addMessage(message, true);
      if (history.length > 30) {
        history.shift();
        $(".contact-chat__bubble--outgoing", messages).remove();
        if (replyAfter !== null) replyAfter = Math.max(0, replyAfter - 1);
      }
      saveConversation();
      input.value = "";
      send.disabled = true;
      input.focus({ preventScroll: true });

      if (replyAfter === null && typing.hidden) {
        typing.hidden = false;
        setTimeout(() => {
          typing.hidden = true;
          replyAfter = history.length;
          showReply();
          saveConversation();
          scrollThread(true);
        }, 1200);
      }
      scrollThread();
    });

    details.addEventListener("submit", async event => {
      event.preventDefault();
      if (detailsSubmitted || !validate(details) || details.dataset.sending) return;

      details.dataset.sending = "1";
      const result = await sendLead(details, { form: "Чат на сайте", message: history.join("\n").slice(0, 2000) });
      delete details.dataset.sending;
      showLeadError(details, result === "error");
      if (result === "error") return;
      if (result === "demo") confirmation.textContent = DEMO_NOTE;
      detailsSubmitted = true;
      details.reset();
      details.hidden = true;
      confirmation.hidden = false;
      saveConversation();
      confirmation.focus({ preventScroll: true });
      scrollThread();
    });

    viewport?.addEventListener("resize", syncPosition);
    viewport?.addEventListener("scroll", syncPosition);
  }

  /* ---------- Фильтры и сортировка внутри выбранного тарифа ---------- */
  const grid = $("#catalog-grid");
  if (grid) {
    const cards = $$(".car-card", grid);
    const promo = $("[data-promo]", grid);
    const empty = $("#catalog-empty");
    const sort = $("#sort");
    const params = new URLSearchParams(location.search);
    const defaults = { body: "all", fuel: "all", sort: "cheap" };
    const filterValues = {
      body: new Set(["sedan", "crossover"]),
      fuel: new Set(["electro"]),
      sort: new Set(["expensive"])
    };
    const state = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const value = params.get(key);
      if (filterValues[key].has(value)) state[key] = value;
    }
    // Ролик в шапке под выбранный кузов или тип двигателя (варианты задает сборка в data-variants).
    const film = $("[data-hero-loop][data-variants]");
    const variants = film ? JSON.parse(film.dataset.variants) : null;
    // Пути в вариантах от корня сайта, как в сборке; на странице к ним нужен тот же префикс, что у data-src.
    const prefix = film ? film.dataset.src.slice(0, film.dataset.src.indexOf("assets/")) : "";
    function showFilm(key) {
      const next = variants && (variants[key] || variants.all);
      if (!next || film.dataset.src === prefix + next.src) return;
      Object.assign(film.dataset, { src: prefix + next.src, portraitSrc: prefix + next.portraitSrc });
      const picture = film.parentElement.querySelector("picture");
      $("img", picture).src = prefix + next.poster;
      const portrait = $('source[media="(max-aspect-ratio: 3/4)"]', picture);
      if (portrait) portrait.srcset = prefix + next.portraitPoster;
      film.dispatchEvent(new Event("tm:film"));
    }
    function apply(scroll = false) {
      const list = cards.filter(card =>
        (state.body === "all" || state.body === card.dataset.body) &&
        (state.fuel === "all" || state.fuel === card.dataset.fuel));
      const sortPrice = card => Number(card.dataset.price);
      list.sort((a, b) => state.sort === "expensive" ? sortPrice(b) - sortPrice(a) : sortPrice(a) - sortPrice(b));
      grid.replaceChildren(...list);
      if (promo && list.length) grid.append(promo);
      empty.hidden = list.length > 0;
      $("#catalog-count").innerHTML = `В каталоге <b>${list.length} ${plural(list.length, ["модель", "модели", "моделей"])}</b>`;
      $$("[data-filter]").forEach(b => b.setAttribute("aria-pressed", String(state[b.dataset.filter] === b.dataset.value)));
      sort.value = state.sort;
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(state)) if (value !== defaults[key]) query.set(key, value);
      const suffix = query.size ? "?" + query : "";
      $$("[data-reset]").filter(button => !empty.contains(button)).forEach(button => { button.hidden = !suffix; });
      for (const link of $$("[data-catalog-link]")) {
        const target = new URL(link.href);
        target.search = suffix;
        target.hash = "catalog";
        link.href = target;
      }
      history.replaceState(null, "", location.pathname + suffix + location.hash);
      showFilm(state.fuel !== "all" ? state.fuel : state.body);
      if (scroll) $("#catalog").scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    }
    document.addEventListener("click", e => {
      const button = e.target.closest("[data-filter]");
      if (button && filterValues[button.dataset.filter]?.has(button.dataset.value)) {
        const { filter, value, toggle } = button.dataset;
        state[filter] = state[filter] === value && toggle !== "false" ? "all" : value;
        apply(button.hasAttribute("data-scroll"));
      } else if (e.target.closest("[data-reset]")) { Object.assign(state, defaults); apply(true); }
    });
    sort.addEventListener("change", () => { state.sort = sort.value; apply(); });
    apply();
  }
})();

