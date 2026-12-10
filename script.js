const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const storage = {
  get(key, fallback) {
    try { const value = localStorage.getItem(`myhomepage:${key}`); return value === null ? fallback : JSON.parse(value); }
    catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(`myhomepage:${key}`, JSON.stringify(value)); } catch { /* Storage may be unavailable in private browsing. */ } },
  remove(key) { try { localStorage.removeItem(`myhomepage:${key}`); } catch { /* Storage may be unavailable in private browsing. */ } },
  clear() {
    try {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith("myhomepage:")) localStorage.removeItem(key);
      }
    } catch { /* Storage may be unavailable in private browsing. */ }
  },
};

const pad = (value) => String(value).padStart(2, "0");
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localDateFromKey = (key) => { const [year, month, day] = key.split("-").map(Number); return new Date(year, month - 1, day); };
const fullDate = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
const monthDate = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const starterTasks = [
  { id: "task-1", text: "Review today’s priorities", done: false },
  { id: "task-2", text: "Take a short walk", done: false },
  { id: "task-3", text: "Plan the week ahead", done: false },
];
const defaultTasks = [];
const widgets = ["weather", "calendar", "tasks", "notes"];
const widgetLabels = { weather: "Weather", calendar: "Calendar & agenda", tasks: "Today’s tasks", notes: "Notes", photos: "Photo" };
function activeWidgets() {
  return storage.get("enabledWidgets", [])
    .map((id) => id === "photos" ? "photo-legacy" : id)
    .filter((id) => typeof id === "string" && (widgets.includes(id) || id.startsWith("photo-")));
}
function allWidgetIds() {
  const photos = $$(".photos-widget").map((card) => card.dataset.widget);
  return [...widgets, ...photos];
}
let events = storage.get("events", []);
let selectedDate = dateKey(new Date());
let shownMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let calendarMode = "month";
let tasks = storage.get("tasks", defaultTasks).map((task) => ({ ...task }));
const withoutStarterTasks = tasks.filter((task) => !starterTasks.some((starter) => task.id === starter.id && task.text === starter.text));
if (withoutStarterTasks.length !== tasks.length) {
  tasks = withoutStarterTasks;
  storage.set("tasks", tasks);
}
let widgetLayout = storage.get("widgetLayout", {});
let movementMode = storage.get("movementMode", "free");
let snapToWidgets = storage.get("snapToWidgets", false);
const photoDatabase = new Promise((resolve) => {
  if (!window.indexedDB) { resolve(null); return; }
  const request = window.indexedDB.open("myhomepage-photo-library", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("photos", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => resolve(null);
});

async function photoStore(operation, value) {
  const database = await photoDatabase;
  if (!database) throw new Error("Photo storage is unavailable in this browser.");
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("photos", operation === "getAll" ? "readonly" : "readwrite");
    const store = transaction.objectStore("photos");
    const request = operation === "getAll" ? store.getAll() : operation === "get" ? store.get(value) : operation === "put" ? store.put(value) : operation === "delete" ? store.delete(value) : store.clear();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not save photos."));
    transaction.onabort = () => reject(transaction.error || new Error("Could not save photos."));
  });
}

async function renderPhotoWidget(card) {
  const image = card.querySelector(".photo-image");
  const picker = card.querySelector(".photo-picker");
  const status = card.querySelector(".photo-status");
  if (card.photoObjectUrl) URL.revokeObjectURL(card.photoObjectUrl);
  card.photoObjectUrl = null;
  try {
    let photo = await photoStore("get", card.dataset.widget);
    if (!photo && card.dataset.widget === "photo-legacy") {
      const oldPhotos = await photoStore("getAll");
      oldPhotos.sort((a, b) => b.createdAt - a.createdAt);
      if (oldPhotos[0]) {
        photo = { ...oldPhotos[0], id: card.dataset.widget };
        await photoStore("put", photo);
      }
    }
    if (photo) {
      card.photoObjectUrl = URL.createObjectURL(photo.blob);
      image.src = card.photoObjectUrl;
      image.alt = photo.name || "Uploaded photo";
    }
    image.hidden = !photo;
    picker.hidden = Boolean(photo);
    status.hidden = true;
    status.textContent = "";
  } catch {
    status.hidden = false;
    status.textContent = "Photo storage is unavailable in this browser.";
  }
}

function setupPhotoWidget(card) {
  card.querySelector(".photo-picker").addEventListener("click", () => card.querySelector(".photo-file-input").click());
  card.querySelector(".photo-file-input").addEventListener("change", async (event) => {
    const file = [...event.target.files].find((value) => value.type.startsWith("image/"));
    if (!file) return;
    const status = card.querySelector(".photo-status");
    status.hidden = false;
    status.textContent = "Adding photo…";
    try {
      await photoStore("put", { id: card.dataset.widget, blob: file, name: file.name, createdAt: Date.now() });
      await renderPhotoWidget(card);
    } catch {
      status.hidden = false;
      status.textContent = "Could not save this photo. Check this browser’s available storage.";
    } finally {
      event.target.value = "";
    }
  });
  renderPhotoWidget(card);
}

