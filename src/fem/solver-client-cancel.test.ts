import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelActiveSolverWorkerRequests,
  DEFAULT_SOLVER_WORKER_TIMEOUT_MS,
  runQ4CantileverStudyInWorker
} from "./solver-client";

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;

  constructor(_url: URL, _options: WorkerOptions) {
    FakeWorker.instances.push(this);
  }

  postMessage(_message: unknown): void {}
  terminate(): void { this.terminated = true; }
}

describe("FEM worker cancellation", () => {
  afterEach(() => {
    cancelActiveSolverWorkerRequests();
    FakeWorker.instances = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("terminates the worker and rejects in-flight requests", async () => {
    vi.stubGlobal("Worker", FakeWorker);

    const pending = runQ4CantileverStudyInWorker();
    expect(FakeWorker.instances).toHaveLength(1);

    cancelActiveSolverWorkerRequests();

    expect(FakeWorker.instances[0].terminated).toBe(true);
    await expect(pending).rejects.toThrow("FEM operation cancelled by user.");
  });

  it("terminates the shared worker and rejects all pending requests after the execution deadline", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);

    const first = runQ4CantileverStudyInWorker();
    const second = runQ4CantileverStudyInWorker();
    const firstRejection = expect(first).rejects.toThrow(/timed out after 120 seconds/i);
    const secondRejection = expect(second).rejects.toThrow(/timed out after 120 seconds/i);
    expect(FakeWorker.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(DEFAULT_SOLVER_WORKER_TIMEOUT_MS);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    await Promise.all([firstRejection, secondRejection]);

    const retry = runQ4CantileverStudyInWorker();
    expect(FakeWorker.instances).toHaveLength(2);
    cancelActiveSolverWorkerRequests();
    await expect(retry).rejects.toThrow("FEM operation cancelled by user.");
  });

  it("is safe when no worker task is active", () => {
    expect(() => cancelActiveSolverWorkerRequests()).not.toThrow();
  });
});
