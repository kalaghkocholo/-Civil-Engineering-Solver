// Civil local OCR worker. ParisaOCR-derived processing modules are Apache-2.0;
// see LICENSE and NOTICE in this directory. User images never leave this worker/device.
import { Detector } from "./detector.js";
import { readPage } from "./pipeline.js";
import { Reader } from "./reader.js";

const ASSET_ROOT = new URL("/__ocr_asset__/", self.location.origin);
const ORT_ROOT = new URL("vendor/ort/", ASSET_ROOT);
const MODEL_ROOT = new URL("models/", ASSET_ROOT);
let ort = null;
let detector = null;
let reader = null;
let modelSummary = null;
let queue = Promise.resolve();

async function fetchBytes(url, label, progress) {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`OCR asset ${label} could not be downloaded (HTTP ${response.status}).`);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    chunks.push(part.value);
    total += part.value.byteLength;
    progress?.(part.value.byteLength);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function loadModels(id) {
  if (detector && reader) return modelSummary;
  self.postMessage({ id, type: "progress", stage: "metadata" });
  const metadataResponse = await fetch(new URL("recognizer.json", MODEL_ROOT));
  if (!metadataResponse.ok) throw new Error("فرادادهٔ مدل OCR در دسترس نیست.");
  const meta = await metadataResponse.json();
  if (meta.model !== "parisaocr-fa-0.2.onnx"
    || meta.detector !== "ppocrv6-det-small.onnx"
    || !Array.isArray(meta.alphabet) || meta.alphabet.length !== 182
    || !meta.config || meta.config.height !== 64 || meta.config.stride !== 4) {
    throw new Error("نسخه یا ساختار مدل ParisaOCR با نسخهٔ تأییدشدهٔ Civil سازگار نیست.");
  }

  self.postMessage({ id, type: "progress", stage: "runtime" });
  ort = await import(new URL("ort.wasm.min.mjs", ORT_ROOT).href);
  const assets = [
    ["ort-wasm-simd-threaded.wasm", ORT_ROOT, "runtime"],
    [meta.detector, MODEL_ROOT, "detector"],
    [meta.model, MODEL_ROOT, "recognizer"],
  ];
  const totalExpected = 30_904_194;
  let received = 0;
  const downloaded = await Promise.all(assets.map(async ([name, root, label]) => {
    const bytes = await fetchBytes(new URL(name, root), name, count => {
      received += count;
      self.postMessage({
        id,
        type: "progress",
        stage: "download",
        progress: Math.min(1, received / totalExpected),
        asset: label,
      });
    });
    return bytes;
  }));

  const wasmBytes = downloaded[0];
  ort.env.wasm.wasmPaths = ORT_ROOT.href;
  ort.env.wasm.wasmBinary = wasmBytes.buffer;
  // A single WASM thread avoids SharedArrayBuffer / cross-origin-isolation requirements
  // and is the conservative path for older iPhones and Safari.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  self.postMessage({ id, type: "progress", stage: "initialize" });
  const options = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
  const detSession = await ort.InferenceSession.create(downloaded[1], options);
  self.postMessage({ id, type: "progress", stage: "initialize" });
  const recSession = await ort.InferenceSession.create(downloaded[2], options);
  detector = new Detector(ort, detSession);
  reader = new Reader(ort, recSession, meta);
  modelSummary = {
    provider: "ParisaOCR",
    model: "ParisaOCR-fa-0.2 + PP-OCRv6-det-small",
    version: "0.2+gh-pages-f5a8ea1",
    runtime: `onnxruntime-web ${ort.env.versions.common} / WASM single-thread`,
  };
  return modelSummary;
}

function rgbaFromTransfer(message) {
  if (!(message.data instanceof ArrayBuffer)
    || !Number.isSafeInteger(message.width) || message.width <= 0
    || !Number.isSafeInteger(message.height) || message.height <= 0
    || message.width * message.height > 8_000_000
    || message.data.byteLength !== message.width * message.height * 4) {
    throw new Error("دادهٔ تصویر OCR یا ابعاد آن معتبر نیست.");
  }
  return {
    width: message.width,
    height: message.height,
    data: new Uint8ClampedArray(message.data),
  };
}

async function recognize(message) {
  const summary = await loadModels(message.id);
  const image = rgbaFromTransfer(message);
  const page = await readPage(image, detector, reader, (stage, detail = {}) => {
    self.postMessage({
      id: message.id,
      type: "progress",
      stage,
      ...(Number.isSafeInteger(detail.currentTile) ? { currentTile: detail.currentTile } : {}),
      ...(Number.isSafeInteger(detail.totalTiles) ? { totalTiles: detail.totalTiles } : {}),
    });
  });
  const lines = page.columns.flat().flatMap(line => {
    if (!Array.isArray(line.bbox) || line.bbox.length !== 4
      || !line.bbox.every(Number.isFinite)
      || line.bbox[2] <= line.bbox[0] || line.bbox[3] <= line.bbox[1]
      || typeof line.text !== "string" || !line.text.trim()) return [];
    const [x0, y0, x1, y1] = line.bbox;
    const confidence = Number.isFinite(line.conf) ? line.conf : 0;
    return [{
      text: line.text,
      score: Math.max(0, Math.min(1, confidence / 100)),
      poly: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      detectorScore: line.detConf,
    }];
  });
  return {
    lines,
    image: { width: page.width, height: page.height },
    smallText: page.smallText,
    elapsedSeconds: page.seconds,
    engine: summary,
  };
}

self.onmessage = event => {
  const message = event.data;
  queue = queue.then(async () => {
    const id = Number.isSafeInteger(message?.id) ? message.id : 0;
    try {
      if (!message || typeof message !== "object" || typeof message.type !== "string") {
        throw new Error("درخواست ارسالی به موتور OCR معتبر نیست.");
      }
      if (message.type === "load") {
        const engine = await loadModels(id);
        self.postMessage({ id, type: "loaded", engine });
      } else if (message.type === "recognize") {
        const result = await recognize(message);
        self.postMessage({ id, type: "result", result });
      } else if (message.type === "dispose") {
        await Promise.all([
          detector?.session?.release?.(),
          reader?.session?.release?.(),
        ]);
        detector = null;
        reader = null;
        ort = null;
        modelSummary = null;
        self.postMessage({ id, type: "disposed" });
      } else {
        throw new Error("نوع درخواست برای موتور OCR شناخته‌شده نیست.");
      }
    } catch (error) {
      self.postMessage({
        id,
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
};