function createPhotoWidget(id, initialize = true) {
  const existing = $$(".photos-widget").find((card) => card.dataset.widget === id);
  if (existing) return existing;
  const card = $("#photo-widget-template").content.firstElementChild.cloneNode(true);
  card.dataset.widget = id;
  $("#widget-grid").append(card);
  setupWidgetRemoval(card);
  if (initialize) {
    setupPhotoWidget(card);
    setupWidgetPositioning(card);
  }
  return card;
}

function setupWidgetRemoval(card) {
  const button = card.querySelector(".widget-remove");
  if (!button || button.dataset.removeBound === "true") return;
  button.dataset.removeBound = "true";
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const id = card.dataset.widget;
    const remaining = activeWidgets().filter((widget) => widget !== id);
    storage.set("enabledWidgets", remaining);
    storage.set("widgetOrder", storage.get("widgetOrder", activeWidgets()).filter((widget) => widget !== id));
    delete widgetLayout[id];
    storage.set("widgetLayout", widgetLayout);
    card.hidden = true;
    if (id.startsWith("photo-")) {
      photoStore("delete", id).catch(() => {});
      if (card.photoObjectUrl) URL.revokeObjectURL(card.photoObjectUrl);
      card.photoObjectUrl = null;
    }
    updateBoardHeight();
    updateOnboardingTip();
    renderWidgetMenu();
  });
}

function addPhotoWidget() {
  const id = "photo-" + (crypto.randomUUID?.() || Date.now() + "-" + Math.random());
  const order = storage.get("widgetOrder", activeWidgets());
  widgetLayout[id] = nextWidgetLayout(id);
  storage.set("widgetLayout", widgetLayout);
  createPhotoWidget(id);
  storage.set("enabledWidgets", [...activeWidgets(), id]);
  storage.set("widgetOrder", [...new Set([...order, id])]);
  storage.set("hasCreatedWidget", true);
  updateBoardHeight();
  updateOnboardingTip();
  renderWidgetMenu();
}
function tickClock() {
  const now = new Date();
  $("#today-date").textContent = fullDate.format(now);
  $("#clock").textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(now);
}
tickClock();
window.setInterval(tickClock, 15_000);

function setupWidgets() {
  const enabled = activeWidgets();
  if (JSON.stringify(storage.get("enabledWidgets", [])) !== JSON.stringify(enabled)) storage.set("enabledWidgets", enabled);
  enabled.filter((id) => id.startsWith("photo-")).forEach((id) => createPhotoWidget(id, false));
  const ids = allWidgetIds();
  const savedOrder = storage.get("widgetOrder", enabled).map((id) => id === "photos" ? "photo-legacy" : id);
  const order = [...savedOrder.filter((id) => enabled.includes(id)), ...enabled.filter((id) => !savedOrder.includes(id))];
  if (JSON.stringify(order) !== JSON.stringify(savedOrder)) storage.set("widgetOrder", order);
  let layoutChanged = false;
  enabled.forEach((id, index) => {
    if (widgetLayout[id]) return;
    const occupiedIds = enabled.filter((otherId, otherIndex) => otherId !== id && (Boolean(widgetLayout[otherId]) || otherIndex < index));
    widgetLayout[id] = nextWidgetLayout(id, occupiedIds);
    layoutChanged = true;
  });
  if (layoutChanged) storage.set("widgetLayout", widgetLayout);
  if (enabled.length && !storage.get("hasCreatedWidget", false)) storage.set("hasCreatedWidget", true);
  const grid = $("#widget-grid");
  order.forEach((id) => {
    const card = $(`[data-widget="${id}"]`);
    if (card) grid.append(card);
  });
  ids.forEach((id) => {
    const card = $(`[data-widget="${id}"]`);
    card.hidden = !enabled.includes(id);
    if (id.startsWith("photo-")) setupPhotoWidget(card);
    setupWidgetPositioning(card);
    setupWidgetRemoval(card);
  });
  updateBoardHeight();
  updateOnboardingTip();
  renderWidgetMenu();
}

function updateOnboardingTip() {
  const enabled = activeWidgets();
  const hasCreatedWidget = storage.get("hasCreatedWidget", false);
  const dismissed = storage.get("dismissedOnboardingTip", false);
  $("#onboarding-tip").hidden = enabled.length > 0 || hasCreatedWidget || dismissed;
}

