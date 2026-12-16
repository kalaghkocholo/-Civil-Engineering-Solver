import { describe, expect, it } from "vitest";
import { createInputWorkspaceTransitionLock } from "./editor-transition-lock";

describe("input workspace transition lock", () => {
  it("allows one owner and rejects a concurrent transition", () => {
    const lock = createInputWorkspaceTransitionLock();
    const release = lock.acquire();

    expect(lock.isLocked()).toBe(true);
    expect(release).toBeTypeOf("function");
    expect(lock.acquire()).toBeNull();
    expect(lock.isLocked()).toBe(true);
  });

  it("releases idempotently and permits the next transition", () => {
    const lock = createInputWorkspaceTransitionLock();
    const release = lock.acquire();

    expect(release).not.toBeNull();
    release?.();
    release?.();

    expect(lock.isLocked()).toBe(false);
    expect(lock.acquire()).toBeTypeOf("function");
  });
});
