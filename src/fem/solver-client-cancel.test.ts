import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelActiveSolverWorkerRequests, runQ4CantileverStudyInWorker } from "./solver-client";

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
  });

  it("terminates the worker and rejects in-flight requests", async () => {
    vi.stubGlobal("Worker", FakeWorker);

    const pending = runQ4CantileverStudyInWorker();
    expect(FakeWorker.instances).toHaveLength(1);

    cancelActiveSolverWorkerRequests();

    expect(FakeWorker.instances[0].terminated).toBe(true);
    await expect(pending).rejects.toThrow("FEM operation cancelled by user.");
  });

  it("is safe when no worker task is active", () => {
    expect(() => cancelActiveSolverWorkerRequests()).not.toThrow();
  });
});
