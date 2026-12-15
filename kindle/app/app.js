// SushiPad OS — Full-Screen Permanent OS (1236x1648 / 1648x1236) over Local HTTP
var KP_VERSION = "20261215_1610_xwin";
var uiErrors = [];
window.onerror = function (message, source, line) {
  uiErrors.push({ message: String(message), source: String(source || ""), line: line || 0 });
  if (uiErrors.length > 8) uiErrors.shift();
  setTimeout(sendDiagTelemetry, 0);
  return false;
};
var API_BASE = "http://127.0.0.1:47840";
var currentView = "home";
var isLandscape = false;
var viewW = 1236;
var viewH = 1648;
var uiScale = 1.0;
var readerDrawer = null;
var pageOpenedAt = Date.now();
var folioIdx = 0;
var folioSyncStatus = "Auto-Synced";
var editHour = 8;
var editMin = 0;
var searchQuery = "Cognitive";
var dictQuery = "cognitive";

var state = {
  activeBook: "sapiens",
  bookProgress: {},
  alarmRingSeconds: 120,
  currentPage: 1,
  wpm: 265,
  readingMinsToday: 0,
  streakDays: 1,
  lockScreenArt: "catfishing_again_1.png",
  orientation: "P",
  fontFamily: "dyslexic",
  fontSize: 28,
  marginPx: 44,
  lineHeight: 1.58,
  textAlign: "left",
  bionicMode: true,
  folioHost: "192.168.1.6:47842",
  alwaysOn: false,
  bookmarks: [{ page: 1, chapter: "Part One · The Cognitive Revolution", note: "Start of Sapiens" }],
  highlights: [],
  alarms: [{ id: 1, hour: 7, min: 30, label: "Morning Read", on: true, daily: true }]
};

var bookMeta = window.KP_META || { title: "Sapiens", shortTitle: "Sapiens", author: "Yuval Noah Harari", totalPages: 744 };
var bookPages = window.KP_PAGES || [];
var bookCodex = window.KP_CODEX || { entities: [] };
var bookDict = window.KP_DICT || {};
var bookLoading = false;
var artworks = window.KP_ARTWORKS || [];
var libraryBooks = window.KP_LIBRARY || [{ id: "sapiens", title: "Sapiens", shortTitle: "Sapiens", author: "Yuval Noah Harari", totalPages: 744, cover: "data/sapiens_cover.jpg", bundle: "data/kp_book.js", lockArt: "book-sapiens.png" }];
var loadedBookId = bookPages.length ? "sapiens" : "";
var bookLoadToken = 0;
function activeBookEntry() {
  for (var i = 0; i < libraryBooks.length; i++) if (libraryBooks[i].id === (state.activeBook || "sapiens")) return libraryBooks[i];
  return libraryBooks[0];
}
function storeBookProgress() {
  if (!state.bookProgress) state.bookProgress = {};
  state.bookProgress[state.activeBook || "sapiens"] = { currentPage: state.currentPage || 1, bookmarks: state.bookmarks || [], highlights: state.highlights || [] };
  state.bookCoverArt = activeBookEntry().lockArt;
}
function restoreActiveBook() {
  var entry = activeBookEntry();
  state.activeBook = entry.id;
  bookMeta = entry;
  if (loadedBookId !== entry.id) { bookPages = []; bookCodex = { entities: [] }; bookDict = {}; }
  state.bookCoverArt = entry.lockArt;
}
function openLibraryBook(id) {
  if (id !== (state.activeBook || "sapiens")) {
    storeBookProgress();
    state.activeBook = id;
    var progress = (state.bookProgress || {})[id] || {};
    state.currentPage = progress.currentPage || 1;
    state.bookmarks = progress.bookmarks || [];
    state.highlights = progress.highlights || [];
    bookLoadToken++; bookLoading = false; loadedBookId = "";
    homeCanvasCover = null;
  homeCanvasInk = null;
    restoreActiveBook();
    saveState();
  }
  setView("reader");
}

function ensureBookLoaded(cb) {
  if (loadedBookId === activeBookEntry().id && bookPages && bookPages.length > 0) { if (cb) cb(); return; }
  if (bookLoading) return;
  bookLoading = true;
  var entry = activeBookEntry(), token = ++bookLoadToken;
  var s = document.createElement("script");
  s.src = entry.bundle + "?v=" + KP_VERSION;
  s.onload = function () {
    if (token !== bookLoadToken || entry.id !== activeBookEntry().id) { if (s.parentNode) s.parentNode.removeChild(s); return; }
    var imported = window.KP_LOADED_BOOK;
    bookPages = entry.id === "sapiens" ? (window.KP_PAGES || []) : ((imported || {}).pages || []);
    bookCodex = entry.id === "sapiens" ? (window.KP_CODEX || { entities: [] }) : ((imported || {}).codex || { entities: [] });
    bookDict = entry.id === "sapiens" ? (window.KP_DICT || {}) : ((imported || {}).dict || {});
    loadedBookId = entry.id;
    window.KP_LOADED_BOOK = null;
    window.KP_PAGES = null; window.KP_CODEX = null; window.KP_DICT = null;
    bookLoading = false;
    if (s.parentNode) s.parentNode.removeChild(s);
    if (cb) cb();
    else if (currentView === "reader" || currentView === "codex") render();
  };
  s.onerror = function () { if (token === bookLoadToken) { bookLoading = false; uiErrors.push({message:"Could not load " + entry.title}); } };
  document.body.appendChild(s);
}
var folioData = window.KP_FOLIO || { counts: { active_notebooks: 0, active_pages: 0, todos: 0 }, notebooks: [], recent_pages: [], priorities_and_todos: [] };
var weather = { city: "Ahmedabad", temp: 26, desc: "Clear Sky", hi: 28, lo: 18, updatedAt: "Open-Meteo" };
var kindleIp = "";

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function pad2(n) { return (n < 10 ? "0" : "") + n; }

function xhrJSON(method, url, body, cb) {
  try {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 3500;
    if (body) xhr.setRequestHeader("Content-Type", "application/json");
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { cb(null, JSON.parse(xhr.responseText)); }
          catch (e) { cb(e, null); }
        } else {
          cb(new Error("HTTP " + xhr.status), null);
        }
      }
    };
    xhr.ontimeout = function () { cb(new Error("timeout"), null); };
    xhr.onerror = function () { cb(new Error("neterr"), null); };
    xhr.send(body ? JSON.stringify(body) : null);
  } catch (e) {
    cb(e, null);
  }
}

var lastLocalSaveAt = 0;
function saveState() {
  storeBookProgress();
  lastLocalSaveAt = Date.now();
  try { window.localStorage.setItem("kp_state", JSON.stringify(state)); } catch (e) {}
  xhrJSON("POST", API_BASE + "/api/state", state, function () {});
}

// Suppress default close button and retain the system's normal e-ink updates.
function configureKindleChrome() {
  try {
    if (window.kindle && window.kindle.messaging) {
      window.kindle.messaging.sendMessage("com.lab126.chromebar", "configureChrome", {
        appId: "com.sushionaroll.kindlepad",
        topNavBar: {
          template: "none",
          title: "",
          buttons: []
        },
        systemMenu: { clientParams: { profile: { name: "default", items: [] } } }
      });
    }
    if (window.kindle && window.kindle.chrome && window.kindle.chrome.setTitleBar) {
      window.kindle.chrome.setTitleBar("", "");
    }
    if (window.kindle && window.kindle.device && window.kindle.device.setSensitivity) {
      window.kindle.device.setSensitivity(false);
    } else if (window.kindle && window.kindle.dev && window.kindle.dev.setSensitivity) {
      window.kindle.dev.setSensitivity(false);
    }
  } catch (e) {}
}

function syncOrientationFromViewport() {
  viewW = window.innerWidth || document.documentElement.clientWidth || 1236;
  viewH = window.innerHeight || document.documentElement.clientHeight || 1648;
  var wantLand = viewW > viewH;
  isLandscape = wantLand;
  document.body.className = wantLand ? "landscape" : "";
  state.orientation = wantLand ? "L" : "P";
  var refW = wantLand ? 1648 : 1236;
  var refH = wantLand ? 1236 : 1648;
  uiScale = Math.min(viewW / refW, viewH / refH);
  if (uiScale > 1.05 || uiScale < 0.35) uiScale = 1.0;
}

// ---- Studio layout (Beta) ---------------------------------------------------
// SushiPad Studio pushes state.layoutSchema = {preset, barPos, radius, border,
// gap, theme, slots}. KP_PRESETS mirrors the <=5-slot presets of Studio 1.1's
// PRESETS (percent tracks; areas are "rowStart/colStart/rowEnd/colEnd"). The
// Kindle draws only its five cards, so any other preset or widget falls back
// to the classic 5-card geometry while the style fields still apply.
var KP_SLOT_CARDS = { book: "card-book", folio: "card-folio", calendar: "card-cal", weather: "card-weather", alarm: "card-alarm" };
var KP_CARD_NAMES = { "card-book": "Book", "card-folio": "Folio", "card-cal": "Calendar", "card-weather": "Weather", "card-alarm": "Alarm" };
var KP_PRESETS = {
  bento5: { name: "Bento 5",
    P: { c: [42, 58], r: [48, 26, 26], a: ["1/1/2/2", "1/2/2/3", "2/1/4/2", "2/2/3/3", "3/2/4/3"] },
    L: { c: [26, 36, 19, 19], r: [55, 45], a: ["1/1/3/2", "1/2/3/3", "1/3/2/5", "2/3/3/4", "2/4/3/5"] } },
  focus4: { name: "Focus 4",
    P: { c: [50, 50], r: [52, 48], a: ["1/1/2/2", "1/2/2/3", "2/1/3/2", "2/2/3/3"] },
    L: { c: [50, 50], r: [50, 50], a: ["1/1/2/2", "1/2/2/3", "2/1/3/2", "2/2/3/3"] } },
  min2: { name: "Minimal 2",
    P: { c: [100], r: [55, 45], a: ["1/1/2/2", "2/1/3/2"] },
    L: { c: [50, 50], r: [100], a: ["1/1/2/2", "1/2/2/3"] } },
  hero3: { name: "Hero 3",
    P: { c: [50, 50], r: [58, 42], a: ["1/1/2/3", "2/1/3/2", "2/2/3/3"] },
    L: { c: [58, 42], r: [50, 50], a: ["1/1/3/2", "1/2/2/3", "2/2/3/3"] } },
  bedside: { name: "Bedside",
    P: { c: [55, 45], r: [50, 50], a: ["1/1/2/3", "2/1/3/2", "2/2/3/3"] },
    L: { c: [52, 48], r: [50, 50], a: ["1/1/3/2", "1/2/2/3", "2/2/3/3"] } },
  writer: { name: "Writer",
    P: { c: [58, 42], r: [60, 40], a: ["1/1/2/2", "1/2/2/3", "2/1/3/2", "2/2/3/3"] },
    L: { c: [40, 35, 25], r: [50, 50], a: ["1/1/3/2", "1/2/3/3", "1/3/2/4", "2/3/3/4"] } },
  poster1: { name: "Poster",
    P: { c: [100], r: [100], a: ["1/1/2/2"] },
    L: { c: [100], r: [100], a: ["1/1/2/2"] } }
};
var KP_WIDE_PRESETS = { studio6: 6, grid9: 9, pro12: 12, mega15: 15 };
var KP_LAYOUT_GAP = { tight: 8, balanced: 14, airy: 22 };
var KP_LAYOUT_RADIUS = { sharp: 0, apple: 12, pill: 24 };
var KP_LAYOUT_BORDER = { hairline: 1.5, crisp: 3, bold: 5 };
function kpPalette(bg, veil, o) {
  var p = { bg: bg, veil: veil, card: "#fff", stroke: "#222", ink: "#111", muted: "#555", label: "#666",
    panel: "#f4f4f0", panelStroke: "#ddd", track: "#ddd", fill: "#111", btn: "#fff", btnInk: "#111",
    btnStroke: "#111", btnDark: "#111", btnDarkInk: "#fff", today: "#111", todayInk: "#fff",
    dock: "#fff", dockStroke: "#bbb", dockActive: "#111", icon: "#111", iconInk: "#fff" };
  for (var k in o || {}) if (o.hasOwnProperty(k)) p[k] = o[k];
  return p;
}
var KP_THEMES = {
  paper: kpPalette("#efefed", "rgba(255,255,255,0.18)"),
  white: kpPalette("#fff", "rgba(255,255,255,0.18)"),
  warm: kpPalette("#e5e2d8", "rgba(255,255,255,0.18)"),
  contrast: kpPalette("#fff", "rgba(255,255,255,0.35)", { stroke: "#000", ink: "#000", muted: "#111", label: "#111",
    panel: "#fff", panelStroke: "#000", track: "#bbb", fill: "#000", btnInk: "#000", btnStroke: "#000",
    btnDark: "#000", today: "#000", dockStroke: "#000", dockActive: "#000", icon: "#000" }),
  dark: kpPalette("#111", "rgba(0,0,0,0.45)", { card: "#1c1c1e", stroke: "#9a9a9a", ink: "#fff", muted: "#c8c8c8",
    label: "#b4b4b4", panel: "#2a2a2c", panelStroke: "#5a5a5a", track: "#555", fill: "#fff", btn: "#1c1c1e",
    btnInk: "#fff", btnStroke: "#fff", btnDark: "#fff", btnDarkInk: "#111", today: "#fff", todayInk: "#111",
    dock: "#1c1c1e", dockStroke: "#666", dockActive: "#fff", icon: "#fff", iconInk: "#111" })
};
function ownKey(map, key) { return typeof key === "string" && Object.prototype.hasOwnProperty.call(map, key); }
function layoutSchemaObj() {
  var s = state.layoutSchema;
  return (s && typeof s === "object" && !(s instanceof Array)) ? s : null;
}
// Style fields come from the pushed schema; without one, Alpha's own keys.
function homeStyle() {
  var s = layoutSchemaObj() || {};
  var legacyRadius = (state.cardRadius === undefined || state.cardRadius === null) ? 24 : Math.max(0, Math.min(40, Number(state.cardRadius) || 0));
  var theme = ownKey(KP_THEMES, s.theme) ? s.theme : (ownKey(KP_THEMES, state.theme) ? state.theme : "paper");
  return {
    gap: ownKey(KP_LAYOUT_GAP, s.gap) ? KP_LAYOUT_GAP[s.gap] : Math.max(6, Math.min(24, Number(state.cardGap) || 14)),
    radius: ownKey(KP_LAYOUT_RADIUS, s.radius) ? KP_LAYOUT_RADIUS[s.radius] : legacyRadius,
    border: ownKey(KP_LAYOUT_BORDER, s.border) ? KP_LAYOUT_BORDER[s.border] : 3,
    theme: theme,
    pal: KP_THEMES[theme],
    dockTop: s.barPos === "top"
  };
}
function resolveHomeLayout() {
  var s = layoutSchemaObj();
  if (!s) return { mode: "kindle", reason: "" };
  if (s.preset === "kindle") return { mode: "kindle", preset: "kindle", reason: "" };
  function fallback(reason) { return { mode: "kindle", preset: s.preset, reason: reason }; }
  if (!ownKey(KP_PRESETS, s.preset)) {
    return fallback(ownKey(KP_WIDE_PRESETS, s.preset) ? s.preset + " needs " + KP_WIDE_PRESETS[s.preset] + " cards" : "unknown preset");
  }
  var preset = KP_PRESETS[s.preset], spec = isLandscape ? preset.L : preset.P, cards = [], seen = {};
  if (!(s.slots instanceof Array) || s.slots.length < spec.a.length) return fallback("missing slots");
  for (var i = 0; i < spec.a.length; i++) {
    var id = ownKey(KP_SLOT_CARDS, s.slots[i]) ? KP_SLOT_CARDS[s.slots[i]] : "";
    if (!id) return fallback("no " + String(s.slots[i]).slice(0, 20) + " card");
    if (seen[id]) return fallback(KP_CARD_NAMES[id] + " used twice");
    if (!widgetEnabled(id)) return fallback(KP_CARD_NAMES[id] + " off in Customize");
    seen[id] = true;
    cards.push(id);
  }
  return { mode: "phone", preset: s.preset, name: preset.name, spec: spec, cards: cards, reason: "" };
}
// Percent tracks share the space left after gaps; the last track takes the
// rounding remainder so the grid fills the main area exactly.
function layoutTracks(pcts, total, gap) {
  var sum = 0, x = 0, out = { pos: [], size: [] }, i;
  for (i = 0; i < pcts.length; i++) sum += pcts[i];
  var free = total - gap * (pcts.length - 1);
  for (i = 0; i < pcts.length; i++) {
    var size = i === pcts.length - 1 ? total - x : Math.floor(free * pcts[i] / sum);
    out.pos.push(x);
    out.size.push(size);
    x += size + gap;
  }
  return out;
}
function layoutRects(spec, aW, aH, gap) {
  var cols = layoutTracks(spec.c, aW, gap), rows = layoutTracks(spec.r, aH, gap), rects = [];
  for (var i = 0; i < spec.a.length; i++) {
    var p = spec.a[i].split("/"), r0 = +p[0] - 1, c0 = +p[1] - 1, r1 = +p[2] - 2, c1 = +p[3] - 2;
    if (!(r0 >= 0 && c0 >= 0 && r1 >= r0 && c1 >= c0 && r1 < rows.pos.length && c1 < cols.pos.length)) throw new Error("bad area " + spec.a[i]);
    rects.push({ x: cols.pos[c0], y: rows.pos[r0], w: cols.pos[c1] + cols.size[c1] - cols.pos[c0], h: rows.pos[r1] + rows.size[r1] - rows.pos[r0] });
  }
  return rects;
}
var homeLayout = { mode: "kindle", reason: "" };
function cardVisible(id) {
  if (homeLayout.mode !== "phone") return widgetEnabled(id);
  for (var i = 0; i < homeLayout.cards.length; i++) if (homeLayout.cards[i] === id) return true;
  return false;
}