function defaultWidgetLayout(id) {
  const columns = window.innerWidth <= 1050 ? 2 : 3;
  const index = Math.max(0, allWidgetIds().indexOf(id));
  const column = index % columns;
  const row = Math.floor(index / columns);
  const width = columns === 3 ? 0.32 : 0.49;
  const xStep = columns === 3 ? 0.34 : 0.51;
  const height = id === "calendar" ? 390 : id === "tasks" ? 330 : id.startsWith("photo-") ? 340 : 275;
  return { x: column * xStep, y: row * 412, width, height };
}

function nextWidgetLayout(id, occupiedIds = activeWidgets().filter((widget) => widget !== id)) {
  const columns = window.innerWidth <= 1050 ? 2 : 3;
  const width = columns === 3 ? 0.32 : 0.49;
  const height = id === "calendar" ? 390 : id === "tasks" ? 330 : id.startsWith("photo-") ? 340 : 275;
  for (let slot = 0; slot < 10000; slot += 1) {
    const candidate = {
      x: (slot % columns) * (columns === 3 ? 0.34 : 0.51),
      y: Math.floor(slot / columns) * 412,
      width,
      height,
    };
    const overlaps = occupiedIds.some((otherId) => {
      const other = layoutFor(otherId);
      return candidate.x < other.x + other.width
        && candidate.x + candidate.width > other.x
        && candidate.y < other.y + other.height
        && candidate.y + candidate.height > other.y;
    });
    if (!overlaps) return candidate;
  }
  return defaultWidgetLayout(id);
}

function layoutFor(id) {
  return widgetLayout[id] || defaultWidgetLayout(id);
}

function applyWidgetLayout(card, layout) {
  const board = $("#widget-grid");
  const mobile = window.innerWidth <= 640;
  const minHeight = card.dataset.widget === "calendar" ? 320 : 275;
  card.style.minHeight = `${minHeight}px`;
  card.style.height = `${Math.max(minHeight, layout.height || minHeight)}px`;
  if (mobile) {
    card.style.position = "relative";
    card.style.left = "auto";
    card.style.top = "auto";
    card.style.width = "100%";
    card.style.marginBottom = "14px";
    board.style.height = "auto";
    board.style.minHeight = "0";
    return;
  }

  const boardWidth = board.clientWidth;
  const minWidth = Math.min(card.dataset.widget === "calendar" ? 300 : 260, boardWidth);
  const width = Math.min(boardWidth, Math.max(minWidth, layout.width * boardWidth));
  const x = Math.min(Math.max(0, layout.x * boardWidth), boardWidth - width);
  card.style.position = "absolute";
  card.style.left = `${x}px`;
  card.style.top = `${Math.max(0, layout.y)}px`;
  card.style.width = `${width}px`;
  card.style.marginBottom = "0";
}

function updateBoardHeight() {
  const board = $("#widget-grid");
  if (window.innerWidth <= 640) {
    board.style.height = "auto";
    board.style.minHeight = "0";
    return;
  }
  const visibleWidgets = $$(".widget:not([hidden])");
  if (!visibleWidgets.length) {
    board.style.minHeight = "0";
    board.style.height = "0px";
    return;
  }
  const lowest = visibleWidgets.reduce((bottom, card) => Math.max(bottom, card.offsetTop + card.offsetHeight), 0);
  board.style.minHeight = "0";
  board.style.height = `${Math.max(500, lowest + 24)}px`;
}

function nearestAlignment(value, candidates, threshold = 10) {
  let nearest = value;
  let distance = threshold + 1;
  candidates.forEach((candidate) => {
    const nextDistance = Math.abs(candidate - value);
    if (nextDistance < distance) {
      nearest = candidate;
      distance = nextDistance;
    }
  });
  return distance <= threshold ? nearest : value;
}

function alignWithWidgets(card, left, top, boardBounds, width, height) {
  const horizontal = [];
  const vertical = [];
  $$(".widget:not([hidden])").forEach((other) => {
    if (other === card) return;
    const rect = other.getBoundingClientRect();
    const x1 = rect.left - boardBounds.left;
    const x2 = rect.right - boardBounds.left;
    const y1 = rect.top - boardBounds.top;
    const y2 = rect.bottom - boardBounds.top;
    horizontal.push(x1, x2 - width, x2, x1 - width, (x1 + x2 - width) / 2);
    vertical.push(y1, y2 - height, y2, y1 - height, (y1 + y2 - height) / 2);
  });
  return {
    x: nearestAlignment(left, horizontal),
    y: nearestAlignment(top, vertical),
  };
}

