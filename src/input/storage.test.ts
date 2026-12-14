import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectInputStorage, requestInputStoragePersistence } from "./storage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("input storage protection", () => {
  it("reports approximate usage, quota and persistence state", async () => {
    const estimate = vi.fn().mockResolvedValue({ usage: 40_000, quota: 200_000 });
    const persisted = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("navigator", { storage: { estimate, persisted } });

    await expect(inspectInputStorage()).resolves.toEqual({
      supported: true,
      usageBytes: 40_000,
      quotaBytes: 200_000,
      persistent: true,
    });
  });

  it("reports unavailable values when the Storage API is unsupported", async () => {
    vi.stubGlobal("navigator", {});

    await expect(inspectInputStorage()).resolves.toEqual({
      supported: false,
      usageBytes: null,
      quotaBytes: null,
      persistent: null,
    });
    await expect(requestInputStoragePersistence()).resolves.toBeNull();
  });

  it("requests persistence only when explicitly invoked", async () => {
    const persist = vi.fn().mockResolvedValue(false);
    vi.stubGlobal("navigator", { storage: { persist } });

    await expect(requestInputStoragePersistence()).resolves.toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("degrades gracefully when estimate or persistence inspection fails", async () => {
    const estimate = vi.fn().mockRejectedValue(new Error("unavailable"));
    const persisted = vi.fn().mockRejectedValue(new Error("unavailable"));
    vi.stubGlobal("navigator", { storage: { estimate, persisted } });

    await expect(inspectInputStorage()).resolves.toEqual({
      supported: true,
      usageBytes: null,
      quotaBytes: null,
      persistent: null,
    });
  });
});
