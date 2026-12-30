"use strict";

// All cinemas in the demo data are in western Indonesia (WIB).
const ZONE = "Asia/Jakarta";
const $ = (selector, root = document) => root.querySelector(selector);

const state = { token: "", role: "", catalog: null, items: [], city: 0, date: "", query: "", period: "all", view: "list", request: 0 };
const PERIODS = { all: ["Semua jam", 0, 24], morning: ["Pagi", 0, 12], noon: ["Siang", 12, 17], night: ["Malam", 17, 24] };

/** Builds an element. Text is always inserted as text, never as HTML. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "vars") for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v); // CSSOM, allowed by the CSP
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== false));
  return node;
}

const rupiah = (n) => "Rp" + n.toLocaleString("id-ID");
const format = (date, options) => new Intl.DateTimeFormat("id-ID", { timeZone: ZONE, ...options }).format(date);
const clock = (value) => format(new Date(value), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayKey = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(date);
const minutesOf = (value) => { const [hours, minutes] = clock(value).split(/[.:]/).map(Number); return hours * 60 + minutes; };
const isPast = (show) => new Date(show.starts_at) <= new Date();
const segment = (target, options, current, pick) => $(target).replaceChildren(...options.map(([key, label]) =>
  h("button", { type: "button", "aria-pressed": String(key === current), onclick: () => pick(key) }, label)));

function toast(message) {
  $("#toast").textContent = message;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("#toast").textContent = ""), 3500);
}

const MESSAGES = {
  "wrong email or password": "Email atau kata sandi salah.",
  "showtime has already started and cannot be changed": "Jadwal sudah mulai, tidak bisa diubah.",
  "movie does not exist": "Film tidak ditemukan.",
  "movie or studio does not exist": "Film atau studio tidak ditemukan.",
  "administrator access required": "Hanya admin yang boleh melakukan ini.",
  "internal server error": "Server sedang bermasalah. Coba lagi.",
  "the studio already has a showtime in this time range": "Studio itu sudah terisi pada rentang jam tersebut.",
  "starts_at must be in the future (RFC 3339)": "Jam mulai harus di masa depan.",
  "price must be greater than 0": "Harga harus lebih dari 0.",
  "seats are already sold or held; use the cancellation and refund flow": "Sudah ada kursi terjual atau ditahan. Gunakan alur pembatalan dan refund.",
  "showtime has booking history and cannot be changed": "Jadwal ini punya riwayat pemesanan sehingga tidak bisa diubah.",
  "showtime not found": "Jadwal tidak ditemukan.",
};

async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  if (state.token) headers.Authorization = "Bearer " + state.token;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/v1" + path, { method, headers, body: body && JSON.stringify(body) });
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.token) logout("Sesi berakhir, silakan masuk lagi.");
    throw new Error(MESSAGES[payload.message] || payload.message || "Permintaan gagal.");
  }
  return payload;
}

/* ---------- session ---------- */

function readRole(token) {
  try {
    const claims = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return claims.exp * 1000 > Date.now() ? claims.role : "";
  } catch {
    return "";
  }
}

function logout(message) {
  sessionStorage.removeItem("token");
  Object.assign(state, { token: "", role: "", items: [], city: 0, date: "", query: "", period: "all", view: "list" });
  $("#search").value = "";
  $("#login-form").reset();
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-form .error").textContent = typeof message === "string" ? message : "";
}

async function enter(token) {
  state.token = token;
  state.role = readRole(token);
  if (!state.role) return logout();
  sessionStorage.setItem("token", token);
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#add").hidden = state.role !== "ADMIN";
  try {
    state.catalog = (await api("/catalog")).data;
  } catch (error) {
    return toast(error.message);
  }
  renderCities();
  renderDates();
  renderControls();
  await load();
}

/* ---------- filters ---------- */

function renderCities() {
  const cities = new Map(state.catalog.studios.map((s) => [s.city_id, s.city_name]));
  segment("#cities", [[0, "Semua kota"], ...cities], state.city, (id) => { state.city = id; renderCities(); load(); });
}

