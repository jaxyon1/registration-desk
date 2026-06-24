const STORAGE_KEY = "registration-desk:v1";

const emptyState = () => ({ guests: [], updatedAt: null });

export function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return parsed && Array.isArray(parsed.guests) ? parsed : emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  state.updatedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function clearState() {
  localStorage.removeItem(STORAGE_KEY);
  return emptyState();
}

export function createGuest(data, source = "manual") {
  return {
    id: crypto.randomUUID(),
    firstName: String(data.firstName ?? "").trim(),
    lastName: String(data.lastName ?? "").trim(),
    company: String(data.company ?? "").trim(),
    email: String(data.email ?? "").trim(),
    telegram: String(data.telegram ?? "").trim(),
    source,
    checkedInAt: data.checkedInAt ?? null,
    printCount: Number(data.printCount ?? 0),
    lastPrintedAt: data.lastPrintedAt ?? null,
    createdAt: new Date().toISOString(),
  };
}
