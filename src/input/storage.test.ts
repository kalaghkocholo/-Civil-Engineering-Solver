import { afterEach, describe, expect, it, vi } from "vitest";
import { inputStorageAbortError, inspectInputStorage, requestInputStoragePersistence, INPUT_OPFS_ASSET_THRESHOLD_BYTES, shouldStoreInputAssetInOpfs } from "./storage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("input asset storage placement", () => {
  it("keeps small attachments in IndexedDB and reserves OPFS for larger files", () => {
    expect(INPUT_OPFS_ASSET_THRESHOLD_BYTES).toBe(512 * 1024);
    expect(shouldStoreInputAssetInOpfs(0)).toBe(false);
    expect(shouldStoreInputAssetInOpfs(46)).toBe(false);
    expect(shouldStoreInputAssetInOpfs(14_136)).toBe(false);
    expect(shouldStoreInputAssetInOpfs(INPUT_OPFS_ASSET_THRESHOLD_BYTES - 1)).toBe(false);
    expect(shouldStoreInputAssetInOpfs(INPUT_OPFS_ASSET_THRESHOLD_BYTES)).toBe(true);
    expect(shouldStoreInputAssetInOpfs(INPUT_OPFS_ASSET_THRESHOLD_BYTES + 1)).toBe(true);
    expect(shouldStoreInputAssetInOpfs(Number.NaN)).toBe(false);
    expect(shouldStoreInputAssetInOpfs(Number.POSITIVE_INFINITY)).toBe(false);
  });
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

  it("explains quota exhaustion without suggesting stored files were deleted", () => {
    const error = inputStorageAbortError(new DOMException("Quota exceeded", "QuotaExceededError"));
    expect(error.message).toContain("فایل‌های اصلی حذف نشده‌اند");
    expect(error.message).toContain("فضای ذخیره‌سازی دستگاه کافی نیست");
  });

  it("preserves the original error for non-quota transaction aborts", () => {
    const cause = new DOMException("Simulated transaction abort", "AbortError");
    expect(inputStorageAbortError(cause)).toBe(cause);
  });

  it("provides a fallback when the transaction has no error", () => {
    expect(inputStorageAbortError(null).message).toContain("Input workspace save was aborted");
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
