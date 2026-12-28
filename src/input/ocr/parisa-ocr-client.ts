export type ParisaOcrProgress = {
  stage: string;
  progress?: number;
  asset?: string;
  currentTile?: number;
  totalTiles?: number;
};

export type ParisaOcrOutput = {
  lines: Array<{
    text: string;
    score: number;
    poly: Array<{ x: number; y: number }>;
    detectorScore?: number;
  }>;
  image: { width: number; height: number };
  smallText: boolean;
  elapsedSeconds: { detect: number; read: number };
  engine: {
    provider: string;
    model: string;
    version: string;
    runtime: string;
  };
};

export type ParisaOcrInput = {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
};

/** One-shot local worker: terminating it also releases WASM and model memory. */
export function recognizeWithParisaOcr(
  input: ParisaOcrInput,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ParisaOcrProgress) => void;
    timeoutMs?: number;
  } = {},
): Promise<ParisaOcrOutput> {
  if (!Number.isSafeInteger(input.width) || input.width <= 0
    || !Number.isSafeInteger(input.height) || input.height <= 0
    || input.rgba.byteLength !== input.width * input.height * 4) {
    return Promise.reject(new Error("ابعاد یا دادهٔ تصویر برای OCR معتبر نیست."));
  }
  if (options.signal?.aborted) {
    return Promise.reject(new DOMException("OCR cancelled.", "AbortError"));
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./parisa/worker.js", import.meta.url), { type: "module" });
    let settled = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", abort);
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
      worker.terminate();
      callback();
    };
    const abort = () => finish(() => reject(new DOMException("OCR cancelled.", "AbortError")));

    options.signal?.addEventListener("abort", abort, { once: true });
    const timeoutMs = options.timeoutMs ?? 300_000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      finish(() => reject(new Error("مهلت اجرای OCR باید عددی مثبت باشد.")));
      return;
    }
    timeoutHandle = setTimeout(() => {
      finish(() => reject(new Error("اجرای OCR بیش از مهلت مجاز طول کشید و برای جلوگیری از قفل‌شدن گوشی متوقف شد.")));
    }, timeoutMs);
    worker.onmessage = event => {
      const message = event.data as {
        id?: number;
        type?: string;
        stage?: string;
        progress?: number;
        asset?: string;
        currentTile?: number;
        totalTiles?: number;
        result?: ParisaOcrOutput;
        message?: string;
      };
      if (message.id !== 1) return;
      if (message.type === "progress") {
        options.onProgress?.({
          stage: typeof message.stage === "string" ? message.stage : "processing",
          ...(typeof message.progress === "number" ? { progress: message.progress } : {}),
          ...(typeof message.asset === "string" ? { asset: message.asset } : {}),
          ...(Number.isSafeInteger(message.currentTile) ? { currentTile: message.currentTile } : {}),
          ...(Number.isSafeInteger(message.totalTiles) ? { totalTiles: message.totalTiles } : {}),
        });
      } else if (message.type === "result" && message.result) {
        finish(() => resolve(message.result as ParisaOcrOutput));
      } else if (message.type === "error") {
        finish(() => reject(new Error(message.message || "موتور OCR خطای نامشخصی برگرداند.")));
      }
    };
    worker.onerror = event => {
      finish(() => reject(new Error(event.message || "اجرای موتور OCR در Web Worker متوقف شد.")));
    };
    worker.onmessageerror = () => {
      finish(() => reject(new Error("پیام بازگشتی موتور OCR قابل خواندن نبود.")));
    };

    // The raster is no longer needed by the caller after this one-shot job.
    // Transfer its backing buffer directly when it is a standalone ImageData
    // allocation; only make a bounded copy for sliced/shared views.
    const transferable: ArrayBuffer = input.rgba.buffer instanceof ArrayBuffer
      && input.rgba.byteOffset === 0
      && input.rgba.byteLength === input.rgba.buffer.byteLength
      ? input.rgba.buffer
      : new Uint8ClampedArray(input.rgba).buffer as ArrayBuffer;
    worker.postMessage({
      id: 1,
      type: "recognize",
      width: input.width,
      height: input.height,
      data: transferable,
    }, [transferable]);
  });
}
