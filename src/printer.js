import {
  ImageEncoder,
  LabelType,
  NiimbotBluetoothClient,
} from "@mmote/niimbluelib";

export const PRINTER_CONFIG = Object.freeze({
  serviceUuid: "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  task: "B1",
  density: 3,
  labelType: LabelType.WithGaps,
  width: 320,
  height: 480,
  verticalOffset: -16,
});

class BadgePrinter extends EventTarget {
  constructor() {
    super();
    this.client = new NiimbotBluetoothClient();
    this.deviceName = null;
    this.client.setServiceUuidFilter([PRINTER_CONFIG.serviceUuid]);
    this.client.setPacketInterval(10);
    this.client.on("disconnect", () => {
      this.deviceName = null;
      this.emitState("idle");
    });
  }

  get connected() { return this.client.isConnected(); }

  emitState(state, detail = {}) {
    this.dispatchEvent(new CustomEvent("state", { detail: { state, deviceName: this.deviceName, ...detail } }));
  }

  async connect() {
    this.emitState("working");
    try {
      const connection = await this.client.connect();
      this.deviceName = connection.deviceName ?? "NIIMBOT B3S";
      this.emitState("connected", { info: this.client.getPrinterInfo() });
      return connection;
    } catch (error) {
      this.emitState("error", { error });
      throw error;
    }
  }

  async printCanvas(canvas) {
    if (!this.connected) throw new Error("Принтер не подключён.");
    // NiimBlueLib considers every non-white antialiased pixel black. Convert
    // the hidden print canvas to a deliberate 1-bit raster first so small text
    // keeps open counters and does not become artificially bold.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < imageData.data.length; index += 4) {
      const luminance = imageData.data[index] * 0.2126 + imageData.data[index + 1] * 0.7152 + imageData.data[index + 2] * 0.0722;
      const value = luminance < 160 ? 0 : 255;
      imageData.data[index] = value;
      imageData.data[index + 1] = value;
      imageData.data[index + 2] = value;
      imageData.data[index + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);
    const image = ImageEncoder.encodeCanvas(canvas, "top");
    const task = this.client.abstraction.newPrintTask(PRINTER_CONFIG.task, {
      totalPages: 1,
      density: PRINTER_CONFIG.density,
      labelType: PRINTER_CONFIG.labelType,
      pageTimeoutMs: 12_000,
      statusTimeoutMs: 20_000,
      statusPollIntervalMs: 300,
    });
    try {
      await task.printInit();
      await task.printPage(image, 1);
      await task.waitForPageFinished();
      await task.waitForFinished();
    } finally {
      await task.printEnd().catch(() => {});
    }
  }
}

export const badgePrinter = new BadgePrinter();

function fitText(context, text, maxWidth, startSize, minSize) {
  let size = startSize;
  while (size > minSize) {
    context.font = `800 ${size}px Inter, Arial, sans-serif`;
    if (context.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function truncateToWidth(context, text, maxWidth) {
  if (context.measureText(text).width <= maxWidth) return text;
  let value = text;
  while (value.length && context.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
  return `${value.trimEnd()}…`;
}

function wrapCompany(context, text, maxWidth, startSize = 30, minSize = 16) {
  const words = text.trim().split(/\s+/).filter(Boolean);

  for (let size = startSize; size >= minSize; size -= 1) {
    context.font = `400 ${size}px Arial, sans-serif`;
    const lines = [];
    let line = "";
    let oversizedWord = false;

    for (const word of words) {
      if (context.measureText(word).width > maxWidth) { oversizedWord = true; break; }
      const candidate = line ? `${line} ${word}` : word;
      if (context.measureText(candidate).width <= maxWidth) line = candidate;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    if (!oversizedWord && lines.length <= 2) return { lines, size };
  }

  context.font = `400 ${minSize}px Arial, sans-serif`;
  if (words.length === 1) return { lines: [truncateToWidth(context, words[0], maxWidth)], size: minSize };

  let first = "";
  let splitAt = 0;
  for (; splitAt < words.length; splitAt += 1) {
    const candidate = first ? `${first} ${words[splitAt]}` : words[splitAt];
    if (context.measureText(candidate).width > maxWidth) break;
    first = candidate;
  }
  if (!first) first = truncateToWidth(context, words[0], maxWidth);
  const rest = words.slice(Math.max(splitAt, 1)).join(" ");
  return { lines: [first, truncateToWidth(context, rest, maxWidth)].filter(Boolean), size: minSize };
}

export function drawBadge(canvas, guest, { test = false, preview = false } = {}) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  // Calibration belongs to the printer raster. The on-screen preview represents
  // the corrected physical result and therefore stays geometrically centered.
  const offset = preview ? 0 : PRINTER_CONFIG.verticalOffset;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#111";
  context.textAlign = "center";
  context.textBaseline = "middle";

  if (test) {
    context.strokeStyle = "#111";
    context.lineWidth = 8;
    context.strokeRect(24, 24 + offset, canvas.width - 48, canvas.height - 48);
    return;
  }

  // The printer receives a portrait 320 × 480 bitmap, but the physical badge
  // is worn as 60 × 40 mm. Rotate the design so its text reads horizontally.
  context.save();
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);

  const layoutWidth = canvas.height;
  const firstName = (guest?.firstName || "ИМЯ").toLocaleUpperCase("ru-RU");
  const lastName = guest?.lastName || "Фамилия";
  const company = guest?.company || "";
  const maxWidth = layoutWidth - 52;
  const centerX = layoutWidth / 2 + offset;

  const firstSize = fitText(context, firstName, maxWidth, 86, 42);
  context.font = `800 ${firstSize}px Inter, Arial, sans-serif`;
  context.fillText(firstName, centerX, 91);

  const lastSize = fitText(context, lastName, maxWidth, 54, 30);
  context.font = `650 ${lastSize}px Inter, Arial, sans-serif`;
  context.fillText(lastName, centerX, 169);

  if (company) {
    const { lines, size } = wrapCompany(context, company, maxWidth);
    context.font = `400 ${size}px Arial, sans-serif`;
    const lineHeight = size * 1.25;
    const firstLineY = 246 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, index) => context.fillText(line, centerX, firstLineY + index * lineHeight));
  }
  context.restore();
}
