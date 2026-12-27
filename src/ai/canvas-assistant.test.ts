import { describe, expect, it, vi } from "vitest";
import type { InputWorkspaceCanvasAIController } from "../input/InputWorkspace";
import { migrateInputWorkspaceV1ToV2, type InputWorkspaceDocumentAny, type InputWorkspaceDocumentV1 } from "../input/schema-v2";
import type { CivilAIProvider, CivilAIProviderRequest } from "./intelligence-core";
import { applyCivilCanvasProposal, applyCivilCanvasTarget, askCivilAIFromCanvas } from "./canvas-assistant";
import { createCivilCanvasTarget } from "./spatial-interaction";

const createdAt = "2026-12-26T00:00:00.000Z";
function workspace(revisionId = "revision-1"): InputWorkspaceDocumentV1 {
  return {
    format: "CIVIL_INPUT_WORKSPACE",
    schemaVersion: 1,
    metadata: { id: "workspace-1", title: "Test", createdAt, updatedAt: createdAt },
    revision: { id: revisionId, number: revisionId === "revision-1" ? 1 : 2 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    assets: [],
    items: [{
      id: "beam-1", kind: "stroke", sequence: 0, createdAt, pointer: "pen", color: "#111",
      width: 2, points: [{ x: 10, y: 20 }, { x: 110, y: 20 }],
    }],
  };
}

function controller(getDocument: () => InputWorkspaceDocumentAny | null) {
  const applied: string[] = [];
  const value: InputWorkspaceCanvasAIController = {
    getSnapshot: () => {
      const document = getDocument();
      return document ? { document, viewport: { zoom: 2, pan: { x: 30, y: -10 } }, viewportSize: { x: 1600, y: 1000 } } : null;
    },
    resolve: target => {
      const document = getDocument();
      if (!document) return { status: "canvas-unavailable" };
      return { status: "resolved", target, revisionChanged: target.sourceRevisionId !== document.revision.id,
        itemIds: [target.entity.id], bounds: { minX: 10, minY: 20, maxX: 110, maxY: 20 },
        canvasPoint: { x: 60, y: 20 }, screenPoint: { x: 150, y: 30 }, geometryQuality: "exact" };
    },
    focus: target => { applied.push("focus:" + target.entity.id); return value.resolve(target); },
    select: target => { applied.push("select:" + target.entity.id); return value.resolve(target); },
    highlight: target => { applied.push("highlight:" + target.entity.id); return value.resolve(target); },
    clearHighlight: () => { applied.push("clear"); },
  };
  return { value, applied };
}

const provider = (complete: CivilAIProvider["complete"]): CivilAIProvider => ({
  capabilities: {
    providerId: "test-local",
    providerVersion: "1",
    execution: "local",
    supportsStructuredOutput: true,
    dataPolicy: { sourceTransmission: "none", retention: "not-retained" },
  },
  complete,
});

const consent = { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false };

describe("Civil AI canvas bridge", () => {
  it("binds a request to the current canvas workspace and revision", async () => {
    const document = workspace();
    const canvas = controller(() => document);
    const complete = vi.fn(async (_request: CivilAIProviderRequest) => ({
      intent: "explain", answer: "The current canvas has one stroke.", confidence: 1,
      clarificationQuestions: [], evidenceReferences: ["input-stroke:beam-1"], proposedActions: [],
    }));
    const result = await askCivilAIFromCanvas({
      controller: canvas.value, provider: provider(complete), consent, userMessage: "Explain this drawing.",
    });
    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result).toMatchObject({ workspaceId: "workspace-1", inputRevisionId: "revision-1" });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0].context.workspace?.inputRevisionId).toBe("revision-1");
  });

  it("sends a revision-bound V2 canvas snapshot to the AI service", async () => {
    const document = migrateInputWorkspaceV1ToV2(workspace(), {
      revisionId: "revision-v2",
      updatedAt: createdAt,
    });
    const canvas = controller(() => document);
    const complete = vi.fn(async (_request: CivilAIProviderRequest) => ({
      intent: "explain", answer: "The V2 canvas is available.", confidence: 1,
      clarificationQuestions: [], evidenceReferences: ["input-stroke:beam-1"], proposedActions: [],
    }));
    const result = await askCivilAIFromCanvas({
      controller: canvas.value, provider: provider(complete), consent, userMessage: "Explain this V2 drawing.",
    });
    expect(result.status).toBe("completed");
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0].context.workspace).toMatchObject({
      id: "workspace-1",
      inputRevisionId: "revision-v2",
      schemaVersion: 2,
      v2Context: {
        zOrder: ["beam-1"],
        omittedCounts: {
          zOrder: 0, groups: 0, groupMemberships: 0,
          sourceRegions: 0, spatialRelationships: 0, provenance: 0,
        },
      },
    });
  });

  it("does not present a late response as current after the canvas revision changes", async () => {
    let current = workspace();
    let release!: (value: unknown) => void;
    const complete = vi.fn(() => new Promise<unknown>(resolve => { release = resolve; }));
    const canvas = controller(() => current);
    const pending = askCivilAIFromCanvas({
      controller: canvas.value, provider: provider(complete), consent, userMessage: "Explain this drawing.",
    });
    await Promise.resolve();
    current = workspace("revision-2");
    release({
      intent: "explain", answer: "Old revision.", confidence: 1,
      clarificationQuestions: [], evidenceReferences: ["input-stroke:beam-1"], proposedActions: [],
    });
    const result = await pending;
    expect(result.status).toBe("stale");
    if (result.status === "stale") {
      expect(result.requestedRevisionId).toBe("revision-1");
      expect(result.currentRevisionId).toBe("revision-2");
    }
  });

  it("does not call a provider when the canvas is unavailable", async () => {
    const complete = vi.fn(async () => ({}));
    const canvas = controller(() => null);
    const result = await askCivilAIFromCanvas({
      controller: canvas.value, provider: provider(complete), consent, userMessage: "Explain this drawing.",
    });
    expect(result.status).toBe("canvas-unavailable");
    expect(complete).not.toHaveBeenCalled();
  });

  it("applies a target only to the exact workspace revision", () => {
    const document = workspace();
    const canvas = controller(() => document);
    const target = createCivilCanvasTarget(document, { kind: "item", id: "beam-1" })!;
    const result = applyCivilCanvasTarget({
      controller: canvas.value, target, expectedWorkspaceId: "workspace-1",
      expectedRevisionId: "revision-1", action: "highlight", userApproved: true,
    });
    expect(result.status).toBe("resolved");
    expect(canvas.applied).toEqual(["highlight:beam-1"]);
  });

  it("applies an approved V2 group highlight using the current persisted group membership", () => {
    const v2 = migrateInputWorkspaceV1ToV2(workspace(), {
      revisionId: "revision-v2",
      updatedAt: createdAt,
    });
    v2.items = [...v2.items, {
      id: "label-v2", kind: "text", sequence: 1, createdAt,
      position: { x: 40, y: 40 }, text: "Beam label", fontSize: 18,
    }];
    v2.groups = [{ id: "group-beam", createdAt }];
    v2.groupMemberships = [
      { id: "membership-beam", groupId: "group-beam", itemId: "beam-1", createdAt },
      { id: "membership-label", groupId: "group-beam", itemId: "label-v2", createdAt },
    ];
    const canvas = controller(() => v2);
    const result = applyCivilCanvasProposal({
      controller: canvas.value,
      target: { kind: "group", id: "group-beam" },
      expectedWorkspaceId: "workspace-1",
      expectedRevisionId: "revision-v2",
      userApproved: true,
    });
    expect(result.status).toBe("resolved");
    expect(canvas.applied).toEqual(["highlight:group-beam"]);
  });

  it("requires explicit user approval before applying a canvas action", () => {
    const document = workspace();
    const canvas = controller(() => document);
    const target = createCivilCanvasTarget(document, { kind: "item", id: "beam-1" })!;
    const result = applyCivilCanvasTarget({
      controller: canvas.value, target, expectedWorkspaceId: "workspace-1",
      expectedRevisionId: "revision-1", action: "highlight", userApproved: false,
    });
    expect(result.status).toBe("approval-required");
    expect(canvas.applied).toEqual([]);
  });

  it("rejects a target after the workspace revision changes", () => {
    let current = workspace();
    const canvas = controller(() => current);
    const target = createCivilCanvasTarget(current, { kind: "item", id: "beam-1" })!;
    current = workspace("revision-2");
    const result = applyCivilCanvasTarget({
      controller: canvas.value, target, expectedWorkspaceId: "workspace-1",
      expectedRevisionId: "revision-1", action: "highlight", userApproved: true,
    });
    expect(result.status).toBe("stale-target");
    expect(canvas.applied).toEqual([]);
  });
});