function applyPixelLayout() {
  // Derive every outer rectangle from the viewport, never from table contents.
  // Mesquite cannot reliably resolve percentage heights through nested cells.
  var dockVisible = currentView !== "reader";
  var look = homeStyle();
  var dockTop = dockVisible && look.dockTop;
  var dH = Math.max(58, Math.round(86 * uiScale));
  var gap = look.gap, inset = 18, top = 12;
  var aW = viewW - inset * 2;
  var aH = viewH - top - (dockVisible ? dH + 36 : 12);
  var area = document.getElementById("main-area");
  area.style.left = inset + "px";
  area.style.top = (dockTop ? top + dH + 18 : top) + "px";
  area.style.width = aW + "px";
  area.style.height = aH + "px";
  if (currentView === "reader") { area.style.left = "0px"; area.style.top = "0px"; area.style.width = viewW + "px"; area.style.height = viewH + "px"; }
  var dockEl = document.getElementById("dock");
  dockEl.style.display = dockVisible ? "block" : "none";
  dockEl.style.top = (dockTop ? top : viewH - dH - 18) + "px";
  dockEl.style.height = dH + "px";
  var dBtns = dockEl.getElementsByClassName("dock-btn");
  for (var i = 0; i < dBtns.length; i++) dBtns[i].style.height = dH + "px";
  // The toast must never swallow a tap, and moves off a top dock.
  var toastEl = document.getElementById("kp-toast");
  if (toastEl) {
    toastEl.style.pointerEvents = "none";
    toastEl.style.top = dockTop ? "auto" : "";
    toastEl.style.bottom = dockTop ? "18px" : "";
  }
  if (currentView !== "home") return;
  function box(id, x, y, w, h) {
    var el = document.getElementById(id);
    el.style.position = "absolute";
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.style.width = w + "px";
    el.style.height = h + "px";
  }
  homeLayout = resolveHomeLayout();
  var rects = null;
  if (homeLayout.mode === "phone") {
    try { rects = layoutRects(homeLayout.spec, aW, aH, gap); }
    catch (layoutError) {
      uiErrors.push({ message: "Home layout: " + String(layoutError) });
      homeLayout = { mode: "kindle", preset: homeLayout.preset, reason: "layout error" };
    }
  }
  if (rects) {
    var phoneCards = ["card-book","card-folio","card-cal","card-weather","card-alarm"];
    for (var hi = 0; hi < phoneCards.length; hi++) document.getElementById(phoneCards[hi]).style.display = "none";
    for (var pi = 0; pi < homeLayout.cards.length; pi++) {
      box(homeLayout.cards[pi], rects[pi].x, rects[pi].y, rects[pi].w, rects[pi].h);
      document.getElementById(homeLayout.cards[pi]).style.display = "block";
    }
  } else if (!isLandscape) {
    var r1H = Math.floor((aH - gap) * Math.max(0.35, Math.min(0.6, Number(state.homeRowSplit) || 0.48)));
    var r2H = aH - r1H - gap;
    var bookW = Math.floor((aW - gap) * 0.42);
    var calW = Math.floor((aW - gap) * 0.53);
    var sideW = aW - calW - gap;
    var wH = Math.floor((r2H - gap) / 2);
    box("card-book", 0, 0, bookW, r1H);
    box("card-folio", bookW + gap, 0, aW - bookW - gap, r1H);
    box("card-cal", 0, r1H + gap, calW, r2H);
    box("card-weather", calW + gap, r1H + gap, sideW, wH);
    box("card-alarm", calW + gap, r1H + gap + wH + gap, sideW, r2H - wH - gap);
  } else {
    var bookW = Math.floor((aW - gap * 2) * 0.26);
    var folioW = Math.floor((aW - gap * 2) * 0.36);
    var sideX = bookW + folioW + gap * 2;
    var sideW = aW - sideX;
    var calH = Math.floor((aH - gap) * 0.55);
    var halfW = Math.floor((sideW - gap) / 2);
    box("card-book", 0, 0, bookW, aH);
    box("card-folio", bookW + gap, 0, folioW, aH);
    box("card-cal", sideX, 0, sideW, calH);
    box("card-weather", sideX, calH + gap, halfW, aH - calH - gap);
    box("card-alarm", sideX + halfW + gap, calH + gap, sideW - halfW - gap, aH - calH - gap);
  }

  if (!rects) {
  var allCards = ["card-book","card-folio","card-cal","card-weather","card-alarm"], enabled = [];
  for (var ci=0; ci<allCards.length; ci++) {
    var cardEl = document.getElementById(allCards[ci]);
    cardEl.style.display = widgetEnabled(allCards[ci]) ? "block" : "none";
    if (widgetEnabled(allCards[ci])) enabled.push(allCards[ci]);
  }
  if (enabled.length > 0 && enabled.length < 5) {
    var cols = enabled.length === 1 ? 1 : 2, rows = Math.ceil(enabled.length / cols);
    var cellW = Math.floor((aW - gap * (cols-1)) / cols), cellH = Math.floor((aH - gap * (rows-1)) / rows);
    for (var ci=0; ci<enabled.length; ci++) box(enabled[ci], (ci%cols)*(cellW+gap), Math.floor(ci/cols)*(cellH+gap), cellW, cellH);
  }
  }

  // Size cover box and folio panel from each card's real rendered clientHeight (works at any DPR)
  var bc = document.getElementById("card-book");
  var cBox = document.getElementById("book-cover-box");
  var cImg = document.getElementById("book-cover-img");
  if (bc && cBox && cImg) {
    var bW = bc.clientWidth || 480;
    var bH = bc.clientHeight || 640;
    var cTop = Math.round(48 * uiScale);
    var cFoot = Math.round(142 * uiScale);
    var cH = Math.max(72, bH - cTop - cFoot);
    var cW = Math.max(72, bW - Math.round(36 * uiScale));
    cBox.style.top = cTop + "px";
    cBox.style.left = Math.round(18 * uiScale) + "px";
    cBox.style.width = cW + "px";
    cBox.style.height = cH + "px";
    cBox.style.right = "auto";
    cBox.style.bottom = "auto";
    cImg.style.maxHeight = Math.max(64, cH - 8) + "px";
    cImg.style.maxWidth = Math.max(64, cW - 8) + "px";
  }
  var fc = document.getElementById("card-folio");
  var fPan = document.getElementById("folio-panel");
  if (fc && fPan) {
    var fW = fc.clientWidth || 640;
    var fH = fc.clientHeight || 640;
    var fTop = Math.round(52 * uiScale);
    var fFoot = Math.round(68 * uiScale);
    fPan.style.top = fTop + "px";
    fPan.style.left = Math.round(16 * uiScale) + "px";
    fPan.style.width = Math.max(100, fW - Math.round(32 * uiScale)) + "px";
    fPan.style.height = Math.max(80, fH - fTop - fFoot) + "px";
    fPan.style.right = "auto";
    fPan.style.bottom = "auto";
  }
}

function sendDiagTelemetry() {
  try {
    var ids = ["app", "main-area", "dock", "card-book", "card-folio", "card-cal", "card-weather", "card-alarm"];
    var boxes = {};
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) {
        var r = el.getBoundingClientRect();
        var css = window.getComputedStyle(el, null);
        var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        boxes[ids[i]] = { display: css.display, visibility: css.visibility, opacity: css.opacity, overflow: css.overflow, radius: css.borderTopLeftRadius || css.webkitBorderTopLeftRadius, background: css.backgroundColor, hit: hit ? (hit.id || hit.className || hit.tagName) : null, textLength: (el.textContent || "").length, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      }
    }
    xhrJSON("POST", API_BASE + "/api/diag", {
      version: KP_VERSION,
      href: window.location.href,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      clientW: document.documentElement.clientWidth,
      clientH: document.documentElement.clientHeight,
      screenW: window.screen ? window.screen.width : 0,
      screenH: window.screen ? window.screen.height : 0,
      dpr: window.devicePixelRatio || 1,
      hasKindle: !!window.kindle,
      kindleIp: kindleIp,
      errors: uiErrors,
      homeRenderer: document.getElementById("home-canvas") && document.getElementById("home-canvas").style.display !== "none" ? "canvas" : "dom",
      canvasInk: homeCanvasInk,
      layout: { mode: homeLayout.mode, preset: homeLayout.preset || "", reason: homeLayout.reason || "", cards: homeLayout.cards || [], theme: homeStyle().theme },
      rotation: rotationResult,
      artworkRecovery: window.kpArtworkRecovery || null,
      boxes: boxes
    }, function () {});
  } catch (e) {}
}

function loadInitial() {
  configureKindleChrome();
  syncOrientationFromViewport();
  try {
    var cached = window.localStorage.getItem("kp_state");
    if (cached) {
      var parsed = JSON.parse(cached);
      if (parsed && parsed.currentPage) state = parsed;
    }
  } catch (e) {}
  restoreActiveBook();
  syncOrientationFromViewport();
  render();

  xhrJSON("GET", API_BASE + "/api/state", null, function (err, res) {
    if (!err && res && res.currentPage) {
      state = res;
      restoreActiveBook();
      if (!state.fontSize || state.fontSize < 24) state.fontSize = 30;
      if (!state.folioHost || state.folioHost.indexOf("192.168.1.100") === 0) state.folioHost = "192.168.1.6:47842";
      var storedOrientation = state.orientation;
      syncOrientationFromViewport();
      if (storedOrientation !== state.orientation) saveState();
      render();
    }
  });
  xhrJSON("GET", API_BASE + "/api/folio", null, function (e, d) {
    if (!e && d && d.notebooks) { folioData = d; folioSyncStatus = d.syncedAt ? ("Synced " + d.syncedAt) : "Live Ready"; render(); }
  });
  xhrJSON("GET", API_BASE + "/api/netinfo", null, function (e, d) {
    if (!e && d && d.ip) { kindleIp = d.ip; }
  });
  xhrJSON("GET", API_BASE + "/api/artworks", null, function (e, d) {
    if (!e && d && d.artworks && d.artworks.length) { artworks = d.artworks; }
  });
  refreshWeather();
}

function refreshWeather() {
  xhrJSON("GET", API_BASE + "/api/weather", null, function (err, res) {
    if (!err && res && res.city) { weather = res; render(); }
  });
}

function pollDaemon() {
  xhrJSON("GET", API_BASE + "/api/ping", null, function (err, res) {
    if (!err && res && res.ringing) {
      showRingModal(res.ringing);
      var status = document.getElementById("ring-status");
      if (status) status.textContent = (res.audio && res.audio.message) || "Bluetooth speakers or headphones are required for sound.";
    } else if (!err && res) document.getElementById("alarm-modal").className = "modal-overlay hidden";
  });
}

function showRingModal(a) {
  document.getElementById("ring-time").innerHTML = pad2(a.hour) + ":" + pad2(a.min);
  document.getElementById("ring-label").innerHTML = esc(a.label || "Alarm");
  document.getElementById("alarm-modal").className = "modal-overlay";
}

function snoozeAlarm() {
  document.getElementById("alarm-modal").className = "modal-overlay hidden";
  xhrJSON("POST", API_BASE + "/api/alarm/snooze", {}, function () {});
}

function dismissAlarm() {
  document.getElementById("alarm-modal").className = "modal-overlay hidden";
  xhrJSON("POST", API_BASE + "/api/alarm/dismiss", {}, function () {});
}

function testAlarm() {
  xhrJSON("POST", API_BASE + "/api/alarm/test", {}, function (err, res) {
    showRingModal((res && res.ringing) || { hour: 7, min: 30, label: "Alarm Test" });
  });
}

var lastNavAt = 0;
function setView(v) {
  var now = Date.now();
  if (now - lastNavAt < 260 && v === currentView) return;
  lastNavAt = now;
  currentView = v;
  readerDrawer = null;
  readerChrome = false; readerTocPage = -1;
  if (v === "reader" || v === "codex") {
    pageOpenedAt = Date.now();
    ensureBookLoaded(function () { if (currentView === "reader" || currentView === "codex") render(); });
  }
  var ids = ["library", "home", "folio", "alarms", "covers"];
  for (var i = 0; i < ids.length; i++) {
    var el = document.getElementById("dock-" + ids[i]);
    if (el) el.className = ids[i] === v ? "dock-btn active" : "dock-btn";
  }
  if (v === "home") rearmHomeImages();
  render();
}

var rotationRequest = null;
var rotationResult = "idle";
function toggleOrient() {
  if (rotationRequest) return;
  syncOrientationFromViewport();
  var request = { landscape: !isLandscape, fallback: false };
  rotationRequest = request;
  rotationResult = "pending";
  function checkRotation(finalCheck) {
    if (rotationRequest !== request) return;
    syncOrientationFromViewport();
    if (isLandscape === request.landscape) {
      rotationRequest = null;
      rotationResult = "confirmed";
      saveState();
      render();
      sendDiagTelemetry();
    } else if (finalCheck) {
      rotationRequest = null;
      rotationResult = "failed: viewport did not rotate";
      render();
      sendDiagTelemetry();
    }
  }
  function fallback() {
    if (rotationRequest !== request || request.fallback) return;
    request.fallback = true;
    xhrJSON("POST", API_BASE + "/api/system/rotate", { orientation: request.landscape ? "L" : "P" }, function (err, reply) {
      if (err || !reply || !reply.ok) rotationResult = "failed: native rotation request";
      checkRotation(false);
    });
  }
  var nativeDevice = window.kindle && window.kindle.device;
  if (!nativeDevice || !nativeDevice.setOrientation) nativeDevice = window.kindle && window.kindle.dev;
  try {
    if (nativeDevice && nativeDevice.setOrientation) {
      nativeDevice.setOrientation(request.landscape ? "landscapeRight" : "portraitUp");
    } else fallback();
  } catch (error) { fallback(); }
  // The physical viewport, rather than the requested layout, owns orientation.
  setTimeout(function () { checkRotation(false); }, 200);
  setTimeout(function () { checkRotation(false); fallback(); }, 800);
  setTimeout(function () { checkRotation(false); }, 1400);
  setTimeout(function () { checkRotation(true); }, 2400);
}

function currentPageObj() {
  if (!bookPages || bookPages.length === 0) return { page: state.currentPage || 1, part: bookMeta.title, chapter: "Loading book", words: 0, paras: [{ t: "p", text: "Loading " + bookMeta.title + "..." }] };
  var idx = Math.max(0, Math.min(bookPages.length - 1, (state.currentPage || 1) - 1));
  return bookPages[idx];
}

function etaStats() {
  var total = bookMeta.totalPages || 744;
  var cur = state.currentPage || 1;
  var remPages = Math.max(0, total - cur);
  var wpm = state.wpm || 265;
  var remMins = Math.round((remPages * 188) / wpm);
  return {
    pct: Math.round((cur / total) * 100),
    pgHr: Math.round((wpm * 60) / 188),
    etaBook: "~" + Math.floor(remMins / 60) + "h " + (remMins % 60) + "m left",
    etaChap: readerChapterEtaShort(Math.max(2, Math.round((remMins % 25) + 6)))
  };
}

var touchStartX = 0;
var readerSwipeStart = null, readerStatusPeek = false, readerStatusTimer = null;
function onReaderTouchStart(e) {
  var t=e && e.touches && e.touches.length===1 ? e.touches[0] : null;
  readerSwipeStart=t ? {x:t.clientX,y:t.clientY,id:t.identifier} : null;
}
function readerShowsSystemBar() {
  return currentView!=="reader" || !readerIsFull() || readerStatusPeek;
}
function readerSetStatusPeek(show) {
  if(readerStatusTimer!==null) clearTimeout(readerStatusTimer);
  readerStatusTimer=null;
  readerStatusPeek=show && currentView==="reader" && readerIsFull();
  if(readerStatusPeek) readerStatusTimer=setTimeout(function(){readerSetStatusPeek(false);},4500);
}


function turnPage(delta) {
  var total = bookPages.length || bookMeta.totalPages || 744;
  var elapsedSec = (Date.now() - pageOpenedAt) / 1000;
  var pg = currentPageObj();
  if (delta > 0 && elapsedSec > 4 && elapsedSec < 300 && pg.words > 40) {
    var instWpm = Math.round((pg.words / elapsedSec) * 60);
    if (instWpm >= 110 && instWpm <= 650) state.wpm = Math.round(state.wpm * 0.7 + instWpm * 0.3);
    state.readingMinsToday = (state.readingMinsToday || 0) + Math.round(elapsedSec / 60);
  }
  pageOpenedAt = Date.now();
  state.currentPage = Math.max(1, Math.min(total, (state.currentPage || 1) + delta));
  saveState();
  render();
}

function jumpToPage(p) {
  if (currentView === "reader" && p !== (state.currentPage || 1)) readerBack = { page: state.currentPage || 1, screen: readerScreen };
  readerScreenPage = -1;
  state.currentPage = Math.max(1, Math.min(bookPages.length || 744, p)); saveState(); setView("reader");
}

function toggleBookmark() {
  var pg = currentPageObj();
  var found = -1;
  for (var i = 0; i < state.bookmarks.length; i++) if (state.bookmarks[i].page === state.currentPage) { found = i; break; }
  if (found >= 0) state.bookmarks.splice(found, 1);
  else state.bookmarks.unshift({ page: state.currentPage, chapter: pg.chapter, note: (pg.paras[0] ? pg.paras[0].text.slice(0, 48) : pg.chapter) });
  saveState();
  render();
}

function saveHighlight() {
  var pg = currentPageObj();
  if (!state.highlights) state.highlights = [];
  state.highlights.unshift({ page: state.currentPage, quote: (pg.paras[0] ? pg.paras[0].text.slice(0, 110) : ""), note: "Dict: " + dictQuery });
  saveState();
  folioSyncStatus = "Highlight saved";
  readerDrawer = null;
  render();
}

var lockPreviewOpen = false;

function lockArtPath(file) {
  return "artworks/" + (isLandscape ? "landscape/" : "portrait/") + encodeURIComponent(file);
}

function selectLockScreenArt(artFile) {
  state.coverMode = "art";
  state.lockScreenArt = artFile || "";
  state.orientation = isLandscape ? "L" : "P";
  saveState();
  xhrJSON("POST", API_BASE + "/api/lockscreen", { art: state.lockScreenArt, mode: "art", orientation: state.orientation }, function () {});
  render();
}

function useCurrentBookCover() {
  state.coverMode = "book";
  state.bookCoverArt = activeBookEntry().lockArt;
  saveState();
  render();
}
function selectedLockArt() { return state.coverMode === "book" ? activeBookEntry().lockArt : state.lockScreenArt; }

function openLockPreview() {
  lockPreviewOpen = true;
  render();
}

function closeLockPreview() {
  lockPreviewOpen = false;
  render();
}

function nextFolio() { folioIdx = (folioIdx + 1) % ((folioData.notebooks && folioData.notebooks.length) || 1); render(); }
var folioSyncBusy = false;
function syncFolio() {
  folioSyncBusy = true;
  folioSyncStatus = "● Syncing over Wi-Fi...";
  render();
  xhrJSON("POST", API_BASE + "/api/folio/sync", {}, function (err, res) {
    folioSyncBusy = false;
    if (!err && res && res.synced) {
      xhrJSON("GET", API_BASE + "/api/folio", null, function (e2, d2) {
        if (!e2 && d2) {
          folioData = d2;
          var nbC = (d2.notebooks && d2.notebooks.length) || 0;
          var tdC = (d2.counts && d2.counts.todos) || (d2.priorities_and_todos && d2.priorities_and_todos.length) || 0;
          folioSyncStatus = "✓ Synced " + (res.at || "now") + " (" + nbC + " NB · " + tdC + " todos)";
        } else {
          folioSyncStatus = "✓ Synced " + (res.at || "now");
        }
        render();
      });
    } else {
      folioSyncStatus = "✕ Sync failed — check Wi-Fi";
      render();
    }
  });
}

function stepHour(d) { editHour = (editHour + d + 24) % 24; render(); }
function stepMin(d) { editMin = (editMin + d + 60) % 60; render(); }
function addAlarm() { state.alarms.push({ id: Date.now(), hour: editHour, min: editMin, label: "Custom Alarm", on: true, daily: true }); saveState(); render(); }
function toggleAlarm(id) {
  for (var i = 0; i < state.alarms.length; i++) if (state.alarms[i].id === id) state.alarms[i].on = !state.alarms[i].on;
  saveState();
  render();
}
function toggleAlwaysOn() {
  state.alwaysOn = (state.alwaysOn !== true);
  saveState();
  xhrJSON("POST", API_BASE + "/api/system/alwayson", { alwaysOn: state.alwaysOn }, function () {});
  render();
}
function lockScreenNow() {
  state.alwaysOn = false;
  saveState();
  xhrJSON("POST", API_BASE + "/api/system/sleep", {}, function () {});
}
function openBluetoothDialog() { xhrJSON("POST", API_BASE + "/api/system/bt", {}, function () {}); }
function exitToKindle() { xhrJSON("POST", API_BASE + "/api/system/exit", {}, function () {}); }