function renderControls() {
  segment("#periods", Object.entries(PERIODS).map(([key, [label]]) => [key, label]), state.period,
    (key) => { state.period = key; renderControls(); render(); });
  segment("#views", [["list", "Daftar"], ["board", "Timeline studio"]], state.view,
    (key) => { state.view = key; renderControls(); render(); });
}

function weekDays() {
  return Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000));
}

function pickDate(key) {
  state.date = key;
  renderDates();
  load();
}

function renderDates() {
  const days = weekDays();
  if (!state.date) state.date = dayKey(days[0]);
  $("#dates").replaceChildren(...days.map((day, i) => {
    const key = dayKey(day);
    return h("button", { type: "button", "aria-pressed": String(state.date === key), onclick: () => pickDate(key) },
      h("span", {}, i === 0 ? "Hari ini" : format(day, { weekday: "short" })),
      h("b", {}, format(day, { day: "numeric" })),
      h("span", {}, format(day, { month: "short" })));
  }));
}

/* ---------- list ---------- */

async function load() {
  const request = ++state.request;
  const params = new URLSearchParams({ date: state.date, limit: "100" });
  if (state.city) params.set("city_id", state.city);
  $("#list").replaceChildren(h("div", { class: "skeleton" }), h("div", { class: "skeleton" }));
  try {
    const { data } = await api("/showtimes?" + params);
    if (request !== state.request) return; // a newer filter is already loading
    state.items = data || [];
    render();
  } catch (error) {
    if (request === state.request) $("#list").replaceChildren(empty("Gagal memuat jadwal", error.message));
  }
}

const empty = (title, text, ...extra) => h("div", { class: "empty" }, h("h3", {}, title), h("p", {}, text), ...extra);

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) || []), item]);
  return [...groups.values()];
}

function visible() {
  const [, from, to] = PERIODS[state.period];
  return state.items.filter((s) => s.movie_title.toLowerCase().includes(state.query)
    && minutesOf(s.starts_at) >= from * 60 && minutesOf(s.starts_at) < to * 60);
}

function render() {
  const items = visible();
  renderFeature(items);
  if (state.view === "board") return $("#list").replaceChildren(board(items));
  const films = groupBy(items, (s) => s.movie_id);
  if (films.length) return $("#list").replaceChildren(...films.map(filmCard));
  const next = weekDays().map(dayKey).find((day) => day > state.date);
  $("#list").replaceChildren(empty("Tidak ada jadwal yang cocok", "Ubah filter atau lihat hari lain.",
    next && h("button", { type: "button", class: "btn", onclick: () => pickDate(next) }, "Lihat hari berikutnya")));
}

/** Highlights the next screening that has not started yet. */
function renderFeature(items) {
  const next = items.find((s) => !isPast(s));
  if (!next) return $("#feature").replaceChildren();
  const wait = Math.round((new Date(next.starts_at) - Date.now()) / 60000);
  const soon = wait < 24 * 60
    ? `Mulai ${wait >= 60 ? Math.floor(wait / 60) + " jam " : ""}${wait % 60} menit lagi`
    : "Tayang " + format(new Date(next.starts_at), { weekday: "long", day: "numeric", month: "long" });
  $("#feature").replaceChildren(
    posterArt(next.movie_title),
    h("div", {},
      h("p", { class: "kicker" }, soon),
      h("h1", {}, next.movie_title),
      h("p", {}, `Pukul ${clock(next.starts_at)} di ${next.cinema_name}, ${next.studio_name} · ${rupiah(next.price)}`),
      h("button", { type: "button", class: "btn primary", onclick: () => openDetail(next.id) },
        state.role === "ADMIN" ? "Lihat jadwal" : "Pilih kursi")));
}