function setupWidgetPositioning(card) {
  const id = card.dataset.widget;
  applyWidgetLayout(card, layoutFor(id));

  const moveHandles = [card.querySelector(".widget-heading"), card.querySelector(".notes-banner"), card.querySelector(".weather-top"), id.startsWith("photo-") ? card : null].filter(Boolean);
  moveHandles.forEach((handle) => {
    handle.classList.add("widget-move-handle");
    handle.addEventListener("pointerdown", (event) => {
      if (window.innerWidth <= 640 || event.target.closest("button,input,textarea,a")) return;
      event.preventDefault();
      card.classList.add("is-moving");
      const board = $("#widget-grid");
      const bounds = board.getBoundingClientRect();
      const rect = card.getBoundingClientRect();
      const boardWidth = board.clientWidth;
      const start = { ...layoutFor(id), x: (rect.left - bounds.left) / boardWidth, y: rect.top - bounds.top, width: rect.width / boardWidth, height: rect.height };
      const startX = event.clientX;
      const startY = event.clientY;
      handle.setPointerCapture(event.pointerId);
      const move = (moveEvent) => {
        const rect = card.getBoundingClientRect();
        const bounds = board.getBoundingClientRect();
        const step = movementMode === "small-grid" ? 16 : movementMode === "large-grid" ? 40 : 0;
        let left = start.x * boardWidth + moveEvent.clientX - startX;
        let top = start.y + moveEvent.clientY - startY;
        if (step) {
          left = Math.round(left / step) * step;
          top = Math.round(top / step) * step;
        }
        if (snapToWidgets) {
          const aligned = alignWithWidgets(card, left, top, bounds, rect.width, rect.height);
          left = aligned.x;
          top = aligned.y;
        }
        left = Math.max(0, Math.min(boardWidth - rect.width, left));
        top = Math.max(0, Math.min(5000, top));
        const x = left / boardWidth;
        const y = top;
        widgetLayout[id] = { ...start, x, y };
        applyWidgetLayout(card, widgetLayout[id]);
        updateBoardHeight();
      };
      const finish = () => {
        card.classList.remove("is-moving");
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", finish);
        handle.removeEventListener("pointercancel", finish);
        storage.set("widgetLayout", widgetLayout);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", finish);
    });
  });

  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "resize-grip";
  grip.setAttribute("aria-label", `Resize ${widgetLabels[card.dataset.widget] || "Photo"} widget`);
  grip.title = "Drag to resize widget";
  grip.textContent = "◢";
  card.append(grip);

  grip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    card.classList.add("is-resizing");
    const board = $("#widget-grid");
    const boardBounds = board.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    const boardWidth = board.clientWidth;
    const saved = layoutFor(id);
    const mobile = window.innerWidth <= 640;
    const start = mobile
      ? { ...saved, height: rect.height }
      : { ...saved, x: (rect.left - boardBounds.left) / boardWidth, y: rect.top - boardBounds.top, width: rect.width / boardWidth, height: rect.height };
    const startWidth = rect.width;
    const startLeft = rect.left - boardBounds.left;
    const minHeight = card.dataset.widget === "calendar" ? 320 : 275;
    const minWidth = card.dataset.widget === "calendar" ? 300 : 260;
    const startX = event.clientX;
    const startY = event.clientY;
    grip.setPointerCapture(event.pointerId);

    const resize = (moveEvent) => {
      const maxWidth = boardWidth - startLeft;
      const width = mobile ? start.width * boardWidth : Math.min(maxWidth, Math.max(minWidth, startWidth + moveEvent.clientX - startX));
      const height = Math.min(900, Math.max(minHeight, start.height + moveEvent.clientY - startY));
      widgetLayout[id] = { ...start, width: width / boardWidth, height };
      applyWidgetLayout(card, widgetLayout[id]);
      updateBoardHeight();
    };
    const finish = () => {
      card.classList.remove("is-resizing");
      grip.removeEventListener("pointermove", resize);
      grip.removeEventListener("pointerup", finish);
      grip.removeEventListener("pointercancel", finish);
      storage.set("widgetLayout", widgetLayout);
    };
    grip.addEventListener("pointermove", resize);
    grip.addEventListener("pointerup", finish);
    grip.addEventListener("pointercancel", finish);
  });
}

window.addEventListener("resize", () => {
  allWidgetIds().forEach((id) => {
    const card = $(`[data-widget="${id}"]`);
    applyWidgetLayout(card, layoutFor(id));
  });
  updateBoardHeight();
});