function renderBookCard() {
  var st = etaStats();
  return '' +
    '<div id="card-book" class="card bento-card" onclick="setView(\'reader\')">' +
      '<div class="bar-tbl bar-tbl-fixed"><span class="card-label bar-cell-l"><div class="truncate">Reading Now</div></span><span class="card-label bar-cell-r" style="width:76px;">' + state.bookmarks.length + ' BM</span></div>' +
      '<div id="book-cover-box" class="book-cover-box"><img id="book-cover-img" src="' + esc(activeBookEntry().cover) + '" class="book-cover-img" alt="Book cover" /></div>' +
      '<div class="card-footer">' +
        '<div style="font-size:' + Math.round(24 * uiScale) + 'px;font-weight:700;" class="truncate">' + esc(bookMeta.shortTitle) + '</div>' +
        '<div style="font-size:' + Math.round(18 * uiScale) + 'px;font-weight:700;margin-top:2px;" class="truncate">' + st.pct + '% · p.' + state.currentPage + ' · ' + state.wpm + ' WPM</div>' +
        '<div class="pill-track"><div class="pill-fill" style="width:' + st.pct + '%"></div></div>' +
        '<div class="bar-tbl bar-tbl-fixed" style="margin-top:4px;">' +
          '<span class="bar-cell-l" style="font-size:' + Math.round(17 * uiScale) + 'px;color:#555550;"><div class="truncate">' + st.etaBook + '</div></span>' +
          '<span class="bar-cell-r" style="width:78px;"><button class="btn btn-sm btn-dark" onclick="event.stopPropagation(); setView(\'codex\')">Stats</button></span>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function renderFolioCard() {
  var nbs = folioData.notebooks || [];
  var nb = nbs[folioIdx] || { id: "", title: "Folio", updatedBy: "Sushi" };
  var todos = folioData.priorities_and_todos || folioData.todos || [];
  var todoCount = (folioData.counts && folioData.counts.todos) || todos.length;
  var pages = folioData.recent_pages || [];
  var nbPages = [];
  for (var p = 0; p < pages.length; p++) if (pages[p].parentId === nb.id) nbPages.push(pages[p]);
  var usePages = nbPages.length ? nbPages : pages;
  var topPage = usePages[0] ? usePages[0].title : "Folio Workspace";
  var secPage = usePages[1] ? usePages[1].title : (pages[0] ? pages[0].title : "Synced Notes");

  var todoLines = "";
  for (var t = 0; t < todos.length && t < (isLandscape ? 6 : 4); t++) {
    todoLines += '<div style="font-size:' + Math.round(19 * uiScale) + 'px;padding:7px 0;border-bottom:1.5px solid #DEDED8;" class="truncate">' + (todos[t].done ? "☑ " : "☐ ") + esc(todos[t].text) + '</div>';
  }

  return '' +
    '<div id="card-folio" class="card bento-card" onclick="setView(\'folio\')">' +
      '<div class="bar-tbl bar-tbl-fixed">' +
        '<span class="card-label bar-cell-l"><div class="truncate">' +
          '<svg width="22" height="22" viewBox="0 0 192 192" style="vertical-align:middle;margin-right:6px;"><rect width="192" height="192" rx="38" fill="#111"/><path d="M62 143V49h76v19H83v22h43v19H83v34z" fill="#FFF"/></svg>' +
          'FOLIO · ' + esc(nb.title) +
        '</div></span>' +
        '<span class="bar-cell-r" style="width:105px;font-size:' + Math.round(17 * uiScale) + 'px;color:#666662;"><div class="truncate">' + esc(nb.updatedBy || "Folio 0.7") + '</div></span>' +
      '</div>' +
      '<div id="folio-panel" class="folio-panel">' +
        '<div style="font-size:' + Math.round(24 * uiScale) + 'px;font-weight:700;" class="truncate">' + esc(topPage) + '</div>' +
        '<div style="font-size:' + Math.round(18 * uiScale) + 'px;color:#555550;margin:4px 0 10px 0;" class="truncate">' + esc(secPage) + ' · ' + nbs.length + ' notebooks · ' + todoCount + ' todos</div>' +
        todoLines +
      '</div>' +
      '<div class="card-footer">' +
        '<div class="bar-tbl bar-tbl-fixed">' +
          '<span class="bar-cell-l" style="font-size:' + Math.round(17 * uiScale) + 'px;color:#555550;"><div class="truncate">' + esc(folioSyncStatus) + '</div></span>' +
          '<span class="bar-cell-r" style="width:94px;">' +
            '<button class="btn btn-sm" onclick="event.stopPropagation(); nextFolio()">Next ↻</button>' +
          '</span>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function renderCalendarCard() {
  var now = new Date();
  var yr = now.getFullYear(), mo = now.getMonth(), today = now.getDate();
  var mNames = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"];
  var firstDow = (new Date(yr, mo, 1).getDay() + 6) % 7;
  var daysInMo = new Date(yr, mo + 1, 0).getDate();
  var rows = "", cell = 0, d = 1;
  var tdStyle = 'padding:' + Math.round((isLandscape ? 6 : 10) * uiScale) + 'px 0;font-size:' + Math.round((isLandscape ? 21 : 24) * uiScale) + 'px;';
  var pillSz = Math.round((isLandscape ? 34 : 42) * uiScale);
  while (d <= daysInMo) {
    rows += "<tr>";
    for (var col = 0; col < 7; col++) {
      if (cell < firstDow || d > daysInMo) rows += '<td style="' + tdStyle + '"></td>';
      else {
        rows += d === today
          ? '<td style="' + tdStyle + '"><span class="cal-today" style="width:' + pillSz + 'px;height:' + pillSz + 'px;line-height:' + pillSz + 'px;border-radius:' + Math.round(pillSz / 2) + 'px;">' + d + '</span></td>'
          : '<td style="' + tdStyle + '">' + d + '</td>';
        d++;
      }
      cell++;
    }
    rows += "</tr>";
  }
  return '' +
    '<div id="card-cal" class="card bento-card">' +
      '<div class="bar-tbl">' +
        '<span class="bar-cell-l" style="font-size:' + Math.round(25 * uiScale) + 'px;font-weight:700;">' + mNames[mo] + ' <span style="font-weight:400;color:#666662;">' + yr + '</span></span>' +
      '</div>' +
      '<table class="cal-table"><thead><tr><th>M</th><th>T</th><th>W</th><th>T</th><th>F</th><th>S</th><th>S</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '</div>';
}

function renderWeatherCard() {
  if (isLandscape) {
    return '' +
      '<div id="card-weather" class="card bento-card" onclick="refreshWeather()">' +
        '<div class="bar-tbl bar-tbl-fixed"><span class="card-label bar-cell-l"><div class="truncate">AHMEDABAD</div></span><span class="card-label bar-cell-r" style="width:28px;">↻</span></div>' +
        '<div style="margin-top:' + Math.round(20 * uiScale) + 'px;">' +
          '<div style="font-size:' + Math.round(48 * uiScale) + 'px;font-weight:700;line-height:1.05;">' + weather.temp + '°C</div>' +
          '<div style="font-size:' + Math.round(20 * uiScale) + 'px;font-weight:700;margin-top:8px;" class="truncate">' + esc(weather.desc) + '</div>' +
          '<div style="font-size:' + Math.round(18 * uiScale) + 'px;color:#666662;margin-top:4px;">H:' + weather.hi + '° · L:' + weather.lo + '°</div>' +
        '</div>' +
        '<div class="card-footer truncate" style="font-size:' + Math.round(16 * uiScale) + 'px;color:#666662;">' + esc(weather.updatedAt) + ' · Auto</div>' +
      '</div>';
  }
  return '' +
    '<div id="card-weather" class="card bento-card" onclick="refreshWeather()">' +
      '<div class="bar-tbl bar-tbl-fixed"><span class="card-label bar-cell-l"><div class="truncate">AHMEDABAD</div></span><span class="card-label bar-cell-r" style="width:28px;">↻</span></div>' +
      '<div class="bar-tbl" style="margin-top:' + Math.round(16 * uiScale) + 'px;">' +
        '<span class="bar-cell-l" style="font-size:' + Math.round(52 * uiScale) + 'px;font-weight:700;">' + weather.temp + '°C</span>' +
        '<span class="bar-cell-r" style="font-size:' + Math.round(19 * uiScale) + 'px;width:48%;"><strong>' + esc(weather.desc) + '</strong><br/><span style="color:#666662;">H:' + weather.hi + '° L:' + weather.lo + '°</span></span>' +
      '</div>' +
      '<div class="card-footer truncate" style="font-size:' + Math.round(16 * uiScale) + 'px;color:#666662;">' + esc(weather.updatedAt) + ' · Auto</div>' +
    '</div>';
}

function renderAlarmCard() {
  var active = state.alarms[0] || { hour: 7, min: 30, label: "Morning Read", on: true };
  for (var i = 0; i < state.alarms.length; i++) if (state.alarms[i].on) { active = state.alarms[i]; break; }
  return '' +
    '<div id="card-alarm" class="card bento-card" onclick="setView(\'alarms\')">' +
      '<div class="bar-tbl bar-tbl-fixed"><span class="card-label bar-cell-l"><div class="truncate">Alarm' + (state.alwaysOn !== false ? ' · HUD' : '') + '</div></span><span class="bar-cell-r" style="width:' + Math.round(68 * uiScale) + 'px;"><span class="status-pill">' + (active.on ? "ON" : "OFF") + '</span></span></div>' +
      '<div style="margin-top:' + Math.round(14 * uiScale) + 'px;">' +
        '<div style="font-size:' + Math.round((isLandscape ? 46 : 50) * uiScale) + 'px;font-weight:700;line-height:1.05;">' + pad2(active.hour) + ':' + pad2(active.min) + '</div>' +
        '<div style="font-size:' + Math.round(18 * uiScale) + 'px;color:#555550;margin-top:4px;" class="truncate">' + esc(active.label) + '</div>' +
      '</div>' +
      '<div class="card-footer">' +
        '<div class="bar-tbl bar-tbl-fixed">' +
          '<span class="bar-cell-l" style="font-size:' + Math.round(16 * uiScale) + 'px;color:#666662;"><div class="truncate">' + (isLandscape ? '5m Snz' : 'Snooze 5m') + '</div></span>' +
          '<span class="bar-cell-r" style="width:' + Math.round((isLandscape ? 92 : 118) * uiScale) + 'px;"><button class="btn btn-sm" onclick="event.stopPropagation(); testAlarm()">' + (isLandscape ? 'Ring' : 'Ring Test') + '</button></span>' +
        '</div>' +
      '</div>' +
    '</div>';
}

var artPage = 0;
function artThumbPath(file) {
  return "artworks/thumbs/" + encodeURIComponent(String(file || "").replace(/\.[^.]+$/, ".jpg"));
}
function stepArtPage(d) {
  var per = isLandscape ? 6 : 6;
  var maxP = Math.max(0, Math.ceil(((artworks && artworks.length) || 1) / per) - 1);
  artPage = Math.max(0, Math.min(maxP, artPage + d));
  render();
}

function renderCoversView() {
  var body = "";
  var previewModal = "";
  if (lockPreviewOpen && selectedLockArt()) {
    previewModal = '<div onclick="closeLockPreview()" style="position:fixed;top:0;left:0;right:0;bottom:0;background:#FFF;z-index:99;text-align:center;">' +
      '<img src="' + lockArtPath(selectedLockArt()) + '" style="width:100%;height:100%;object-fit:contain;" />' +
      '<div style="position:absolute;bottom:24px;left:50%;margin-left:-160px;width:320px;background:rgba(17,17,17,0.85);color:#FFF;padding:10px 18px;border-radius:999px;font-size:20px;font-weight:700;">Tap anywhere to close preview</div>' +
    '</div>';
  }
  var totalPages = Math.max(1, Math.ceil(((artworks && artworks.length) || 0) / 6));
  if (artPage >= totalPages) artPage = totalPages - 1;
  if (!artworks || artworks.length === 0) {
    body = '' +
      '<div style="position:absolute;top:118px;bottom:80px;left:28px;right:28px;background:#F4F4F0;border:2px solid #D4D4D0;border-radius:22px;padding:48px;text-align:center;">' +
        '<div style="font-size:32px;font-weight:700;margin-top:80px;">Lock Screen Artwork Ready</div>' +
        '<div style="font-size:22px;color:#555550;margin-top:20px;line-height:1.5;">No artworks loaded yet.</div>' +
      '</div>';
  } else {
    var start = artPage * 6;
    var end = Math.min(artworks.length, start + 6);
    var tiles = "";
    for (var i = start; i < end; i++) {
      var a = artworks[i], sel = (state.lockScreenArt === a.file);
      tiles += '' +
        '<div class="art-tile" style="' + (sel ? "border-color:#111;background:#ECECE6;" : "") + '" onclick="selectLockScreenArt(\'' + esc(a.file) + '\')">' +
          '<img src="' + artThumbPath(a.file) + '" data-kpsrc="' + artThumbPath(a.file) + '" data-kpfallback="' + lockArtPath(a.file) + '" onerror="kpArtworkImageError(this)" />' +
          '<div style="font-size:18px;font-weight:700;margin-top:6px;" class="truncate">' + (sel ? "✓ " : "") + esc(a.label || a.name || a.file) + '</div>' +
        '</div>';
    }
    body = '<div class="art-grid" style="top:116px;bottom:76px;overflow:hidden;">' + tiles + '</div>' +
      '<div class="card-footer"><div class="bar-tbl">' +
        '<span class="bar-cell-l"><button class="btn btn-sm" onclick="stepArtPage(-1)">◀ Prev</button></span>' +
        '<span style="display:table-cell;vertical-align:middle;text-align:center;font-size:20px;font-weight:700;">Page ' + (artPage + 1) + ' / ' + totalPages + '</span>' +
        '<span class="bar-cell-r"><button class="btn btn-sm btn-dark" onclick="stepArtPage(1)">Next ▶</button></span>' +
      '</div></div>';
  }
  return previewModal + '' +
    '<div class="card full-view">' +
      '<div style="position:absolute;top:64px;left:22px;right:22px;z-index:2;"><button class="btn btn-sm" onclick="useCurrentBookCover()">' + (state.coverMode === "book" ? "✓ " : "") + 'Use current book cover</button></div>' +
      '<div class="bar-tbl" style="height:64px;">' +
        '<strong class="bar-cell-l" style="font-size:27px;">Lock Art (' + artworks.length + ' · ' + (isLandscape ? "4:3" : "3:4") + ')</strong>' +
        '<span class="bar-cell-r">' +
          '<button class="btn btn-sm" style="margin-right:8px;" onclick="toggleOrient()">Rotate ' + (isLandscape ? "4:3" : "3:4") + '</button>' +
          (state.lockScreenArt ? '<button class="btn btn-sm" style="margin-right:8px;" onclick="openLockPreview()">Preview</button>' : '') +
          '<button class="btn btn-sm btn-dark" onclick="setView(\'home\')">← Home</button>' +
        '</span>' +
      '</div>' +
      body +
    '</div>';
}

function bionicHtml(txt) {
  var safe = esc(txt);
  if (state.bionicMode === false) return safe;
  return safe.replace(/\b([A-Za-z]{3,})\b/g, function (w) {
    var cut = Math.max(1, Math.ceil(w.length * 0.42));
    return "<strong>" + w.slice(0, cut) + "</strong>" + w.slice(cut);
  });
}

// ---- Reader: full screen, edge taps and screen-sized pages (no scrolling) ----
// A book page is cut into screens of whole lines, measured after layout, so a
// line is never sliced and the text never scrolls. Turning within a book page
// only moves the text and resizes its clip; nothing else on the panel repaints.
var KP_READER_TOP = 56;            // top page margin; the Kindle status bar may draw over it
var KP_READER_FOOT = 64;           // progress line at the bottom
var KP_READER_CHROME_TOP = 156;    // toolbar height while the controls show
var KP_READER_CHROME_BOTTOM = 150; // scrubber height while the controls show
var KP_READER_BACK_ZONE = 0.30;    // left 30% turns back, the rest turns forward
var KP_READER_FOOTERS = ["chapter", "book", "page", "none"];
var readerScreen = 0, readerScreenPage = -1, readerScreens = [], readerWantLast = false;
var readerChrome = false, readerBack = null, readerLastSwipeAt = 0, readerTocPage = -1;
var readerIndex = null, readerRelayoutTimer = null, readerScreenPages = [], readerMarks = [], readerFrac = 0;
var KP_READER_SECTION = 20;        // most source pages drawn as one flow
var readerAnchor = 0, readerSecKey = -2;

function readerIsFull() { return state.readerFull !== false; }
function readerChromeOn() { return !readerIsFull() || readerChrome; }
function kpStop(e) { if (e && e.stopPropagation) e.stopPropagation(); }
function readerTotalPages() { return bookPages.length || bookMeta.totalPages || 744; }

function readerGeometry() {
  var W = viewW, H = viewH, fs = state.fontSize || 28, lh = state.lineHeight || 1.58;
  var lp = Math.round(fs * lh);
  var baseSide = (state.marginPx || 44) + 24;
  // Less side padding in landscape Reader only (3x3 Library is completely separate).
  var side = isLandscape ? Math.max(16, Math.round((state.marginPx || 44) * 0.52) + 6) : baseSide;
  var textW = W - side * 2, cap = Math.round(fs * (isLandscape ? 52 : 40));
  if (textW > cap) textW = cap;
  if (textW < 240) textW = Math.max(240, W - 40);
  var pinned = !readerIsFull();
  var top = pinned ? KP_READER_CHROME_TOP + 18 : KP_READER_TOP + 12;
  var bottom = pinned ? KP_READER_CHROME_BOTTOM + 14 : KP_READER_FOOT + 10;
  return { W: W, H: H, fs: fs, lp: lp, left: Math.round((W - textW) / 2), textW: textW, top: top,
           maxH: Math.max(lp, H - top - bottom) };
}

// Chapter boundaries and running word counts, rebuilt only when the book changes.
function readerBookIndex() {
  if (readerIndex && readerIndex.pages === bookPages && readerIndex.n === bookPages.length) return readerIndex;
  var n = bookPages.length, cum = [0], chOf = [], chapters = [], i;
  for (i = 0; i < n; i++) cum.push(cum[i] + (bookPages[i].words || 0));
  for (i = 0; i < n; i++) {
    var key = (bookPages[i].part || "") + "|" + (bookPages[i].chapter || "");
    if (!chapters.length || chapters[chapters.length - 1].key !== key)
      chapters.push({ key: key, part: bookPages[i].part || "", chapter: bookPages[i].chapter || "", start: i });
    chOf.push(chapters.length - 1);
  }
  for (i = 0; i < chapters.length; i++) {
    chapters[i].end = (i + 1 < chapters.length ? chapters[i + 1].start : n) - 1;
    chapters[i].partStart = i === 0 || chapters[i - 1].part !== chapters[i].part;
  }
  readerIndex = { pages: bookPages, n: n, cum: cum, chOf: chOf, chapters: chapters };
  return readerIndex;
}
// The run of source pages drawn as one continuous flow: the current chapter,
// in pieces of at most KP_READER_SECTION pages. 0-based, inclusive.
function readerSection() {
  if (!bookPages.length) return null;
  var ix = readerBookIndex(), idx = Math.max(0, Math.min(ix.n - 1, (state.currentPage || 1) - 1));
  var ch = ix.chapters[ix.chOf[idx]];
  var a = ch.start + Math.floor((idx - ch.start) / KP_READER_SECTION) * KP_READER_SECTION;
  return { a: a, b: Math.min(ch.end, a + KP_READER_SECTION - 1) };
}
function readerFlowHtml(pg, fontCss) {
  var sec = readerSection(), html = "", list = [], k, j;
  if (sec) for (k = sec.a; k <= sec.b; k++) list.push({ n: k + 1, pg: bookPages[k] });
  else list.push({ n: 0, pg: pg });
  for (k = 0; k < list.length; k++) {
    var paras = list[k].pg.paras || [];
    if (list[k].n) html += '<div data-page="' + list[k].n + '" style="height:0;overflow:hidden;"></div>';
    for (j = 0; j < paras.length; j++) {
      var item = paras[j];
      if (item.t === "part" || item.t === "h") html += '<div style="font-family:' + fontCss + ';font-weight:700;font-size:' + ((state.fontSize || 28) + 5) + 'px;margin:18px 0 14px 0;">' + esc(item.text) + '</div>';
      else html += '<p style="margin-bottom:20px;">' + bionicHtml(item.text) + '</p>';
    }
  }
  return html;
}
function readerMinutesText(words, where) {
  var mins = Math.round(words / Math.max(60, state.wpm || 265));
  if (mins < 1) return "Less than a minute left in " + where;
  if (mins < 60) return mins + " min left in " + where;
  return Math.floor(mins / 60) + " h " + (mins % 60) + " min left in " + where;
}
function readerChapterEtaShort(fallbackMins) {
  if (!bookPages.length) return "~" + fallbackMins + "m Ch.";
  var ix = readerBookIndex(), idx = Math.max(0, Math.min(ix.n - 1, (state.currentPage || 1) - 1));
  var ch = ix.chapters[ix.chOf[idx]];
  return "~" + Math.max(1, Math.round((ix.cum[ch.end + 1] - ix.cum[idx]) / Math.max(60, state.wpm || 265))) + "m Ch.";
}
function readerProgress() {
  var total = readerTotalPages(), page = state.currentPage || 1;
  var frac = readerFrac || 0;
  var out = { page: page, total: total, pct: Math.floor(((page - 1 + frac) / total) * 100), chapterLeft: "", bookLeft: "" };
  if (!bookPages.length) { out.bookLeft = etaStats().etaBook; return out; }
  var ix = readerBookIndex(), idx = Math.max(0, Math.min(ix.n - 1, page - 1));
  var done = ix.cum[idx] + (bookPages[idx].words || 0) * frac, ch = ix.chapters[ix.chOf[idx]];
  out.pct = Math.floor((done / Math.max(1, ix.cum[ix.n])) * 100);
  out.chapterLeft = readerMinutesText(Math.max(0, ix.cum[ch.end + 1] - done), "chapter");
  out.bookLeft = readerMinutesText(Math.max(0, ix.cum[ix.n] - done), "book");
  return out;
}
function readerFooterText(p) {
  var m = state.readerFooter || "chapter";
  if (m === "chapter") return p.chapterLeft || p.bookLeft;
  if (m === "book") return p.bookLeft;
  if (m === "page") return "Page " + p.page + " of " + p.total;
  return "";
}
function cycleReaderFooter(e) {
  kpStop(e);
  var m = state.readerFooter || "chapter", i = 0, k;
  for (k = 0; k < KP_READER_FOOTERS.length; k++) if (KP_READER_FOOTERS[k] === m) i = k;
  state.readerFooter = KP_READER_FOOTERS[(i + 1) % KP_READER_FOOTERS.length];
  saveState();
  updateReaderFooter();
}
function updateReaderFooter() {
  var p = readerProgress(), none = state.readerFooter === "none";
  var l = document.getElementById("rd-foot-l"), r = document.getElementById("rd-foot-r");
  if (l) l.innerHTML = esc(readerFooterText(p)) || "&nbsp;";
  if (r) r.innerHTML = none ? "&nbsp;" : p.pct + "%";
  var info = document.getElementById("rd-info");
  if (info) info.innerHTML = esc("Page " + p.page + " of " + p.total + " · " + p.pct + "% · " + (p.chapterLeft || p.bookLeft));
  var fill = document.getElementById("rd-fill");
  if (fill) fill.style.width = Math.max(0, Math.min(100, p.pct)) + "%";
}

