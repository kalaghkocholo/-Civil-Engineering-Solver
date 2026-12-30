import { describe, expect, it } from "vitest";
import { canSendCivilAIMessage, filterCivilChatHistory, isCanvasChatRevisionCurrent } from "./canvas-chat-session";
import type { InputWorkspaceCanvasAIController } from "../input/InputWorkspace";

function controllerFor(workspaceId: string, revisionId: string) {
  let snapshot: ReturnType<InputWorkspaceCanvasAIController["getSnapshot"]> = {
    document: { metadata: { id: workspaceId } as never, revision: { id: revisionId } as never } as never,
    viewport: { zoom: 1, pan: { x: 0, y: 0 } },
    viewportSize: { x: 100, y: 100 },
  };
  const controller = { getSnapshot: () => snapshot } as InputWorkspaceCanvasAIController;
  return { controller, change: (next: typeof snapshot) => { snapshot = next; } };
}

describe("Canvas chat revision binding", () => {
  it("accepts only the exact live workspace and revision", () => {
    const current = controllerFor("workspace-a", "revision-1");
    expect(isCanvasChatRevisionCurrent(current.controller, "workspace-a", "revision-1")).toBe(true);
    expect(isCanvasChatRevisionCurrent(current.controller, "workspace-b", "revision-1")).toBe(false);
    expect(isCanvasChatRevisionCurrent(current.controller, "workspace-a", "revision-2")).toBe(false);
  });

  it("rejects a response if the workspace changes or leaves while pending", () => {
    const pending = controllerFor("workspace-a", "revision-1");
    pending.change({
      document: { metadata: { id: "workspace-a" } as never, revision: { id: "revision-2" } as never } as never,
      viewport: { zoom: 1, pan: { x: 0, y: 0 } }, viewportSize: { x: 100, y: 100 },
    });
    expect(isCanvasChatRevisionCurrent(pending.controller, "workspace-a", "revision-1")).toBe(false);
    pending.change(null);
    expect(isCanvasChatRevisionCurrent(pending.controller, "workspace-a", "revision-1")).toBe(false);
  });
});

describe("Civil AI message transmission gate", () => {
  it("requires both a configured provider and explicit remote-processing consent", () => {
    expect(canSendCivilAIMessage(false, false)).toBe(false);
    expect(canSendCivilAIMessage(false, true)).toBe(false);
    expect(canSendCivilAIMessage(true, false)).toBe(false);
    expect(canSendCivilAIMessage(true, true)).toBe(true);
  });

  it("drops prior source-derived turns when selected-source consent is off", () => {
    const messages = [
      { role: "user", content: "plain question" },
      { role: "assistant", content: "canvas-aware answer", sourceContextIncluded: true },
    ];
    expect(filterCivilChatHistory(messages, false)).toEqual([messages[0]]);
    expect(filterCivilChatHistory(messages, true)).toEqual(messages);
  });
});
