import { afterEach, describe, expect, it, vi } from "vitest";

type WorkerMessageHandler = (event: MessageEvent<unknown>) => void | Promise<void>;

const handlers: WorkerMessageHandler[] = [];
const postMessage = vi.fn();

afterEach(() => {
  handlers.length = 0;
  postMessage.mockReset();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadWorkerHandler(): Promise<WorkerMessageHandler> {
  vi.stubGlobal("self", {
    location: { origin: "http://localhost" },
    addEventListener: (type: string, handler: WorkerMessageHandler) => {
      if (type === "message") handlers.push(handler);
    },
    postMessage
  });
  await import("./suitesparse-amd-wasm.worker");
  expect(handlers).toHaveLength(1);
  return handlers[0];
}

describe("SuiteSparse AMD Worker request boundary", () => {
  it("rejects malformed envelopes before loading or calling the WASM module", async () => {
    const handler = await loadWorkerHandler();
    await handler({ data: { id: 7, dimension: 2 } } as MessageEvent<unknown>);
    expect(postMessage).toHaveBeenCalledWith({
      id: 7,
      ok: false,
      error: expect.stringMatching(/malformed request envelope/)
    });
  });

  it("rejects mismatched CSC buffer lengths before loading the WASM module", async () => {
    const handler = await loadWorkerHandler();
    await handler({
      data: {
        id: 8,
        dimension: 2,
        columnPointers: new Int32Array([0, 1]).buffer,
        rowIndices: new Int32Array([1]).buffer
      }
    } as MessageEvent<unknown>);
    expect(postMessage).toHaveBeenCalledWith({
      id: 8,
      ok: false,
      error: expect.stringMatching(/malformed CSC buffer lengths/)
    });
  });

  it("does not echo an invalid request identifier as a trusted response id", async () => {
    const handler = await loadWorkerHandler();
    await handler({
      data: {
        id: 0,
        dimension: 1,
        columnPointers: new Int32Array([0, 0]).buffer,
        rowIndices: new Int32Array(0).buffer
      }
    } as MessageEvent<unknown>);
    expect(postMessage).toHaveBeenCalledWith({
      id: 0,
      ok: false,
      error: expect.stringMatching(/malformed request envelope/)
    });
  });
});