// Cut the rendered book page into screens of whole lines.
var readerLineBoxes = [];
function layoutReaderScreens() {
  readerLineBoxes = [];
  var clip = document.getElementById("rd-clip"), flow = document.getElementById("rd-flow");
  if (!clip || !flow) return;
  var maxH = parseInt(clip.getAttribute("data-maxh"), 10) || 600;
  var lp = parseFloat(flow.getAttribute("data-lp")) || 44;
  var boxes = [], marks = [], kids = flow.childNodes, i, j;
  for (i = 0; i < kids.length; i++) {
    var el = kids[i];
    if (el.nodeType !== 1) continue;
    var t = el.offsetTop, h = el.offsetHeight, mark = el.getAttribute("data-page");
    if (mark) { marks.push({ page: parseInt(mark, 10), top: t }); continue; }
    if (!(h > 0)) continue;
    var n = h > lp * 1.5 ? Math.max(1, Math.round(h / lp)) : 1, step = h / n;
    for (j = 0; j < n; j++) boxes.push({ top: t + j * step, bottom: t + (j + 1) * step });
  }
  // Opening or jumping to a page starts a screen exactly at that page's first
  // line (like "go to location"); turning keeps the same cuts until you leave.
  var sec = readerSection(), secKey = sec ? sec.a : -1, page = state.currentPage || 1, idx = 0;
  var keep = !readerWantLast && readerSecKey === secKey && readerScreenPage === page;
  var anchor = readerWantLast ? 0 : keep ? readerAnchor : page;
  var cut = readerCut(boxes, marks, anchor, maxH);
  if (readerWantLast) { idx = cut.screens.length - 1; readerWantLast = false; }
  else if (keep && readerScreen >= 0 && readerScreen < cut.screens.length && cut.pages[readerScreen] === page) idx = readerScreen;
  else {
    if (anchor !== page) { anchor = page; cut = readerCut(boxes, marks, anchor, maxH); }
    for (i = cut.pages.length - 1; i >= 0; i--) if (cut.pages[i] === page) idx = i;
  }
  readerScreens = cut.screens; readerScreenPages = cut.pages; readerMarks = marks; readerLineBoxes = boxes;
  readerAnchor = anchor; readerSecKey = secKey; readerScreen = idx;
  if (cut.pages[idx] !== page) { state.currentPage = cut.pages[idx]; saveState(); }
  readerScreenPage = state.currentPage || 1;
  applyReaderScreen();
}
// Greedy screens of whole lines, with a forced break where page anchorPage starts.
function readerCut(boxes, marks, anchorPage, maxH) {
  var at = 0, k, screens = [], pages = [];
  if (anchorPage) for (k = 0; k < marks.length; k++) if (marks[k].page === anchorPage) {
    for (at = 0; at < boxes.length && boxes[at].top < marks[k].top - 0.5; at++) {}
  }
  function run(from, to) {
    var i = from;
    while (i < to) {
      var s = boxes[i].top, e = boxes[i].bottom, j = i + 1;
      while (j < to && boxes[j].bottom - s <= maxH + 0.5) { if (boxes[j].bottom > e) e = boxes[j].bottom; j++; }
      screens.push({ s: Math.floor(s), e: Math.ceil(e), raw: s });
      i = j;
    }
  }
  run(0, at);
  run(at, boxes.length);
  if (!screens.length) screens.push({ s: 0, e: maxH });
  // Each screen belongs to the source page its first line comes from.
  for (var i = 0; i < screens.length; i++) {
    var pgOf = state.currentPage || 1;
    for (k = 0; k < marks.length; k++) if (marks[k].top <= (screens[i].raw === undefined ? screens[i].s : screens[i].raw) + 0.5) pgOf = marks[k].page;
    pages.push(pgOf);
  }
  return { screens: screens, pages: pages };
}
function applyReaderScreen() {
  var clip = document.getElementById("rd-clip"), flow = document.getElementById("rd-flow");
  if (!clip || !flow || !readerScreens.length) return;
  var sc = readerScreens[readerScreen] || readerScreens[0];
  flow.style.top = (-sc.s) + "px";
  clip.style.height = Math.max(1, sc.e - sc.s) + "px";
  // How far into its source page this screen starts, for progress and time left.
  var p = readerScreenPages[readerScreen] || state.currentPage || 1, top = null, next = null, k;
  for (k = 0; k < readerMarks.length; k++) {
    if (readerMarks[k].page === p) top = readerMarks[k].top;
    if (readerMarks[k].page === p + 1) next = readerMarks[k].top;
  }
  if (next === null) next = flow.offsetHeight;
  readerFrac = top === null || next <= top ? 0 : Math.max(0, Math.min(0.99, (sc.s - top) / (next - top)));
  var bm = false;
  for (k = 0; k < (state.bookmarks || []).length; k++) if (state.bookmarks[k].page === state.currentPage) bm = true;
  var ear = document.getElementById("rd-dogear"), bmBtn = document.getElementById("rd-bm");
  if (ear) ear.style.display = bm ? "block" : "none";
  if (bmBtn) { bmBtn.innerHTML = bm ? "★" : "☆"; bmBtn.className = "btn btn-sm" + (bm ? " btn-dark" : ""); }
  updateReaderFooter();
}
// The screen moved within the flow: follow its source page (reading speed, save).
function readerSyncPage() {
  var p = readerScreenPages[readerScreen];
  if (!p || p === (state.currentPage || 1)) return;
  readerNotePageTurn(p);
  state.currentPage = p;
  readerScreenPage = p;
  saveState();
}
// Same reading-speed rule as turnPage(): time spent on the page just finished.
function readerNotePageTurn(newPage) {
  var old = state.currentPage || 1, pg = currentPageObj(), el = (Date.now() - pageOpenedAt) / 1000;
  if (newPage === old + 1 && el > 4 && el < 300 && pg.words > 40) {
    var inst = Math.round((pg.words / el) * 60);
    if (inst >= 110 && inst <= 650) state.wpm = Math.round(state.wpm * 0.7 + inst * 0.3);
    state.readingMinsToday = (state.readingMinsToday || 0) + Math.round(el / 60);
  }
  pageOpenedAt = Date.now();
}
function readerGoPage(p) {
  readerNotePageTurn(p);
  state.currentPage = p;
  readerScreenPage = -1;
  saveState();
  render();
}
function readerAfterRender() {
  layoutReaderScreens();
  // Re-measure once in case a font arrived after the first layout.
  if (readerRelayoutTimer) clearTimeout(readerRelayoutTimer);
  readerRelayoutTimer = setTimeout(function () { readerRelayoutTimer = null; if (currentView === "reader") layoutReaderScreens(); }, 400);
}

function readerLineStep(boxes, from, maxH) {
  var i=0,j,edge;
  while(i<boxes.length && boxes[i].top<=from+0.5) i++;
  if(i===boxes.length) return null;
  edge=boxes[i].bottom;
  for(j=i+1;j<boxes.length && boxes[j].bottom-boxes[i].top<=maxH+0.5;j++) edge=boxes[j].bottom;
  return {top:boxes[i].top,height:Math.max(1,Math.ceil(edge-boxes[i].top))};
}

function readerNextLine() {
  var clip=document.getElementById("rd-clip"),flow=document.getElementById("rd-flow");
  if(!clip || !flow || !readerLineBoxes.length) return false;
  var from=-(parseFloat(flow.style.top)||0);
  var move=readerLineStep(readerLineBoxes,from,parseInt(clip.getAttribute("data-maxh"),10)||600);
  if(!move) {
    var sec=readerSection(), p=sec?sec.b+2:(state.currentPage||1)+1;
    if(p>readerTotalPages()) return false;
    readerGoPage(p); return true;
  }
  flow.style.top=(-move.top)+"px"; clip.style.height=move.height+"px";
  for(var i=readerScreens.length-1;i>=0;i--) if(readerScreens[i].s<=move.top+0.5){readerScreen=i;break;}
  var page=state.currentPage||1,top=null,next=flow.offsetHeight;
  for(var j=0;j<readerMarks.length;j++) {
    if(readerMarks[j].top<=move.top+0.5){page=readerMarks[j].page;top=readerMarks[j].top;}
    else {next=readerMarks[j].top;break;}
  }
  if(page!==(state.currentPage||1)){readerNotePageTurn(page);state.currentPage=page;readerScreenPage=page;saveState();}
  readerFrac=top===null||next<=top?0:Math.max(0,Math.min(0.99,(move.top-top)/(next-top)));
  updateReaderFooter(); return true;
}

function readerNext() {
  if (readerScreen < readerScreens.length - 1) { readerScreen++; readerSyncPage(); applyReaderScreen(); return; }
  var sec = readerSection(), next = sec ? sec.b + 2 : (state.currentPage || 1) + 1;
  if (next > readerTotalPages()) { if (window.kpToast) window.kpToast("End of book", false, 2200); return; }
  readerGoPage(next);
}
function readerPrev() {
  if (readerScreen > 0) { readerScreen--; readerSyncPage(); applyReaderScreen(); return; }
  var sec = readerSection(), prev = sec ? sec.a : (state.currentPage || 1) - 1;
  if (prev < 1) return;
  readerWantLast = true;
  readerGoPage(prev);
}
function readerJump(p) {
  p = Math.max(1, Math.min(readerTotalPages(), Math.round(p)));
  if (p !== (state.currentPage || 1)) readerBack = { page: state.currentPage || 1, screen: readerScreen };
  state.currentPage = p; readerScreenPage = -1; readerDrawer = null;
  pageOpenedAt = Date.now();
  saveState();
  render();
}
function readerGoBack(e) {
  kpStop(e);
  if (!readerBack) return;
  var to = readerBack;
  readerBack = { page: state.currentPage || 1, screen: readerScreen };
  state.currentPage = to.page; readerScreenPage = -1;
  pageOpenedAt = Date.now();
  saveState();
  render();
}
function readerScrub(e, left, width) {
  kpStop(e);
  var x = (e && typeof e.clientX === "number") ? e.clientX : left;
  var f = Math.max(0, Math.min(1, (x - left) / Math.max(1, width)));
  readerJump(1 + f * (readerTotalPages() - 1));
}
function readerSetChrome(on) {
  readerChrome = !!on;
  var show = readerChromeOn();
  var t = document.getElementById("rd-top"), b = document.getElementById("rd-bottom"), f = document.getElementById("rd-foot");
  if (t) t.style.display = show ? "block" : "none";
  if (b) b.style.display = show ? "block" : "none";
  if (f) f.style.display = show ? "none" : "block";
  updateReaderFooter();
  if (typeof window.kpSyncReadingChrome === "function") window.kpSyncReadingChrome();
}

function readerAaExtras() {
  var full = readerIsFull(), dark = state.readerTheme === "dark", tex = !!state.readerTexture;
  return '<button class="btn btn-sm ' + (full ? "btn-dark" : "") + '" onclick="state.readerFull=true;saveState();render()">Full screen</button> ' +
    '<button class="btn btn-sm ' + (!full ? "btn-dark" : "") + '" onclick="state.readerFull=false;saveState();render()">Classic</button> ' +
    '<button class="btn btn-sm ' + (!dark ? "btn-dark" : "") + '" onclick="state.readerTheme=\'paper\';saveState();render()">Paper</button> ' +
    '<button class="btn btn-sm ' + (dark ? "btn-dark" : "") + '" onclick="state.readerTheme=\'dark\';saveState();render()">Dark</button> ' +
    '<button class="btn btn-sm ' + (tex ? "btn-dark" : "") + '" onclick="state.readerTexture=' + (!tex) + ';saveState();render()">Texture</button>';
}

function renderReaderToc() {
  var box = '<div style="position:absolute;top:' + (KP_READER_CHROME_TOP + 10) + 'px;left:24px;right:24px;background:#F2F2EE;color:#111;border:2.5px solid #111;border-radius:18px;padding:18px;font-size:21px;">';
  var head = '<div class="bar-tbl" style="margin-bottom:8px;"><strong class="bar-cell-l">Contents</strong><span class="bar-cell-r"><button class="btn btn-sm" onclick="readerDrawer=null;render()">✕</button></span></div>';
  if (!bookPages.length) return box + head + '<div>Contents appear once the book has loaded.</div></div>';
  var ix = readerBookIndex(), chs = ix.chapters, per = 9;
  var cur = ix.chOf[Math.max(0, Math.min(ix.n - 1, (state.currentPage || 1) - 1))];
  var pages = Math.ceil(chs.length / per);
  if (readerTocPage < 0 || readerTocPage >= pages) readerTocPage = Math.floor(cur / per);
  var rows = "";
  for (var i = readerTocPage * per; i < Math.min(chs.length, (readerTocPage + 1) * per); i++) {
    var c = chs[i], on = i === cur;
    rows += '<div onclick="readerJump(' + (c.start + 1) + ')" style="position:relative;height:52px;border-bottom:1px solid #C8C8C4;' + (on ? "background:#111;color:#FFF;" : "") + '">' +
      '<div class="truncate" style="position:absolute;left:12px;right:110px;top:12px;font-size:20px;' + (on ? "font-weight:700;" : "") + '">' + esc(c.chapter) +
        '<span style="font-size:15px;color:' + (on ? "#DDD" : "#777") + ';"> · ' + esc(c.part) + '</span></div>' +
      '<div style="position:absolute;right:12px;top:14px;font-size:18px;">p.' + (c.start + 1) + '</div></div>';
  }
  var pager = '<div class="bar-tbl" style="margin-top:12px;"><span class="bar-cell-l"><button class="btn btn-sm" onclick="readerTocPage=Math.max(0,readerTocPage-1);render()">◀ Earlier</button></span>' +
    '<span style="display:table-cell;text-align:center;vertical-align:middle;font-size:18px;">' + (readerTocPage + 1) + ' / ' + pages + '</span>' +
    '<span class="bar-cell-r"><button class="btn btn-sm" onclick="readerTocPage=Math.min(' + (pages - 1) + ',readerTocPage+1);render()">Later ▶</button></span></div>';
  return box + head + rows + pager + '</div>';
}

function renderReaderShell(pg, isBM, fontCss, bodyHtml, drawerHtml) {
  var g = readerGeometry(), chrome = readerChromeOn(), dark = state.readerTheme === "dark";
  var bg = dark ? "#000000" : "#FFFFFF", fg = dark ? "#F2F2F2" : "#111111", dim = dark ? "#BBBBBB" : "#555555";
  var texCss = state.readerTexture ? (dark ? "background-image:radial-gradient(rgba(255,255,255,0.06) 1px,transparent 1px);background-size:6px 6px;" : "background-image:radial-gradient(rgba(0,0,0,0.05) 1px,transparent 1px);background-size:6px 6px;") : "";
  if (readerDrawer === "toc") drawerHtml = renderReaderToc();
  var p = readerProgress(), entry = activeBookEntry() || {};
  function btn(label, act, on, id) {
    return '<button' + (id ? ' id="' + id + '"' : "") + ' class="btn btn-sm' + (on ? " btn-dark" : "") + '" style="margin-left:6px;" onclick="' + act + '">' + label + '</button>';
  }
  function drawer(name) { return "readerDrawer=(readerDrawer==='" + name + "'?null:'" + name + "');render()"; }
  var h = '<div id="rd-root" onclick="handleReaderTap(event)" ontouchstart="onReaderTouchStart(event)" ontouchend="onReaderTouchEnd(event)" ' +
    'style="position:absolute;left:0;top:0;width:' + g.W + 'px;height:' + g.H + 'px;overflow:hidden;background:' + bg + ';color:' + fg + ';' + texCss + '">';
  h += '<div id="rd-clip" data-maxh="' + g.maxH + '" style="position:absolute;left:' + g.left + 'px;top:' + g.top + 'px;width:' + g.textW + 'px;height:' + g.maxH + 'px;overflow:hidden;">' +
    '<div id="rd-flow" data-lp="' + g.lp + '" style="position:absolute;left:0;top:0;width:' + g.textW + 'px;font-family:' + fontCss + ';font-size:' + g.fs + 'px;line-height:' + g.lp + 'px;text-align:' + (state.textAlign || "left") + ';">' +
    bodyHtml + '</div></div>';
  h += '<div id="rd-dogear" style="display:' + (isBM ? "block" : "none") + ';position:absolute;top:0;right:0;width:0;height:0;border-top:56px solid ' + fg + ';border-left:56px solid transparent;"></div>';
  h += '<div id="rd-foot" onclick="cycleReaderFooter(event)" style="position:absolute;left:' + g.left + 'px;width:' + g.textW + 'px;bottom:0;height:' + KP_READER_FOOT + 'px;display:' + (chrome ? "none" : "block") + ';font-size:19px;color:' + dim + ';">' +
    '<div class="bar-tbl" style="height:' + (KP_READER_FOOT - 16) + 'px;"><span id="rd-foot-l" class="bar-cell-l">&nbsp;</span><span id="rd-foot-r" class="bar-cell-r">&nbsp;</span></div></div>';
  h += '<div id="rd-top" onclick="kpStop(event)" style="position:absolute;left:0;top:0;width:' + g.W + 'px;height:' + KP_READER_CHROME_TOP + 'px;display:' + (chrome ? "block" : "none") + ';background:#FFFFFF;color:#111111;border-bottom:2px solid #111111;">' +
    '<div class="bar-tbl" style="position:absolute;left:24px;top:' + (KP_READER_TOP - 6) + 'px;width:' + (g.W - 48) + 'px;">' +
      '<span class="bar-cell-l"><button class="btn btn-sm btn-dark" onclick="setView(\'home\')">← Home</button></span>' +
      '<span class="bar-cell-r">' + btn("Aa", drawer("aa"), readerDrawer === "aa") + btn("Contents", drawer("toc"), readerDrawer === "toc") +
        btn("Find", drawer("search"), readerDrawer === "search") + btn("Dict", drawer("dict"), readerDrawer === "dict") +
        btn("Codex", "setView('codex')", false) + btn(isBM ? "★" : "☆", "toggleBookmark()", isBM, "rd-bm") + '</span></div>' +
    '<div class="truncate" style="position:absolute;left:24px;width:' + (g.W - 48) + 'px;top:' + (KP_READER_TOP + 54) + 'px;font-size:19px;color:#555555;">' +
      esc(entry.title || bookMeta.title || "") + ' · ' + esc(pg.part) + ' · ' + esc(pg.chapter) + '</div></div>';
  var ticks = "";
  if (bookPages.length) {
    var ix = readerBookIndex();
    for (var i = 0; i < ix.chapters.length; i++) {
      var c = ix.chapters[i], x = Math.round((c.start / Math.max(1, ix.n - 1)) * (g.textW - 2));
      ticks += '<div style="position:absolute;left:' + x + 'px;top:' + (c.partStart ? 0 : 5) + 'px;width:2px;height:' + (c.partStart ? 14 : 9) + 'px;background:#111111;"></div>';
    }
  }
  h += '<div id="rd-bottom" onclick="kpStop(event)" style="position:absolute;left:0;bottom:0;width:' + g.W + 'px;height:' + KP_READER_CHROME_BOTTOM + 'px;display:' + (chrome ? "block" : "none") + ';background:#FFFFFF;color:#111111;border-top:2px solid #111111;">' +
    '<div id="rd-scrub" onclick="readerScrub(event,' + g.left + ',' + g.textW + ')" style="position:absolute;left:' + g.left + 'px;top:14px;width:' + g.textW + 'px;height:52px;">' +
      ticks +
      '<div style="position:absolute;left:0;top:18px;width:' + (g.textW - 4) + 'px;height:10px;border:2px solid #111111;border-radius:7px;background:#FFFFFF;"></div>' +
      '<div id="rd-fill" style="position:absolute;left:0;top:18px;height:14px;width:' + p.pct + '%;background:#111111;border-radius:7px;"></div>' +
    '</div>' +
    '<div class="bar-tbl" style="position:absolute;left:' + g.left + 'px;width:' + g.textW + 'px;top:80px;">' +
      '<span id="rd-info" class="bar-cell-l truncate" style="font-size:19px;">&nbsp;</span>' +
      '<span class="bar-cell-r">' + (readerBack ? '<button class="btn btn-sm" onclick="readerGoBack(event)">↩ Back to p.' + readerBack.page + '</button>' : "") + '</span></div>' +
  '</div>';
  h += '<div onclick="kpStop(event)">' + drawerHtml + '</div>';
  return h + '</div>';
}

