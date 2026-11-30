import { afterEach, describe, expect, it, vi } from "vitest";
import {
  disposeSuiteSparseAmdWorker,
  orderSparseMatrixWithSuiteSparseAmd
} from "./suitesparse-amd-wasm";

type Listener = (event: { data?: unknown; message?: string }) => void;

class FakeWorker {
  static instances: FakeWorker[] = [];
  readonly listeners = new Map<string, Listener[]>();
  readonly sent: Array<{ message: unknown; transfer?: Transferable[] }> = [];
  readonly terminate = vi.fn();

  constructor() {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  postMessage(message: unknown, transfer?: Transferable[]): void {
    this.sent.push({ message, transfer });
  }

  emit(type: string, event: { data?: unknown; message?: string } = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function matrix() {
  return [
    new Map<number, number>([[0, 2]]),
    new Map<number, number>([[0, -1], [1, 2]])
  ];
}

function successResponse(id: number, permutation = [1, 0], status = 0) {
  return {
    id,
    ok: true,
    version: "3.3.4",
    status,
    permutation: new Int32Array(permutation).buffer,
    info: new Float64Array(20).buffer
  };
}

afterEach(() => {
  disposeSuiteSparseAmdWorker();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeWorker.instances = [];
});

describe("SuiteSparse AMD Worker protocol", () => {
  it("matches concurrent out-of-order replies to their request IDs", async () => {
    vi.stubGlobal("Worker", FakeWorker as unknown as typeof Worker);
    const first = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const second = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const worker = FakeWorker.instances[0];
    expect(worker.sent).toHaveLength(2);

    const firstId = (worker.sent[0].message as { id: number }).id;
    const secondId = (worker.sent[1].message as { id: number }).id;
    worker.emit("message", { data: successResponse(secondId) });
    worker.emit("message", { data: successResponse(firstId) });

    const [a, b] = await Promise.all([first, second]);
    expect(a.permutation).toEqual([1, 0]);
    expect(b.permutation).toEqual([1, 0]);
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("rejects all pending requests and terminates the worker on a malformed reply", async () => {
    vi.stubGlobal("Worker", FakeWorker as unknown as typeof Worker);
    const first = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const second = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const firstExpectation = expect(first).rejects.toThrow(/malformed or incompatible/);
    const secondExpectation = expect(second).rejects.toThrow(/malformed or incompatible/);
    const worker = FakeWorker.instances[0];
    const id = (worker.sent[0].message as { id: number }).id;
    worker.emit("message", { data: successResponse(id, [0]) });

    await Promise.all([firstExpectation, secondExpectation]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects an unsupported AMD status as a protocol failure", async () => {
    vi.stubGlobal("Worker", FakeWorker as unknown as typeof Worker);
    const pending = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const expectation = expect(pending).rejects.toThrow(/malformed or incompatible/);
    const worker = FakeWorker.instances[0];
    const id = (worker.sent[0].message as { id: number }).id;
    worker.emit("message", { data: successResponse(id, [1, 0], 9) });

    await expectation;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("terminates the worker and rejects queued requests when the ordering timeout expires", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker as unknown as typeof Worker);
    const pending = orderSparseMatrixWithSuiteSparseAmd(matrix(), { timeoutMs: 100 });
    const queued = orderSparseMatrixWithSuiteSparseAmd(matrix(), { timeoutMs: 200 });
    const expectation = expect(pending).rejects.toThrow(/timed out/);
    const queuedExpectation = expect(queued).rejects.toThrow(/timed out/);
    const worker = FakeWorker.instances[0];

    await vi.advanceTimersByTimeAsync(100);
    await Promise.all([expectation, queuedExpectation]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects pending requests when the browser reports a Worker runtime error", async () => {
    vi.stubGlobal("Worker", FakeWorker as unknown as typeof Worker);
    const pending = orderSparseMatrixWithSuiteSparseAmd(matrix());
    const expectation = expect(pending).rejects.toThrow(/worker crashed/);
    const worker = FakeWorker.instances[0];
    worker.emit("error", { message: "worker crashed" });

    await expectation;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
