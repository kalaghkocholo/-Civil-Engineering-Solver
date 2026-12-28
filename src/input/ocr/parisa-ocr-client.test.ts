import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  recognizeWithParisaOcr,
  type ParisaOcrOutput,
} from "./parisa-ocr-client";

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  posted: { message: unknown; transfer: Transferable[] } | null = null;
  terminated = false;

  constructor(_url: URL, _options?: WorkerOptions) {
    MockWorker.instances.push(this);
  }

  postMessage(message: unknown, transfer: Transferable[] = []) {
    this.posted = { message, transfer };
  }

  terminate() {
    this.terminated = true;
  }

  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

const input = () => ({
  width: 1,
  height: 1,
  rgba: new Uint8ClampedArray([255, 255, 255, 255]),
});

const output: ParisaOcrOutput = {
  lines: [{
    text: "بار 20 kN",
    score: 0.9,
    poly: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
  }],
  image: { width: 1, height: 1 },
  smallText: false,
  elapsedSeconds: { detect: 0.1, read: 0.2 },
  engine: {
    provider: "ParisaOCR",
    model: "ParisaOCR-fa-0.2 + PP-OCRv6-det-small",
    version: "0.2+gh-pages-f5a8ea1",
    runtime: "onnxruntime-web 1.31.1 / WASM single-thread",
  },
};

describe("ParisaOCR worker client", () => {
  beforeEach(() => {
    MockWorker.instances = [];
    vi.stubGlobal("Worker", MockWorker);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("transfers a private pixel copy and resolves a valid worker result", async () => {
    const promise = recognizeWithParisaOcr(input());
    const worker = MockWorker.instances[0];
    expect(worker.posted).not.toBeNull();
    const posted = worker.posted as { message: { id: number; type: string; width: number; height: number; data: ArrayBuffer }; transfer: Transferable[] };
    expect(posted.message).toMatchObject({ id: 1, type: "recognize", width: 1, height: 1 });
    expect(posted.message.data).toBeInstanceOf(ArrayBuffer);
    expect(posted.transfer).toEqual([posted.message.data]);

    worker.emit({ id: 1, type: "result", result: output });
    await expect(promise).resolves.toEqual(output);
    expect(worker.terminated).toBe(true);
  });

  it("reports progress without exposing or uploading image bytes", async () => {
    const onProgress = vi.fn();
    const promise = recognizeWithParisaOcr(input(), { onProgress });
    const worker = MockWorker.instances[0];
    worker.emit({ id: 1, type: "progress", stage: "download", progress: 0.5, asset: "model" });
    expect(onProgress).toHaveBeenCalledWith({
      stage: "download", progress: 0.5, asset: "model",
    });
    worker.emit({ id: 1, type: "result", result: output });
    await promise;
  });

  it("terminates the worker when the caller cancels", async () => {
    const controller = new AbortController();
    const promise = recognizeWithParisaOcr(input(), { signal: controller.signal });
    const worker = MockWorker.instances[0];
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.terminated).toBe(true);
  });

  it("terminates a worker that exceeds its bounded execution time", async () => {
    vi.useFakeTimers();
    const promise = recognizeWithParisaOcr(input(), { timeoutMs: 25 });
    const rejection = expect(promise).rejects.toThrow("بیش از مهلت مجاز");
    const worker = MockWorker.instances[0];
    await vi.advanceTimersByTimeAsync(25);
    await rejection;
    expect(worker.terminated).toBe(true);
  });

  it("rejects malformed raster buffers before creating a worker", async () => {
    await expect(recognizeWithParisaOcr({
      width: 2,
      height: 2,
      rgba: new Uint8ClampedArray(4),
    })).rejects.toThrow("ابعاد یا دادهٔ تصویر");
    expect(MockWorker.instances).toHaveLength(0);
  });

  it("rejects worker message decoding failures and terminates the worker", async () => {
    const promise = recognizeWithParisaOcr(input());
    const worker = MockWorker.instances[0];
    worker.onmessageerror?.({} as MessageEvent);
    await expect(promise).rejects.toThrow("پیام بازگشتی");
    expect(worker.terminated).toBe(true);
  });
});
