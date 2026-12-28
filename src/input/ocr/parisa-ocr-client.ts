export type ParisaOcrProgress = {
  stage: string;
  progress?: number;
  asset?: string;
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
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", abort);
      worker.terminate();
      callback();
    };
    const abort = () => finish(() => reject(new DOMException("OCR cancelled.", "AbortError")));

    options.signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = event => {
      const message = event.data as {
        id?: number;
        type?: string;
        stage?: string;
        progress?: number;
        asset?: string;
        result?: ParisaOcrOutput;
        message?: string;
      };
      if (message.id !== 1) return;
      if (message.type === "progress") {
        options.onProgress?.({
          stage: typeof message.stage === "string" ? message.stage : "processing",
          ...(typeof message.progress === "number" ? { progress: message.progress } : {}),
          ...(typeof message.asset === "string" ? { asset: message.asset } : {}),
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

    const transferable = new Uint8ClampedArray(input.rgba).buffer;
    worker.postMessage({
      id: 1,
      type: "recognize",
      width: input.width,
      height: input.height,
      data: transferable,
    }, [transferable]);
  });
}
