import "./styles.css";
import { createGuest, clearState, loadState, saveState } from "./store.js";
import { exampleCsv, guestsToCsv, parseGuestCsv } from "./csv.js";
import { badgePrinter, drawBadge, PRINTER_CONFIG } from "./printer.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let state = loadState();
let activeFilter = "all";
let selectedGuestId = null;
let pendingImport = null;

const elements = {
  pages: $$("[data-page]"), nav: $$("[data-route]"), search: $("#search-input"), list: $("#guest-list"),
  empty: $("#empty-results"), resultsTitle: $("#results-title"), resultsCount: $("#results-count"), filters: $$(".filter"),
  printerButton: $("#printer-button"), printerLabel: $("#printer-label"), setupConnect: $("#setup-connect-printer"),
  setupPrinterName: $("#setup-printer-name"), setupPrinterDetail: $("#setup-printer-detail"), testPrint: $("#test-print-button"),
  csvInput: $("#csv-input"), dropzone: $("#dropzone"), importResult: $("#import-result"),
  drawer: $("#guest-drawer"), backdrop: $("#drawer-backdrop"), drawerTitle: $("#drawer-title"), drawerStatusCard: $("#drawer-status-card"),
  drawerStatusLabel: $("#drawer-status-label"), drawerCheckinTime: $("#drawer-checkin-time"), drawerCheckin: $("#drawer-checkin"),
  guestForm: $("#guest-form"), badgeCanvas: $("#badge-canvas"), printBadge: $("#print-badge-button"), printHint: $("#print-hint"),
  printCount: $("#print-count-label"), newDialog: $("#new-guest-dialog"), newGuestForm: $("#new-guest-form"),
  importConfirm: $("#import-confirm-dialog"),
  toastRegion: $("#toast-region"),
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));
}

function normalize(value) {
  return String(value ?? "").toLocaleLowerCase("ru-RU").replace(/^@/, "").trim();
}

function formatTime(value) {
  return value ? new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}