function filmCard(shows) {
  const first = shows[0];
  const movie = state.catalog.movies.find((m) => m.id === first.movie_id);
  const studios = groupBy(shows, (s) => s.studio_id).map((list) =>
    h("div", { class: "studio" },
      h("p", {}, `${list[0].cinema_name} · ${list[0].studio_name} · ${list[0].city_name}`),
      h("div", { class: "times" }, list.map((s) =>
        h("button", { type: "button", class: isPast(s) ? "time past" : "time", onclick: () => openDetail(s.id) },
          h("b", {}, clock(s.starts_at)),
          h("small", {}, isPast(s) ? "sudah mulai" : `${rupiah(s.price)} · ${s.available_seats || "0"} kursi`))))));
  return h("article", { class: "film" },
    posterArt(first.movie_title),
    h("div", {},
      h("h3", {}, first.movie_title),
      movie && h("div", { class: "meta" }, h("span", {}, movie.rating), h("span", {}, movie.duration_min + " menit")),
      studios));
}

/* ---------- studio timeline ---------- */

function board(items) {
  const studios = state.catalog.studios.filter((s) => !state.city || s.city_id === state.city);
  const open = Math.min(9, ...items.map((s) => Math.floor(minutesOf(s.starts_at) / 60))) * 60;
  const span = 24 * 60 - open;
  const percent = (minutes) => (minutes / span) * 100 + "%";
  const hours = Array.from({ length: span / 60 }, (_, i) => open / 60 + i);
  const vars = { "--hour": 100 / (span / 60) + "%" };
  const lane = (studio) => {
    const blocks = items.filter((s) => s.studio_id === studio.id).map((s) => {
      const start = minutesOf(s.starts_at);
      const length = Math.min((new Date(s.ends_at) - new Date(s.starts_at)) / 60000, 24 * 60 - start);
      const block = h("button", { type: "button", class: "block", title: `${s.movie_title}, ${clock(s.starts_at)} – ${clock(s.ends_at)}`,
        onclick: (event) => { event.stopPropagation(); openDetail(s.id); } },
        h("b", {}, s.movie_title), `${clock(s.starts_at)} – ${clock(s.ends_at)}`);
      block.style.left = percent(start - open);
      block.style.width = percent(length);
      return block;
    });
    const track = h("div", { class: state.role === "ADMIN" ? "track editable" : "track", vars }, blocks);
    if (state.role === "ADMIN") addSlotPicker(track, studio, open, span, percent);
    return h("div", { class: "lane" }, h("p", {}, studio.name, h("small", {}, studio.cinema_name.replace("MKP Cinema ", "") + ", " + studio.city_name)), track);
  };
  const axis = h("div", { class: "axis" }, hours.map((hour) => {
    const label = h("span", {}, String(hour).padStart(2, "0"));
    label.style.left = percent(hour * 60 - open);
    return label;
  }));
  return h("div", { class: "board" },
    h("div", { class: "board-in" },
      h("p", { class: "hint" }, state.role === "ADMIN" ? "Klik bagian kosong untuk menambah jadwal di jam itu." : "Klik jadwal untuk melihat kursi."),
      h("div", { class: "lane" }, h("p", {}), axis),
      studios.map(lane)));
}

/** Lets an admin point at an empty time on a studio lane and schedule it. */
function addSlotPicker(track, studio, open, span, percent) {
  const ghost = h("div", { class: "ghost-slot" });
  const minuteAt = (event) => {
    const box = track.getBoundingClientRect();
    return Math.min(open + Math.floor((((event.clientX - box.left) / box.width) * span) / 15) * 15, 23 * 60 + 45);
  };
  const time = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  track.addEventListener("pointermove", (event) => {
    if (event.target.closest(".block")) return ghost.remove();
    const minutes = minuteAt(event);
    ghost.textContent = "+ " + time(minutes);
    ghost.style.left = percent(minutes - open);
    track.append(ghost);
  });
  track.addEventListener("pointerleave", () => ghost.remove());
  track.addEventListener("click", (event) => {
    const startsAt = `${state.date}T${time(minuteAt(event))}`;
    if (new Date(startsAt + ":00+07:00") <= new Date()) return toast("Jam itu sudah lewat.");
    openEditor(null, { studio_id: studio.id, starts_at: startsAt });
  });
}

/* ---------- detail ---------- */

