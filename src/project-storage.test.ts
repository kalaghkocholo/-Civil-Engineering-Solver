import { afterEach, describe, expect, it, vi } from "vitest";
import { loadProjectLocally } from "./project-storage";

afterEach(() => vi.unstubAllGlobals());

describe("IndexedDB project storage lifecycle", () => {
  it("reports an unavailable IndexedDB implementation clearly", async () => {
    vi.stubGlobal("indexedDB", undefined);
    await expect(loadProjectLocally("project-1")).rejects.toThrow(/IndexedDB is unavailable/);
  });

  it("rejects a blocked database upgrade instead of leaving the UI promise pending", async () => {
    const request = {
      onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
      onblocked: null as ((event: Event) => void) | null,
      onsuccess: null as ((event: Event) => void) | null,
      onerror: null as ((event: Event) => void) | null,
      result: undefined as unknown as IDBDatabase,
      error: null as DOMException | null
    };
    vi.stubGlobal("indexedDB", { open: vi.fn(() => request) });
    const pending = loadProjectLocally("project-1");
    request.onblocked?.(new Event("blocked"));
    await expect(pending).rejects.toThrow(/blocked by another open tab/);
  });
});