function renderWidgetMenu() {
  const menu = $("#widget-menu");
  menu.replaceChildren();
  const enabled = activeWidgets();
  const available = [...widgets.filter((id) => !enabled.includes(id)), "photo"];
  available.forEach((id) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `＋  ${id === "photo" ? "Photo widget" : widgetLabels[id]}`;
    button.addEventListener("click", () => {
      if (id === "photo") {
        addPhotoWidget();
        menu.hidden = true;
        $("#add-widget").setAttribute("aria-expanded", "false");
        return;
      }
      const order = storage.get("widgetOrder", enabled);
      widgetLayout[id] = nextWidgetLayout(id, activeWidgets());
      storage.set("widgetLayout", widgetLayout);
      storage.set("widgetOrder", order.includes(id) ? order : [...order, id]);
      storage.set("enabledWidgets", [...enabled, id]);
      storage.set("hasCreatedWidget", true);
      const card = $(`[data-widget="${id}"]`);
      card.hidden = false;
      applyWidgetLayout(card, widgetLayout[id]);
      updateBoardHeight();
      updateOnboardingTip();
      menu.hidden = true;
      $("#add-widget").setAttribute("aria-expanded", "false");
      renderWidgetMenu();
    });
    menu.append(button);
  });
}

$("#add-widget").addEventListener("click", () => {
  const menu = $("#widget-menu");
  storage.set("dismissedOnboardingTip", true);
  $("#onboarding-tip").hidden = true;
  menu.hidden = !menu.hidden;
  $("#add-widget").setAttribute("aria-expanded", String(!menu.hidden));
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".widget-menu-wrap")) {
    $("#widget-menu").hidden = true;
    $("#add-widget").setAttribute("aria-expanded", "false");
  }
});

function updateMovementSettingsUI() {
  $$('[data-movement-mode]').forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.movementMode === movementMode));
  });
  $("#snap-widgets").checked = snapToWidgets;
}

function applyBackground(style, color = storage.get("customBackgroundColor", "#e9e7e8")) {
  document.body.dataset.background = style;
  document.body.style.background = style === "custom" ? color : "";
  $("#background-style").value = style;
  $("#custom-background-label").hidden = style !== "custom";
}
const savedBackground = storage.get("backgroundStyle", "default");
const savedBackgroundColor = storage.get("customBackgroundColor", "#e9e7e8");
$("#custom-background-color").value = savedBackgroundColor;
applyBackground(savedBackground, savedBackgroundColor);
$("#background-style").addEventListener("change", (event) => {
  storage.set("backgroundStyle", event.target.value);
  applyBackground(event.target.value);
});
$("#custom-background-color").addEventListener("input", (event) => {
  storage.set("customBackgroundColor", event.target.value);
  applyBackground("custom", event.target.value);
});

$$("[data-movement-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    movementMode = button.dataset.movementMode;
    storage.set("movementMode", movementMode);
    updateMovementSettingsUI();
  });
});
$("#snap-widgets").addEventListener("change", (event) => {
  snapToWidgets = event.target.checked;
  storage.set("snapToWidgets", snapToWidgets);
});
$("#settings-toggle").addEventListener("click", () => {
  const panel = $("#settings-panel");
  panel.hidden = !panel.hidden;
  $("#settings-toggle").setAttribute("aria-expanded", String(!panel.hidden));
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".dashboard-settings")) {
    $("#settings-panel").hidden = true;
    $("#settings-toggle").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    $("#settings-panel").hidden = true;
    $("#settings-toggle").setAttribute("aria-expanded", "false");
  }
});
updateMovementSettingsUI();

$("#import-calendar-button").addEventListener("click", () => $("#calendar-file").click());

$("#reset-dashboard").addEventListener("click", () => {
  const confirmed = window.confirm("Reset the dashboard completely? This clears imported calendar events, tasks, notes, photos, widget choices, layout, background, and movement settings.");
  if (!confirmed) return;
  storage.clear();
  storage.remove("widgetLayout");
  storage.remove("widgetOrder");
  events = [];
  tasks = defaultTasks.map((task) => ({ ...task }));
  widgetLayout = {};
  movementMode = "free";
  snapToWidgets = false;
  photoStore("clear").catch(() => {});
  const grid = $("#widget-grid");
  $("#calendar-file").value = "";
  $$(".photos-widget").forEach((card) => {
    if (card.photoObjectUrl) URL.revokeObjectURL(card.photoObjectUrl);
    card.remove();
  });
  widgets.forEach((id) => grid.append($(`[data-widget="${id}"]`)));
  widgets.forEach((id) => { $(`[data-widget="${id}"]`).hidden = true; });
  selectedDate = dateKey(new Date());
  const today = new Date();
  shownMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  calendarMode = "month";
  widgets.forEach((id) => applyWidgetLayout($(`[data-widget="${id}"]`), defaultWidgetLayout(id)));
  updateBoardHeight();
  renderCalendar();
  renderTasks();
  $("#notes").value = "";
  storage.remove("weatherLocation");
  loadWeather("");
  $("#custom-background-color").value = "#e9e7e8";
  applyBackground("default", "#e9e7e8");
  updateMovementSettingsUI();
  updateOnboardingTip();
  renderWidgetMenu();
  $("#settings-panel").hidden = true;
  $("#settings-toggle").setAttribute("aria-expanded", "false");
});

