const COLUMN_MAP = {
  id: "externalId",
  first_name: "firstName",
  last_name: "lastName",
  company: "company",
  email: "email",
  telegram: "telegram",
};

function parseRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const normalized = text.replace(/^\uFEFF/, "");
  const delimiter = normalized.split(/\r?\n/, 1)[0].split(";").length > normalized.split(/\r?\n/, 1)[0].split(",").length ? ";" : ",";

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === '"') {
      if (quoted && normalized[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(field); field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && normalized[index + 1] === "\n") index += 1;
      row.push(field); field = "";
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function parseGuestCsv(text) {
  const rows = parseRows(text);
  if (rows.length < 2) throw new Error("CSV не содержит участников.");
  const headers = rows[0].map((value) => value.trim().toLowerCase());
  const missing = ["first_name", "last_name", "company", "email", "telegram"].filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`Не найдены колонки: ${missing.join(", ")}`);

  const guests = rows.slice(1).map((row) => {
    const data = {};
    headers.forEach((header, index) => {
      if (COLUMN_MAP[header]) data[COLUMN_MAP[header]] = (row[index] ?? "").trim();
    });
    return data;
  }).filter((guest) => guest.firstName || guest.lastName || guest.email);

  if (!guests.length) throw new Error("В CSV нет заполненных строк участников.");
  return guests;
}

function quote(value) {
  const string = String(value ?? "");
  return /[",\n\r]/.test(string) ? `"${string.replaceAll('"', '""')}"` : string;
}

export function guestsToCsv(guests) {
  const headers = ["id", "first_name", "last_name", "company", "email", "telegram", "source", "status", "checked_in_at", "print_count", "last_printed_at"];
  const rows = guests.map((guest) => [
    guest.id, guest.firstName, guest.lastName, guest.company, guest.email, guest.telegram,
    guest.source, guest.checkedInAt ? "checked_in" : "pending", guest.checkedInAt ?? "",
    guest.printCount, guest.lastPrintedAt ?? "",
  ]);
  return [headers, ...rows].map((row) => row.map(quote).join(",")).join("\n");
}

export const exampleCsv = `id,first_name,last_name,company,email,telegram\n1,Иван,Петров,2ГИС,ivan@example.com,@ivan\n2,Анна,Смирнова,Яндекс,anna@example.com,@anna\n`;
