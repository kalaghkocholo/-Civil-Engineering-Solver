import { describe, expect, it } from "vitest";
import {
  canAcquireInputWorkspaceTransition,
  createInputWorkspaceTransitionLock,
  type InputWorkspaceTransitionActivity,
} from "./editor-transition-lock";

const idle: InputWorkspaceTransitionActivity = {
  activeFileImports: 0,
  activeStroke: false,
  activePan: false,
  activeDrag: false,
  activeResize: false,
  activePinch: false,
  activePointers: 0,
  hasPendingEditorDraft: false,
};

describe("input workspace transition lock", () => {
  it("allows transition only when every pointer/import activity is idle", () => {
    expect(canAcquireInputWorkspaceTransition(idle)).toBe(true);
    const activeCases: Array<Partial<InputWorkspaceTransitionActivity>> = [
      { activeFileImports: 1 },
      { activeStroke: true },
      { activePan: true },
      { activeDrag: true },
      { activeResize: true },
      { activePinch: true },
      { activePointers: 1 },
      { hasPendingEditorDraft: true },
    ];

    for (const activity of activeCases) {
      expect(canAcquireInputWorkspaceTransition({ ...idle, ...activity })).toBe(false);
    }
  });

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