function onReaderTouchEnd(e) {
  var start=readerSwipeStart,t=e && e.changedTouches && e.changedTouches[0];
  readerSwipeStart=null;
  if(!start || !t || start.id!==t.identifier) return;
  var dx=t.clientX-start.x,dy=t.clientY-start.y,ax=Math.abs(dx),ay=Math.abs(dy);
  if(readerIsFull() && dy>58 && ay>ax*1.4 && start.y<145) {
    readerLastSwipeAt=Date.now();
    if(e.cancelable && e.preventDefault) e.preventDefault();
    readerSetStatusPeek(true);
    return;
  }
  if(readerStatusPeek && dy<-58 && ay>ax*1.4) {
    readerLastSwipeAt=Date.now();readerSetStatusPeek(false);return;
  }
  if(ax<=55 || ax<ay*1.25) return;
  readerLastSwipeAt=Date.now();
  if(dx<0) readerNext(); else readerPrev();
}
// Kindle-style zones: top strip opens the controls (top-right corner bookmarks),
// left 30% goes back, everything else goes forward. A tap while the controls
// or a drawer are open only closes them.
function handleReaderTap(e) {
  if (Date.now() - readerLastSwipeAt < 450) return;
  if (readerDrawer) { readerDrawer = null; render(); return; }
  if (readerIsFull() && readerChrome) { readerSetChrome(false); return; }
  var w = viewW || window.innerWidth || 1236;
  var x = (e && typeof e.clientX === "number") ? e.clientX : w;
  var y = (e && typeof e.clientY === "number") ? e.clientY : viewH / 2;
  if (readerIsFull() && y < KP_READER_TOP + 96) {
    if (x > w - 150) { toggleBookmark(); return; }
    readerSetChrome(true);
    return;
  }
  if (x < w * KP_READER_BACK_ZONE) readerPrev();
  else readerNext();
}

