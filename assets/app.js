(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  // Ключ сайта: из него и пароля админов получается пароль их аккаунтов в Supabase.
  const SALT = CFG.siteKey || "";
  // Приставка для памяти браузера. У всех сайтов на azastorm1.github.io память общая,
  // поэтому у каждого альбома своя приставка, иначе они путали бы вход и оформление.
  const KEY = CFG.storagePrefix || "as";
  const COUPLE = CFG.couple || {};
  const ADDED = CFG.added || {};
  const BUCKET = "photos";
  const $ = (id) => document.getElementById(id);

  /* ---------- helpers ---------- */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== "list") el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  const ICONS = {
    heart: '<path d="M12 20.5s-7.6-4.7-9.4-9.3C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.4 4.4 6.7-1.8 4.6-9.4 9.3-9.4 9.3z"/>',
    comment: '<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z"/>',
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    play: '<path d="M8 5.5v13l11-6.5z"/>',
    lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  };
  function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name];
    return s;
  }

  const enc = new TextEncoder();
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  const norm = (s) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");

  function parseDate(s) {
    const parts = String(s).trim().split(/\D+/).filter(Boolean);
    let d, m, y;
    if (parts.length === 1 && parts[0].length === 8) {
      [d, m, y] = [parts[0].slice(0, 2), parts[0].slice(2, 4), parts[0].slice(4)];
    } else if (parts.length === 3) {
      [d, m, y] = parts;
    } else return null;
    d = +d; m = +m; y = +y;
    if (y < 100) y += y > 30 ? 1900 : 2000;
    if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100)) return null;
    return `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`;
  }

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function plural(n, one, few, many) {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  }

  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const dayLabel = (d) => `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`;

  function ago(iso) {
    const d = new Date(iso);
    const s = (Date.now() - d.getTime()) / 1000;
    if (s < 60) return "только что";
    if (s < 3600) return `${Math.floor(s / 60)} мин назад`;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (d.getTime() >= today) return `${Math.floor(s / 3600)} ч назад`;
    if (d.getTime() >= today - 86400000) return "вчера";
    return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}` + (d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : "");
  }

  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => t.classList.remove("show"), ms);
  }

  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
    del: (k) => { try { localStorage.removeItem(k); } catch {} },
  };
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
    del: (k) => { try { sessionStorage.removeItem(k); } catch {} },
  };

  /* ---------- Supabase ---------- */

  const configured = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase);
  const sb = configured
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: `${KEY}-auth` },
    })
    : null;
  const check = ({ error }) => { if (error) throw error; };
  const coupleName = (email) => Object.keys(COUPLE).find((n) => COUPLE[n] === email) || "";

  async function currentSession() {
    const { data } = await sb.auth.getSession();
    return (data && data.session) || null;
  }

  // Фото лежат в закрытом хранилище и открываются по ссылкам, которые живут неделю.
  // Ссылки запоминаются, чтобы браузер брал уже скачанные фото из кэша.
  const TTL = 7 * 86400;
  let urlCache = {};
  try { urlCache = JSON.parse(ls.get(`${KEY}-urls`) || "{}") || {}; } catch {}
  function saveUrlCache() {
    const now = Date.now();
    for (const k of Object.keys(urlCache)) if (urlCache[k].exp < now) delete urlCache[k];
    ls.set(`${KEY}-urls`, JSON.stringify(urlCache));
  }
  async function sign(paths) {
    const now = Date.now();
    const need = [...new Set(paths.filter((p) => p && !(urlCache[p] && urlCache[p].exp > now + 3600e3)))];
    if (need.length) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(need, TTL);
      if (error) throw error;
      for (const r of data) if (r.signedUrl) urlCache[r.path] = { url: r.signedUrl, exp: now + TTL * 1000 };
      saveUrlCache();
    }
    return paths.map((p) => (p && urlCache[p] ? urlCache[p].url : ""));
  }

  /* ---------- state ---------- */

  let me = null; // { id, name, couple }
  let photos = [];   // то, что показано на открытой вкладке
  let allItems = []; // все фото и видео, которые этому человеку можно видеть
  let view = "photos"; // вкладка: "photos", "videos" или "private"
  let closeOk = false; // можно в «Приватное»: Мухаммад, Эмина или гость, ответивший на вопросы
  let videoPlaying = false;
  const people = new Map(); // user_id → { name, email }; читать могут только Мухаммад и Эмина
  let lastLoad = 0;
  let appOpen = false;

  /* ---------- gate: guests by name, admins by password ---------- */

  // Гость пишет имя и сразу попадает в альбом. Мухаммад и Эмина нажимают «Мы Мухаммад и Эмина»
  // и вводят пароль админов (одна попытка). Из пароля получается пароль их аккаунта
  // в Supabase, поэтому проверяет его сервер, а в коде сайта его нет.
  const QUIZ = CFG.quiz || [];
  const YES = ["Верно! ❤️", "Правильно 😍", "Да! 🥰", "Конечно 💞"];

  function gateScreen() {
    $("steps").hidden = true;
    const box = $("gate-body");
    box.textContent = "";
    return box;
  }

  function setMood(el, text, kind) {
    el.textContent = text;
    el.className = "mood " + (kind || "");
  }

  function shake(id = "gate-card") {
    const card = $(id);
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  }

  function savedGuest() {
    try { return JSON.parse(ls.get(`${KEY}-guest`) || "null"); } catch { return null; }
  }

  let kickTimer = 0;
  function showWelcome(note) {
    clearTimeout(kickTimer);
    const box = gateScreen();
    const saved = savedGuest() || {};
    const name = h("input", { type: "text", autocomplete: "name", maxLength: 40, placeholder: "Как вас зовут", value: saved.name || "" });
    const mood = h("p", { class: "mood", role: "status" });
    const btn = h("button", { type: "submit", class: "btn btn-primary btn-wide" }, "Войти в альбом");
    const form = h("form", { class: "guest-form", novalidate: true },
      h("label", { class: "field" }, h("span", {}, "Имя"), name),
      btn);
    name.addEventListener("input", () => name.classList.remove("bad"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = name.value.trim().replace(/\s+/g, " ");
      name.classList.toggle("bad", !n);
      if (!n) {
        setMood(mood, "Напишите своё имя", "no");
        shake();
        return;
      }
      btn.disabled = true;
      setMood(mood, "Входим…");
      try {
        await guestLogin(n);
        ls.set(`${KEY}-guest`, JSON.stringify({ name: n }));
        await enterApp();
      } catch (err) {
        console.error(err);
        btn.disabled = false;
        setMood(mood, "Не получилось войти. Проверьте интернет и попробуйте ещё раз.", "no");
      }
    });
    box.append(
      h("h2", {}, "Добро пожаловать в наш альбом"),
      h("p", { class: "sub" }, "Представьтесь, чтобы ставить лайки и писать комментарии"),
      form, mood,
      h("button", { type: "button", class: "link gate-switch", onclick: () => showAdmin() }, `Мы ${Object.keys(COUPLE).join(" и ")} →`),
    );
    if (note) {
      setMood(mood, note, "no");
      shake();
    }
  }

  async function guestLogin(name) {
    let session = await currentSession();
    if (session && !session.user.is_anonymous) {
      // выходим только на этом устройстве, чтобы не выкинуть Мухаммада или Эмину на других
      await sb.auth.signOut({ scope: "local" });
      session = null;
    }
    if (!session) {
      const { data, error } = await sb.auth.signInAnonymously();
      if (error) throw error;
      session = data.session;
    }
    check(await sb.from("people").upsert({
      user_id: session.user.id, name, last_seen: new Date().toISOString(),
    }));
  }

  // Вход админов: только пароль. known — уже вошедший на этом устройстве (Мухаммад или Эмина).
  function showAdmin(known) {
    clearTimeout(kickTimer);
    const box = gateScreen();
    const names = Object.keys(COUPLE);
    let who = known || (names.includes(ls.get(`${KEY}-who`)) ? ls.get(`${KEY}-who`) : "");
    const whoBtns = names.map((n) => h("button", {
      type: "button", class: "who-btn", "aria-pressed": String(n === who),
      onclick: () => {
        who = n;
        for (const b of whoBtns) b.setAttribute("aria-pressed", String(b.textContent === n));
        mood.textContent = "";
        input.focus({ preventScroll: true });
      },
    }, n));
    const input = h("input", {
      type: "password", autocomplete: "current-password", autocapitalize: "off",
      maxLength: 100, placeholder: "Пароль", "aria-label": "Пароль админов",
    });
    const eye = h("button", { type: "button", class: "pw-eye" }, "Показать");
    eye.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      eye.textContent = show ? "Скрыть" : "Показать";
      input.focus({ preventScroll: true });
    });
    const btn = h("button", { type: "submit", class: "btn btn-primary btn-wide" }, "Войти");
    const mood = h("p", { class: "mood", role: "status" });
    const form = h("form", { class: "guest-form", novalidate: true },
      known ? null : h("div", { class: "who", role: "group", "aria-label": "Кто заходит" }, whoBtns),
      h("div", { class: "field" }, h("span", {}, "Пароль админов"), h("div", { class: "pw-wrap" }, input, eye)),
      btn);
    input.addEventListener("input", () => input.classList.remove("bad"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      const pw = input.value.trim();
      if (!who) {
        setMood(mood, "Выберите, кто заходит", "no");
        shake();
        return;
      }
      if (!pw) {
        input.classList.add("bad");
        setMood(mood, "Введите пароль", "no");
        shake();
        return;
      }
      btn.disabled = true;
      input.readOnly = true;
      setMood(mood, "Проверяю…");
      try {
        await enterAsCouple(who, pw);
      } catch (err) {
        console.error(err);
        if (err && (err.code === "invalid_credentials" || /invalid login credentials/i.test(err.message || ""))) {
          // одна попытка: неверный пароль — обратно на первый экран
          input.classList.add("bad");
          setMood(mood, "Неверный пароль 💔", "no");
          shake();
          kickTimer = setTimeout(() => showWelcome("Неверный пароль 💔 Вход закрыт."), 1200);
          return;
        }
        btn.disabled = false;
        input.readOnly = false;
        setMood(mood, err && err.status === 429
          ? "Слишком много попыток. Подождите пару минут и попробуйте снова."
          : "Не получилось войти. Проверьте интернет и попробуйте ещё раз.", "no");
      }
    });
    box.append(
      h("h2", {}, known ? `Привет, ${known} ❤️` : "Вход для админов"),
      h("p", { class: "sub" }, "Введите пароль. Попытка одна."),
      form, mood,
      h("button", { type: "button", class: "link gate-switch", onclick: () => showWelcome() }, "← Назад"),
    );
    setTimeout(() => (who ? input : whoBtns[0]).focus({ preventScroll: true }), 50);
  }

  async function enterAsCouple(name, pw) {
    const password = await sha(`${SALT}:admin:${pw}`);
    const { data, error } = await sb.auth.signInWithPassword({ email: COUPLE[name], password });
    if (error) throw error;
    ls.set(`${KEY}-who`, name);
    check(await sb.from("people").upsert({
      user_id: data.user.id, name, email: COUPLE[name], last_seen: new Date().toISOString(),
    }));
    ss.set(`${KEY}-gate`, "1");
    await enterApp();
  }

  async function enterApp() {
    const session = await currentSession();
    if (!session) return showWelcome();
    const u = session.user;
    const name = coupleName(u.email);
    if (name) {
      me = { id: u.id, name, couple: true };
    } else {
      const { data, error } = await sb.from("people").select("name").eq("user_id", u.id).maybeSingle();
      if (error) throw error;
      if (!data) return showWelcome();
      me = { id: u.id, name: data.name, couple: false };
      sb.from("people").update({ last_seen: new Date().toISOString() }).eq("user_id", u.id).then(() => {});
    }
    openApp();
  }

  /* ---------- album ---------- */

  function openApp() {
    appOpen = true;
    const gate = $("gate");
    gate.classList.add("leaving");
    setTimeout(() => { gate.hidden = true; }, 650);
    $("app").hidden = false;
    document.body.classList.toggle("is-couple", me.couple);
    $("add-btn").hidden = !me.couple;
    $("music-change-2").hidden = !me.couple;
    $("theme-btn").hidden = !me.couple;
    $("theme-btn-2").hidden = !me.couple;
    $("me-line").textContent = `Вы вошли как ${me.name}`;
    view = "photos";
    closeOk = me.couple;
    renderTabs();
    if (!me.couple) loadCloseState();
    renderTogether();
    initTheme();
    initMusic();
    loadPhotos();
    ytKey = "";
    if (me.couple) {
      loadPeople();
      loadYtKey().catch((e) => console.error(e));
    }
  }

  function renderTogether() {
    const el = $("together");
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(CFG.startDate || "");
    el.hidden = false;
    if (!m) { el.textContent = CFG.together || ""; el.hidden = !el.textContent; return; }
    const start = new Date(+m[1], +m[2] - 1, +m[3]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((today - start) / 86400000);
    el.textContent = days >= 0
      ? `вместе уже ${days} ${plural(days, "день", "дня", "дней")} · с ${dayLabel(start)}`
      : `вместе с ${dayLabel(start)}`;
  }

  async function loadPeople() {
    const { data, error } = await sb.from("people").select("user_id, name, email");
    if (error) { console.error(error); return; }
    for (const r of data) people.set(r.user_id, r);
  }

  function toPhoto(r, thumbUrl) {
    return {
      id: r.id, full_path: r.full_path, thumb_path: r.thumb_path,
      caption: r.caption || "", author: r.author || "", music: r.music || null,
      width: r.width, height: r.height, created_at: r.created_at, thumbUrl,
      kind: r.kind === "video" ? "video" : "photo", private: !!r.private, duration: r.duration || 0,
      likeCount: (r.likes && r.likes[0] && r.likes[0].count) || 0,
      commentCount: (r.comments && r.comments[0] && r.comments[0].count) || 0,
    };
  }

  async function loadPhotos() {
    const g = $("gallery");
    if (!allItems.length) {
      g.textContent = "";
      g.append(h("p", { class: "loading" }, "Загружаю…"));
    }
    try {
      const { data, error } = await sb.from("photos")
        .select("*, likes(count), comments(count)").order("created_at", { ascending: false });
      if (error) throw error;
      const thumbs = await sign(data.map((r) => r.thumb_path));
      allItems = data.map((r, i) => toPhoto(r, thumbs[i]));
      lastLoad = Date.now();
      refreshView();
    } catch (e) {
      console.error(e);
      if (!(await currentSession().catch(() => null))) return relock();
      g.textContent = "";
      g.append(h("div", { class: "empty" },
        h("p", {}, "Не получилось загрузить фото."),
        h("button", { type: "button", class: "btn btn-primary", onclick: loadPhotos }, "Обновить")));
    }
  }

  const viewOf = (p) => (p.private ? "private" : p.kind === "video" ? "videos" : "photos");
  const fmtDur = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

  function refreshView() {
    photos = allItems.filter((p) => viewOf(p) === view);
    renderGallery();
  }

  // Вкладки «Фото», «Видео» и «Приватное». В приватное пускают Мухаммада, Эмину
  // и тех, кто ответил на вопросы «Насколько вы близки к нам?»
  function setView(v) {
    if (v === "private" && !closeOk) { openCloseQuiz(); return; }
    view = v;
    renderTabs();
    refreshView();
    const bar = document.querySelector(".toolbar");
    if (bar && window.scrollY > bar.offsetTop) window.scrollTo({ top: bar.offsetTop, behavior: "smooth" });
  }

  function renderTabs() {
    for (const b of document.querySelectorAll("#tabs .tab")) {
      const on = b.dataset.view === view;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    }
    $("tab-private").hidden = !closeOk;
    const priv = view === "private";
    document.body.classList.toggle("in-private", priv);
    $("hero-eyebrow").textContent = priv ? "только для близких 🔒" : "наш маленький альбом";
    // Пока вопросов нет, гостям кнопка не нужна: приват видят только админы.
    $("close-btn").hidden = priv || (!closeOk && !QUIZ.length);
    $("close-btn").textContent = closeOk ? "🔒 Наши приватные фото" : "Насколько вы близки к нам? 💞";
  }

  const EMPTY = {
    photos: ["Загрузите первое совместное фото — оно сразу появится у вас обоих.", "Добавить фото", "photo", "Скоро здесь появятся наши фото ❤️"],
    videos: ["Добавьте первое видео (до 50 МБ — это примерно минута).", "Добавить видео", "video", "Скоро здесь появятся наши видео ❤️"],
    private: [QUIZ.length ? "Фото и видео отсюда видят только те, кто ответил на вопросы о вас." : "Фото и видео отсюда видите только вы двое.", "Загрузить в приват", "private", "Скоро здесь появится что-то особенное ❤️"],
  };

  function renderGallery() {
    const g = $("gallery");
    g.textContent = "";
    const n = photos.length;
    $("count").textContent = !n ? "" : view === "videos" ? `${n} видео` : view === "private" ? `${n} в привате` : `${n} фото`;
    if (!n) {
      const e = EMPTY[view];
      g.append(h("div", { class: "empty" },
        h("p", { class: "empty-title" }, "Здесь пока пусто"),
        me.couple
          ? [h("p", {}, e[0]), h("button", { type: "button", class: "btn btn-primary", onclick: () => pickFiles(e[2]) }, e[1])]
          : h("p", {}, e[3])));
      return;
    }
    let group = null;
    let key = "";
    photos.forEach((p, i) => {
      const d = new Date(p.created_at);
      const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (k !== key) {
        key = k;
        const title = MONTHS[d.getMonth()];
        g.append(h("h2", { class: "month" }, title[0].toUpperCase() + title.slice(1) + " ", h("span", {}, String(d.getFullYear()))));
        group = h("div", { class: "grid" });
        g.append(group);
      }
      const video = p.kind === "video";
      let media;
      if (p.thumbUrl) {
        media = h("img", { src: p.thumbUrl, alt: p.caption || (video ? "Наше видео" : "Наше фото"), loading: "lazy", decoding: "async" });
        if (p.width && p.height) { media.width = p.width; media.height = p.height; }
      } else media = h("span", { class: "tile-ph" });
      const stats = [];
      if (p.likeCount) stats.push(h("span", { class: "st-heart" }, icon("heart"), String(p.likeCount)));
      if (p.commentCount) stats.push(h("span", {}, icon("comment"), String(p.commentCount)));
      if (!video && storedMusic(p.music)) stats.push(h("span", { title: "У фото есть песня" }, icon("note")));
      const foot = p.caption || stats.length
        ? h("span", { class: "tile-foot" }, h("span", { class: "tile-cap" }, p.caption), stats.length ? h("span", { class: "tile-stats" }, stats) : null)
        : null;
      const play = video ? h("span", { class: "tile-play" }, icon("play"), p.duration ? h("span", {}, fmtDur(p.duration)) : null) : null;
      group.append(h("button", { type: "button", class: "tile" + (video ? " is-video" : ""), onclick: () => openLightbox(i) }, media, play, foot));
    });
  }

  function relock() {
    ss.del(`${KEY}-gate`);
    location.reload();
  }

  /* ---------- upload (only the couple) ---------- */

  // Что загружаем: photo — фото для всех, video — видео для всех, private — фото или видео в приват,
  // auto — перетащили файлы на страницу.
  let pickTarget = "photo";
  function pickFiles(target = "photo") {
    pickTarget = target;
    toggleAddMenu(false);
    const input = $("file-input");
    input.accept = target === "photo" ? "image/*" : target === "video" ? "video/*" : "image/*,video/*";
    input.click();
  }

  function toggleAddMenu(open) {
    const m = $("add-menu");
    const show = open == null ? m.hidden : open;
    m.hidden = !show;
    $("add-btn").setAttribute("aria-expanded", String(show));
    // плеер песни в углу сворачиваем, чтобы он не закрывал меню (музыка продолжает играть)
    if (show && $("music").classList.contains("open")) setMusicOpen(false);
  }

  async function decode(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {}
    }
    return new Promise((res, rej) => {
      const img = new Image();
      const u = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
      img.src = u;
    });
  }

  function resize(src, max, quality) {
    const w0 = src.videoWidth || src.naturalWidth || src.width;
    const h0 = src.videoHeight || src.naturalHeight || src.height;
    const k = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k));
    const hh = Math.max(1, Math.round(h0 * k));
    const c = document.createElement("canvas");
    c.width = w; c.height = hh;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, hh);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, w, hh);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res({ blob: b, w, h: hh }) : rej(new Error("encode"))), "image/jpeg", quality));
  }

  async function addPhoto({ full, thumb, width, height }, priv) {
    const id = crypto.randomUUID();
    const full_path = `full/${id}.jpg`;
    const thumb_path = `thumb/${id}.jpg`;
    const opts = { contentType: "image/jpeg", cacheControl: "31536000" };
    check(await sb.storage.from(BUCKET).upload(full_path, full, opts));
    try {
      check(await sb.storage.from(BUCKET).upload(thumb_path, thumb, opts));
      const { data, error } = await sb.from("photos")
        .insert({ id, full_path, thumb_path, width, height, author: me.name, ...(priv ? { private: true } : {}) }).select().single();
      if (error) throw error;
      return toPhoto(data, (await sign([thumb_path]))[0]);
    } catch (e) {
      await sb.storage.from(BUCKET).remove([full_path, thumb_path]);
      throw e;
    }
  }

  // Видео загружается как есть. Бесплатный Supabase принимает файлы до 50 МБ — это примерно минута видео с телефона.
  const MAX_VIDEO = 50 * 1024 * 1024;
  const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
  const VIDEO_EXT = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
  const isImageFile = (f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name);
  const isVideoFile = (f) => f.type.startsWith("video/") || /\.(mp4|m4v|mov|webm)$/i.test(f.name);
  function videoType(f) {
    if (VIDEO_EXT[f.type]) return f.type;
    const ext = ((/\.([a-z0-9]+)$/i.exec(f.name) || [])[1] || "").toLowerCase();
    return VIDEO_TYPES[ext] || "";
  }

  // Обложка видео — кадр с первой секунды. Если браузер не умеет это видео, загружаем без обложки.
  async function videoPoster(file) {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const once = (ev, ms) => new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(ev + " timeout")), ms);
      v.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true });
      v.addEventListener("error", () => { clearTimeout(t); rej(new Error("video error")); }, { once: true });
    });
    try {
      v.src = url;
      await once("loadeddata", 15000);
      const duration = isFinite(v.duration) ? v.duration : 0;
      let blob = null;
      try {
        v.currentTime = Math.min(1, duration / 3) || 0.05;
        await once("seeked", 8000);
        if (v.videoWidth && v.videoHeight) blob = (await resize(v, 720, 0.8)).blob;
      } catch (e) { console.warn(e); }
      return { blob, w: v.videoWidth || null, h: v.videoHeight || null, duration };
    } catch (e) {
      console.warn(e);
      return { blob: null, w: null, h: null, duration: 0 };
    } finally {
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
    }
  }

  async function addVideo(file, priv) {
    const type = videoType(file);
    const id = crypto.randomUUID();
    const full_path = `video/${id}.${VIDEO_EXT[type]}`;
    const meta = await videoPoster(file);
    const thumb_path = meta.blob ? `thumb/${id}.jpg` : "";
    // некоторые телефоны не сообщают тип файла — подписываем его сами, иначе хранилище не примет
    const body = file.type === type ? file : new Blob([file], { type });
    check(await sb.storage.from(BUCKET).upload(full_path, body, { contentType: type, cacheControl: "31536000" }));
    try {
      if (meta.blob) check(await sb.storage.from(BUCKET).upload(thumb_path, meta.blob, { contentType: "image/jpeg", cacheControl: "31536000" }));
      const { data, error } = await sb.from("photos").insert({
        id, kind: "video", private: !!priv, full_path, thumb_path, author: me.name,
        width: meta.w, height: meta.h, duration: meta.duration || null,
      }).select().single();
      if (error) throw error;
      return toPhoto(data, thumb_path ? (await sign([thumb_path]))[0] : "");
    } catch (e) {
      await sb.storage.from(BUCKET).remove([full_path, thumb_path].filter(Boolean));
      throw e;
    }
  }

  let uploading = false;
  async function uploadFiles(fileList, target = "photo") {
    if (!me || !me.couple) return;
    const files = [...fileList].filter((f) => (target === "photo" ? isImageFile(f)
      : target === "video" ? isVideoFile(f) : isImageFile(f) || isVideoFile(f)));
    if (!files.length) {
      toast(target === "photo" ? "Это не фото" : target === "video" ? "Это не видео" : "Здесь можно только фото и видео");
      return;
    }
    if (uploading) { toast("Подождите, ещё загружаются прошлые файлы"); return; }
    const priv = target === "private";
    const onlyVideo = files.every((f) => isVideoFile(f) && !isImageFile(f));
    setView(priv ? "private" : onlyVideo ? "videos" : "photos");
    uploading = true;
    $("add-btn").disabled = true;
    let ok = 0, fail = 0, big = 0, bad = 0;
    for (let n = 0; n < files.length; n++) {
      const f = files[n];
      const video = isVideoFile(f) && !isImageFile(f);
      toast(files.length > 1 ? `Загружаю ${n + 1} из ${files.length}…`
        : video ? "Загружаю видео… Это может занять пару минут" : "Загружаю фото…", 0);
      try {
        let item;
        if (video) {
          if (f.size > MAX_VIDEO) { big++; continue; }
          if (!videoType(f)) { bad++; continue; }
          item = await addVideo(f, priv);
        } else {
          const src = await decode(f);
          const full = await resize(src, 2560, 0.88);
          const thumb = await resize(src, 720, 0.8);
          if (src.close) src.close();
          item = await addPhoto({ full: full.blob, thumb: thumb.blob, width: full.w, height: full.h }, priv);
        }
        allItems.unshift(item);
        refreshView();
        ok++;
      } catch (e) {
        console.error(e);
        fail++;
      }
    }
    uploading = false;
    $("add-btn").disabled = false;
    const added = ok ? ` Добавлено: ${ok}.` : "";
    if (big) toast(`Видео больше 50 МБ не помещается — обрежьте его или снимите покороче.${added}`, 6000);
    else if (bad) toast(`Такой формат видео не подходит, нужен MP4 или MOV.${added}`, 5000);
    else if (fail && !ok) toast("Не получилось загрузить 😔 Попробуйте ещё раз", 4000);
    else if (fail) toast(`Добавлено ${ok}, ${fail} не загрузилось`, 4000);
    else if (ok > 1) toast(`Добавлено ${ok} ❤️`);
    else toast(files[0] && isVideoFile(files[0]) && !isImageFile(files[0]) ? "Видео добавлено ❤️" : "Фото добавлено ❤️");
  }

  /* ---------- photo view: likes, comments, music ---------- */

  let lb = -1;
  let lbToken = 0;
  let detail = { likes: [], comments: [] };

  function openLightbox(i) {
    lb = i;
    const box = $("lightbox");
    box.hidden = false;
    box.scrollTop = 0;
    document.body.classList.add("no-scroll");
    history.pushState({ lb: true }, "");
    showPhoto();
  }

  function hideLightbox() {
    if (lb < 0) return;
    lb = -1;
    lbToken++;
    stopVideo();
    $("lightbox").hidden = true;
    $("lb-img").removeAttribute("src");
    document.body.classList.remove("no-scroll");
    syncMusic();
  }

  function closeLightbox() {
    if (history.state && history.state.lb) history.back();
    else hideLightbox();
  }

  function showPhoto() {
    const p = photos[lb];
    if (!p) return closeLightbox();
    const token = ++lbToken;
    const video = p.kind === "video";
    const img = $("lb-img");
    const vid = $("lb-video");
    stopVideo();
    img.hidden = video;
    vid.hidden = !video;
    if (video) {
      img.removeAttribute("src");
      vid.poster = p.thumbUrl || "";
    } else {
      img.src = p.thumbUrl;
      img.alt = p.caption || "Наше фото";
    }
    $("lb-caption").hidden = !me.couple;
    $("lb-caption").value = p.caption;
    $("lb-caption-text").textContent = p.caption;
    $("lb-caption-text").hidden = me.couple || !p.caption;
    $("lb-meta").textContent = (ADDED[p.author] ? `${ADDED[p.author]} ${p.author} · ` : "") + dayLabel(new Date(p.created_at));
    $("lb-prev").disabled = lb <= 0;
    $("lb-next").disabled = lb >= photos.length - 1;
    $("lb-delete").hidden = !me.couple;
    $("lb-wall").hidden = !me.couple || video || p.private;
    const lock = $("lb-private");
    lock.hidden = !me.couple;
    lock.classList.toggle("on", p.private);
    lock.title = p.private ? "Сделать видимым для всех" : "Убрать в приват";
    lock.setAttribute("aria-label", lock.title);
    $("lb-delete").setAttribute("aria-label", video ? "Удалить видео" : "Удалить фото");
    $("lb-side").scrollTop = 0;
    $("lb-cinput").value = "";
    fitTextarea();
    detail = { likes: [], comments: [] };
    renderLikes(p, true);
    renderComments(p, true);
    renderPhotoMusic(p);
    sign([p.full_path]).then(([url]) => {
      if (video) {
        if (token === lbToken) vid.src = url;
        return;
      }
      const full = new Image();
      full.onload = () => { if (token === lbToken) img.src = url; };
      full.src = url;
    }).catch((e) => console.error(e));
    loadDetails(p, token);
  }

  function stopVideo() {
    const v = $("lb-video");
    if (v.getAttribute("src")) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    videoPlaying = false;
  }

  // Мухаммад и Эмина переносят фото или видео в приват и обратно
  async function togglePrivate() {
    const p = photos[lb];
    if (!p || !me.couple) return;
    const to = !p.private;
    const what = p.kind === "video" ? "видео" : "фото";
    if (!to && !confirm(`Сделать это ${what} видимым для всех?`)) return;
    const btn = $("lb-private");
    btn.disabled = true;
    try {
      check(await sb.from("photos").update({ private: to }).eq("id", p.id));
    } catch (e) {
      console.error(e);
      toast("Не получилось, попробуйте ещё раз");
      return;
    } finally {
      btn.disabled = false;
    }
    p.private = to;
    toast(to ? `Теперь это ${what} видят только близкие 🔒` : `Теперь это ${what} видят все`);
    const i = lb;
    refreshView();
    if (!photos.length) return closeLightbox();
    lb = Math.min(i, photos.length - 1);
    showPhoto();
  }

  async function loadDetails(p, token) {
    try {
      const [l, c] = await Promise.all([
        sb.from("likes").select("user_id, name, is_couple, created_at").eq("photo_id", p.id).order("created_at"),
        sb.from("comments").select("id, user_id, name, is_couple, body, created_at").eq("photo_id", p.id).order("created_at"),
      ]);
      if (l.error) throw l.error;
      if (c.error) throw c.error;
      if (token !== lbToken) return;
      detail = { likes: l.data, comments: c.data };
      const changed = p.likeCount !== l.data.length || p.commentCount !== c.data.length;
      p.likeCount = l.data.length;
      p.commentCount = c.data.length;
      if (changed) renderGallery();
      renderLikes(p);
      renderComments(p);
      if (me.couple && [...l.data, ...c.data].some((x) => !x.is_couple && !people.has(x.user_id))) {
        await loadPeople();
        if (token === lbToken) { renderLikes(p); renderComments(p); }
      }
    } catch (e) {
      console.error(e);
      if (token !== lbToken) return;
      $("lb-clist").textContent = "";
      $("lb-clist").append(h("li", { class: "c-empty" }, "Не получилось загрузить комментарии."));
    }
  }

  const withEmail = (x) => {
    const email = me.couple && !x.is_couple ? (people.get(x.user_id) || {}).email : "";
    return email || "";
  };

  function renderLikes(p, loading) {
    const btn = $("lb-like");
    const liked = !loading && detail.likes.some((x) => x.user_id === me.id);
    btn.classList.toggle("on", liked);
    btn.setAttribute("aria-pressed", String(liked));
    btn.disabled = !!loading;
    const n = loading ? p.likeCount : detail.likes.length;
    $("lb-like-count").textContent = n ? String(n) : "";
    const line = $("lb-likers");
    line.textContent = "";
    if (loading || !detail.likes.length) return;
    line.textContent = "Понравилось: " + detail.likes.map((x) => {
      const email = withEmail(x);
      return email ? `${x.name} (${email})` : x.name;
    }).join(", ");
  }

  function renderComments(p, loading) {
    const list = $("lb-clist");
    list.textContent = "";
    const n = loading ? p.commentCount : detail.comments.length;
    $("lb-ccount").textContent = n ? String(n) : "";
    $("lb-ccount-top").textContent = n ? String(n) : "";
    if (loading) { list.append(h("li", { class: "c-empty" }, "Загружаю комментарии…")); return; }
    if (!detail.comments.length) { list.append(h("li", { class: "c-empty" }, "Пока нет комментариев. Напишите первым!")); return; }
    for (const c of detail.comments) {
      const email = withEmail(c);
      const canDelete = c.user_id === me.id || me.couple;
      list.append(h("li", { class: "comment" + (c.is_couple ? " from-couple" : "") },
        h("div", { class: "c-head" },
          h("b", {}, c.name),
          c.is_couple ? h("span", { class: "c-badge", title: "Автор альбома" }, icon("heart")) : null,
          email ? h("span", { class: "c-email" }, email) : null,
          h("span", { class: "c-time" }, ago(c.created_at)),
          canDelete ? h("button", { type: "button", class: "c-del", "aria-label": "Удалить комментарий", title: "Удалить", onclick: () => deleteComment(c) }, icon("close")) : null),
        h("p", { class: "c-body" }, c.body)));
    }
  }

  let likeBusy = false;
  async function toggleLike(onlyAdd) {
    const p = photos[lb];
    if (!p || likeBusy || $("lb-like").disabled) return;
    const liked = detail.likes.some((x) => x.user_id === me.id);
    if (liked && onlyAdd) return;
    likeBusy = true;
    try {
      if (liked) {
        check(await sb.from("likes").delete().eq("photo_id", p.id).eq("user_id", me.id));
        detail.likes = detail.likes.filter((x) => x.user_id !== me.id);
      } else {
        const { data, error } = await sb.from("likes").insert({ photo_id: p.id })
          .select("user_id, name, is_couple, created_at").single();
        if (error) throw error;
        detail.likes.push(data);
        const b = $("lb-like");
        b.classList.remove("pop");
        void b.offsetWidth;
        b.classList.add("pop");
      }
      p.likeCount = detail.likes.length;
      renderLikes(p);
      renderGallery();
    } catch (e) {
      console.error(e);
      toast("Не получилось поставить лайк");
    } finally {
      likeBusy = false;
    }
  }

  function burst() {
    const b = $("lb-burst");
    b.classList.remove("go");
    void b.offsetWidth;
    b.classList.add("go");
  }

  async function addComment(e) {
    e.preventDefault();
    const p = photos[lb];
    const input = $("lb-cinput");
    const body = input.value.trim();
    if (!p || !body) return;
    const btn = $("lb-csend");
    btn.disabled = true;
    try {
      const { data, error } = await sb.from("comments").insert({ photo_id: p.id, body })
        .select("id, user_id, name, is_couple, body, created_at").single();
      if (error) throw error;
      if (photos[lb] === p) {
        detail.comments.push(data);
        input.value = "";
        fitTextarea();
        renderComments(p);
        const last = $("lb-clist").lastElementChild;
        if (last) last.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
      p.commentCount++;
      renderGallery();
    } catch (err) {
      console.error(err);
      toast("Не получилось отправить комментарий");
    } finally {
      btn.disabled = false;
    }
  }

  async function deleteComment(c) {
    if (!confirm("Удалить этот комментарий?")) return;
    const p = photos[lb];
    try {
      check(await sb.from("comments").delete().eq("id", c.id));
    } catch (e) {
      console.error(e);
      toast("Не получилось удалить комментарий");
      return;
    }
    detail.comments = detail.comments.filter((x) => x.id !== c.id);
    if (p) {
      p.commentCount = detail.comments.length;
      renderComments(p);
      renderGallery();
    }
  }

  function fitTextarea() {
    const t = $("lb-cinput");
    t.style.height = "auto";
    t.style.height = Math.min(160, t.scrollHeight + 2) + "px";
  }

  function step(dir) {
    const n = lb + dir;
    if (lb < 0 || n < 0 || n >= photos.length) return;
    if (me.couple) saveCaption();
    lb = n;
    showPhoto();
  }

  async function saveCaption() {
    const p = photos[lb];
    if (!p || !me.couple) return;
    const v = $("lb-caption").value.trim();
    if (v === p.caption) return;
    const old = p.caption;
    p.caption = v;
    try {
      check(await sb.from("photos").update({ caption: v }).eq("id", p.id));
      renderGallery();
      toast("Подпись сохранена");
    } catch (e) {
      console.error(e);
      p.caption = old;
      toast("Не получилось сохранить подпись");
    }
  }

  async function deletePhoto() {
    const p = photos[lb];
    if (!p || !me.couple) return;
    const what = p.kind === "video" ? "видео" : "фото";
    if (!confirm(`Удалить это ${what}? Оно пропадёт у всех, вместе с лайками и комментариями.`)) return;
    try {
      check(await sb.from("photos").delete().eq("id", p.id));
      await sb.storage.from(BUCKET).remove([p.full_path, p.thumb_path].filter(Boolean));
    } catch (e) {
      console.error(e);
      toast(`Не получилось удалить ${what}`);
      return;
    }
    delete urlCache[p.full_path];
    delete urlCache[p.thumb_path];
    saveUrlCache();
    allItems = allItems.filter((x) => x !== p);
    refreshView();
    toast(p.kind === "video" ? "Видео удалено" : "Фото удалено");
    if (!photos.length) return closeLightbox();
    if (lb >= photos.length) lb = photos.length - 1;
    showPhoto();
  }

  async function downloadPhoto() {
    const p = photos[lb];
    if (!p) return;
    try {
      const [url] = await sign([p.full_path]);
      const res = await fetch(url);
      if (!res.ok) throw new Error("download " + res.status);
      const u = URL.createObjectURL(await res.blob());
      const ext = p.full_path.split(".").pop() || "jpg";
      const a = h("a", { href: u, download: `${SALT || "album"}-${new Date(p.created_at).toISOString().slice(0, 10)}.${ext}` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 10000);
    } catch (e) {
      console.error(e);
      toast(p.kind === "video" ? "Не получилось скачать видео" : "Не получилось скачать фото");
    }
  }

  /* ---------- music (YouTube) ---------- */

  const YT_ID = /^[\w-]{11}$/;
  const YT_LIST = /^[\w-]{10,80}$/;
  const isVideoId = (v) => YT_ID.test(v) && v !== "videoseries";

  // Время начала из ссылки: «90», «90s», «1m30s», «1h2m3s».
  function ytStart(t) {
    if (!t) return 0;
    if (/^\d+$/.test(t)) return +t;
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }

  // Принимает ссылку на видео или плейлист YouTube / YouTube Music (или код встраивания)
  // и возвращает { v, list, start }.
  function parseMusic(input) {
    const s = String(input || "").trim();
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(s);
    const link = src ? src[1].replace(/&amp;/g, "&") : (/https?:\/\/\S+/i.exec(s) || [s])[0];
    let u;
    try { u = new URL(/^https?:\/\//i.test(link) ? link : "https://" + link); } catch { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
    const parts = u.pathname.split("/").filter(Boolean);
    let v = "";
    if (host === "youtu.be") v = parts[0] || "";
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (parts[0] === "watch") v = u.searchParams.get("v") || "";
      else if (["embed", "shorts", "live", "v"].includes(parts[0])) v = parts[1] || "";
    } else return null;
    const list = u.searchParams.get("list") || "";
    const m = {};
    if (isVideoId(v)) m.v = v;
    // Автомиксы (RD…) и личные списки (лайки, «Смотреть позже») не играют на чужих сайтах.
    const privateList = /^RD/.test(list) || ["LL", "WL", "LM"].includes(list);
    if (YT_LIST.test(list) && !(m.v && privateList)) m.list = list;
    if (!m.v && !m.list) return null;
    const start = ytStart(u.searchParams.get("t") || u.searchParams.get("start"));
    if (m.v && start > 0) m.start = Math.min(start, 86400);
    return m;
  }

  // Сохранённое значение проверяется заново. Старые песни из Яндекс Музыки сюда не проходят.
  function storedMusic(json) {
    if (!json) return null;
    try {
      const o = JSON.parse(json);
      const m = {};
      if (typeof o.v === "string" && isVideoId(o.v)) m.v = o.v;
      if (typeof o.list === "string" && YT_LIST.test(o.list)) m.list = o.list;
      if (!m.v && !m.list) return null;
      const start = Math.floor(+o.start);
      if (m.v && start > 0) m.start = Math.min(start, 86400);
      return m;
    } catch { return null; }
  }

  function musicSrc(m) {
    const q = new URLSearchParams({ playsinline: "1", rel: "0" });
    if (m.list) q.set("list", m.list);
    if (m.start) q.set("start", String(m.start));
    return `https://www.youtube-nocookie.com/embed/${m.v || "videoseries"}?${q}`;
  }

  const musicFrame = (m) => h("iframe", {
    src: musicSrc(m), title: "YouTube",
    allow: "autoplay; encrypted-media; picture-in-picture; web-share; fullscreen",
    allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin",
  });

  /* ---------- music: who plays when ---------- */

  // Два плеера YouTube: общий (в углу) и плеер фото (в просмотре фото). Играет только один:
  // песня открытого фото, если у него есть своя, иначе общая. Плеер фото не пересоздаётся,
  // поэтому, когда его один раз включили, следующие песни фото включаются сами.
  // Если музыку поставили на паузу, новые песни сами не включаются, пока снова не нажмут ▶.
  const ST = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  const songKey = (m) => (m ? `${m.v || ""}|${m.list || ""}|${m.start || 0}` : "");

  let mainMusic = null;
  let musicOn = true;       // музыку не выключали
  let musicStarted = false; // музыка уже хоть раз заиграла
  let photoActive = false;  // у открытого фото есть своя песня

  let ytApi = null;
  function loadYT() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (!ytApi) {
      ytApi = new Promise((resolve, reject) => {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof prev === "function") prev();
          resolve(window.YT);
        };
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        s.async = true;
        s.onerror = () => reject(new Error("YouTube API не загрузился"));
        document.head.append(s);
        setTimeout(() => reject(new Error("YouTube API: нет ответа")), 20000);
      });
      ytApi.catch(() => { ytApi = null; });
    }
    return ytApi;
  }

  function makeDeck(box, msg) {
    return {
      box, msg, player: null, ready: false, plain: false, song: null, key: "",
      queued: null, wantPlay: false, state: ST.UNSTARTED, selfPause: false, failed: false, timer: 0,
    };
  }
  const mainDeck = makeDeck($("music-frame"), $("music-msg"));
  const photoDeck = makeDeck($("lbm-player"), $("lbm-msg"));
  const activeDeck = () => (photoActive && !photoDeck.failed ? photoDeck : mainDeck);
  const deckBusy = (d) => d.state === ST.PLAYING || d.state === ST.BUFFERING;

  function deckMsg(d, text) {
    d.msg.textContent = text || "";
    d.msg.hidden = !text;
  }

  function deckClear(d) {
    clearTimeout(d.timer);
    if (d.player) { try { d.player.destroy(); } catch {} }
    Object.assign(d, {
      player: null, ready: false, plain: false, song: null, key: "", queued: null,
      wantPlay: false, state: ST.UNSTARTED, selfPause: false, failed: false,
    });
    d.box.textContent = "";
    deckMsg(d, "");
  }

  function ytVars(m, autoplay) {
    const v = { playsinline: 1, rel: 0, autoplay: autoplay ? 1 : 0, origin: location.origin };
    if (m.list) { v.listType = "playlist"; v.list = m.list; }
    if (m.v && m.start) v.start = m.start;
    return v;
  }

  async function deckLoad(d, m, autoplay) {
    const key = songKey(m);
    if (key === d.key) {
      if (autoplay && !d.failed) deckPlay(d);
      return;
    }
    clearTimeout(d.timer);
    Object.assign(d, { key, song: m, failed: false, wantPlay: false, selfPause: false });
    deckMsg(d, "");
    let YT;
    try {
      YT = await loadYT();
    } catch (e) {
      console.error(e);
      if (d.key !== key) return;
      // YouTube API не загрузился: обычный плеер, просто без автопереключения.
      d.box.textContent = "";
      d.box.append(musicFrame(m));
      d.plain = true;
      return;
    }
    if (d.key !== key) return;
    autoplay = autoplay && d === activeDeck();
    if (d.plain) { d.box.textContent = ""; d.plain = false; }
    if (!d.player) {
      const mount = h("div");
      d.box.append(mount);
      d.ready = false;
      d.state = ST.UNSTARTED;
      d.player = new YT.Player(mount, {
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        videoId: m.v || undefined,
        playerVars: ytVars(m, autoplay),
        events: {
          onReady: () => deckReady(d),
          onStateChange: (e) => deckState(d, e.data),
          onError: (e) => deckError(d, e.data),
        },
      });
      if (autoplay) deckWatch(d);
      return;
    }
    if (!d.ready) { d.queued = { m, autoplay }; return; }
    deckCue(d, m, autoplay);
  }

  function deckCue(d, m, autoplay) {
    const p = d.player;
    d.state = ST.UNSTARTED;
    if (m.v) {
      const o = { videoId: m.v, startSeconds: m.start || 0 };
      if (autoplay) p.loadVideoById(o); else p.cueVideoById(o);
    } else {
      const o = { list: m.list, listType: "playlist" };
      if (autoplay) p.loadPlaylist(o); else p.cuePlaylist(o);
    }
    if (autoplay) deckWatch(d);
  }

  function deckReady(d) {
    d.ready = true;
    if (d.queued) {
      const q = d.queued;
      d.queued = null;
      deckCue(d, q.m, q.autoplay && d === activeDeck());
    } else if (d.wantPlay) {
      d.wantPlay = false;
      if (d === activeDeck()) d.player.playVideo();
    }
  }

  function deckPlay(d) {
    if (!d.song || d.failed || d.plain) return;
    d.selfPause = false;
    if (d.ready) d.player.playVideo();
    else if (d.queued) d.queued.autoplay = true;
    else d.wantPlay = true;
    deckWatch(d);
  }

  function deckPause(d) {
    clearTimeout(d.timer);
    d.wantPlay = false;
    if (d.queued) d.queued.autoplay = false;
    if (d.ready && deckBusy(d)) {
      d.selfPause = true;
      d.player.pauseVideo();
    }
  }

  // Если браузер не дал музыке включиться самой, подсказываем нажать ▶ в плеере.
  function deckWatch(d) {
    clearTimeout(d.timer);
    d.timer = setTimeout(() => {
      if (d === activeDeck() && musicOn && d.song && !d.failed && !deckBusy(d)) {
        deckMsg(d, "Нажмите ▶ в плеере — браузер не дал музыке включиться самой.");
        if (d === mainDeck && lb < 0) setMusicOpen(true);
      }
    }, 4000);
  }

  function deckState(d, s) {
    d.state = s;
    if (s === ST.PLAYING) {
      clearTimeout(d.timer);
      deckMsg(d, "");
      if (d !== activeDeck()) { deckPause(d); return; }
      musicOn = true;
      musicStarted = true;
      if (d.song && d.song.list) d.player.setLoop(true);
      deckPause(d === mainDeck ? photoDeck : mainDeck);
    } else if (s === ST.PAUSED) {
      if (d.selfPause) d.selfPause = false;
      else if (d === activeDeck() && document.visibilityState === "visible") musicOn = false;
    } else if (s === ST.ENDED && d.song && !d.song.list && d === activeDeck()) {
      // Песня закончилась — начинаем её сначала.
      d.player.seekTo(d.song.start || 0, true);
      d.player.playVideo();
    }
  }

  function deckError(d, code) {
    d.failed = true;
    clearTimeout(d.timer);
    const why = code === 100 ? "Это видео удалено или скрыто."
      : code === 101 || code === 150 ? "Владелец этого видео запретил включать его на других сайтах."
        : "Это видео не включается.";
    deckMsg(d, why + (me && me.couple ? " Выберите другую ссылку на эту песню." : ""));
    if (d === photoDeck && photoActive && musicOn && mainDeck.song) deckPlay(mainDeck);
  }

  // Открыли, пролистали или закрыли фото — решаем, какая песня должна играть.
  function syncMusic() {
    const p = lb >= 0 ? photos[lb] : null;
    const m = p && p.kind !== "video" ? storedMusic(p.music) : null;
    photoActive = !!m;
    if (videoPlaying) { // видео со своим звуком — музыка молчит
      deckPause(mainDeck);
      deckPause(photoDeck);
      return;
    }
    if (m && !(photoDeck.failed && photoDeck.key === songKey(m))) {
      deckPause(mainDeck);
      deckLoad(photoDeck, m, musicOn);
    } else {
      deckPause(photoDeck);
      if (musicOn && mainDeck.song) deckPlay(mainDeck);
    }
  }

  function applyMain() {
    $("music").hidden = !mainMusic && !me.couple;
    $("music-change").hidden = !me.couple;
    $("music-empty").hidden = !(me.couple && !mainMusic);
    $("music-frame").hidden = !mainMusic;
    $("music-hint").hidden = !mainMusic;
    if (mainMusic) deckLoad(mainDeck, mainMusic, musicOn && !photoActive);
    else deckClear(mainDeck);
  }

  async function initMusic() {
    try {
      const { data, error } = await sb.from("settings").select("value").eq("key", "music").maybeSingle();
      if (error) throw error;
      mainMusic = storedMusic(data && data.value);
    } catch (e) { console.error(e); }
    if (!mainMusic && CFG.music) mainMusic = parseMusic(CFG.music);
    applyMain();
    setMusicOpen(!!mainMusic);
  }

  function renderPhotoMusic(p) {
    const m = p.kind === "video" ? null : storedMusic(p.music);
    $("lb-music").hidden = p.kind === "video" || (!m && !me.couple);
    $("lbm-song").hidden = !m;
    $("lbm-change").hidden = !me.couple;
    $("lbm-add").hidden = !(me.couple && !m);
    syncMusic();
  }

  // Плеер в углу сворачивается, когда листают фото; музыка при этом не прерывается.
  let musicY = 0;
  function setMusicOpen(open) {
    $("music").classList.toggle("open", open);
    $("music-panel").inert = !open;
    $("music-toggle").setAttribute("aria-expanded", String(open));
    musicY = window.scrollY;
  }

  let musicTarget = "main";
  function openMusicDialog(target) {
    musicTarget = target;
    const forPhoto = target === "photo";
    $("music-title").textContent = forPhoto ? "Песня для этого фото" : "Наша песня";
    $("music-note").textContent = forPhoto
      ? "Она включится сама, когда кто-нибудь откроет это фото."
      : "Она играет на всём сайте — у вас и у гостей.";
    $("music-remove").hidden = !(forPhoto ? storedMusic(photos[lb] && photos[lb].music) : mainMusic);
    $("music-input").value = "";
    $("music-error").textContent = "";
    $("ms-link").open = false;
    $("ms-q").value = "";
    $("ms-list").hidden = true;
    $("ms-list").replaceChildren();
    msPick(null);
    msStatus("");
    msMode(!ytKey);
    $("music-dialog").showModal();
    if (ytKey) $("ms-q").focus();
    else {
      // ключ могли только что добавить на другом телефоне
      loadYtKey().then(() => {
        if (ytKey && $("music-dialog").open && !$("ms-key").value) msMode(false);
      }).catch((e) => console.error(e));
    }
  }

  async function storeMusic(m) {
    const val = m ? JSON.stringify(m) : null;
    musicOn = true; // только что выбрали песню — её и включаем
    if (musicTarget === "photo") {
      const p = photos[lb];
      if (!p) return;
      check(await sb.from("photos").update({ music: val }).eq("id", p.id));
      p.music = val;
      renderPhotoMusic(p);
      renderGallery();
    } else {
      if (val) check(await sb.from("settings").upsert({ key: "music", value: val, updated_at: new Date().toISOString() }));
      else check(await sb.from("settings").delete().eq("key", "music"));
      mainMusic = m;
      applyMain();
      setMusicOpen(!!m);
    }
  }

  async function musicAction(m, okText) {
    $("music-save").disabled = true;
    $("music-remove").disabled = true;
    try {
      await storeMusic(m);
      $("music-dialog").close();
      toast(okText);
    } catch (err) {
      console.error(err);
      $("music-error").textContent = "Не получилось сохранить, попробуйте ещё раз.";
    } finally {
      $("music-save").disabled = false;
      $("music-remove").disabled = false;
    }
  }

  function saveMusic(e) {
    e.preventDefault();
    const raw = $("music-input").value.trim();
    if (raw) {
      const m = parseMusic(raw);
      if (m) return musicAction(m, "Песня сохранена 🎵");
      $("ms-link").open = true;
      $("music-error").textContent = "Не похоже на ссылку YouTube. Откройте песню на YouTube, нажмите «Поделиться» → «Копировать ссылку» и вставьте сюда.";
      return;
    }
    if (msPicked) return musicAction(msPicked, "Песня сохранена 🎵");
    // Enter в поле поиска, если браузер всё же отправил форму
    if (ytKey && $("ms-q").value.trim() && $("ms-list").hidden) return msSearch();
    if (!ytKey) $("ms-link").open = true;
    $("music-error").textContent = !ytKey
      ? "Вставьте ссылку на песню — или добавьте ключ, чтобы искать прямо здесь."
      : $("ms-list").hidden
        ? "Напишите название песни и нажмите поиск."
        : "Нажмите на песню в списке, а потом «Сохранить».";
  }

  /* ---------- music search (YouTube) ---------- */

  // Искать песни прямо на сайте можно только через официальный поиск YouTube (YouTube Data API),
  // а ему нужен бесплатный ключ Google. Мухаммад или Эмина вставляют ключ один раз, он хранится
  // в settings под ключом "youtube_key". Прочитать его может любой вошедший, поэтому в Google
  // ключ ограничивают этим сайтом и одним YouTube Data API. У ключа дневной лимит — около
  // 100 поисков, поэтому ищем только по Enter или кнопке, а повторный запрос берём из памяти.
  const YT_DATA = "https://www.googleapis.com/youtube/v3/";
  const YT_KEY = /^[\w.-]{30,100}$/;
  const MS_HINT = "Нашлось на YouTube. Выберите песню и нажмите «Сохранить».";
  let ytKey = "";
  let msPicked = null;
  let msToken = 0;
  const msCache = new Map();

  // YouTube отдаёт названия с HTML-кодами (&amp;, &#39;) — расшифровываем и вставляем только как текст.
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  const unescapeHtml = (s) => String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] || all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });

  // "PT3M45S" → "3:45"
  function isoDuration(s) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s || "");
    if (!m) return "";
    const t = (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
    if (!t) return "";
    const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = String(t % 60).padStart(2, "0");
    return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
  }

  async function ytData(path, params, key = ytKey) {
    let res;
    try {
      res = await fetch(`${YT_DATA}${path}?${new URLSearchParams({ ...params, key })}`);
    } catch {
      throw Object.assign(new Error("network"), { network: true });
    }
    const body = await res.json().catch(() => null);
    if (res.ok && body) return body;
    const e = (body && body.error) || {};
    const reasons = [e.status, ...(e.errors || []).flatMap((x) => [x.reason, x.domain]), ...(e.details || []).map((x) => x.reason)]
      .filter(Boolean).map((x) => String(x).toLowerCase());
    throw Object.assign(new Error(e.message || `HTTP ${res.status}`), { status: res.status, reasons });
  }

  // Ошибка Google → понятный текст. key: дело в ключе — показываем поле для нового.
  function ytProblem(err) {
    const has = (...xs) => xs.some((x) => (err.reasons || []).includes(x.toLowerCase()));
    if (err.network) return { text: "Нет связи с YouTube. Проверьте интернет и попробуйте ещё раз." };
    if (has("quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "RATE_LIMIT_EXCEEDED", "youtube.quota"))
      return { quota: true, text: "На сегодня поиск закончился: у YouTube дневной лимит. Завтра снова заработает, а пока можно вставить ссылку." };
    const wait = "Изменения в Google начинают работать через несколько минут.";
    if (has("API_KEY_INVALID", "keyInvalid", "API_KEY_EXPIRED"))
      return { key: true, text: "Ключ не подошёл. Проверьте, что скопировали его целиком. Если ключ только что создан, подождите пару минут." };
    if (has("SERVICE_DISABLED", "accessNotConfigured"))
      return { key: true, text: `В Google Cloud не включён YouTube Data API v3 — нажмите там «Включить».\n${wait}` };
    if (has("API_KEY_HTTP_REFERRER_BLOCKED", "ipRefererBlocked"))
      return { key: true, text: `Ключ не разрешён для этого сайта. В настройках ключа, в «Веб-сайтах», должен быть адрес ${location.origin}/*\n${wait}` };
    if (has("API_KEY_ANDROID_APP_BLOCKED", "API_KEY_IOS_APP_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED"))
      return { key: true, text: `В настройках ключа выбрано не то ограничение. В «Ограничениях для приложений» нужно выбрать «Веб-сайты» и добавить ${location.origin}/*\n${wait}` };
    if (has("API_KEY_SERVICE_BLOCKED"))
      return { key: true, text: `В «Ограничениях API» у ключа не выбран YouTube Data API v3.\n${wait}` };
    // Незнакомая ошибка — показываем, что ответил Google, чтобы было понятно, что чинить.
    const said = String(err.message || "").replace(/<[^>]*>/g, "").slice(0, 200);
    if ([400, 401, 403].includes(err.status))
      return { key: true, text: `YouTube не принял ключ. Ответ Google: «${said || "ошибка " + err.status}»` };
    return { text: `Не получилось найти. Попробуйте ещё раз.${said ? ` (${said})` : ""}` };
  }

  async function loadYtKey() {
    const { data, error } = await sb.from("settings").select("value").eq("key", "youtube_key").maybeSingle();
    if (error) throw error;
    const k = String((data && data.value) || "").trim();
    ytKey = YT_KEY.test(k) ? k : "";
  }

  // Поиск виден, когда есть ключ. setup: показать поле для ключа — если ключа нет
  // или Google его не принял (тогда можно поправить ключ в Google и искать снова).
  function msMode(setup) {
    $("ms-bar").hidden = !ytKey;
    $("ms-setup").hidden = !setup;
    $("ms-setup-text").textContent = ytKey
      ? "Поправьте ключ в Google Cloud и нажмите поиск ещё раз — или вставьте сюда новый ключ."
      : "Чтобы искать песни прямо здесь, YouTube просит один раз добавить бесплатный ключ Google. Это займёт минут пять, и дальше поиск работает у вас обоих.";
    if (setup) $("ms-list").hidden = true;
  }

  function msStatus(text, bad) {
    $("ms-msg").textContent = text || "";
    $("ms-msg").hidden = !text;
    $("ms-msg").classList.toggle("bad", !!bad);
  }

  function msPick(btn) {
    for (const b of $("ms-list").querySelectorAll(".ms-item")) b.setAttribute("aria-pressed", String(b === btn));
    msPicked = btn ? { v: btn.dataset.v } : null;
    if (btn) {
      $("music-input").value = "";
      $("music-error").textContent = "";
    }
  }

  function msRender(items) {
    $("ms-list").replaceChildren(...items.map((it) => h("li", null,
      h("button", { type: "button", class: "ms-item", "aria-pressed": "false", "data-v": it.v, onclick: (e) => msPick(e.currentTarget) },
        h("span", { class: "ms-thumb" },
          h("img", { src: `https://i.ytimg.com/vi/${it.v}/mqdefault.jpg`, alt: "", loading: "lazy", decoding: "async", onerror: (e) => { e.target.hidden = true; } }),
          it.dur ? h("span", { class: "ms-dur" }, it.dur) : null),
        h("span", { class: "ms-text" }, h("span", { class: "ms-t" }, it.title), h("span", { class: "ms-c" }, it.channel)),
        h("span", { class: "ms-check" }, icon("check"))))));
    $("ms-list").hidden = !items.length;
    $("ms-list").scrollTop = 0;
  }

  async function msSearch() {
    const q = $("ms-q").value.trim().replace(/\s+/g, " ");
    if (!q) { $("ms-q").focus(); return; }
    if (!ytKey) { msMode(true); return; }
    const token = ++msToken;
    msPick(null);
    $("music-error").textContent = "";
    let items = msCache.get(q.toLowerCase());
    if (!items) {
      msStatus("Ищу на YouTube…");
      $("ms-go").disabled = true;
      try {
        const res = await ytData("search", { part: "snippet", type: "video", videoEmbeddable: "true", maxResults: "12", q });
        items = (res.items || [])
          .filter((it) => it && it.id && isVideoId(it.id.videoId) && it.snippet && !["live", "upcoming"].includes(it.snippet.liveBroadcastContent))
          .map((it) => ({
            v: it.id.videoId,
            title: unescapeHtml(it.snippet.title),
            channel: unescapeHtml(it.snippet.channelTitle).replace(/ - Topic$/, ""),
            dur: "",
          }));
        if (items.length) {
          try { // длительность — отдельный дешёвый запрос; без неё тоже можно
            const d = await ytData("videos", { part: "contentDetails", id: items.map((it) => it.v).join(",") });
            const dur = new Map((d.items || []).map((x) => [x.id, isoDuration(x.contentDetails && x.contentDetails.duration)]));
            for (const it of items) it.dur = dur.get(it.v) || "";
          } catch (err) { console.warn(err); }
        }
        msCache.set(q.toLowerCase(), items);
      } catch (err) {
        console.error(err);
        if (token !== msToken) return;
        const p = ytProblem(err);
        $("ms-list").hidden = true;
        if (p.key) msMode(true);
        msStatus(p.text, true);
        return;
      } finally {
        if (token === msToken) $("ms-go").disabled = false;
      }
      if (token !== msToken) return;
    }
    msMode(false);
    msRender(items);
    msStatus(items.length ? MS_HINT : "Ничего не нашлось. Попробуйте написать по-другому.");
    // на телефоне убираем клавиатуру, чтобы был виден список
    if (items.length && matchMedia("(pointer: coarse)").matches) $("ms-q").blur();
  }

  async function msSaveKey() {
    const k = $("ms-key").value.trim();
    if (!YT_KEY.test(k)) {
      msStatus("Это не похоже на ключ. Скопируйте его целиком из Google Cloud.", true);
      $("ms-key").focus();
      return;
    }
    $("ms-key-save").disabled = true;
    msStatus("Проверяю ключ…");
    try {
      try {
        await ytData("videos", { part: "id", id: "dQw4w9WgXcQ" }, k); // проверка стоит 1 единицу лимита
      } catch (err) {
        const p = ytProblem(err);
        if (!p.quota) { // лимит на сегодня кончился — но ключ рабочий
          console.error(err);
          msStatus(p.text, true);
          return;
        }
      }
      try {
        check(await sb.from("settings").upsert({ key: "youtube_key", value: k, updated_at: new Date().toISOString() }));
      } catch (err) {
        console.error(err);
        msStatus("Ключ рабочий, но сохранить его не получилось. Попробуйте ещё раз.", true);
        return;
      }
    } finally {
      $("ms-key-save").disabled = false;
    }
    ytKey = k;
    msCache.clear();
    $("ms-key").value = "";
    msMode(false);
    if ($("ms-q").value.trim()) msSearch();
    else {
      msStatus("Готово! Теперь напишите название песни или исполнителя.");
      $("ms-q").focus();
    }
  }

  /* ---------- theme: colours and wallpaper ---------- */

  // Оформление меняют только Мухаммад и Эмина, а видят все. Хранится в settings под ключом "theme":
  // { preset, accent, wall, dim, blur }. Обои — копия фото в папке wallpaper/ хранилища.
  const PRESETS = {
    plum: { name: "Слива", mode: "dark", bg: "#150d13", bg2: "#1f141c", panel: "#241821", lb: "#0c070a", text: "#f7ebe8", muted: "#b8a2aa", ink: "255, 228, 236", accent: "#f0a3b1", accent2: "#e2788e", gold: "#ecc99a" },
    night: { name: "Ночь", mode: "dark", bg: "#0c1020", bg2: "#131a2d", panel: "#182036", lb: "#070a14", text: "#eef1fb", muted: "#9ea8c7", ink: "214, 224, 255", accent: "#9db4ff", gold: "#e9d8a6" },
    forest: { name: "Изумруд", mode: "dark", bg: "#0a1512", bg2: "#11201b", panel: "#162820", lb: "#060d0b", text: "#ebf5ef", muted: "#9db8aa", ink: "214, 245, 228", accent: "#e3c07a", gold: "#bfe3c9" },
    coffee: { name: "Кофе", mode: "dark", bg: "#15100c", bg2: "#201812", panel: "#291f17", lb: "#0c0906", text: "#f6eee6", muted: "#bba795", ink: "255, 236, 220", accent: "#e0a96d", gold: "#f2d3a8" },
    graphite: { name: "Графит", mode: "dark", bg: "#0d0d0f", bg2: "#161619", panel: "#1d1d21", lb: "#070708", text: "#f3f3f5", muted: "#a2a2aa", ink: "255, 255, 255", accent: "#ff6b81", gold: "#f3d7a1" },
    blush: { name: "Пудра", mode: "light", bg: "#fbf3f1", bg2: "#f3e4e1", panel: "#ffffff", lb: "#f7ecea", text: "#2e1b23", muted: "#7f6973", ink: "74, 32, 48", accent: "#e8879e", gold: "#b8894a" },
    sky: { name: "Небо", mode: "light", bg: "#f1f6fd", bg2: "#e2ebf8", panel: "#ffffff", lb: "#eaf1fb", text: "#1a2333", muted: "#5f6d85", ink: "30, 48, 84", accent: "#6f8ff0", gold: "#3f8fb8" },
    vanilla: { name: "Ваниль", mode: "light", bg: "#faf6ee", bg2: "#f0e8d8", panel: "#fffdf8", lb: "#f5efe3", text: "#2b241a", muted: "#776c5a", ink: "72, 56, 30", accent: "#d19a55", gold: "#9a6f37" },
  };
  const ACCENTS = [
    ["#f0a3b1", "Роза"], ["#e8879e", "Пион"], ["#ff6b81", "Малина"], ["#ff8a70", "Коралл"],
    ["#e0a96d", "Карамель"], ["#d19a55", "Мёд"], ["#e3c07a", "Золото"], ["#7fd6b0", "Мята"],
    ["#9db4ff", "Небо"], ["#6f8ff0", "Сапфир"], ["#b9a3ff", "Лаванда"],
  ];
  const DEFAULT_THEME = { preset: "plum", accent: null, wall: null, dim: 55, blur: false };
  const HEX = /^#[0-9a-f]{6}$/i;
  const WALL = /^wallpaper\/[\w-]{1,64}\.jpg$/;

  // Сохранённое значение проверяется заново: в стили попадают только известные темы и цвета.
  function cleanTheme(json) {
    let o = null;
    try { o = JSON.parse(json || "null"); } catch {}
    if (!o || typeof o !== "object") o = {};
    return {
      preset: typeof o.preset === "string" && Object.prototype.hasOwnProperty.call(PRESETS, o.preset) ? o.preset : "plum",
      accent: typeof o.accent === "string" && HEX.test(o.accent) ? o.accent.toLowerCase() : null,
      wall: typeof o.wall === "string" && WALL.test(o.wall) ? o.wall : null,
      dim: typeof o.dim === "number" && Number.isFinite(o.dim) ? Math.min(90, Math.max(0, Math.round(o.dim))) : 55,
      blur: o.blur === true,
    };
  }

  const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbHex = (c) => "#" + c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("");
  const rgbList = (c) => c.map((x) => Math.round(x)).join(", ");
  function rgbHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [hh * 60, s, l];
  }
  function hslRgb([hh, s, l]) {
    const k = (n) => (n + hh / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }
  function luminance(c) {
    const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  function themeVars(t) {
    const P = PRESETS[t.preset] || PRESETS.plum;
    const dark = P.mode === "dark";
    const accent = t.accent || P.accent;
    const a = hexRgb(accent);
    const [hue, sat, lig] = rgbHsl(a);
    const a2 = !t.accent && P.accent2 ? hexRgb(P.accent2) : hslRgb([hue, sat * 0.92, Math.max(0.12, lig - 0.11)]);
    const bg = hexRgb(P.bg);
    // Цвет для текста и значков: делаем светлее или темнее, пока он не будет хорошо читаться на фоне.
    let ink = a;
    for (let i = 0, l = lig; i < 16 && contrast(ink, bg) < 4.5; i++) {
      l = dark ? Math.min(0.95, l + 0.04) : Math.max(0.08, l - 0.04);
      ink = hslRgb([hue, dark ? sat : Math.min(sat, 0.8), l]);
    }
    const mid = a.map((x, i) => (x + a2[i]) / 2);
    const deep = hslRgb([hue, 0.45, 0.115]);
    const onAccent = contrast(mid, deep) >= contrast(mid, [255, 255, 255]) ? deep : [255, 255, 255];
    return {
      "--bg": P.bg, "--bg-2": P.bg2, "--panel": P.panel, "--lb-bg": P.lb,
      "--bg-rgb": rgbList(bg), "--panel-rgb": rgbList(hexRgb(P.panel)),
      "--line": `rgba(${P.ink}, ${dark ? 0.12 : 0.14})`, "--line-2": `rgba(${P.ink}, ${dark ? 0.22 : 0.26})`,
      "--hi-rgb": dark ? "255, 255, 255" : P.ink,
      "--field": dark ? "rgba(0, 0, 0, 0.25)" : "rgba(255, 255, 255, 0.85)",
      "--text": P.text, "--muted": P.muted, "--muted-rgb": rgbList(hexRgb(P.muted)),
      "--rose": accent, "--rose-2": rgbHex(a2), "--accent-rgb": rgbList(a2),
      "--accent-ink": rgbHex(ink), "--on-accent": rgbHex(onAccent),
      "--gold": P.gold, "--gold-rgb": rgbList(hexRgb(P.gold)),
      "--good": dark ? "#8fd6a8" : "#2f8f5b", "--bad": dark ? "#ff8a8a" : "#c0392b",
      "--backdrop": dark ? "rgba(8, 4, 7, 0.7)" : "rgba(30, 20, 26, 0.35)",
      "color-scheme": P.mode,
    };
  }

  function applyColors(t, persist) {
    const vars = themeVars(t);
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", vars["--bg"]);
    if (persist) ls.set(`${KEY}-theme-vars`, JSON.stringify(vars));
  }

  const cssUrl = (u) => `url("${String(u).replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
  let wallToken = 0;
  // Обои показываются только внутри альбома, на экране входа их нет.
  function applyWall(url, t) {
    const el = $("wallpaper");
    const token = ++wallToken;
    el.style.setProperty("--wall-dim", String(t.dim / 100));
    el.classList.toggle("blur", !!t.blur);
    const show = (on) => {
      el.classList.toggle("on", on);
      document.body.classList.toggle("has-wall", on);
    };
    if (!url || !appOpen) return show(false);
    if (el.dataset.url === url) return show(true);
    const img = new Image();
    img.onload = () => {
      if (token !== wallToken) return;
      el.style.backgroundImage = cssUrl(url);
      el.dataset.url = url;
      show(true);
    };
    img.onerror = () => { if (token === wallToken) show(false); };
    img.src = url;
  }

  let savedTheme = { ...DEFAULT_THEME };
  let wallUrl = "";

  async function showSavedTheme() {
    applyColors(savedTheme, true);
    wallUrl = "";
    if (savedTheme.wall) {
      try { [wallUrl] = await sign([savedTheme.wall]); } catch (e) { console.error(e); }
    }
    applyWall(wallUrl, savedTheme);
  }

  async function initTheme() {
    if ($("theme-dialog").open) return;
    try {
      const { data, error } = await sb.from("settings").select("value").eq("key", "theme").maybeSingle();
      if (error) throw error;
      if ($("theme-dialog").open) return;
      savedTheme = cleanTheme(data && data.value);
    } catch (e) {
      console.error(e);
      return;
    }
    await showSavedTheme();
  }

  // wd — какие обои поставить: { kind: "saved" } оставить, "none" убрать,
  // "album" скопировать фото из альбома (path), "file" загрузить новое (blob).
  async function saveTheme(t, wd) {
    const next = { preset: t.preset, accent: t.accent, wall: savedTheme.wall, dim: t.dim, blur: !!t.blur };
    let made = "";
    if (wd.kind === "none") next.wall = null;
    else if (wd.kind === "album" || wd.kind === "file") {
      made = `wallpaper/${crypto.randomUUID()}.jpg`;
      if (wd.kind === "album") check(await sb.storage.from(BUCKET).copy(wd.path, made));
      else check(await sb.storage.from(BUCKET).upload(made, wd.blob, { contentType: "image/jpeg", cacheControl: "31536000" }));
      next.wall = made;
    }
    try {
      check(await sb.from("settings").upsert({ key: "theme", value: JSON.stringify(next), updated_at: new Date().toISOString() }));
    } catch (e) {
      if (made) await sb.storage.from(BUCKET).remove([made]);
      throw e;
    }
    const old = savedTheme.wall;
    savedTheme = next;
    if (old && old !== next.wall) {
      sb.storage.from(BUCKET).remove([old]).then(() => { delete urlCache[old]; saveUrlCache(); });
    }
    await showSavedTheme();
  }

  let draft = null;
  let draftWall = { kind: "none", url: "" };
  let themeSaved = false;
  let themeBuilt = false;

  function setDraftWall(w) {
    const old = draftWall;
    draftWall = w;
    if (old.kind === "file" && old.url !== w.url) setTimeout(() => URL.revokeObjectURL(old.url), 3000);
  }

  function buildThemeDialog() {
    if (themeBuilt) return;
    themeBuilt = true;
    const box = $("theme-presets");
    for (const [key, P] of Object.entries(PRESETS)) {
      box.append(h("button", {
        type: "button", class: "theme-card", role: "radio", "data-key": key,
        style: `--c-bg:${P.bg};--c-panel:${P.panel};--c-text:${P.text};--c-accent:${P.accent}`,
        onclick: () => { draft.preset = key; draft.accent = null; previewTheme(); },
      }, h("span", { class: "tc-dot" }), h("span", { class: "tc-name" }, P.name)));
    }
    const sw = $("theme-accents");
    for (const [color, name] of ACCENTS) {
      sw.append(h("button", {
        type: "button", class: "swatch", role: "radio", "data-color": color, "aria-label": name, title: name,
        style: `--c:${color}`,
        onclick: () => { draft.accent = color; previewTheme(); },
      }));
    }
    const input = h("input", {
      type: "color", "aria-label": "Свой цвет",
      oninput: (e) => { if (HEX.test(e.target.value)) { draft.accent = e.target.value.toLowerCase(); previewTheme(); } },
    });
    sw.append(h("label", { class: "swatch custom", title: "Свой цвет" }, input));
  }

  function renderWallStrip() {
    const strip = $("wall-strip");
    strip.textContent = "";
    const pics = allItems.filter((p) => p.kind !== "video" && !p.private);
    for (const p of pics) {
      strip.append(h("button", {
        type: "button", class: "wall-thumb", "data-path": p.full_path, "aria-label": "Поставить это фото на обои",
        onclick: () => pickWallPhoto(p),
      }, h("img", { src: p.thumbUrl, alt: "", loading: "lazy", decoding: "async" })));
    }
    $("wall-strip-wrap").hidden = !pics.length;
  }

  function renderThemeDialog() {
    const P = PRESETS[draft.preset];
    const eff = (draft.accent || P.accent).toLowerCase();
    for (const b of $("theme-presets").children) b.setAttribute("aria-checked", String(b.dataset.key === draft.preset));
    let matched = false;
    for (const b of $("theme-accents").querySelectorAll("[data-color]")) {
      const on = b.dataset.color === eff;
      if (on) matched = true;
      b.setAttribute("aria-checked", String(on));
    }
    const custom = $("theme-accents").querySelector(".custom");
    custom.classList.toggle("on", !matched);
    custom.style.setProperty("--c", eff);
    custom.querySelector("input").value = eff;
    const none = draftWall.kind === "none";
    const pv = $("wall-preview");
    pv.classList.toggle("has", !none && !!draftWall.url);
    pv.style.backgroundImage = !none && draftWall.url ? cssUrl(draftWall.url) : "";
    $("wall-remove").disabled = none;
    for (const b of $("wall-strip").children) b.classList.toggle("on", draftWall.kind === "album" && b.dataset.path === draftWall.path);
    $("wall-dim").value = String(draft.dim);
    $("wall-dim-out").textContent = `${draft.dim}%`;
    $("wall-blur").checked = draft.blur;
    $("wall-dim").disabled = none;
    $("wall-blur").disabled = none;
  }

  function previewTheme() {
    applyColors(draft, false);
    applyWall(draftWall.kind === "none" ? "" : draftWall.url, draft);
    renderThemeDialog();
  }

  function openThemeDialog() {
    if (!me || !me.couple) return;
    buildThemeDialog();
    draft = { preset: savedTheme.preset, accent: savedTheme.accent, dim: savedTheme.dim, blur: savedTheme.blur };
    setDraftWall(savedTheme.wall ? { kind: "saved", url: wallUrl } : { kind: "none", url: "" });
    themeSaved = false;
    $("theme-error").textContent = "";
    renderWallStrip();
    renderThemeDialog();
    setMusicOpen(false);
    window.scrollTo(0, 0);
    $("theme-dialog").showModal();
  }

  async function pickWallFile(file) {
    $("theme-error").textContent = "";
    $("wall-upload").disabled = true;
    try {
      const src = await decode(file);
      const out = await resize(src, 2400, 0.86);
      if (src.close) src.close();
      setDraftWall({ kind: "file", blob: out.blob, url: URL.createObjectURL(out.blob) });
      previewTheme();
    } catch (e) {
      console.error(e);
      $("theme-error").textContent = "Не получилось открыть это фото. Попробуйте другое.";
    } finally {
      $("wall-upload").disabled = false;
    }
  }

  async function pickWallPhoto(p) {
    $("theme-error").textContent = "";
    try {
      const [url] = await sign([p.full_path]);
      setDraftWall({ kind: "album", path: p.full_path, url });
      previewTheme();
    } catch (e) {
      console.error(e);
      $("theme-error").textContent = "Не получилось открыть фото.";
    }
  }

  function resetDraft() {
    draft = { preset: DEFAULT_THEME.preset, accent: null, dim: DEFAULT_THEME.dim, blur: false };
    setDraftWall({ kind: "none", url: "" });
    previewTheme();
  }

  async function submitTheme(e) {
    e.preventDefault();
    const btn = $("theme-save");
    btn.disabled = true;
    $("theme-error").textContent = "";
    try {
      await saveTheme(draft, draftWall);
      themeSaved = true;
      $("theme-dialog").close();
      toast("Оформление сохранено ✨");
    } catch (err) {
      console.error(err);
      $("theme-error").textContent = "Не получилось сохранить. Проверьте интернет и попробуйте ещё раз.";
    } finally {
      btn.disabled = false;
    }
  }

  // Закрыли без сохранения — возвращаем то, что было.
  function onThemeClose() {
    if (!themeSaved) {
      applyColors(savedTheme, false);
      applyWall(wallUrl, savedTheme);
    }
    setDraftWall({ kind: "none", url: "" });
    draft = null;
  }

  async function photoToWallpaper() {
    const p = photos[lb];
    if (!p || !me.couple) return;
    if (!confirm("Поставить это фото на обои сайта? Их увидят все, кто заходит в альбом.")) return;
    $("lb-wall").disabled = true;
    toast("Ставлю фото на обои…", 0);
    try {
      await saveTheme(savedTheme, { kind: "album", path: p.full_path });
      toast("Готово: фото теперь на обоях ✨");
    } catch (e) {
      console.error(e);
      toast("Не получилось поставить обои");
    } finally {
      $("lb-wall").disabled = false;
    }
  }

  /* ---------- «Насколько вы близки к нам?» ---------- */

  // Гость отвечает на вопросы о нас. Каждый ответ проверяет сервер (правильных ответов в коде нет).
  // На вопрос одна попытка: ошибка закрывает вопросы, а снова попробовать можно через 2 минуты.
  // Кто ответил на всё, тому сервер открывает приватные фото и видео.
  const WRONG = ["Неправильно 💔", "Мимо 💔", "Не-а 🙈"];
  let quizWait = 0; // до какого времени ждать после ошибки

  async function loadCloseState() {
    try {
      const { data, error } = await sb.rpc("quiz_status");
      if (error) throw error;
      closeOk = me.couple || !!(data && data.passed);
      quizWait = Date.now() + ((data && data.wait) || 0) * 1000;
    } catch (e) { console.warn(e); }
    renderTabs();
  }

  const waitText = (sec) => (sec > 60 ? `${Math.ceil(sec / 60)} мин` : `${Math.max(1, Math.ceil(sec))} сек`);

  function quizScreen(step) {
    const steps = $("close-steps");
    steps.hidden = step == null;
    steps.textContent = "";
    if (step != null) QUIZ.forEach((_, i) => steps.append(h("span", { class: i < step ? "done" : i === step ? "on" : "" })));
    const box = $("close-body");
    box.textContent = "";
    return box;
  }

  function openCloseQuiz() {
    if (closeOk) return setView("private");
    if (!QUIZ.length) return;
    quizIntro();
    $("close-dialog").showModal();
  }

  function quizIntro() {
    const box = quizScreen(null);
    const n = QUIZ.length;
    const left = (quizWait - Date.now()) / 1000;
    box.append(
      h("h2", { id: "close-title" }, "Насколько вы близки к нам?"),
      h("p", { class: "sub" }, `Ответьте на ${n} ${plural(n, "вопрос", "вопроса", "вопросов")} о нас — и откроются наши приватные фото и видео. На каждый вопрос одна попытка.`),
      left > 0
        ? h("p", { class: "mood no" }, `Неправильный ответ 💔 Следующая попытка через ${waitText(left)}`)
        : h("button", { type: "button", class: "btn btn-primary btn-wide", onclick: () => quizQuestion(0) }, "Начать"));
  }

  async function quizCheck(qid, answer) {
    const { data, error } = await sb.rpc("quiz_answer", { p_qid: qid, p_answer: answer });
    if (error) throw error;
    return data || {};
  }

  function quizQuestion(i) {
    const q = QUIZ[i];
    if (!q) return quizDone();
    const box = quizScreen(i);
    box.append(h("p", { class: "q-num" }, `Вопрос ${i + 1} из ${QUIZ.length}`), h("h2", {}, q.text));
    const mood = h("p", { class: "mood", role: "status" });
    const dialog = $("close-dialog");

    // ответ уходит на сервер: верно — дальше, неверно — вопросы закрываются
    async function send(answer, { good, bad, retry }) {
      setMood(mood, "Проверяю…");
      let r;
      try {
        r = await quizCheck(q.id, answer);
      } catch (e) {
        console.error(e);
        setMood(mood, "Не получилось проверить. Проверьте интернет и попробуйте ещё раз.", "no");
        retry();
        return;
      }
      if (r.wait) {
        quizWait = Date.now() + r.wait * 1000;
        setMood(mood, `Следующая попытка через ${waitText(r.wait)}`, "no");
        return;
      }
      if (!r.ok) {
        bad();
        setMood(mood, pick(WRONG), "no");
        shake("close-dialog");
        quizWait = Date.now() + 120000;
        setTimeout(() => {
          if (dialog.open) dialog.close();
          toast("Неправильно 💔 Попробовать снова можно через 2 минуты", 4000);
        }, 1500);
        return;
      }
      good();
      setMood(mood, pick(YES), "yes");
      await wait(750);
      if (!dialog.open) return;
      if (r.passed) quizDone();
      else quizQuestion(i + 1);
    }

    if (q.dates) {
      const inputs = q.dates.map((name) => {
        const input = h("input", {
          type: "text", inputMode: "numeric", autocomplete: "off", maxLength: 10,
          placeholder: "ДД.ММ.ГГГГ", oninput: maskDate,
          onblur: () => { const p = parseDate(input.value); if (p) input.value = p; },
        });
        return { name, input };
      });
      const btn = h("button", { type: "submit", class: "btn btn-primary btn-wide" }, "Проверить");
      const form = h("form", { class: "dates", novalidate: true },
        inputs.map(({ name, input }) => h("label", { class: "date-field" }, h("span", {}, name), input)), btn);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (btn.disabled) return;
        let badFormat = false;
        const vals = inputs.map(({ input }) => {
          const p = parseDate(input.value);
          input.classList.toggle("bad", !p);
          if (!p) badFormat = true;
          return p;
        });
        // опечатка в формате — ещё не ответ, её можно исправить
        if (badFormat) { setMood(mood, "Напишите дату так: 31.12.2000", "no"); shake("close-dialog"); return; }
        btn.disabled = true;
        inputs.forEach(({ input }) => { input.readOnly = true; });
        send(vals.join("|"), {
          good: () => inputs.forEach(({ input }) => input.classList.add("good")),
          bad: () => inputs.forEach(({ input }) => input.classList.add("bad")),
          retry: () => { btn.disabled = false; inputs.forEach(({ input }) => { input.readOnly = false; }); },
        });
      });
      box.append(form, mood);
      setTimeout(() => inputs[0].input.focus({ preventScroll: true }), 50);
      return;
    }

    const list = h("div", { class: "options" });
    q.options.forEach((text, n) => {
      const btn = h("button", { type: "button", class: "option" },
        h("span", { class: "opt-mark" }, String(n + 1)), h("span", {}, text));
      btn.addEventListener("click", () => {
        if (list.dataset.busy) return;
        list.dataset.busy = "1";
        send(norm(text), {
          good: () => btn.classList.add("good"),
          bad: () => { btn.classList.add("bad"); for (const b of list.children) b.disabled = true; },
          retry: () => { delete list.dataset.busy; },
        });
      });
      list.append(btn);
    });
    box.append(list, mood);
  }

  // Точки в дате ставятся сами, если вводить только цифры: 01022003 → 01.02.2003
  function maskDate(e) {
    const el = e.target;
    el.classList.remove("bad");
    if (e.inputType && e.inputType.startsWith("delete")) return;
    const v = el.value;
    if (!/^[\d.]*$/.test(v)) return;
    for (let k = 0; k < v.length; k++) if (v[k] === "." && k !== 2 && k !== 5) return;
    const d = v.replace(/\D/g, "").slice(0, 8);
    let out = d.slice(0, 2);
    if (d.length > 2) out += "." + d.slice(2, 4);
    if (d.length > 4) out += "." + d.slice(4);
    if (v.endsWith(".") && (d.length === 2 || d.length === 4)) out += ".";
    if (out !== v) el.value = out;
  }

  function quizDone() {
    closeOk = true;
    renderTabs();
    const box = quizScreen(QUIZ.length);
    const btn = h("button", { type: "button", class: "btn btn-primary btn-wide" }, "Смотреть 🔒");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      await loadPhotos();
      $("close-dialog").close();
      setView("private");
    });
    box.append(
      h("p", { class: "q-num" }, "Все ответы верные"),
      h("h2", {}, "Вы правда близки нам ❤️"),
      h("p", { class: "sub" }, "Теперь вам открыты наши приватные фото и видео."),
      btn);
  }

  /* ---------- floating hearts on the gate ---------- */

  function hearts() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = document.querySelector(".hearts");
    for (let i = 0; i < 16; i++) {
      const s = 8 + Math.random() * 18;
      box.append(h("i", {
        style: `left:${Math.random() * 100}%;width:${s}px;height:${s}px;` +
          `animation-duration:${10 + Math.random() * 14}s;animation-delay:${-Math.random() * 20}s;` +
          `opacity:${0.15 + Math.random() * 0.35}`,
      }));
    }
  }

  /* ---------- wiring ---------- */

  function wire() {
    $("add-btn").addEventListener("click", () => toggleAddMenu());
    for (const b of $("add-menu").querySelectorAll("[data-add]")) b.addEventListener("click", () => pickFiles(b.dataset.add));
    document.addEventListener("click", (e) => {
      if (!$("add-menu").hidden && !e.target.closest(".add-wrap")) toggleAddMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("add-menu").hidden) toggleAddMenu(false);
    });
    $("file-input").addEventListener("change", (e) => {
      const files = e.target.files;
      if (files && files.length) uploadFiles(files, pickTarget);
      e.target.value = "";
    });
    for (const b of document.querySelectorAll("#tabs .tab")) b.addEventListener("click", () => setView(b.dataset.view));
    $("close-btn").addEventListener("click", openCloseQuiz);
    $("close-x").addEventListener("click", () => $("close-dialog").close());
    $("lb-private").addEventListener("click", togglePrivate);

    // Видео со своим звуком: пока оно играет, музыка сайта молчит
    const vid = $("lb-video");
    vid.addEventListener("play", () => {
      videoPlaying = true;
      deckPause(mainDeck);
      deckPause(photoDeck);
    });
    vid.addEventListener("pause", () => { videoPlaying = false; });
    vid.addEventListener("ended", () => { videoPlaying = false; });

    $("lb-close").addEventListener("click", closeLightbox);
    $("lb-prev").addEventListener("click", () => step(-1));
    $("lb-next").addEventListener("click", () => step(1));
    $("lb-delete").addEventListener("click", deletePhoto);
    $("lb-download").addEventListener("click", downloadPhoto);
    $("lb-like").addEventListener("click", () => toggleLike(false));
    $("lb-to-comments").addEventListener("click", () => {
      $("lb-cform").scrollIntoView({ block: "center", behavior: "smooth" });
      $("lb-cinput").focus({ preventScroll: true });
    });
    $("lb-caption").addEventListener("change", saveCaption);
    $("lb-caption").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
    $("lb-cform").addEventListener("submit", addComment);
    $("lb-cinput").addEventListener("input", fitTextarea);
    $("lb-cinput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover: hover)").matches) {
        e.preventDefault();
        $("lb-cform").requestSubmit();
      }
    });
    const stage = $("lb-stage");
    stage.addEventListener("click", (e) => { if (e.target === stage) closeLightbox(); });
    stage.addEventListener("dblclick", (e) => {
      if (e.target.id !== "lb-img") return;
      burst();
      toggleLike(true);
    });
    window.addEventListener("popstate", hideLightbox);

    let tx = null, ty = 0;
    stage.addEventListener("touchstart", (e) => {
      // по видео не листаем: там свои кнопки и перемотка
      if (e.touches.length !== 1 || e.target.tagName === "VIDEO") { tx = null; return; }
      tx = e.touches[0].clientX;
      ty = e.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener("touchend", (e) => {
      if (tx == null) return;
      const dx = e.changedTouches[0].clientX - tx;
      const dy = e.changedTouches[0].clientY - ty;
      tx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    });

    document.addEventListener("keydown", (e) => {
      if (lb < 0 || $("music-dialog").open) return;
      const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key === "Escape" && !typing) closeLightbox();
      else if (typing) return;
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    });

    // Браузеры включают звук только после нажатия на страницу. Если музыка ещё ни разу
    // не заиграла, первое нажатие где угодно на сайте её включает.
    const kick = () => setTimeout(() => {
      if (musicStarted || !musicOn || !appOpen || videoPlaying) return;
      if (lb >= 0 && photos[lb] && photos[lb].kind === "video") return;
      const d = activeDeck();
      if (d.song && !d.failed && !deckBusy(d)) deckPlay(d);
    }, 0);
    document.addEventListener("click", kick, true);
    document.addEventListener("keydown", kick, true);

    $("music-toggle").addEventListener("click", () => setMusicOpen(!$("music").classList.contains("open")));
    $("music-hide").addEventListener("click", () => setMusicOpen(false));
    {
      // Потянули шапку плеера вниз — плеер уезжает и прячется, а музыка играет дальше.
      const head = $("music-head"), panel = $("music-panel");
      let y0 = null, dy = 0;
      const reset = () => { panel.classList.remove("dragging"); panel.style.transform = ""; panel.style.opacity = ""; };
      head.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        y0 = e.clientY; dy = 0;
        panel.classList.add("dragging");
        try { head.setPointerCapture(e.pointerId); } catch {}
      });
      head.addEventListener("pointermove", (e) => {
        if (y0 == null) return;
        dy = Math.max(0, e.clientY - y0);
        panel.style.transform = `translateY(${dy}px)`;
        panel.style.opacity = String(Math.max(0.2, 1 - dy / 260));
      });
      const end = () => {
        if (y0 == null) return;
        const hide = dy > 60;
        y0 = null; dy = 0;
        reset();
        if (hide) setMusicOpen(false);
      };
      head.addEventListener("pointerup", end);
      head.addEventListener("pointercancel", end);
    }
    $("music-change").addEventListener("click", () => openMusicDialog("main"));
    $("music-change-2").addEventListener("click", () => openMusicDialog("main"));
    $("music-add").addEventListener("click", () => openMusicDialog("main"));
    $("lbm-change").addEventListener("click", () => openMusicDialog("photo"));
    $("lbm-add").addEventListener("click", () => openMusicDialog("photo"));

    $("theme-btn").addEventListener("click", openThemeDialog);
    $("theme-btn-2").addEventListener("click", openThemeDialog);
    $("theme-form").addEventListener("submit", submitTheme);
    $("theme-cancel").addEventListener("click", () => $("theme-dialog").close());
    $("theme-dialog").addEventListener("close", onThemeClose);
    $("theme-reset").addEventListener("click", resetDraft);
    $("wall-upload").addEventListener("click", () => $("wall-input").click());
    $("wall-input").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (f) pickWallFile(f);
    });
    $("wall-remove").addEventListener("click", () => { setDraftWall({ kind: "none", url: "" }); previewTheme(); });
    $("wall-dim").addEventListener("input", (e) => { draft.dim = +e.target.value; previewTheme(); });
    $("wall-blur").addEventListener("change", (e) => { draft.blur = e.target.checked; previewTheme(); });
    $("lb-wall").addEventListener("click", photoToWallpaper);
    $("music-form").addEventListener("submit", saveMusic);
    $("music-cancel").addEventListener("click", () => $("music-dialog").close());
    $("music-remove").addEventListener("click", () => musicAction(null, "Песня убрана"));
    const onEnter = (fn) => (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); fn(); } };
    $("ms-go").addEventListener("click", msSearch);
    $("ms-q").addEventListener("keydown", onEnter(msSearch));
    $("ms-key").addEventListener("keydown", onEnter(msSaveKey));
    $("ms-key-save").addEventListener("click", msSaveKey);
    $("music-input").addEventListener("input", () => { if (msPicked && $("music-input").value.trim()) msPick(null); });
    $("ms-site").textContent = `${location.origin}/*`;
    window.addEventListener("scroll", () => {
      if ($("music").classList.contains("open") && Math.abs(window.scrollY - musicY) > 240) setMusicOpen(false);
    }, { passive: true });

    $("logout-btn").addEventListener("click", async () => {
      await sb.auth.signOut().catch(() => {});
      ls.del(`${KEY}-urls`);
      ls.del(`${KEY}-guest`);
      relock();
    });

    // Перетаскивание фото на страницу (на компьютере, только для вас двоих)
    let depth = 0;
    const canDrop = (e) => appOpen && me && me.couple && e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    window.addEventListener("dragenter", (e) => { if (!canDrop(e)) return; depth++; $("drop").hidden = false; });
    window.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; $("drop").hidden = true; } });
    window.addEventListener("dragover", (e) => { if (canDrop(e)) e.preventDefault(); });
    window.addEventListener("drop", (e) => {
      if (!canDrop(e)) return;
      e.preventDefault();
      depth = 0;
      $("drop").hidden = true;
      uploadFiles(e.dataTransfer.files, view === "private" ? "private" : "auto");
    });

    // Вернулись на вкладку — подтягиваем новые фото, лайки и комментарии
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && appOpen && lb < 0 && !uploading && Date.now() - lastLoad > 30000) {
        loadPhotos();
        initTheme();
      }
    });
  }

  async function start() {
    wire();
    hearts();
    if (!configured) {
      const box = gateScreen(null);
      box.append(h("h2", {}, "Альбом ещё настраивается"), h("p", { class: "sub" }, "Загляните чуть позже ❤️"));
      return;
    }
    try {
      const session = await currentSession();
      if (session && coupleName(session.user.email)) {
        if (ss.get(`${KEY}-gate`) === "1") return await enterApp();
        return showAdmin(coupleName(session.user.email));
      }
      if (session) return await enterApp();
    } catch (e) {
      console.error(e);
      return showWelcome("Не получилось открыть альбом. Проверьте интернет.");
    }
    showWelcome();
  }

  start();
})();