setupWidgets();

function eventMinuteOfDay(event) {
  if (event.allDay) return -1;
  if (Number.isFinite(event.minuteOfDay)) return event.minuteOfDay;
  const match = String(event.time || "").trim().match(/^(\d{1,2}):(\d{2})(?:\s*([ap])\.?m\.?)?$/i);
  if (!match) return Number.MAX_SAFE_INTEGER;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem) {
    hour %= 12;
    if (meridiem === "p") hour += 12;
  }
  return hour * 60 + minute;
}
function eventsFor(key) {
  return events
    .filter((event) => event.date === key)
    .sort((a, b) => eventMinuteOfDay(a) - eventMinuteOfDay(b));
}
function renderCalendar() {
  const dayView = calendarMode === "day";
  $("#calendar-heading").classList.toggle("day-mode", dayView);
  $("#month-label").textContent = dayView ? fullDate.format(localDateFromKey(selectedDate)) : monthDate.format(shownMonth);
  $("#calendar-month-view").hidden = dayView;
  $("#calendar-day-view").hidden = !dayView;
  $("#prev-month").hidden = dayView;
  $("#next-month").hidden = dayView;
  $("#calendar-return").hidden = !dayView;
  const grid = $("#calendar-grid");
  grid.replaceChildren();
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach((day) => {
    const label = document.createElement("div");
    label.className = "calendar-day-label";
    label.setAttribute("role", "columnheader");
    label.textContent = day;
    grid.append(label);
  });
  const first = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const today = dateKey(new Date());
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    const key = dateKey(date);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day";
    button.setAttribute("role", "gridcell");
    button.setAttribute("aria-label", fullDate.format(date));
    button.textContent = String(date.getDate());
    if (date.getMonth() !== shownMonth.getMonth()) button.classList.add("outside");
    if (key === today) button.classList.add("is-today");
    if (key === selectedDate) button.classList.add("is-selected");
    if (eventsFor(key).length) button.classList.add("has-event");
    button.addEventListener("click", () => { selectedDate = key; calendarMode = "day"; renderCalendar(); });
    grid.append(button);
  }
  renderAgenda();
}
function renderAgenda() {
  const agenda = $("#agenda");
  agenda.replaceChildren();
  const title = document.createElement("p");
  title.className = "agenda-title";
  title.textContent = "Schedule";
  agenda.append(title);
  const dayEvents = eventsFor(selectedDate);
  if (!dayEvents.length) {
    const empty = document.createElement("p");
    empty.className = "agenda-empty";
    empty.textContent = "Nothing scheduled. Import a calendar to add events.";
    agenda.append(empty);
    return;
  }
  dayEvents.forEach((event, index) => {
    const row = document.createElement("div");
    row.className = "agenda-event";
    const dot = document.createElement("span");
    dot.className = `agenda-dot${index % 2 ? " purple" : ""}`;
    dot.setAttribute("aria-hidden", "true");
    const time = document.createElement("span");
    time.className = "agenda-time";
    time.textContent = event.allDay ? "All day" : event.time || "—";
    const summary = document.createElement("span");
    summary.textContent = event.title;
    row.append(dot, time, summary);
    agenda.append(row);
  });
}
$("#prev-month").addEventListener("click", () => { shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() - 1, 1); renderCalendar(); });
$("#next-month").addEventListener("click", () => { shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 1); renderCalendar(); });
$("#calendar-return").addEventListener("click", () => { calendarMode = "month"; renderCalendar(); });
function unescapeCalendarText(text) { return text.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\"); }
function parseCalendarDate(raw) {
  const value = raw.value.trim();
  const allDay = /^\d{8}$/.test(value);
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!match) return null;
  const [, year, month, day, hour = "0", minute = "0", second = "0", utc] = match;
  const date = utc
    ? new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)))
    : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return { date: dateKey(date), time: allDay ? "" : timeFormat.format(date), minuteOfDay: allDay ? -1 : date.getHours() * 60 + date.getMinutes(), allDay };
}
function expandEvent(record) {
  if (!record.start || !record.title) return [];
  const start = parseCalendarDate(record.start);
  if (!start) return [];
  const uid = record.uid || `${start.date}:${record.title}`;
  const rule = Object.fromEntries((record.rule || "").split(";").filter(Boolean).map((part) => {
    const separator = part.indexOf("=");
    return separator < 0 ? [part.toUpperCase(), ""] : [part.slice(0, separator).toUpperCase(), part.slice(separator + 1).toUpperCase()];
  }));
  const frequency = rule.FREQ;
  if (!frequency || !["DAILY", "WEEKLY", "MONTHLY"].includes(frequency)) {
    return [{ id: `${uid}:${start.date}`, title: unescapeCalendarText(record.title), ...start }];
  }

  const startDate = localDateFromKey(start.date);
  const until = rule.UNTIL ? parseCalendarDate({ value: rule.UNTIL })?.date : null;
  const maxDate = new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate());
  const weekdays = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const byDays = (rule.BYDAY || "").split(",").map((day) => weekdays[day.slice(-2)]).filter(Number.isInteger);
  const interval = Math.max(1, Number(rule.INTERVAL) || 1);
  const countLimit = Math.max(1, Number(rule.COUNT) || 1000);
  const excluded = new Set((record.exdates || []).flatMap((value) => value.split(",").map((part) => parseCalendarDate({ value: part })?.date).filter(Boolean)));
  const dates = [];

  for (let date = new Date(startDate); date <= maxDate; date.setDate(date.getDate() + 1)) {
    const dayOffset = Math.round((date - startDate) / 86_400_000);
    const weekOffset = Math.floor((dayOffset + startDate.getDay()) / 7);
    const isOccurrence = frequency === "DAILY"
      ? dayOffset % interval === 0
      : frequency === "WEEKLY"
        ? weekOffset % interval === 0 && (byDays.length ? byDays.includes(date.getDay()) : date.getDay() === startDate.getDay())
        : date.getDate() === startDate.getDate() && ((date.getFullYear() - startDate.getFullYear()) * 12 + date.getMonth() - startDate.getMonth()) % interval === 0;
    if (!isOccurrence) continue;
    const key = dateKey(date);
    if (until && key > until) break;
    if (key < start.date || excluded.has(key)) continue;
    dates.push(key);
    if (dates.length >= countLimit) break;
  }
  return dates.map((date) => ({ id: `${uid}:${date}`, title: unescapeCalendarText(record.title), ...start, date }));
}