function renderReaderView() {
  var pg = currentPageObj(), st = etaStats();
  var isBM = false;
  for (var i = 0; i < state.bookmarks.length; i++) if (state.bookmarks[i].page === state.currentPage) { isBM = true; break; }
  var ff = state.fontFamily || "dyslexic";
  var fontCss = ff === "dyslexic" ? '"OpenDyslexic", "OpenDyslexic3", "Amazon Ember", Arial, sans-serif'
    : ff === "serif" ? '"Bookerly", Georgia, serif'
    : ff === "mono" ? 'monospace'
    : '"Amazon Ember", "Helvetica Neue", Arial, sans-serif';
  fontCss = fontCss.replace(/"/g, "'");
  var bodyHtml = readerFlowHtml(pg, fontCss);

  var drawerHtml = "";
  if (readerDrawer === "aa") {
    var isBio = (state.bionicMode !== false);
    var align = state.textAlign || "left";
    drawerHtml = '<div style="position:absolute;bottom:92px;left:24px;right:24px;background:#F2F2EE;border:2.5px solid #111;border-radius:18px;padding:18px;font-size:19px;">' +
      '<div class="bar-tbl" style="margin-bottom:10px;"><strong class="bar-cell-l">Aa Typography &amp; ADHD Focus</strong><span class="bar-cell-r"><button class="btn btn-sm" onclick="readerDrawer=null;render()">✕</button></span></div>' +
      '<div style="margin-bottom:10px;">' +
        '<button class="btn btn-sm ' + (ff==="dyslexic"?"btn-dark":"") + '" onclick="state.fontFamily=\'dyslexic\';saveState();render()">OpenDyslexic</button> ' +
        '<button class="btn btn-sm ' + (ff==="sans"?"btn-dark":"") + '" onclick="state.fontFamily=\'sans\';saveState();render()">Sans</button> ' +
        '<button class="btn btn-sm ' + (ff==="serif"?"btn-dark":"") + '" onclick="state.fontFamily=\'serif\';saveState();render()">Serif</button> ' +
        '<button class="btn btn-sm ' + (ff==="mono"?"btn-dark":"") + '" onclick="state.fontFamily=\'mono\';saveState();render()">Mono</button> ' +
        '<button class="btn btn-sm ' + (isBio?"btn-dark":"") + '" onclick="state.bionicMode=' + (!isBio) + ';saveState();render()">ADHD Bionic: ' + (isBio?"ON":"OFF") + '</button>' +
      '</div>' +
      '<div>' +
        '<button class="btn btn-sm" onclick="state.fontSize=Math.max(22,state.fontSize-2);saveState();render()">A-</button> ' +
        '<button class="btn btn-sm" onclick="state.fontSize=Math.min(72,state.fontSize+2);saveState();render()">A+</button> ' +
        '<button class="btn btn-sm" onclick="state.marginPx=Math.max(16,(state.marginPx||44)-8);saveState();render()">Pad-</button> ' +
        '<button class="btn btn-sm" onclick="state.marginPx=Math.min(96,(state.marginPx||44)+8);saveState();render()">Pad+</button> ' +
        '<button class="btn btn-sm" onclick="state.lineHeight=Math.max(1.2,Math.round(((state.lineHeight||1.58)-0.1)*100)/100);saveState();render()">Line-</button> ' +
        '<button class="btn btn-sm" onclick="state.lineHeight=Math.min(2.0,Math.round(((state.lineHeight||1.58)+0.1)*100)/100);saveState();render()">Line+</button> ' +
        '<button class="btn btn-sm ' + (align==="left"?"btn-dark":"") + '" onclick="state.textAlign=\'left\';saveState();render()">Left</button> ' +
        '<button class="btn btn-sm ' + (align==="justify"?"btn-dark":"") + '" onclick="state.textAlign=\'justify\';saveState();render()">Justify</button>' +
      '</div>' +
      '<div style="margin-top:10px;">' + readerAaExtras() + '</div>' +
    '</div>';
  } else if (readerDrawer === "dict") {
    var keys = ["sapiens", "cognitive", "revolution", "neanderthals", "imagined", "agricultural", "empire", "capitalism"];
    var chips = "";
    for (var k = 0; k < keys.length; k++) chips += '<button class="btn btn-sm ' + (dictQuery===keys[k]?"btn-dark":"") + '" style="margin:4px;" onclick="dictQuery=\'' + keys[k] + '\';render()">' + keys[k] + '</button>';
    drawerHtml = '<div style="position:absolute;bottom:92px;left:24px;right:24px;background:#F2F2EE;border:3px solid #111;border-radius:18px;padding:18px;font-size:21px;">' +
      '<div class="bar-tbl"><strong class="bar-cell-l">Offline Dictionary</strong><span class="bar-cell-r"><button class="btn btn-sm" onclick="readerDrawer=null;render()">✕</button></span></div>' +
      '<div style="margin:10px 0;">' + chips + '</div>' +
      '<div style="margin-bottom:12px;"><strong>' + esc(dictQuery) + ':</strong> ' + esc(bookDict[dictQuery] || "") + '</div>' +
      '<button class="btn btn-dark" onclick="saveHighlight()">Save Highlight to Folio</button>' +
    '</div>';
  } else if (readerDrawer === "search") {
    var hits = [];
    for (var h = 0; h < bookPages.length && hits.length < 4; h++) {
      var joined = "";
      for (var pp = 0; pp < bookPages[h].paras.length; pp++) joined += bookPages[h].paras[pp].text + " ";
      if (joined.toLowerCase().indexOf(searchQuery.toLowerCase()) >= 0) hits.push({ page: bookPages[h].page, ch: bookPages[h].chapter });
    }
    var hitsHtml = "";
    for (var hh = 0; hh < hits.length; hh++) hitsHtml += '<button class="btn btn-sm" style="margin:4px;" onclick="jumpToPage(' + hits[hh].page + ')">p.' + hits[hh].page + ' (' + esc(hits[hh].ch) + ')</button>';
    drawerHtml = '<div style="position:absolute;bottom:92px;left:24px;right:24px;background:#F2F2EE;border:3px solid #111;border-radius:18px;padding:18px;font-size:21px;">' +
      '<div class="bar-tbl"><strong class="bar-cell-l">In-Book Search: "' + esc(searchQuery) + '"</strong><span class="bar-cell-r"><button class="btn btn-sm" onclick="readerDrawer=null;render()">✕</button></span></div>' +
      '<div style="margin:10px 0;"><button class="btn btn-sm" onclick="searchQuery=\'Cognitive\';render()">Cognitive</button> <button class="btn btn-sm" onclick="searchQuery=\'Peugeot\';render()">Peugeot</button> <button class="btn btn-sm" onclick="searchQuery=\'Wheat\';render()">Wheat</button> <button class="btn btn-sm" onclick="searchQuery=\'Money\';render()">Money</button></div>' +
      '<div>' + hitsHtml + '</div>' +
    '</div>';
  }

  return renderReaderShell(pg, isBM, fontCss, bodyHtml, drawerHtml);
}

function renderCodexView() {
  var st = etaStats(), ents = bookCodex.entities || [], unlocked = [];
  for (var i = 0; i < ents.length; i++) if (ents[i].firstPage <= state.currentPage) unlocked.push(ents[i]);
  var entHtml = "";
  for (var j = 0; j < unlocked.length && j < 6; j++) {
    entHtml += '<div style="display:inline-block;width:48%;margin:1%;padding:12px;border:2px solid #C8C8C4;border-radius:14px;background:#FFF;">' +
      '<div style="font-size:21px;font-weight:700;" class="truncate">' + esc(unlocked[j].name) + '</div>' +
      '<div style="font-size:17px;color:#666662;" class="truncate">' + esc(unlocked[j].role) + ' · p.' + unlocked[j].firstPage + '</div>' +
    '</div>';
  }
  if (!entHtml) entHtml = '<div style="padding:12px;font-size:20px;color:#666662;">Turn pages to unlock spoiler-safe entities.</div>';
  var bmHtml = "";
  for (var b = 0; b < state.bookmarks.length && b < 4; b++) {
    var bm = state.bookmarks[b];
    bmHtml += '<button class="btn" style="width:100%;text-align:left;margin-bottom:10px;font-weight:400;" onclick="jumpToPage(' + bm.page + ')"><strong>p.' + bm.page + '</strong> · ' + esc(bm.chapter) + ' — ' + esc(bm.note) + '</button>';
  }
  return '' +
    '<div class="card full-view" style="overflow-y:auto;">' +
      '<div class="bar-tbl" style="height:64px;"><strong class="bar-cell-l" style="font-size:28px;">Codex, Stats &amp; Bookmarks</strong><span class="bar-cell-r"><button class="btn btn-dark" onclick="setView(\'reader\')">Resume</button></span></div>' +
      '<div style="margin:14px 0;text-align:center;">' +
        '<div style="display:inline-block;width:31%;margin:0 1%;padding:14px;border-radius:16px;background:#F2F2EE;border:2px solid #D4D4D0;"><div class="card-label">Speed</div><div style="font-size:28px;font-weight:700;">' + state.wpm + ' WPM</div><div style="font-size:18px;">' + st.pgHr + ' pg/hr</div></div>' +
        '<div style="display:inline-block;width:31%;margin:0 1%;padding:14px;border-radius:16px;background:#F2F2EE;border:2px solid #D4D4D0;"><div class="card-label">Finish ETA</div><div style="font-size:28px;font-weight:700;">' + st.etaBook + '</div><div style="font-size:18px;">' + st.etaChap + '</div></div>' +
        '<div style="display:inline-block;width:31%;margin:0 1%;padding:14px;border-radius:16px;background:#F2F2EE;border:2px solid #D4D4D0;"><div class="card-label">Today</div><div style="font-size:28px;font-weight:700;">' + (state.readingMinsToday || 0) + 'm</div><div style="font-size:18px;">' + state.streakDays + 'd streak</div></div>' +
      '</div>' +
      '<div style="background:#F2F2EE;border-radius:18px;padding:14px;margin-bottom:16px;"><div class="card-label" style="margin-bottom:8px;">Spoiler-Safe Codex (p.' + state.currentPage + ')</div>' + entHtml + '</div>' +
      '<div class="card-label" style="margin-bottom:8px;">Saved Bookmarks (' + state.bookmarks.length + ')</div>' + bmHtml +
    '</div>';
}

var folioTab = "pages";
var folioOpenPageId = null;
var folioListPage = 0;
function selectFolioNotebook(idx) { folioIdx = idx; folioOpenPageId = null; folioListPage = 0; render(); }
function openFolioNote(id) { folioOpenPageId = id; render(); }
function closeFolioNote() { folioOpenPageId = null; render(); }
function setFolioTab(t) { folioTab = t; folioOpenPageId = null; folioListPage = 0; render(); }
function stepFolioList(d) { folioListPage = Math.max(0, folioListPage + d); render(); }

function renderFolioView() {
  var nbs = folioData.notebooks || [];
  var nb = nbs[folioIdx] || { id: "", title: "Folio Workspace" };
  var allPages = folioData.recent_pages || [];
  var nbPages = [];
  for (var p = 0; p < allPages.length; p++) {
    if (!nb.id || allPages[p].parentId === nb.id) nbPages.push(allPages[p]);
  }
  if (!nbPages.length) nbPages = allPages;
  var todos = folioData.priorities_and_todos || folioData.todos || [];

  // Full Readable Note Page View
  if (folioOpenPageId) {
    var note = null;
    for (var k = 0; k < allPages.length; k++) if (allPages[k].id === folioOpenPageId) { note = allPages[k]; break; }
    if (note) {
      var blkHtml = "";
      var blks = note.blocks || [];
      for (var b = 0; b < blks.length; b++) {
        var bk = blks[b];
        if (!bk || !bk.text) continue;
        if (bk.type === "heading" || bk.type === "h1" || bk.type === "h2") {
          blkHtml += '<div style="font-size:23px;font-weight:700;margin:14px 0 8px 0;">' + esc(bk.text) + '</div>';
        } else if (bk.type === "todo" || bk.type === "checkbox") {
          blkHtml += '<div style="font-size:19px;padding:6px 0;border-bottom:1px solid #E2E2DE;">' + (bk.done ? "☑ " : "☐ ") + esc(bk.text) + '</div>';
        } else {
          blkHtml += '<p style="font-size:19px;line-height:1.45;margin-bottom:12px;">' + esc(bk.text) + '</p>';
        }
      }
      if (!blkHtml) blkHtml = '<div style="font-size:19px;color:#666662;">Empty note page.</div>';
      return '<div class="card full-view" style="overflow:hidden;">' +
        '<div class="bar-tbl" style="height:56px;border-bottom:2px solid #D4D4D0;">' +
          '<strong class="bar-cell-l truncate" style="font-size:23px;">' + esc(note.title) + '</strong>' +
          '<span class="bar-cell-r"><button class="btn btn-sm btn-dark" onclick="closeFolioNote()">← Pages</button></span>' +
        '</div>' +
        '<div style="position:absolute;top:82px;bottom:20px;left:22px;right:22px;overflow-y:auto;">' + blkHtml + '</div>' +
      '</div>';
    }
  }

  // Notebook Selector Pills
  var nbPills = "";
  for (var ni = 0; ni < nbs.length; ni++) {
    nbPills += '<button class="btn btn-sm ' + (ni === folioIdx ? 'btn-dark' : '') + '" style="margin:3px 5px 3px 0;" onclick="selectFolioNotebook(' + ni + ')">' + esc(nbs[ni].title) + '</button>';
  }

  var per = isLandscape ? 4 : 6;
  var items = (folioTab === "todos") ? todos : nbPages;
  var totalP = Math.max(1, Math.ceil(items.length / per));
  if (folioListPage >= totalP) folioListPage = totalP - 1;
  var start = folioListPage * per, end = Math.min(items.length, start + per);
  var bodyHtml = "";
  if (folioTab === "todos") {
    for (var ti = start; ti < end; ti++) {
      bodyHtml += '<div style="padding:12px 14px;border:2px solid #D4D4D0;border-radius:14px;background:#FFF;margin-bottom:10px;font-size:19px;" class="truncate">' + (todos[ti].done ? "☑ " : "☐ ") + esc(todos[ti].text) + '</div>';
    }
  } else {
    for (var pi = start; pi < end; pi++) {
      var pg = nbPages[pi];
      var snip = (pg.blocks && pg.blocks[0]) ? pg.blocks[0].text : "";
      bodyHtml += '<div onclick="openFolioNote(\'' + esc(pg.id || "") + '\')" style="padding:12px 14px;border:2px solid #222222;border-radius:14px;background:#FFF;margin-bottom:10px;">' +
        '<div style="font-size:20px;font-weight:700;" class="truncate">📄 ' + esc(pg.title) + '</div>' +
        (snip ? '<div style="font-size:16px;color:#555550;margin-top:3px;" class="truncate">' + esc(snip) + '</div>' : '') +
      '</div>';
    }
  }
  if (!bodyHtml) bodyHtml = '<div style="padding:20px;font-size:19px;color:#666662;">No items in this notebook yet.</div>';

  return '<div class="card full-view" style="overflow:hidden;">' +
    '<div class="bar-tbl" style="height:56px;">' +
      '<strong class="bar-cell-l truncate" style="font-size:24px;">Folio · ' + esc(nb.title) + '</strong>' +
      '<span class="bar-cell-r">' +
        '<button class="btn btn-sm ' + (folioTab==="pages"?"btn-dark":"") + '" style="margin-right:6px;" onclick="setFolioTab(\'pages\')">Pages (' + nbPages.length + ')</button>' +
        '<button class="btn btn-sm ' + (folioTab==="todos"?"btn-dark":"") + '" style="margin-right:6px;" onclick="setFolioTab(\'todos\')">Todos (' + todos.length + ')</button>' +
        '<button class="btn btn-sm btn-dark" style="margin-right:6px;" onclick="syncFolio()">' + (folioSyncBusy ? 'Syncing...' : 'Sync') + '</button>' +
        '<button class="btn btn-sm" onclick="setView(\'home\')">← Home</button>' +
      '</span>' +
    '</div>' +
    '<div style="margin:6px 0 8px 0;max-height:84px;overflow:hidden;">' + nbPills + '</div>' +
    '<div style="font-size:15px;color:#555550;margin-bottom:8px;">' + esc(folioSyncStatus) + ' · Tap any page to read full note</div>' +
    '<div style="position:absolute;top:186px;bottom:74px;left:18px;right:18px;overflow:hidden;">' + bodyHtml + '</div>' +
    '<div class="card-footer"><div class="bar-tbl">' +
      '<span class="bar-cell-l"><button class="btn btn-sm" onclick="stepFolioList(-1)">◀ Prev</button></span>' +
      '<span style="display:table-cell;vertical-align:middle;text-align:center;font-size:18px;font-weight:700;">Page ' + (folioListPage + 1) + ' / ' + totalP + '</span>' +
      '<span class="bar-cell-r"><button class="btn btn-sm btn-dark" onclick="stepFolioList(1)">Next ▶</button></span>' +
    '</div></div>' +
  '</div>';
}

function renderAlarmsView() {
  var listHtml = "";
  for (var i = 0; i < state.alarms.length; i++) {
    var a = state.alarms[i];
    listHtml += '<div class="bar-tbl" style="padding:16px 20px;border:2px solid #C8C8C4;border-radius:16px;margin-bottom:12px;background:#FFF;">' +
      '<span class="bar-cell-l"><span style="font-size:34px;font-weight:700;">' + pad2(a.hour) + ':' + pad2(a.min) + '</span> <span style="font-size:21px;color:#666662;margin-left:12px;">' + esc(a.label) + '</span></span>' +
      '<span class="bar-cell-r"><button class="btn ' + (a.on ? "btn-dark" : "") + '" onclick="toggleAlarm(' + a.id + ')">' + (a.on ? "ON" : "OFF") + '</button></span>' +
    '</div>';
  }
  var isAlways = (state.alwaysOn === true);
  return '' +
    '<div class="card full-view">' +
      '<div class="bar-tbl" style="height:64px;"><strong class="bar-cell-l" style="font-size:28px;">SushiPad · Alarms &amp; Bedside</strong><span class="bar-cell-r"><button class="btn ' + (isAlways ? "btn-dark" : "") + '" style="margin-right:10px;" onclick="toggleAlwaysOn()">Always-On: ' + (isAlways ? "ON" : "OFF") + '</button><button class="btn btn-dark" onclick="testAlarm()">Test Ring</button></span></div>' +
      '<div class="bar-tbl" style="padding:20px;border-radius:20px;background:#F2F2EE;border:2px solid #C8C8C4;margin:14px 0;">' +
        '<span class="bar-cell-l">' +
          '<button class="btn" onclick="stepHour(-1)">−</button> <span style="font-size:44px;font-weight:700;margin:0 12px;vertical-align:middle;">' + pad2(editHour) + '</span> <button class="btn" onclick="stepHour(1)">+</button>' +
          '<span style="font-size:40px;font-weight:700;margin:0 16px;vertical-align:middle;">:</span>' +
          '<button class="btn" onclick="stepMin(-5)">−</button> <span style="font-size:44px;font-weight:700;margin:0 12px;vertical-align:middle;">' + pad2(editMin) + '</span> <button class="btn" onclick="stepMin(5)">+</button>' +
        '</span>' +
        '<span class="bar-cell-r"><button class="btn btn-dark" onclick="addAlarm()">+ Add Alarm</button></span>' +
      '</div>' +
      '<div style="position:absolute;top:210px;bottom:84px;left:22px;right:22px;overflow-y:auto;">' + listHtml + '</div>' +
      '<div class="card-footer"><div class="bar-tbl"><span class="bar-cell-l" style="font-size:17px;color:#555550;">Visual Bedside Alarm + Frontlight Pulse</span><span class="bar-cell-r"><button class="btn" onclick="setView(\'home\')">← Home</button></span></div></div>' +
    '</div>';
}

function renderHomeGrid() {
  return renderBookCard() + renderFolioCard() + renderCalendarCard() + renderWeatherCard() + renderAlarmCard();
}

var libPage = 0;
function stepLibPage(d) {
  var per = 9;
  var maxP = Math.max(0, Math.ceil(((libraryBooks && libraryBooks.length) || 1) / per) - 1);
  libPage = Math.max(0, Math.min(maxP, libPage + d));
  render();
}

function shelfSeasonProp() {
  var sp = state.shelfProps || { enabled: true, season: "auto" };
  if (sp.enabled === false || sp.season === "none") return "";
  var key = sp.season || "auto";
  if (key === "auto") {
    var m = (new Date()).getMonth(); // 0=Jan .. 11=Dec
    if (m === 0) key = "uttarayan";
    else if (m === 2) key = "holi";
    else if (m >= 5 && m <= 7) key = "monsoon";
    else if (m === 9 || m === 10) key = "diwali";
    else if (m === 11) key = "winter";
    else key = "plant";
  }
  var map = {
    uttarayan: "🪁 Uttarayan",
    holi: "✿ Holi",
    monsoon: "☕ Monsoon Chai",
    diwali: "🪔 Diwali Diya",
    winter: "🌲 Winter Dec",
    plant: "🪴 Studio Plant"
  };
  return map[key] || "🌲 Winter Dec";
}

// A Library cover that fails (daemon busy, storage mounted over USB) is tried
// twice more, 3 s and 6 s later, before the Sapiens cover stands in. Library is
// rebuilt on every visit, so each visit starts over.
var KP_LIBRARY_RETRY_MS = 3000;
function kpLibraryCoverError(img) { kpArtworkImageError(img); }
function renderLibraryView() {
  var books = libraryBooks || [], per = 9, cols = 3;
  var totalPages = Math.max(1, Math.ceil(books.length / per));
  libPage = Math.max(0, Math.min(libPage, totalPages - 1));
  var start = libPage * per, stop = Math.min(start + per, books.length), rows = "";
  var gap = Math.max(11, Math.min(27, Math.round((viewW || 1236) * .017)));
  var titleSize = Math.max(18, Math.min(26, Math.round((viewW || 1236) * .021)));
  var coverH = Math.max(78, Math.min(242, Math.floor(((viewH || 1547) - 290) / 3 - 3.25 * titleSize - gap)));
  for (var i = start; i < stop; i++) {
    var b = books[i], progress = (state.bookProgress || {})[b.id] || {};
    var current = b.id === (state.activeBook || "sapiens");
    var where = (current ? "Reading now · " : "") + "Page " + (current ? state.currentPage : (progress.currentPage || 1)) + " of " + b.totalPages;
    if ((i - start) % cols === 0) rows += "<tr>";
    rows += '<td style="width:33.33%;vertical-align:top;padding:0;"><button class="library-book-card" type="button" style="display:block;width:100%;box-sizing:border-box;margin:0;padding:4px;appearance:none;border:0;border-radius:0;background:transparent;color:#111;text-align:center;white-space:normal;word-wrap:break-word;overflow-wrap:anywhere;" onclick="openLibraryBook(\'' + esc(b.id) + '\')">' +
      '<img src="' + esc(b.cover) + '" data-kpsrc="' + esc(b.cover) + '" onerror="kpLibraryCoverError(this)" alt="" width="' + Math.round(coverH*.67) + '" height="' + coverH + '" style="display:block;width:auto;max-width:90%;height:' + coverH + 'px;object-fit:contain;border:0;margin:0 auto;">' +
      '<strong class="library-title" style="display:block;margin:8px auto 0;max-width:96%;font-size:' + titleSize + 'px;line-height:1.2;color:#111;">' + esc(b.title) + '</strong>' +
      '<span style="display:block;margin-top:4px;font-size:' + Math.max(15,titleSize-6) + 'px;line-height:1.2;color:#333;">' + esc(where) + '</span></button></td>';
    if ((i-start)%cols===cols-1 || i===stop-1) {
      if(i===stop-1) for(var empty=(i-start)%cols+1;empty<cols;empty++) rows+='<td aria-hidden="true"></td>';
      rows += "</tr>";
    }
  }
  return '<div class="full-view library-view" style="box-sizing:border-box;overflow:auto;background:#fff;height:' + Math.max(360,(viewH || 1547)-115) + 'px;padding:' + gap + 'px;">' +
    '<div class="bar-tbl" style="padding:0 0 ' + gap + 'px;">' +
    '<strong class="bar-cell-l" style="font-size:' + (titleSize+5) + 'px;line-height:1.3;">Library <span style="color:#444;font-size:0.7em;white-space:nowrap;">· ' + books.length + ' books</span></strong>' +
    '<span class="bar-cell-r" style="white-space:normal;line-height:1.8;">' +
    '<button class="btn btn-sm" style="margin:3px;" onclick="useCurrentBookCover()">Lock Cover</button>' +
    '<button class="btn btn-sm" style="margin:3px;" onclick="setView(\'settings\')">Customize</button>' +
    '<button class="btn btn-sm btn-dark" style="margin:3px;" onclick="setView(\'home\')">Home</button></span></div>' +
    (rows ? '<table role="presentation" style="width:100%;table-layout:fixed;border-collapse:separate;border-spacing:' + gap + 'px;"><tbody>' + rows + '</tbody></table>' :
       '<p style="padding:' + gap + 'px;color:#333;">Your Library is empty.</p>') +
    '<div class="bar-tbl" style="padding-top:' + gap + 'px;"><span class="bar-cell-l"><button class="btn btn-sm" ' + (libPage===0?'disabled ':'') + 'onclick="stepLibPage(-1)">Previous</button></span>' +
    '<span style="display:table-cell;text-align:center;font-size:' + Math.max(16,titleSize-4) + 'px;font-weight:bold;">Page ' + (libPage+1) + ' of ' + totalPages + '</span>' +
    '<span class="bar-cell-r"><button class="btn btn-sm btn-dark" ' + (libPage+1===totalPages?'disabled ':'') + 'onclick="stepLibPage(1)">Next</button></span></div></div>';
}

function updateSetting(key, value) {
  state[key] = value;
  saveState();
  syncOrientationFromViewport();
  render();
}
function toggleWidget(key) {
  if (!state.widgets) state.widgets = {};
  state.widgets[key] = state.widgets[key] === false;
  saveState(); render();
}
function widgetEnabled(id) {
  var key = {"card-book":"book","card-folio":"folio","card-cal":"calendar","card-weather":"weather","card-alarm":"alarm"}[id];
  return !state.widgets || state.widgets[key] !== false;
}
// Kindle-side edits write the same schema Studio pushes, so the newest
// change wins; Alpha's own keys follow along for a clean rollback.
function updateLayoutSetting(field, value) {
  var s = layoutSchemaObj();
  if (!s) { s = { preset: "kindle" }; state.layoutSchema = s; }
  s[field] = value;
  if (field === "gap" && ownKey(KP_LAYOUT_GAP, value)) state.cardGap = KP_LAYOUT_GAP[value];
  if (field === "radius" && ownKey(KP_LAYOUT_RADIUS, value)) state.cardRadius = KP_LAYOUT_RADIUS[value];
  if (field === "theme" && (value === "paper" || value === "white" || value === "warm")) state.theme = value;
  saveState();
  render();
}
function useKindleLayout() {
  var s = layoutSchemaObj() || {}, next = { preset: "kindle" }, keep = ["barPos", "radius", "border", "gap", "theme"];
  for (var i = 0; i < keep.length; i++) if (s[keep[i]] !== undefined) next[keep[i]] = s[keep[i]];
  state.layoutSchema = next;
  saveState();
  render();
}
function currentLayoutChoice(field) {
  var look = homeStyle();
  if (field === "theme") return look.theme;
  if (field === "barPos") return look.dockTop ? "top" : "bottom";
  var pair = { gap: [KP_LAYOUT_GAP, look.gap], radius: [KP_LAYOUT_RADIUS, look.radius], border: [KP_LAYOUT_BORDER, look.border] }[field];
  for (var k in pair[0]) if (ownKey(pair[0], k) && pair[0][k] === pair[1]) return k;
  return "";
}
function layoutChoices(field, values, labels) {
  var cur = currentLayoutChoice(field), html = "";
  for (var i = 0; i < values.length; i++) html += '<button class="btn btn-sm ' + (cur === values[i] ? 'btn-dark' : '') + '" style="margin:4px;" onclick="updateLayoutSetting(\'' + field + '\',\'' + values[i] + '\')">' + labels[i] + '</button>';
  return html;
}
function homeLayoutRowHtml() {
  var lay = resolveHomeLayout(), s = layoutSchemaObj();
  if (lay.mode === "phone") {
    return '<span style="font-size:21px;margin-right:10px;">Phone: ' + esc(lay.name) + ' (' + lay.cards.length + ' cards)</span>' +
      '<button class="btn btn-sm" style="margin:4px;" onclick="useKindleLayout()">Use Kindle 5-card</button>';
  }
  var why = s && s.preset !== "kindle" && lay.reason ? ' · phone ' + esc(String(s.preset).slice(0, 20)) + ': ' + esc(lay.reason) : '';
  return '<span style="font-size:21px;">Kindle 5-card' + why + '</span>';
}
function renderSettingsView() {
  function choices(key, values, labels, fallback) {
    var html = '';
    for (var i=0; i<values.length; i++) html += '<button class="btn btn-sm ' + ((state[key] === undefined ? fallback : state[key]) === values[i] ? 'btn-dark' : '') + '" style="margin:4px;" onclick="updateSetting(\'' + key + '\',' + esc(JSON.stringify(values[i])) + ')">' + labels[i] + '</button>';
    return html;
  }
  var html = '<div class="card full-view" style="overflow-y:auto;padding:24px;">' +
    '<div class="bar-tbl"><strong class="bar-cell-l" style="font-size:30px;">Customize SushiPad</strong><span class="bar-cell-r"><button class="btn" onclick="setView(\'home\')">Home</button></span></div>';
  function row(label, content) { html += '<div style="padding:16px 0;border-bottom:1px solid #ccc;"><strong style="display:inline-block;min-width:225px;font-size:21px;">' + label + '</strong> ' + content + '</div>'; }
  row('Dashboard widgets', ['book','folio','calendar','weather','alarm'].map(function(key) {
    var on = !state.widgets || state.widgets[key] !== false;
    return '<button class="btn btn-sm ' + (on?'btn-dark':'') + '" style="margin:4px;" onclick="toggleWidget(\'' + key + '\')">' + key + ': ' + (on?'ON':'OFF') + '</button>';
  }).join(''));
  row('Home layout', homeLayoutRowHtml());
  row('Paper theme', layoutChoices('theme',['paper','white','warm','contrast','dark'],['Paper','White','Warm','Contrast','Dark']));
  row('Dashboard text', choices('uiTextScale',[0.9,1,1.1],['Small','Standard','Large'],1));
  row('Dashboard font', choices('dashboardFont',['Arial','Georgia','monospace'],['Sans','Serif','Mono'],'Arial'));
  row('Top row size', choices('homeRowSplit',[0.4,0.48,0.56],['Compact','Balanced','Tall'],0.48));
  row('Card spacing', layoutChoices('gap',['tight','balanced','airy'],['Tight','Standard','Airy']));
  row('Card corners', layoutChoices('radius',['sharp','apple','pill'],['Square','Soft','Round']));
  row('Card outline', layoutChoices('border',['hairline','crisp','bold'],['Hairline','Crisp','Bold']));
  row('Dock position', layoutChoices('barPos',['bottom','top'],['Bottom','Top']));
  row('Reader font', choices('fontFamily',['serif','sans','mono'],['Serif','Sans','Mono'],'serif'));
  row('Reader text size', choices('fontSize',[24,30,36,42,48,60,72],['24','30','36','42','48','60','72'],30));
  row('Reader margins', choices('marginPx',[20,36,56],['Narrow','Standard','Wide'],36));
  row('Reader layout', choices('readerFull',[true,false],['Full screen','Classic'],true));
  row('Reader page', choices('readerTheme',['paper','dark'],['Paper','Dark'],'paper'));
  row('Line spacing', choices('lineHeight',[1.25,1.48,1.7],['Tight','Standard','Open'],1.48));
  row('Ring duration', choices('alarmRingSeconds',[30,60,120,300],['30 sec','1 min','2 min','5 min'],120));
  row('Snooze', choices('snoozeMinutes',[5,10,15],['5 min','10 min','15 min'],5));
  row('Stay awake', choices('alwaysOn',[false,true],['Normal sleep','Always on'],false));
  row('Lock cover', '<button class="btn btn-sm" onclick="useCurrentBookCover()">Current book</button> <button class="btn btn-sm" onclick="setView(\'covers\')">Artwork gallery</button>');
  row('Folio sync host', '<input aria-label="Folio sync host" value="' + esc(state.folioHost || '') + '" onchange="updateSetting(\'folioHost\',this.value)" style="font-size:21px;padding:10px;width:300px;" />');
  row('Audio', '<button class="btn btn-sm" onclick="openBluetoothDialog()">Pair Bluetooth audio</button> <button class="btn btn-sm" onclick="testAlarm()">Test ringing</button><div style="margin-top:8px;">Sound requires connected Bluetooth speakers or headphones. The Kindle has no built-in speaker.</div>');
  return html + '</div>';
}

// Mesquite's DOM can report correct boxes while omitting their pixels from
// /dev/fb0. Paint home as one origin-aligned surface, without CSS clip layers.
var homeCanvasHits = [];
var homeCanvasCover = null;
var homeCanvasInk = null;
var homeCanvasInkKey = "";
function hideHomeCanvas() {
  var canvas = document.getElementById("home-canvas");
  if (canvas) canvas.style.display = "none";
  document.getElementById("main-area").style.visibility = "visible";
  document.getElementById("dock").style.visibility = "visible";
}

// A cover or wallpaper load fails while the daemon is busy (it serves nothing
// while it copies an OTA candidate) or while the Kindle's storage is mounted
// over USB. Alpha kept the failed Image forever, so Home stayed blank until
// SushiPad restarted. Retry each image after 20 s, up to KP_IMAGE_RETRY_MAX
// times; after that, try once more on a Home paint at least a minute later,
// and start afresh whenever Home is opened. Failures never repaint; Home
// repaints once when an image arrives, so the panel does not keep flashing.
var KP_IMAGE_RETRY_MS = 20000, KP_IMAGE_RETRY_MAX = 3, KP_IMAGE_REARM_MS = 60000;
var homeImageRetries = {}, homeImageAttempts = {};
function loadHomeImage(src, slot) {
  var img = new Image(), attempt = homeImageAttempts[src] || 0;
  homeImageAttempts[src] = attempt + 1;
  img.onload = function () {
    // Loaded without pixels: a failure, not a reason to repaint (and reload) again.
    if (!(img.width > 0)) { img.onerror(); return; }
    if (slot.is(img) && currentView === "home") paintHomeCanvas();
  };
  img.onerror = function () {
    img.kpFailed = true;
    if (!slot.is(img)) return;
    var used = homeImageRetries[src] || 0;
    if (used >= KP_IMAGE_RETRY_MAX) {
      img.kpGaveUpAt = Date.now();
      uiErrors.push({ message: "Home image gave up: " + src });
      if (uiErrors.length > 8) uiErrors.shift();
      return;
    }
    homeImageRetries[src] = used + 1;
    setTimeout(function () { if (slot.is(img)) loadHomeImage(src, slot); }, KP_IMAGE_RETRY_MS);
  };
  // Adopt before src: old WebKit can fire onload synchronously from cache.
  slot.set(img);
  // Every attempt gets its own URL so a cached failure is never reused; the daemon ignores the query.
  img.src = attempt ? src + (src.indexOf("?") < 0 ? "?" : "&") + "kpretry=" + attempt : src;
  return img;
}
// Load when there is no Image, when one finished with no pixels and no error
// event (an error schedules its own retry), or a minute after one gave up.
function homeImageNeedsLoad(img) {
  if (!img) return true;
  if (!img.complete || img.width > 0) return false;
  if (!img.kpFailed) return true;
  return !!img.kpGaveUpAt && Date.now() - img.kpGaveUpAt >= KP_IMAGE_REARM_MS;
}
// Opening Home gives failed images a fresh retry budget and loads them now.
function rearmHomeImages() {
  homeImageRetries = {};
  if (homeCanvasCover && homeCanvasCover.complete && !(homeCanvasCover.width > 0)) homeCanvasCover = null;
  if (homeWallpaper && homeWallpaper.complete && !(homeWallpaper.width > 0)) { homeWallpaper = null; homeWallpaperSrc = ""; }
}
var homeCoverSlot = { is: function (img) { return homeCanvasCover === img; }, set: function (img) { homeCanvasCover = img; } };
var homeWallpaperSlot = { is: function (img) { return homeWallpaper === img; }, set: function (img) { homeWallpaper = img; } };

var homeWallpaper = null;
var homeWallpaperSrc = "";
function paintHomeWallpaper(ctx, veil) {
  var art = selectedLockArt();
  var src = art ? lockArtPath(art) : "";
  if (!src) { homeWallpaper = null; homeWallpaperSrc = ""; return; }
  if (src !== homeWallpaperSrc || homeImageNeedsLoad(homeWallpaper)) {
    homeWallpaperSrc = src;
    loadHomeImage(src, homeWallpaperSlot);
  }
  var img = homeWallpaper;
  if (!img || !img.complete || !img.width || !img.height) return;
  var scale = Math.max(viewW / img.width, viewH / img.height);
  var w = img.width * scale, h = img.height * scale;
  ctx.save();
  try {
    ctx.drawImage(img, (viewW - w) / 2, (viewH - h) / 2, w, h);
    ctx.fillStyle = veil || "rgba(255,255,255,0.18)";
    ctx.fillRect(0,0,viewW,viewH);
  } finally { ctx.restore(); }
}

function paintHomeCanvas() {
  var canvas = document.getElementById("home-canvas");
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.id = "home-canvas";
    canvas.style.cssText = "position:absolute;left:0;top:0;z-index:2;";
    document.getElementById("app").appendChild(canvas);
    canvas.onclick = function (event) {
      var rect = canvas.getBoundingClientRect();
      var x = (event.clientX - rect.left) * canvas.width / rect.width;
      var y = (event.clientY - rect.top) * canvas.height / rect.height;
      for (var i = homeCanvasHits.length - 1; i >= 0; i--) {
        var h = homeCanvasHits[i];
        if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) { h.action(); break; }
      }
    };
  }
  var ctx = canvas.getContext && canvas.getContext("2d");
  if (!ctx) { canvas.style.display = "none"; return false; }
  if (canvas.width !== viewW) canvas.width = viewW;
  if (canvas.height !== viewH) canvas.height = viewH;
  canvas.style.width = viewW + "px";
  canvas.style.height = viewH + "px";
  canvas.style.display = "block";
  homeCanvasHits = [];
  var look = homeStyle(), pal = look.pal;
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, viewW, viewH);
  paintHomeWallpaper(ctx, pal.veil);
  function bounds(id) {
    var r = document.getElementById(id).getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  function rounded(x, y, w, h, radius, fill, stroke, lineWidth) {
    var r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lineWidth || 3; ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  function text(value, x, y, size, bold, width, color) {
    ctx.font = (bold ? "bold " : "") + Math.round(size * uiScale * (Number(state.uiTextScale) || 1)) + "px " + (state.dashboardFont || "Arial");
    ctx.fillStyle = color || pal.ink;
    ctx.textBaseline = "top";
    var s = String(value);
    if (width) {
      if (ctx.measureText(s).width > width) {
        var lo = 0, hi = s.length;
        while (lo < hi) {
          var mid = Math.ceil((lo + hi) / 2);
          if (ctx.measureText(s.slice(0, mid) + "...").width <= width) lo = mid;
          else hi = mid - 1;
        }
        s = s.slice(0, lo) + "...";
      }
    }
    ctx.fillText(s, x, y);
  }
  function hit(name, r, action) {
    homeCanvasHits.push({ name: name, x: r.x, y: r.y, w: r.w, h: r.h, action: action });
  }
  function button(name, label, x, y, w, action, dark) {
    rounded(x, y, w, 36, 10, dark ? pal.btnDark : pal.btn, pal.btnStroke);
    text(label, x + 10, y + 8, 17, true, w - 16, dark ? pal.btnDarkInk : pal.btnInk);
    hit(name, { x: x, y: y, w: w, h: 36 }, action);
  }
  var ids = ["card-book", "card-folio", "card-cal", "card-weather", "card-alarm"];
  var cards = [], edge = look.border / 2;
  for (var i = 0; i < ids.length; i++) {
    var r = bounds(ids[i]); cards.push(r);
    if (cardVisible(ids[i])) rounded(r.x + edge, r.y + edge, r.w - look.border, r.h - look.border, look.radius, pal.card, pal.stroke, look.border);
  }
  var b = cards[0], f = cards[1], c = cards[2], w = cards[3], a = cards[4];
  var stats = etaStats();
  if (cardVisible("card-book")) {
  hit("book", b, function () { setView("reader"); });
  text("READING NOW", b.x + 20, b.y + 20, 18, true, b.w - 115, pal.label);
  text(state.bookmarks.length + " BM", b.x + b.w - 80, b.y + 20, 17, true);
  var coverTop = b.y + 54, coverH = Math.max(40, b.h - 210), coverW = b.w - 46;
  if (homeImageNeedsLoad(homeCanvasCover)) loadHomeImage(activeBookEntry().cover, homeCoverSlot);
  if (homeCanvasCover.complete && homeCanvasCover.width > 0) {
    var ratio = Math.min(coverW / homeCanvasCover.width, coverH / homeCanvasCover.height);
    var iw = homeCanvasCover.width * ratio, ih = homeCanvasCover.height * ratio;
    ctx.drawImage(homeCanvasCover, b.x + (b.w - iw) / 2, coverTop, iw, ih);
  } else {
    text(bookMeta.shortTitle || "Sapiens", b.x + 25, coverTop + 30, 32, true, coverW);
  }
  text(bookMeta.shortTitle || "Sapiens", b.x + 22, b.y + b.h - 133, 24, true, b.w - 44);
  text(stats.pct + "% · p." + state.currentPage + " · " + state.wpm + " WPM", b.x + 22, b.y + b.h - 103, 18, true, b.w - 44);
  rounded(b.x + 22, b.y + b.h - 72, b.w - 44, 10, 5, pal.track);
  if (stats.pct > 0) rounded(b.x + 22, b.y + b.h - 72, (b.w - 44) * stats.pct / 100, 10, 5, pal.fill);
  text(stats.etaBook, b.x + 22, b.y + b.h - 43, 17, false, b.w - 130, pal.muted);
  button("stats", "Stats", b.x + b.w - 100, b.y + b.h - 49, 78, function () { setView("codex"); }, true);

  }
  if (cardVisible("card-folio")) {
  hit("folio", f, function () { setView("folio"); });
  var nbs = folioData.notebooks || [], nb = nbs[folioIdx] || { title: "Folio" };
  var pages = folioData.recent_pages || [], matched = [];
  for (i = 0; i < pages.length; i++) if (pages[i].parentId === nb.id) matched.push(pages[i]);
  if (!matched.length) matched = pages;
  var todos = folioData.priorities_and_todos || folioData.todos || [];
  text("FOLIO · " + nb.title, f.x + 20, f.y + 20, 18, true, f.w - 40, pal.muted);
  rounded(f.x + 20, f.y + 54, f.w - 40, f.h - 124, 18, pal.panel, pal.panelStroke);
  text(matched.length ? matched[0].title : "Folio Workspace", f.x + 36, f.y + 74, 24, true, f.w - 72);
  text(nbs.length + " notebooks · " + ((folioData.counts || {}).todos || todos.length) + " todos", f.x + 36, f.y + 109, 18, false, f.w - 72, pal.muted);
  for (i = 0; i < todos.length && i < (isLandscape ? 6 : 4); i++) {
    var ty = f.y + 158 + i * 42;
    if (ty + 30 > f.y + f.h - 80) break;
    ctx.lineWidth = 2; ctx.strokeStyle = pal.muted; ctx.strokeRect(f.x + 36, ty + 3, 14, 14);
    if (todos[i].done) text("x", f.x + 37, ty, 16, true);
    text(todos[i].text, f.x + 60, ty, 19, false, f.w - 98);
  }
  text(folioSyncStatus, f.x + 22, f.y + f.h - 43, 17, false, f.w - 146, pal.muted);
  button("next-folio", "Next", f.x + f.w - 112, f.y + f.h - 49, 90, nextFolio);

  }
  if (cardVisible("card-cal")) {
  var now = new Date(), year = now.getFullYear(), month = now.getMonth();
  var names = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  text(names[month] + " " + year, c.x + 20, c.y + 20, 25, true, c.w - 110);
  button("calendar-rotate", isLandscape ? "4:3" : "3:4", c.x + c.w - 86, c.y + 18, 64, toggleOrient);
  var first = (new Date(year, month, 1).getDay() + 6) % 7;
  var days = new Date(year, month + 1, 0).getDate();
  var cellW = (c.w - 36) / 7, cellH = Math.min(58 * uiScale, (c.h - 120) / 6);
  var heads = ["M","T","W","T","F","S","S"];
  for (i = 0; i < 7; i++) text(heads[i], c.x + 18 + cellW * (i + 0.5) - 6, c.y + 70, 17, true, 0, pal.label);
  for (i = 1; i <= days; i++) {
    var cell = first + i - 1, cx = c.x + 18 + cellW * (cell % 7 + 0.5), cy = c.y + 103 + Math.floor(cell / 7) * cellH;
    var today = i === now.getDate(), fs = Math.round(23 * uiScale);
    // Narrow phone slots: keep the today pill inside its day cell.
    var pill = 42 * uiScale;
    if (cellW - 2 < pill) pill = cellW - 2;
    if (today) rounded(cx - pill / 2, cy - 6 * uiScale + (42 * uiScale - pill) / 2, pill, pill, pill / 2, pal.today);
    ctx.font = "bold " + fs + "px Arial";
    text(i, cx - ctx.measureText(String(i)).width / 2, cy, 23, true, 0, today ? pal.todayInk : pal.ink);
  }

  }
  if (cardVisible("card-weather")) {
  hit("weather", w, refreshWeather);
  text(String(weather.city || "Ahmedabad").toUpperCase(), w.x + 20, w.y + 20, 18, true, w.w - 40, pal.label);
  text(weather.temp + "°C", w.x + 22, w.y + 63, isLandscape ? 46 : 52, true, w.w - 44);
  text(weather.desc, w.x + 22, w.y + 124, 20, true, w.w - 44);
  text("H:" + weather.hi + "° · L:" + weather.lo + "°", w.x + 22, w.y + 157, 18, false, w.w - 44, pal.muted);
  text(weather.updatedAt || "Weather", w.x + 22, w.y + w.h - 35, 16, false, w.w - 44, pal.label);

  }
  if (cardVisible("card-alarm")) {
  hit("alarm", a, function () { setView("alarms"); });
  var alarms = state.alarms || [], alarm = alarms[0] || { hour: 7, min: 30, label: "No alarms", on: false };
  for (i = 0; i < alarms.length; i++) if (alarms[i].on) { alarm = alarms[i]; break; }
  text("ALARM", a.x + 20, a.y + 20, 18, true, a.w - 90, pal.label);
  text(alarm.on ? "ON" : "OFF", a.x + a.w - 64, a.y + 20, 18, true);
  text(pad2(alarm.hour) + ":" + pad2(alarm.min), a.x + 22, a.y + 63, isLandscape ? 46 : 50, true, a.w - 44);
  text(alarm.label, a.x + 22, a.y + 123, 18, false, a.w - 44, pal.muted);
  text("Snooze 5m", a.x + 22, a.y + a.h - 38, 16, false, a.w - 152, pal.label);
  button("ring-test", "Ring Test", a.x + a.w - 130, a.y + a.h - 49, 108, testAlarm);

  }
  var dock = bounds("dock"), dockLabels = ["Library", "Customize", "Folio", "Alarms", "Rotate", "Lock Art"];
  if (rotationResult.indexOf("failed") === 0) dockLabels[4] = "Retry Rotate";
  var dockActions = [function () { setView("library"); }, function () { setView("settings"); }, function () { setView("folio"); }, function () { setView("alarms"); }, toggleOrient, function () { setView("covers"); }];
  var dockW = (dock.w - 84) / 6, dockRadius = Math.min(20, Math.max(6, Math.round(look.radius * 0.85)));
  for (i = 0; i < 6; i++) {
    var dx = dock.x + 12 + i * (dockW + 12);
    rounded(dx, dock.y + 2, dockW, dock.h - 4, dockRadius, pal.dock, i === 1 ? pal.dockActive : pal.dockStroke, look.border);
    var ix = dx + dockW / 2 - 14, iy = dock.y + 12;
    ctx.strokeStyle = pal.icon; ctx.fillStyle = pal.icon; ctx.lineWidth = 2.5;
    if (i === 0) {
      ctx.strokeRect(ix, iy, 12, 26); ctx.strokeRect(ix + 14, iy, 12, 26);
    } else if (i === 1) {
      ctx.strokeRect(ix, iy, 10, 14); ctx.strokeRect(ix + 16, iy, 10, 9);
      ctx.strokeRect(ix, iy + 20, 10, 8); ctx.strokeRect(ix + 16, iy + 15, 10, 13);
    } else if (i === 2) {
      rounded(ix - 2, iy - 2, 32, 32, 6, pal.icon);
      text("F", ix + 6, iy + 1, 27, true, 0, pal.iconInk);
    } else if (i === 3) {
      ctx.beginPath(); ctx.arc(ix + 13, iy + 14, 13, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ix + 13, iy + 5); ctx.lineTo(ix + 13, iy + 14); ctx.lineTo(ix + 20, iy + 18); ctx.stroke();
    } else if (i === 4) {
      ctx.beginPath(); ctx.arc(ix + 13, iy + 14, 12, 0.4, Math.PI * 2 - 0.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ix + 17, iy + 1); ctx.lineTo(ix + 27, iy + 3); ctx.lineTo(ix + 25, iy + 13); ctx.stroke();
    } else {
      ctx.strokeRect(ix, iy, 28, 28);
      ctx.beginPath(); ctx.moveTo(ix + 2, iy + 25); ctx.lineTo(ix + 15, iy + 12); ctx.lineTo(ix + 26, iy + 23); ctx.stroke();
      ctx.beginPath(); ctx.arc(ix + 7, iy + 7, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = "bold " + Math.round(16 * uiScale) + "px Arial";
    text(dockLabels[i], dx + (dockW - ctx.measureText(dockLabels[i]).width) / 2, dock.y + dock.h - 29, 16, true);
    hit("dock-" + i, { x: dx, y: dock.y, w: dockW, h: dock.h }, dockActions[i]);
  }
  var inkKey = viewW + "x" + viewH + JSON.stringify(state.widgets || {}) + JSON.stringify(state.layoutSchema || null);
  if (homeCanvasInkKey !== inkKey || !homeCanvasInk) {
  homeCanvasInkKey = inkKey;
  homeCanvasInk = {};
  try {
    for (i = 2; i < cards.length; i++) {
      if (!cardVisible(ids[i])) { homeCanvasInk[ids[i]] = 0; continue; }
      var sample = cards[i], ink = 0;
      var pixels = ctx.getImageData(Math.round(sample.x + 18), Math.round(sample.y + 18), Math.round(sample.w - 36), Math.round(Math.min(sample.h - 36, 180))).data;
      for (var pixel = 0; pixel < pixels.length; pixel += 4) if (pixels[pixel] < 80 && pixels[pixel + 3]) ink++;
      homeCanvasInk[ids[i]] = ink;
    }
  } catch (sampleError) { homeCanvasInk = { unavailable: String(sampleError) }; }
  }
  document.getElementById("main-area").style.visibility = "hidden";
  document.getElementById("dock").style.visibility = "hidden";
  return true;
}

function render() {
  var area = document.getElementById("main-area");
  if (!area) return;
  hideHomeCanvas();
  if (currentView === "settings") { area.innerHTML = renderSettingsView(); applyPixelLayout(); return; }
  if (currentView === "library") { area.innerHTML = renderLibraryView(); applyPixelLayout(); return; }
  if (currentView === "reader") { area.innerHTML = renderReaderView(); applyPixelLayout(); readerAfterRender(); return; }
  if (currentView === "codex") { area.innerHTML = renderCodexView(); applyPixelLayout(); return; }
  if (currentView === "folio") { area.innerHTML = renderFolioView(); applyPixelLayout(); return; }
  if (currentView === "alarms") { area.innerHTML = renderAlarmsView(); applyPixelLayout(); return; }
  if (currentView === "covers") { area.innerHTML = renderCoversView(); applyPixelLayout(); return; }
  area.innerHTML = renderHomeGrid();
  applyPixelLayout();
  try { paintHomeCanvas(); } catch (error) {
    hideHomeCanvas();
    uiErrors.push({ message: "Home canvas: " + String(error) });
  }
}

window.onresize = function () {
  var previousOrientation = state.orientation;
  syncOrientationFromViewport();
  if (previousOrientation !== state.orientation) saveState();
  render();
};
window.onload = function () {
  configureKindleChrome();
  syncOrientationFromViewport();
  render();
  setTimeout(configureKindleChrome, 400);
  setTimeout(sendDiagTelemetry, 1200);
  // Reader bundles are loaded only when a book is opened.
};
loadInitial();
pollDaemon();
setInterval(pollDaemon, 5000);
setTimeout(function () {
  xhrJSON("GET", API_BASE + "/api/folio", null, function (e, d) {
    if (!e && d && d.notebooks) { folioData = d; folioSyncStatus = d.syncedAt ? ("Synced " + d.syncedAt) : "Live Ready"; render(); }
  });
}, 4000);
setInterval(function () {
  xhrJSON("GET", API_BASE + "/api/folio", null, function (e, d) {
    if (!e && d && d.notebooks) { folioData = d; folioSyncStatus = d.syncedAt ? ("Synced " + d.syncedAt) : "Live Ready"; render(); }
  });
}, 60000);


// Universal E-Ink Visual Feedback Toast & Action Indicators (no haptics on Kindle)
(function () {
  var toastTimer = null;
  var pulseTimer = null;
  var dots = 1;
  window.kpToast = function (msg, busy, holdMs) {
    var el = document.getElementById("kp-toast");
    if (!el) return;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    el.className = "kp-toast";
    if (busy) {
      dots = 1;
      el.innerHTML = "● " + msg + " .";
      pulseTimer = setInterval(function () {
        dots = (dots % 3) + 1;
        el.innerHTML = "● " + msg + " " + (dots === 1 ? "." : dots === 2 ? ".." : "...");
      }, 320);
      toastTimer = setTimeout(function () { window.kpToastHide(); }, holdMs || 4500);
    } else {
      el.innerHTML = msg;
      toastTimer = setTimeout(function () { window.kpToastHide(); }, holdMs || 1800);
    }
  };
  window.kpToastHide = function () {
    var el = document.getElementById("kp-toast");
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (el) el.className = "kp-toast hidden";
  };

  function wrap(name, beforeFn) {
    if (typeof window[name] !== "function") return;
    var orig = window[name];
    window[name] = function () {
      try { beforeFn.apply(this, arguments); } catch (e) {}
      return orig.apply(this, arguments);
    };
  }

  wrap("openBluetoothDialog", function () { window.kpToast("Opening Bluetooth Audio", true, 3500); });
  wrap("toggleOrient", function () { window.kpToast("Rotating screen", true, 2200); });
  wrap("syncFolio", function () { window.kpToast("Syncing Folio over Wi-Fi", true, 4000); });
  wrap("refreshWeather", function () { window.kpToast("Refreshing Weather", true, 3000); });
  wrap("testAlarm", function () { window.kpToast("Ringing Alarm (100% BT)", true, 2500); });
  wrap("addAlarm", function () { window.kpToast("✓ Alarm Saved", false, 1600); });
  wrap("toggleAlarm", function () { window.kpToast("✓ Alarm Updated", false, 1400); });
  wrap("toggleAlwaysOn", function () { window.kpToast("✓ Bedside Always-On Toggled", false, 1600); });
  wrap("selectLockScreenArt", function () { window.kpToast("✓ Lock Screen Art Set", false, 1800); });
  wrap("toggleBookmark", function () { window.kpToast("✓ Bookmark Updated", false, 1400); });
  wrap("saveHighlight", function () { window.kpToast("✓ Highlight Saved to Folio", false, 1800); });
  wrap("snoozeAlarm", function () { window.kpToast("✓ Snoozed 5 Minutes", false, 1800); });
  wrap("dismissAlarm", function () { window.kpToast("✓ Alarm Dismissed", false, 1600); });
  wrap("nextFolio", function () { window.kpToast("↻ Next Folio Notebook", false, 1000); });
  wrap("setView", function (v) {
    if (v && v !== "home") window.kpToast("Opening " + String(v).toUpperCase(), false, 900);
  });
})();


// Live Phone Push Watcher (reflects Android SushiPad Studio updates within ~1.5s with visible confirmation)
// Beta: a push may change only the home layout (layoutSchema). The Kindle keeps
// its own orientation, alwaysOn and reader settings and re-sends them if a push
// overwrote them in the daemon. Keys nothing on the Kindle draws are copied so
// the next Kindle save does not erase them. An unchanged state does not repaint.
// Value each key has on the Kindle when the Kindle never stored it.
var KP_KINDLE_OWNED = { orientation: function () { return isLandscape ? "L" : "P"; }, alwaysOn: false, fontFamily: "dyslexic", bionicMode: true };
var KP_PHONE_ONLY = { artScaleMode: true, focusNote: true, topPriorities: true, widgetOpts: true, shelfProps: true, artCycle: true, phoneBridge: true };
// Key order differs between JS and the daemon's dkjson, so compare sorted.
function stableJSON(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  var out = [], i;
  if (v instanceof Array) {
    for (i = 0; i < v.length; i++) out.push(stableJSON(v[i]));
    return "[" + out.join(",") + "]";
  }
  var keys = [];
  for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && v[k] !== undefined) keys.push(k);
  keys.sort();
  for (i = 0; i < keys.length; i++) out.push(JSON.stringify(keys[i]) + ":" + stableJSON(v[keys[i]]));
  return "{" + out.join(",") + "}";
}
function phoneLayoutToast() {
  var lay = resolveHomeLayout();
  if (lay.mode === "phone") return "✓ Phone layout: " + lay.name;
  return lay.reason ? "✓ Synced · 5-card (" + lay.reason + ")" : "✓ Synced from Phone!";
}
(function () {
  var lastRev = null, lastReassertSig = "";
  setInterval(function () {
    xhrJSON("GET", API_BASE + "/api/ping", null, function (err, res) {
      if (err || !res || typeof res.stateRev !== "number") return;
      if (lastRev === null) { lastRev = res.stateRev; return; }
      if (res.stateRev === lastRev) return;
      // A Kindle save may still be in flight: retry on a later poll instead
      // of reading a daemon state that predates it.
      if (Date.now() - lastLocalSaveAt < 2500) return;
      var rev = res.stateRev;
      xhrJSON("GET", API_BASE + "/api/state", null, function (e2, st) {
        if (e2 || !st || typeof st !== "object" || Date.now() - lastLocalSaveAt < 2500) return;
        lastRev = rev;
        var dockWasTop = homeStyle().dockTop;
        var layoutChanged = false, owned = false, drawn = false, other = false, ownedSig = "";
        for (var k in st) {
          if (!st.hasOwnProperty(k) || stableJSON(st[k]) === stableJSON(state[k])) continue;
          if (k === "layoutSchema") { state.layoutSchema = st[k]; layoutChanged = true; }
          else if (ownKey(KP_KINDLE_OWNED, k)) {
            // Pin a never-stored key to its effective value so the re-send can win.
            if (state[k] === undefined) state[k] = typeof KP_KINDLE_OWNED[k] === "function" ? KP_KINDLE_OWNED[k]() : KP_KINDLE_OWNED[k];
            if (stableJSON(st[k]) !== stableJSON(state[k])) { owned = true; ownedSig += k + "=" + stableJSON(st[k]) + ";"; }
          }
          else {
            state[k] = st[k];
            other = true;
            if (!KP_PHONE_ONLY[k]) drawn = true;
          }
        }
        if (!owned) lastReassertSig = "";
        if (!layoutChanged && !owned && !other) return;
        // Re-send the Kindle's values once per distinct overwrite, never in a loop.
        if (owned && ownedSig !== lastReassertSig) { lastReassertSig = ownedSig; saveState(); }
        else { try { window.localStorage.setItem("kp_state", JSON.stringify(state)); } catch (ex) {} }
        var dockMoved = currentView !== "reader" && homeStyle().dockTop !== dockWasTop;
        if (drawn || (layoutChanged && (currentView === "home" || dockMoved))) render();
        if (window.kpToast) window.kpToast(layoutChanged ? phoneLayoutToast() : "✓ Synced from Phone!", false, 2600);
      });
    });
  }, 1500);
})();


// Apply active Cover Art as subtle Bento Home background wallpaper
(function () {
  var origRender = window.render;
  if (typeof origRender === "function") {
    window.render = function () {
      var res = origRender.apply(this, arguments);
      try {
        var appEl = document.getElementById("app");
        var art = (typeof selectedLockArt === "function" ? selectedLockArt() : state.lockScreenArt);
        if (appEl && currentView === "home" && art) {
          appEl.style.backgroundImage = 'url("' + lockArtPath(art) + '")';
          appEl.style.backgroundSize = "cover";
          appEl.style.backgroundPosition = "center";
        } else if (appEl) {
          appEl.style.backgroundImage = "none";
        }
      } catch (e) {}
      return res;
    };
  }
})();

// SushiPad artwork lifecycle. Runtime-only recovery; never writes user state.
(function () {
  var nonce = 0, epoch = Date.now(), lastTick = Date.now(), pending = false;
  var bound = [], wakeToken = null;
  var delays = [1800, 4500, 10000];
  var info = window.kpArtworkRecovery = { runs: 0, loaded: 0, errors: 0, lastReason: "startup" };
  function attached(img) { return document.documentElement.contains(img); }
  function visible() { return document.hidden !== true; }
  function hasPixels(img) {
    return !!img.complete && (typeof img.naturalWidth === "number" ? img.naturalWidth > 0 : img.width > 0);
  }
  function clean(src) {
    return String(src || "").replace(/([?&])kp(?:retry|image)=[^&]*/g, "$1").replace(/\?&/g, "?").replace(/&&/g, "&").replace(/[?&]$/, "");
  }
  function fresh(src) { return src + (src.indexOf("?") < 0 ? "?" : "&") + "kpimage=" + epoch + "_" + (++nonce); }
  function adopt(img) {
    if (!img.kpAsset) img.kpAsset = {
      source: clean(img.getAttribute("data-kpsrc") || img.getAttribute("src")),
      fallback: clean(img.getAttribute("data-kpfallback")), tries: 0, timer: null, attemptedAt: Date.now()
    };
    return img.kpAsset;
  }
  function reload(img, reset) {
    if (!attached(img) || !visible()) return;
    var a = adopt(img);
    if (!a.source || /^(data:|blob:)/i.test(a.source)) return;
    if (a.timer) { clearTimeout(a.timer); a.timer = null; }
    if (reset) a.tries = 0;
    a.attemptedAt = Date.now();
    // A gallery thumbnail may fall back to the SAME artwork, never another book.
    var source = a.tries > 0 && a.fallback ? a.fallback : a.source;
    img.onerror = function () { window.kpArtworkImageError(img); };
    img.src = fresh(source);
  }
  window.kpArtworkImageError = function (img) {
    if (!img || !attached(img)) return;
    var a = adopt(img);
    if (a.timer) return;
    info.errors++;
    if (a.tries >= delays.length) return; // watchdog / wake starts a fresh cycle
    var wait = delays[a.tries++];
    a.timer = setTimeout(function () { a.timer = null; reload(img, false); }, wait);
  };
  window.kpLibraryCoverError = window.kpArtworkImageError;
  function bind() {
    for (var i = 0; i < bound.length; i++) if (!attached(bound[i]) && bound[i].kpAsset && bound[i].kpAsset.timer) clearTimeout(bound[i].kpAsset.timer);
    bound = [];
    if (currentView !== "library" && currentView !== "covers") return;
    var imgs = document.querySelectorAll("#main-area img");
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i]; adopt(img); bound.push(img);
      img.onerror = (function (image) { return function () { window.kpArtworkImageError(image); }; })(img);
      if (img.complete && !hasPixels(img)) window.kpArtworkImageError(img);
    }
  }
  document.addEventListener("load", function (event) {
    var img = event.target;
    if (!img || img.tagName !== "IMG" || !img.kpAsset) return;
    if (!hasPixels(img)) { window.kpArtworkImageError(img); return; }
    var a = img.kpAsset;
    if (a.timer) clearTimeout(a.timer);
    a.timer = null; a.tries = 0; info.loaded++;
  }, true);
  var originalRender = window.render;
  window.render = function () { var result = originalRender.apply(this, arguments); bind(); return result; };
  function recover(reason) {
    if (!visible() || pending) return;
    pending = true;
    xhrJSON("GET", API_BASE + "/api/ping", null, function (err, reply) {
      pending = false;
      if (err || !reply || !reply.ok || !visible()) return;
      info.runs++; info.lastReason = reason;
      if (currentView === "home") {
        // Force a new decoder object even if WebKit kept dimensions after evicting pixels.
        homeCanvasCover = null; homeWallpaper = null; homeWallpaperSrc = "";
        rearmHomeImages(); render();
      } else {
        bind();
        for (var i = 0; i < bound.length; i++) reload(bound[i], true);
      }
      setTimeout(sendDiagTelemetry, 350);
    });
  }
  window.kpRecoverArtwork = recover;
  // Native powerd wake notifications are read by the existing ping poll.
  var originalXHR = window.xhrJSON;
  window.xhrJSON = function (method, url, body, callback) {
    return originalXHR(method, url, body, function (err, reply) {
      if (!err && url.indexOf("/api/ping") !== -1 && reply && typeof reply.wakeGeneration === "string") {
        var next = reply.wakeGeneration;
        if (wakeToken !== null && next !== wakeToken) { wakeToken = next; setTimeout(function () { recover("powerd-wake"); }, 100); }
        else wakeToken = next;
      }
      callback(err, reply);
    });
  };
  window.addEventListener("focus", function () { recover("focus"); }, false);
  window.addEventListener("pageshow", function () { recover("pageshow"); }, false);
  window.addEventListener("online", function () { recover("online"); }, false);
  document.addEventListener("visibilitychange", function () { if (visible()) recover("visible"); }, false);
  setInterval(function () {
    var now = Date.now(), elapsed = now - lastTick; lastTick = now;
    if (!visible()) return;
    if (elapsed > 15000) { recover("resume-gap"); return; }
    bind();
    for (var i = 0; i < bound.length; i++) {
      var img = bound[i], a = img.kpAsset;
      if (!hasPixels(img) && !a.timer && now - a.attemptedAt > (a.tries >= delays.length ? 45000 : 12000)) reload(img, true);
    }
  }, 5000);
  bind();
})();