function seatPicker(show, seats) {
  const picked = new Set();
  const label = h("p", {});
  const total = h("b", {});
  const update = () => {
    label.textContent = picked.size ? "Kursi " + [...picked].join(", ") : "Belum ada kursi dipilih";
    total.textContent = rupiah(picked.size * show.price);
  };
  const toggle = (name, button) => {
    if (!picked.has(name) && picked.size >= 8) return toast("Maksimal 8 kursi.");
    picked.has(name) ? picked.delete(name) : picked.add(name);
    button.setAttribute("aria-pressed", String(picked.has(name)));
    update();
  };
  const rows = groupBy(seats, (s) => s.row).map((row) =>
    h("div", { class: "seat-row", vars: { "--cols": row.length } }, h("b", {}, row[0].row), row.map((s) => {
      const name = s.row + s.number;
      const button = h("button", { type: "button", class: "seat", "aria-pressed": "false", "aria-label": "Kursi " + name,
        onclick: () => toggle(name, button) }, String(s.number));
      button.disabled = !s.available || isPast(show);
      return button;
    })));
  update();
  return [
    h("div", { class: "screen" }, "LAYAR"),
    h("div", { class: "seats" }, rows),
    h("ul", { class: "legend" }, [["free", "Kosong"], ["mine", "Dipilih"], ["taken", isPast(show) ? "Tidak tersedia (film sudah mulai)" : "Terisi"]]
      .map(([kind, text]) => h("li", {}, h("i", { class: kind }), text))),
    h("div", { class: "stub" }, h("div", {}, label, h("p", { class: "hint" }, "Simulasi harga, kursi tidak dipesan.")), total),
  ];
}

async function openDetail(id) {
  const sheet = $("#detail");
  try {
    const [{ data: show }, { data: seats }] = await Promise.all([api("/showtimes/" + id), api(`/showtimes/${id}/seats`)]);
    const fact = (name, value) => h("div", {}, h("dt", {}, name), h("dd", {}, value));
    sheet.replaceChildren(h("div", { class: "sheet-body" },
      h("div", { class: "sheet-head" },
        posterArt(show.movie_title),
        h("h2", {}, show.movie_title),
        h("button", { type: "button", class: "close", "aria-label": "Tutup", onclick: () => sheet.close() }, "×")),
      h("dl", {},
        fact("Tanggal", format(new Date(show.starts_at), { weekday: "short", day: "numeric", month: "short", year: "numeric" })),
        fact("Jam (WIB)", `${clock(show.starts_at)} – ${clock(show.ends_at)}`),
        fact("Lokasi", `${show.cinema_name}, ${show.studio_name}`),
        fact("Harga per kursi", rupiah(show.price))),
      seatPicker(show, seats || []),
      state.role === "ADMIN" && !isPast(show) && adminActions(show)));
    if (!sheet.open) sheet.showModal();
  } catch (error) {
    toast(error.message);
  }
}

function adminActions(show) {
  const box = h("div", { class: "actions" });
  const normal = () => box.replaceChildren(
    h("button", { type: "button", class: "btn", onclick: confirmDelete }, "Hapus"),
    h("button", { type: "button", class: "btn primary", onclick: () => { $("#detail").close(); openEditor(show); } }, "Ubah jadwal"));
  const confirmDelete = () => box.replaceChildren(
    h("p", { class: "hint" }, "Hapus jadwal ini?"),
    h("button", { type: "button", class: "btn", onclick: normal }, "Batal"),
    h("button", { type: "button", class: "btn primary", onclick: remove }, "Ya, hapus"));
  const remove = async () => {
    try {
      await api("/showtimes/" + show.id, { method: "DELETE" });
      $("#detail").close();
      toast("Jadwal dihapus.");
      load();
    } catch (error) {
      toast(error.message);
      normal();
    }
  };
  normal();
  return box;
}

/* ---------- editor ---------- */

const form = $("#editor-form");
let editing = 0;

const toInput = (value) => `${dayKey(new Date(value))}T${clock(value).replace(".", ":")}`;