function formatDateTime(value) {
  return value ? new Intl.DateTimeFormat("ru", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}

function initials(guest) {
  return `${guest.firstName?.[0] ?? ""}${guest.lastName?.[0] ?? ""}`.toLocaleUpperCase("ru-RU") || "?";
}

function toast(message, type = "success") {
  const item = document.createElement("div");
  item.className = `toast ${type === "error" ? "error" : ""}`;
  item.textContent = message;
  elements.toastRegion.append(item);
  window.setTimeout(() => item.remove(), 3200);
}

function errorMessage(error) {
  if (error?.name === "NotFoundError") return "Выбор устройства отменён.";
  if (error?.name === "NetworkError") return "Соединение прервалось. Закройте приложение NIIMBOT на телефоне и повторите.";
  return error instanceof Error ? error.message : String(error);
}

function persist() {
  saveState(state);
  renderAll();
}

function routeTo(route) {
  elements.pages.forEach((page) => page.classList.toggle("is-active", page.dataset.page === route));
  elements.nav.forEach((item) => item.classList.toggle("is-active", item.dataset.route === route));
  history.replaceState(null, "", `#${route}`);
  if (route === "registration") window.setTimeout(() => elements.search.focus(), 0);
}

function filteredGuests() {
  const query = normalize(elements.search.value);
  return state.guests.filter((guest) => {
    if (activeFilter === "pending" && guest.checkedInAt) return false;
    if (activeFilter === "checked-in" && !guest.checkedInAt) return false;
    if (!query) return true;
    return [guest.firstName, guest.lastName, guest.company, guest.email, guest.telegram]
      .some((value) => normalize(value).includes(query));
  });
}

function renderGuests() {
  const guests = filteredGuests();
  const query = elements.search.value.trim();
  elements.resultsTitle.textContent = query ? `Результаты по запросу «${query}»` : activeFilter === "checked-in" ? "Пришедшие участники" : activeFilter === "pending" ? "Ожидаемые участники" : "Все участники";
  elements.resultsCount.textContent = guests.length;
  elements.list.innerHTML = guests.map((guest) => `
    <tr data-guest-id="${guest.id}">
      <td><div class="person"><span class="avatar">${escapeHtml(initials(guest))}</span><span class="person-text"><strong>${escapeHtml(`${guest.firstName} ${guest.lastName}`.trim())}</strong><span>${guest.source === "manual" ? "Добавлен вручную" : "Из списка участников"}</span></span></div></td>
      <td class="company-cell">${escapeHtml(guest.company || "—")}</td>
      <td><div class="contact"><span>${escapeHtml(guest.email || "—")}</span><span>${escapeHtml(guest.telegram || "")}</span></div></td>
      <td><span class="status-chip ${guest.checkedInAt ? "checked" : ""}">${guest.checkedInAt ? `Пришёл · ${formatTime(guest.checkedInAt)}` : "Ожидается"}</span></td>
      <td><button class="row-action ${guest.checkedInAt ? "undo" : ""}" data-checkin-id="${guest.id}" type="button">${guest.checkedInAt ? "Отменить" : "Отметить"}</button></td>
    </tr>`).join("");
  elements.empty.hidden = guests.length > 0;
  $(".guest-table").hidden = guests.length === 0;
}

function renderStats() {
  const total = state.guests.length;
  const checked = state.guests.filter((guest) => guest.checkedInAt).length;
  const printed = state.guests.reduce((sum, guest) => sum + Number(guest.printCount || 0), 0);
  const manual = state.guests.filter((guest) => guest.source === "manual").length;
  const imported = total - manual;
  $("#stat-total").textContent = total; $("#stat-checked-in").textContent = checked; $("#stat-printed").textContent = printed;
  $("#summary-total").textContent = total; $("#summary-imported").textContent = imported; $("#summary-manual").textContent = manual; $("#summary-updated").textContent = formatDateTime(state.updatedAt);
  const rate = total ? Math.round((checked / total) * 100) : 0;
  $("#report-rate").textContent = `${rate}%`; $("#report-checked").textContent = checked; $("#report-pending").textContent = total - checked; $("#report-manual").textContent = manual;
  $("#checked-bar").style.width = `${rate}%`; $("#pending-bar").style.width = `${total ? ((total - checked) / total) * 100 : 0}%`; $("#manual-bar").style.width = `${total ? (manual / total) * 100 : 0}%`;
}

function selectedGuest() { return state.guests.find((guest) => guest.id === selectedGuestId); }

function renderDrawer() {
  const guest = selectedGuest();
  if (!guest) return;
  elements.drawerTitle.textContent = `${guest.firstName} ${guest.lastName}`.trim();
  elements.drawerStatusCard.classList.toggle("is-checked", Boolean(guest.checkedInAt));
  elements.drawerStatusLabel.textContent = guest.checkedInAt ? "Зарегистрирован" : "Ожидается";
  elements.drawerCheckinTime.textContent = guest.checkedInAt ? `Время прихода: ${formatDateTime(guest.checkedInAt)}` : "Не зарегистрирован";
  elements.drawerCheckin.textContent = guest.checkedInAt ? "Отменить отметку" : "Отметить приход";
  for (const field of ["firstName", "lastName", "company", "email", "telegram"]) elements.guestForm.elements[field].value = guest[field] ?? "";
  elements.printCount.textContent = guest.printCount ? `Напечатано: ${guest.printCount}` : "Не печатался";
  elements.printBadge.disabled = !badgePrinter.connected;
  elements.printHint.textContent = badgePrinter.connected ? `Готов к печати · ${badgePrinter.deviceName}` : "Сначала подключите принтер";
  drawBadge(elements.badgeCanvas, guest, { preview: true });
}

function renderAll() {
  renderGuests();
  renderStats();
  if (selectedGuestId) renderDrawer();
}

function toggleCheckIn(id) {
  const guest = state.guests.find((item) => item.id === id);
  if (!guest) return;
  guest.checkedInAt = guest.checkedInAt ? null : new Date().toISOString();
  persist();
  toast(guest.checkedInAt ? `${guest.firstName}: приход отмечен` : `${guest.firstName}: отметка отменена`);
}

function openDrawer(id) {
  selectedGuestId = id;
  renderDrawer();
  elements.backdrop.hidden = false;
  elements.drawer.classList.add("is-open");
  elements.drawer.setAttribute("aria-hidden", "false");
}

function closeDrawer() {
  elements.drawer.classList.remove("is-open");
  elements.drawer.setAttribute("aria-hidden", "true");
  window.setTimeout(() => { elements.backdrop.hidden = true; }, 220);
}

async function connectPrinter() {
  if (badgePrinter.connected) { toast(`Принтер уже подключён: ${badgePrinter.deviceName}`); return; }
  try { await badgePrinter.connect(); toast("NIIMBOT B3S подключён"); }
  catch (error) { toast(errorMessage(error), "error"); }
}

badgePrinter.addEventListener("state", ({ detail }) => {
  const labels = { idle: "Подключить принтер", working: "Подключение…", connected: detail.deviceName || "B3S подключён", error: "Ошибка подключения" };
  elements.printerButton.dataset.state = detail.state;
  elements.printerLabel.textContent = labels[detail.state];
  elements.setupPrinterName.textContent = detail.state === "connected" ? detail.deviceName : detail.state === "working" ? "Подключение…" : "Принтер не подключён";
  elements.setupPrinterDetail.textContent = detail.state === "connected" ? `B1 · плотность 3 · коррекция ${PRINTER_CONFIG.verticalOffset} px` : "Включите B3S и закройте приложение NIIMBOT";
  elements.testPrint.disabled = detail.state !== "connected";
  elements.setupConnect.textContent = detail.state === "connected" ? "Принтер подключён" : "Найти принтер";
  elements.setupConnect.disabled = detail.state === "working" || detail.state === "connected";
  if (selectedGuestId) renderDrawer();
});

function applyImportedGuests(parsed) {
  state.guests = parsed.map((data) => createGuest(data, "csv"));
  selectedGuestId = null;
  closeDrawer();
  persist();
  elements.importResult.hidden = false;
  elements.importResult.textContent = `Загружено участников: ${state.guests.length}`;
  toast(`CSV загружен: ${state.guests.length} участников`);
  routeTo("registration");
}

function closeImportConfirm() {
  pendingImport = null;
  elements.importConfirm.close();
}

function showImportConfirmation(parsed, file) {
  pendingImport = { parsed, filename: file.name };
  const checked = state.guests.filter((guest) => guest.checkedInAt).length;
  $("#current-import-count").textContent = `${state.guests.length} участников`;
  $("#current-import-detail").textContent = `${checked} зарегистрированы`;
  $("#next-import-count").textContent = `${parsed.length} участников`;
  $("#next-import-filename").textContent = file.name;
  elements.importConfirm.showModal();
}

async function importCsv(file) {
  try {
    const parsed = parseGuestCsv(await file.text());
    if (state.guests.length) showImportConfirmation(parsed, file);
    else applyImportedGuests(parsed);
  } catch (error) { toast(errorMessage(error), "error"); }
  finally { elements.csvInput.value = ""; }
}

function download(name, content, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["\uFEFF", content], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = name; link.click();
  URL.revokeObjectURL(link.href);
}

elements.nav.forEach((item) => item.addEventListener("click", () => routeTo(item.dataset.route)));
elements.search.addEventListener("input", renderGuests);
elements.filters.forEach((item) => item.addEventListener("click", () => {
  activeFilter = item.dataset.filter;
  elements.filters.forEach((filter) => filter.classList.toggle("is-active", filter === item));
  renderGuests();
}));
elements.list.addEventListener("click", (event) => {
  const checkin = event.target.closest("[data-checkin-id]");
  if (checkin) { event.stopPropagation(); toggleCheckIn(checkin.dataset.checkinId); return; }
  const row = event.target.closest("[data-guest-id]");
  if (row) openDrawer(row.dataset.guestId);
});
elements.printerButton.addEventListener("click", connectPrinter);
elements.setupConnect.addEventListener("click", connectPrinter);
elements.testPrint.addEventListener("click", async () => {
  const canvas = document.createElement("canvas"); canvas.width = PRINTER_CONFIG.width; canvas.height = PRINTER_CONFIG.height; drawBadge(canvas, null, { test: true });
  elements.testPrint.disabled = true;
  try { await badgePrinter.printCanvas(canvas); toast("Тестовая этикетка напечатана"); }
  catch (error) { toast(errorMessage(error), "error"); }
  finally { elements.testPrint.disabled = !badgePrinter.connected; }
});

elements.csvInput.addEventListener("change", () => { if (elements.csvInput.files[0]) importCsv(elements.csvInput.files[0]); });
for (const type of ["dragenter", "dragover"]) elements.dropzone.addEventListener(type, (event) => { event.preventDefault(); elements.dropzone.classList.add("is-dragging"); });
for (const type of ["dragleave", "drop"]) elements.dropzone.addEventListener(type, (event) => { event.preventDefault(); elements.dropzone.classList.remove("is-dragging"); });
elements.dropzone.addEventListener("drop", (event) => { if (event.dataTransfer.files[0]) importCsv(event.dataTransfer.files[0]); });
$("#download-example").addEventListener("click", () => download("participants-example.csv", exampleCsv));
$("#close-import-confirm").addEventListener("click", closeImportConfirm);
$("#cancel-import").addEventListener("click", closeImportConfirm);
$("#replace-without-backup").addEventListener("click", () => {
  if (!pendingImport) return;
  const nextGuests = pendingImport.parsed;
  closeImportConfirm();
  applyImportedGuests(nextGuests);
});
$("#backup-and-replace").addEventListener("click", () => {
  if (!pendingImport) return;
  const nextGuests = pendingImport.parsed;
  const stamp = new Date().toISOString().replaceAll(":", "-").slice(0, 19);
  download(`registration-backup-${stamp}.csv`, guestsToCsv(state.guests));
  closeImportConfirm();
  applyImportedGuests(nextGuests);
  toast("Резервная копия скачана, список заменён");
});
$("#clear-data").addEventListener("click", () => {
  if (!state.guests.length) return;
  if (!window.confirm("Удалить всех участников и результаты регистрации с этого устройства?")) return;
  state = clearState(); selectedGuestId = null; closeDrawer(); renderAll(); toast("Данные очищены");
});
$("#export-button").addEventListener("click", () => {
  if (!state.guests.length) { toast("Нет данных для экспорта", "error"); return; }
  download(`registration-results-${new Date().toISOString().slice(0, 10)}.csv`, guestsToCsv(state.guests));
  toast("Итоговый CSV подготовлен");
});

for (const selector of ["#new-guest-button", "#empty-new-guest"]) {
  const button = $(selector); if (button) button.addEventListener("click", () => elements.newDialog.showModal());
}
elements.newGuestForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { elements.newDialog.close(); return; }
  const data = Object.fromEntries(new FormData(elements.newGuestForm));
  if (!String(data.firstName || "").trim()) return;
  data.checkedInAt = data.checkInNow === "on" ? new Date().toISOString() : null;
  const guest = createGuest(data, "manual");
  state.guests.unshift(guest); persist(); elements.newGuestForm.reset(); elements.newGuestForm.elements.checkInNow.checked = true; elements.newDialog.close();
  routeTo("registration"); openDrawer(guest.id); toast(`${guest.firstName}: гость добавлен`);
});
$("#close-drawer").addEventListener("click", closeDrawer); elements.backdrop.addEventListener("click", closeDrawer);
elements.drawerCheckin.addEventListener("click", () => toggleCheckIn(selectedGuestId));
elements.guestForm.addEventListener("submit", (event) => {
  event.preventDefault(); const guest = selectedGuest(); if (!guest) return;
  const data = Object.fromEntries(new FormData(elements.guestForm));
  Object.assign(guest, data); persist(); toast("Данные гостя сохранены");
});
elements.guestForm.addEventListener("input", () => {
  const guest = { ...selectedGuest(), ...Object.fromEntries(new FormData(elements.guestForm)) };
  drawBadge(elements.badgeCanvas, guest, { preview: true });
});
elements.printBadge.addEventListener("click", async () => {
  const guest = selectedGuest(); if (!guest) return;
  const badgeData = { ...guest, ...Object.fromEntries(new FormData(elements.guestForm)) };
  elements.printBadge.disabled = true; elements.printHint.textContent = "Печать…";
  try {
    const printCanvas = document.createElement("canvas");
    printCanvas.width = PRINTER_CONFIG.width; printCanvas.height = PRINTER_CONFIG.height;
    drawBadge(printCanvas, badgeData);
    await badgePrinter.printCanvas(printCanvas);
    Object.assign(guest, badgeData);
    guest.printCount = Number(guest.printCount || 0) + 1; guest.lastPrintedAt = new Date().toISOString(); persist(); toast("Бейдж напечатан");
  } catch (error) { toast(errorMessage(error), "error"); renderDrawer(); }
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); routeTo("registration"); elements.search.focus(); }
  if (event.key === "Escape" && elements.drawer.classList.contains("is-open")) closeDrawer();
});

renderAll();
const initialRoute = location.hash.slice(1);
routeTo(["registration", "setup", "export"].includes(initialRoute) ? initialRoute : state.guests.length ? "registration" : "setup");