function parseICS(source) {
  const lines = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const unfolded = [];
  lines.forEach((line) => line.startsWith(" ") || line.startsWith("\t") ? unfolded[unfolded.length - 1] += line.slice(1) : unfolded.push(line));
  const parsed = [];
  let current = null;
  unfolded.forEach((line) => {
    if (line.toUpperCase() === "BEGIN:VEVENT") { current = { exdates: [] }; return; }
    if (line.toUpperCase() === "END:VEVENT") {
      if (current) parsed.push(...expandEvent(current));
      current = null;
      return;
    }
    if (!current) return;
    const separator = line.indexOf(":");
    if (separator < 0) return;
    const left = line.slice(0, separator).split(";");
    const property = left.shift().toUpperCase();
    const parameters = Object.fromEntries(left.map((item) => {
      const index = item.indexOf("=");
      return index < 0 ? [item.toUpperCase(), ""] : [item.slice(0, index).toUpperCase(), item.slice(index + 1).replace(/^"|"$/g, "")];
    }));
    const value = line.slice(separator + 1);
    if (property === "UID") current.uid = value;
    if (property === "SUMMARY") current.title = value;
    if (property === "DTSTART") current.start = { value, parameters };
    if (property === "RRULE") current.rule = value;
    if (property === "EXDATE") current.exdates.push(value);
  });
  return parsed;
}
$("#calendar-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const imported = parseICS(await file.text());
    const incoming = new Map([...events, ...imported].map((item) => {
      const id = item.id.endsWith(`:${item.date}`) ? item.id : `${item.id}:${item.date}`;
      return [id, { ...item, id }];
    }));
    events = [...incoming.values()];
    storage.set("events", events);
    const today = dateKey(new Date());
    const visibleDate = imported.some((item) => item.date === today)
      ? today
      : imported.filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]?.date
        || imported.sort((a, b) => a.date.localeCompare(b.date))[0]?.date;
    if (visibleDate) {
      const date = localDateFromKey(visibleDate);
      shownMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    }
    calendarMode = "month";
    renderCalendar();
    renderTasks();
    const count = imported.length;
    const todayCount = imported.filter((item) => item.date === today).length;
    window.alert(count
      ? `Imported ${count} event${count === 1 ? "" : "s"}${visibleDate ? ` and moved the calendar to ${monthDate.format(shownMonth)}` : ""}.${todayCount ? ` ${todayCount} ${todayCount === 1 ? "arrangement is" : "arrangements are"} on your Today list.` : " Today’s task list remains focused on today."}`
      : "No calendar events were found. The file may use an unsupported calendar format.");
  } catch {
    window.alert("That calendar file could not be read.");
  }
  event.target.value = "";
});

