import { describe, expect, it, vi } from "vitest";
import { createBuiltInCapabilityRegistry } from "../engineering/capabilities";
import type { InputWorkspaceDocument } from "../input/schema";
import { CivilAIService } from "./civil-ai-service";
import type { CivilAIProvider, CivilAIProviderRequest } from "./intelligence-core";

const createWorkspace = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "service-workspace",
    title: "Service test",
    createdAt: "2026-12-23T10:00:00.000Z",
    updatedAt: "2026-12-23T10:01:00.000Z",
  },
  revision: { id: "service-revision-7", number: 7 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  assets: [],
  items: [{
    id: "prompt-text",
    kind: "text",
    sequence: 0,
    createdAt: "2026-12-23T10:00:01.000Z",
    position: { x: 0, y: 0 },
    text: "Explain the drawing.",
  }],
});

const localProvider = (complete: CivilAIProvider["complete"]): CivilAIProvider => ({
  capabilities: {
    providerId: "civil-test-local",
    providerVersion: "1",
    execution: "local",
    supportsStructuredOutput: true,
    dataPolicy: { sourceTransmission: "none", retention: "not-retained" },
  },
  complete,
});

describe("CivilAIService", () => {
  it("builds current Civil context and returns a revision-bound response", async () => {
    const source = createWorkspace();
    const complete = vi.fn(async (request: CivilAIProviderRequest): Promise<unknown> => {
      expect(request.context.workspace).toMatchObject({
        id: "service-workspace",
        inputRevisionId: "service-revision-7",
      });
      expect(request.context.evidence).toContainEqual(expect.objectContaining({
        id: "input:prompt-text",
        kind: "source-text",
      }));
      return {
        intent: "explain",
        answer: "The current input contains one text item.",
        confidence: 1,
        clarificationQuestions: [],
        evidenceReferences: ["input:prompt-text"],
        proposedActions: [],
      };
    });
    const service = new CivilAIService();

    const result = await service.ask({
      provider: localProvider(complete),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "What is in my input?",
      context: {
        workspace: source,
        capabilityRegistry: createBuiltInCapabilityRegistry(),
      },
    });

    expect(result).toMatchObject({
      status: "completed",
      workspaceId: "service-workspace",
      inputRevisionId: "service-revision-7",
      actionsRequireUserApproval: true,
      response: { intent: "explain" },
    });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(source.items).toHaveLength(1);
  });

  it("does not call a remote provider without explicit consent", async () => {
    const complete = vi.fn(async (_request: CivilAIProviderRequest): Promise<unknown> => ({}));
    const provider: CivilAIProvider = {
      capabilities: {
        providerId: "civil-test-remote",
        providerVersion: "1",
        execution: "remote",
        supportsStructuredOutput: true,
        dataPolicy: { sourceTransmission: "selected-source-only", retention: "not-retained" },
      },
      complete,
    };
    const service = new CivilAIService();

    await expect(service.ask({
      provider,
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Explain this.",
      context: {
        workspace: createWorkspace(),
        capabilityRegistry: createBuiltInCapabilityRegistry(),
      },
    })).rejects.toThrow("Remote AI processing requires explicit user approval.");
    expect(complete).not.toHaveBeenCalled();
  });
});