function updateEndsHint() {
  const movie = state.catalog.movies.find((m) => m.id === Number(form.movie_id.value));
  const start = new Date(form.starts_at.value + ":00+07:00");
  $("#ends-hint").textContent = movie && !Number.isNaN(start.getTime())
    ? `Studio terpakai sampai ${clock(start.getTime() + (movie.duration_min + 15) * 60000)} WIB (durasi film + 15 menit bersih-bersih).`
    : "";
}

function openEditor(show, preset = {}) {
  editing = show ? show.id : 0;
  $("#editor-title").textContent = show ? "Ubah jadwal" : "Jadwal baru";
  form.movie_id.replaceChildren(...state.catalog.movies.map((m) => h("option", { value: m.id }, `${m.title} (${m.duration_min} mnt)`)));
  form.studio_id.replaceChildren(...state.catalog.studios.map((s) => h("option", { value: s.id }, `${s.cinema_name} — ${s.name}`)));
  form.reset();
  if (show) {
    form.movie_id.value = show.movie_id;
    form.studio_id.value = show.studio_id;
    form.starts_at.value = toInput(show.starts_at);
    form.price.value = show.price;
  } else {
    form.price.value = 40000;
    if (preset.studio_id) form.studio_id.value = preset.studio_id;
    if (preset.starts_at) form.starts_at.value = preset.starts_at;
  }
  $(".error", form).textContent = "";
  updateEndsHint();
  $("#editor").showModal();
}

form.addEventListener("input", updateEndsHint);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = $("[type=submit]", form);
  const startsAt = form.starts_at.value + ":00+07:00";
  submit.disabled = true;
  try {
    await api(editing ? "/showtimes/" + editing : "/showtimes", {
      method: editing ? "PUT" : "POST",
      body: { movie_id: Number(form.movie_id.value), studio_id: Number(form.studio_id.value), starts_at: startsAt, price: Number(form.price.value) },
    });
    $("#editor").close();
    toast(editing ? "Jadwal diperbarui." : "Jadwal ditambahkan.");
    state.date = dayKey(new Date(startsAt)); // show the day that was just saved
    renderDates();
    load();
  } catch (error) {
    $(".error", form).textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

/* ---------- wiring ---------- */

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { email, password } = event.target;
  try {
    const { data } = await api("/auth/login", { method: "POST", body: { email: email.value, password: password.value } });
    event.target.reset();
    await enter(data.access_token);
  } catch (error) {
    $("#login-form .error").textContent = error.message;
  }
});

// The demo shortcuts only make sense on a developer's own machine.
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  $("#demo").hidden = false;
  for (const button of document.querySelectorAll("#demo button")) {
    button.addEventListener("click", () => {
      const login = $("#login-form");
      login.email.value = button.dataset.email;
      login.password.value = "DemoBioskop123";
      login.requestSubmit();
    });
  }
}

$("#logout").addEventListener("click", () => logout());
$("#add").addEventListener("click", () => openEditor(null));

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
  $("#theme").textContent = theme === "dark" ? "Mode terang" : "Mode gelap";
}
$("#theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
setTheme(localStorage.getItem("theme") || "light");

// "/" searches; the arrow keys move between days.
document.addEventListener("keydown", (event) => {
  if ($("#app").hidden || document.querySelector("dialog[open]") || event.target.matches("input, select")) return;
  if (event.key === "/") { event.preventDefault(); $("#search").focus(); return; }
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!step) return;
  const days = weekDays().map(dayKey);
  const day = days[days.indexOf(state.date) + step];
  if (day) pickDate(day);
});

$("#wall").replaceChildren(...Object.keys(ART).map(posterArt));
setInterval(() => { if (!$("#app").hidden && state.catalog) renderFeature(visible()); }, 30000);
$("#search").addEventListener("input", (event) => { state.query = event.target.value.trim().toLowerCase(); render(); });
$("[data-close]").addEventListener("click", () => $("#editor").close());
$("#detail").addEventListener("click", (event) => { if (event.target === $("#detail")) $("#detail").close(); });

const saved = sessionStorage.getItem("token");
if (saved && readRole(saved)) enter(saved);
else logout();