// Coordinated Layout Apply Confirmation & Live Reading Remote Protocol (v20261215_1210)
(function () {
  var ctrlEpoch = null;
  var readingSession = "rs-" + Date.now() + "-" + Math.floor(Math.random() * 100000);
  var recentSpots = [];
  var autoState = "off"; // "off" | "running" | "paused"
  var autoWpm = 220;
  var autoMode = "page";
  var autoTimer = null;
  var chromeInFlight = false;
  var chromeRetryAt = 0;
  var pendingAck = null;
  var lastAppliedRev = (state.layoutCommit && state.layoutCommit.revision) || null;
  var pollTimer = null;

  function recordSpot(label) {
    var pg = state.currentPage || 1;
    var pct = (typeof readerProgress === "function") ? readerProgress().pct : 0;
    if (recentSpots.length && recentSpots[0].page === pg) return;
    recentSpots.unshift({ page: pg, pct: pct, label: label || ("Page " + pg) });
    if (recentSpots.length > 8) recentSpots.length = 8;
  }

  function stopAutoScroll(nextState) {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    autoState = nextState || "off";
  }

  function startAutoScroll() {
    stopAutoScroll("running");
    // Estimate e-ink screen turn interval from WPM (approx 160 words/screen).
    var isLine = autoMode === "line";
    var ms = Math.max(isLine ? 1000 : 3000, Math.min(45000, Math.round(((isLine ? 11 : 160) / Math.max(60, Math.min(600, autoWpm))) * 60000)));
    autoTimer = setInterval(function () {
      if (currentView !== "reader" || autoState !== "running") { stopAutoScroll("off"); return; }
      if (isLine) { if (!readerNextLine()) stopAutoScroll("off"); return; }
      var before = state.currentPage || 1;
      var beforeScr = typeof readerScreen === "number" ? readerScreen : 0;
      if (typeof readerNext === "function") readerNext();
      if ((state.currentPage || 1) === before && (typeof readerScreen === "number" ? readerScreen : 0) === beforeScr) {
        stopAutoScroll("off");
      }
    }, ms);
  }

  // Manual tap on Kindle pauses auto-scroll so user is always in control.
  var origTap = window.handleReaderTap;
  if (typeof origTap === "function") {
    window.handleReaderTap = function () {
      if (autoState === "running") stopAutoScroll("paused");
      return origTap.apply(this, arguments);
    };
  }

  var chromeNoticeShown = false;
  function syncNativeReadingChrome(actualFull, reason) {
    if (!ctrlEpoch || chromeInFlight || Date.now() < chromeRetryAt ||
        typeof actualFull !== "boolean") return;
    var wantFull = !readerShowsSystemBar();
    if (wantFull === actualFull) return;
    chromeInFlight = true;
    chromeRetryAt = Date.now() + 1000;
    xhrJSON("POST", API_BASE + "/api/reading/chrome", { epoch: ctrlEpoch, full: wantFull }, function (err, res) {
      chromeInFlight = false;
      if (!err && res && res.ok === true) return;
      // The Kindle refused: back off instead of retrying every second, and say so once.
      chromeRetryAt = Date.now() + 30000;
      if (wantFull && !chromeNoticeShown && window.kpToast) {
        chromeNoticeShown = true;
        window.kpToast("Kindle kept its top bar. Full screen hides SushiPad's controls only.", false, 4000);
      }
    });
  }
  window.kpSyncReadingChrome = syncNativeReadingChrome;

  var origSetView = window.setView;
  if (typeof origSetView === "function") {
    window.setView = function (v) {
      if (v !== "reader") { readerSetStatusPeek(false); if(autoState!=="off") stopAutoScroll("off"); }
      if (v === "reader") {
        chromeNoticeShown = false;
        chromeRetryAt = 0;
        readingSession = "rs-" + Date.now() + "-" + Math.floor(Math.random() * 100000);
        recordSpot("Opened");
      }
      var res = origSetView.apply(this, arguments);
      syncNativeReadingChrome();
      return res;
    };
  }

  function layoutRenderReport() {
    var s = (typeof layoutSchemaObj === "function") ? layoutSchemaObj() : null;
    var rev = (state.layoutCommit && state.layoutCommit.revision) || "legacy";
    var lay = (typeof homeLayout === "object" && homeLayout) ? homeLayout : { mode: "kindle", reason: "", cards: [] };
    var ok = currentView === "home" && (lay.mode === "phone" || (s && s.preset === "kindle"));
    return {
      revision: rev,
      schema: s,
      rendered: ok,
      reason: currentView !== "home" ? "not on home view" : (lay.reason || ""),
      orientation: isLandscape ? "L" : "P",
      cards: lay.cards || []
    };
  }

  function readerSnapshot() {
    var p = (typeof readerProgress === "function") ? readerProgress() : { pct: 0 };
    var entry = (typeof activeBookEntry === "function" ? activeBookEntry() : null) || {};
    var chs = [];
    if (typeof bookPages !== "undefined" && bookPages.length && typeof readerBookIndex === "function") {
      var ix = readerBookIndex();
      for (var i = 0; i < Math.min(60, ix.chapters.length); i++) {
        chs.push({ index: i, title: ix.chapters[i].chapter || ix.chapters[i].part || ("Chapter " + (i + 1)), page: ix.chapters[i].start + 1 });
      }
    }
    return {
      view: currentView,
      session: readingSession,
      book: state.activeBook || "sapiens",
      title: entry.title || (typeof bookMeta !== "undefined" && bookMeta.title) || "",
      page: state.currentPage || 1,
      totalPages: typeof readerTotalPages === "function" ? readerTotalPages() : 1,
      pct: p.pct || 0,
      orientation: isLandscape ? "L" : "P",
      appearance: {
        fontSize: state.fontSize || 28,
        lineHeight: state.lineHeight || 1.48,
        marginPx: state.marginPx || 44,
        fontFamily: state.fontFamily || "dyslexic",
        textAlign: state.textAlign || "left",
        readerTheme: state.readerTheme || "paper",
        readerFull: typeof readerIsFull === "function" ? readerIsFull() : true,
        readerTexture: !!state.readerTexture,
        bionicMode: state.bionicMode !== false
      },
      autoScroll: { state: autoState, wpm: autoWpm, mode: autoMode },
      bookmarked: (state.bookmarks || []).some(function(b){return b.page === state.currentPage;}),
      canReturn: !!(typeof readerBack !== "undefined" && readerBack),
      chapters: chs,
      recent: recentSpots.slice(0, 8)
    };
  }

  function executeCommand(cmd) {
    if (!cmd || typeof cmd !== "object" || !cmd.id) return null;
    if (currentView !== "reader") return { id: cmd.id, ok: false, error: "Kindle is not in Reader view" };
    try {
      var a = cmd.action, v = cmd.value;
      if (a === "next") { readerNext(); return { id: cmd.id, ok: true }; }
      if (a === "prev") { readerPrev(); return { id: cmd.id, ok: true }; }
      if (a === "bookmark") {
        if (!(state.bookmarks || []).some(function(b){return b.page === state.currentPage;})) toggleBookmark();
        return { id: cmd.id, ok: true };
      }
      if (a === "appearance" && v && typeof v === "object") {
        for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) state[k] = v[k];
        saveState();
        render();
        syncNativeReadingChrome();
        return { id: cmd.id, ok: true };
      }
      if (a === "orientation") {
        var cur = isLandscape ? "L" : "P";
        if (v !== cur && typeof toggleOrient === "function") toggleOrient();
        return { id: cmd.id, ok: true };
      }
      if (a === "jump") {
        recordSpot("Before jump");
        var total = readerTotalPages();
        readerJump(1 + (Math.max(0, Math.min(100, Number(v) || 0)) / 100) * Math.max(0, total - 1));
        return { id: cmd.id, ok: true };
      }
      if (a === "chapter") {
        var ix = readerBookIndex();
        var ch = ix && ix.chapters && ix.chapters[Number(v)];
        if (!ch) return { id: cmd.id, ok: false, error: "Chapter not found" };
        recordSpot("Before chapter");
        readerJump(ch.start + 1);
        return { id: cmd.id, ok: true };
      }
      if (a === "recent") {
        var sp = recentSpots[Number(v)];
        if (!sp) return { id: cmd.id, ok: false, error: "Recent spot not found" };
        recordSpot("Before recent");
        readerJump(sp.page);
        return { id: cmd.id, ok: true };
      }
      if (a === "return") {
        if (!readerBack) return { id: cmd.id, ok: false, error: "No previous spot" };
        readerGoBack();
        return { id: cmd.id, ok: true };
      }
      if (a === "auto-start") { startAutoScroll(); return { id: cmd.id, ok: true }; }
      if (a === "auto-pause") { stopAutoScroll("paused"); return { id: cmd.id, ok: true }; }
      if (a === "auto-stop") { stopAutoScroll("off"); return { id: cmd.id, ok: true }; }
      if (a === "auto-mode") {
        autoMode = v === "line" ? "line" : "page";
        if (autoState === "running") startAutoScroll();
        return { id: cmd.id, ok: true };
      }
      if (a === "speed") {
        autoWpm = Math.max(60, Math.min(600, Math.round(Number(v) || 220)));
        if (autoState === "running") startAutoScroll();
        return { id: cmd.id, ok: true };
      }
      if (a === "warmth") {
        xhrJSON("POST", API_BASE + "/api/reading/warmth", { epoch: ctrlEpoch, value: Number(v) }, function () {});
        return { id: cmd.id, ok: true };
      }
      return { id: cmd.id, ok: false, error: "Unsupported action" };
    } catch (e) {
      return { id: cmd.id, ok: false, error: String(e) };
    }
  }

  function scheduleNext(ms) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(pollControl, ms);
  }

  function pollControl() {
    if (!ctrlEpoch) {
      xhrJSON("GET", API_BASE + "/api/control/status", null, function (err, st) {
        if (!err && st && st.epoch) {
          ctrlEpoch = st.epoch;
          chromeRetryAt = 0;
          scheduleNext(200);
        } else {
          scheduleNext(2500);
        }
      });
      return;
    }
    var payload = { epoch: ctrlEpoch, reader: readerSnapshot(), layout: layoutRenderReport() };
    if (pendingAck) { payload.ack = pendingAck; pendingAck = null; }
    xhrJSON("POST", API_BASE + "/api/control/native", payload, function (err, res) {
      if (err || !res) { scheduleNext(2000); return; }
      if (res.error) { ctrlEpoch = null; scheduleNext(1000); return; }
      syncNativeReadingChrome(res.statusBarHidden, res.statusBarError);
      var immediateFollowup = false;
      if (res.layoutCommit && res.layoutCommit.revision && res.layoutCommit.revision !== lastAppliedRev) {
        lastAppliedRev = res.layoutCommit.revision;
        state.layoutSchema = res.layoutSchema;
        state.layoutCommit = res.layoutCommit;
        try { window.localStorage.setItem("kp_state", JSON.stringify(state)); } catch (ex) {}
        if (res.layoutCommit.showHome && currentView !== "home") {
          setView("home");
        } else if (currentView === "home") {
          render();
        }
        if (window.kpToast) window.kpToast(phoneLayoutToast(), false, 2600);
        sendDiagTelemetry();
        immediateFollowup = true;
      }
      if (res.command && res.command.id) {
        pendingAck = executeCommand(res.command);
        immediateFollowup = true;
      }
      scheduleNext(immediateFollowup ? 120 : (res.phoneFresh ? 450 : 1500));
    });
  }

  window.kpLayoutRenderReport = layoutRenderReport;
  window.kpReaderSnapshot = readerSnapshot;
  setTimeout(pollControl, 600);
})();