function renderTasks() {
  const today = dateKey(new Date());
  $("#tasks-heading").textContent = "Today";
  const arrangements = eventsFor(today);
  const arrangementSection = $("#arrangements");
  const arrangementList = $("#arrangement-list");
  arrangementList.replaceChildren();
  arrangementSection.hidden = arrangements.length === 0;
  arrangements.forEach((event) => {
    const row = document.createElement("li");
    row.className = "arrangement-row";
    const time = document.createElement("span");
    time.className = "arrangement-time";
    time.textContent = event.allDay ? "All day" : event.time || "—";
    const title = document.createElement("span");
    title.className = "arrangement-title";
    title.textContent = event.title;
    row.append(time, title);
    arrangementList.append(row);
  });
  const list = $("#task-list");
  list.replaceChildren();
  const complete = tasks.filter((task) => task.done).length;
  $("#task-count").textContent = `${complete} / ${tasks.length}`;
  tasks.forEach((task) => {
    const item = document.createElement("li");
    item.className = `task-row${task.done ? " done" : ""}`;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "task-check";
    toggle.setAttribute("aria-label", task.done ? `Mark ${task.text} incomplete` : `Complete ${task.text}`);
    const check = document.createElement("span"); check.textContent = "✓"; toggle.append(check);
    toggle.addEventListener("click", () => { tasks = tasks.map((value) => value.id === task.id ? { ...value, done: !value.done } : value); storage.set("tasks", tasks); renderTasks(); });
    const text = document.createElement("span"); text.className = "task-text"; text.textContent = task.text;
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "task-delete"; remove.textContent = "×"; remove.setAttribute("aria-label", `Delete ${task.text}`);
    remove.addEventListener("click", () => { tasks = tasks.filter((value) => value.id !== task.id); storage.set("tasks", tasks); renderTasks(); });
    item.append(toggle, text, remove); list.append(item);
  });
}
$("#task-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const field = $("#task-input");
  const text = field.value.trim();
  if (!text) return;
  tasks.push({ id: crypto.randomUUID?.() || `${Date.now()}`, text, done: false });
  storage.set("tasks", tasks); field.value = ""; renderTasks();
});
renderTasks();
renderCalendar();

const notes = $("#notes");
notes.value = storage.get("notes", "");
notes.addEventListener("input", () => storage.set("notes", notes.value));

const weatherLocation = storage.get("weatherLocation", "");
let weatherLookupId = 0;
async function loadWeather(place) {
  const lookupId = ++weatherLookupId;
  $("#weather-location").firstChild.textContent = place || "Set location ";
  if (!place) {
    $("#weather-temp").textContent = "--°";
    $("#weather-condition").textContent = "Tap to set your location";
    $("#weather-details").textContent = "Weather appears here";
    return;
  }
  $("#weather-condition").textContent = "Loading weather…";
  try {
    const geoResponse = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`);
    if (!geoResponse.ok) throw new Error("Location lookup failed");
    const geo = await geoResponse.json();
    if (lookupId !== weatherLookupId) return;
    const found = geo.results?.[0];
    if (!found) throw new Error("Location not found");
    const query = new URLSearchParams({ latitude: found.latitude, longitude: found.longitude, current: "temperature_2m,apparent_temperature,weather_code", daily: "temperature_2m_max,temperature_2m_min", temperature_unit: "fahrenheit", timezone: "auto", forecast_days: "1" });
    const forecastResponse = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`);
    if (!forecastResponse.ok) throw new Error("Weather lookup failed");
    const forecast = await forecastResponse.json();
    if (lookupId !== weatherLookupId) return;
    const code = forecast.current.weather_code;
    const conditions = code === 0 ? "Clear" : code <= 3 ? "Partly cloudy" : code <= 48 ? "Foggy" : code <= 67 ? "Rain" : code <= 77 ? "Snow" : code <= 82 ? "Showers" : code <= 86 ? "Snow showers" : "Thunderstorms";
    $("#weather-location").firstChild.textContent = `${found.name}${found.admin1 ? `, ${found.admin1}` : ""} `;
    $("#weather-temp").textContent = `${Math.round(forecast.current.temperature_2m)}°F`;
    $("#weather-condition").textContent = conditions;
    $("#weather-details").textContent = `H:${Math.round(forecast.daily.temperature_2m_max[0])}°  L:${Math.round(forecast.daily.temperature_2m_min[0])}°`;
  } catch {
    if (lookupId !== weatherLookupId) return;
    $("#weather-condition").textContent = "Weather unavailable";
    $("#weather-details").textContent = "Check your connection or location";
  }
}
const locationForm = $("#weather-location-form");
const locationInput = $("#weather-location-input");
$("#weather-location").addEventListener("click", () => {
  locationForm.hidden = !locationForm.hidden;
  if (!locationForm.hidden) {
    locationInput.value = storage.get("weatherLocation", "");
    locationInput.focus();
    locationInput.select();
  }
});
locationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const place = locationInput.value.trim();
  if (!place) return;
  storage.set("weatherLocation", place);
  locationForm.hidden = true;
  loadWeather(place);
});
loadWeather(weatherLocation);
