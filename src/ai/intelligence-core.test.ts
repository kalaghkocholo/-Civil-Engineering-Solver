import { describe, expect, it } from "vitest";
import {
  CivilIntelligenceCore,
  type CivilAIContext,
  type CivilAIProvider,
} from "./intelligence-core";

const context: CivilAIContext = {
  workspace: { id: "workspace-1", inputRevisionId: "input-rev-3" },
  engineeringModel: {
    id: "model-1",
    revisionId: "model-rev-2",
    status: "draft",
    entities: [{ id: "node-1", kind: "point", label: "Node 1" }],
  },
  evidence: [{
    id: "evidence-1",
    kind: "typed-text",
    summary: "A two-dimensional structural model is described.",
    entityIds: ["node-1"],
  }],
  capabilities: [{
    id: "truss-2d",
    version: 1,
    label: "2D truss",
    formulations: ["linear-static"],
  }],
};

const localProvider = (response: unknown): CivilAIProvider => ({
  capabilities: {
    providerId: "test-local",
    providerVersion: "1",
    execution: "local",
    supportsStructuredOutput: true,
    dataPolicy: { sourceTransmission: "none", retention: "not-retained" },
  },
  async complete() {
    return response;
  },
});

describe("CivilIntelligenceCore", () => {
  it("returns grounded answers and inert, approval-gated actions", async () => {
    const core = new CivilIntelligenceCore();
    const result = await core.respond({
      provider: localProvider({
        intent: "classify-problem",
        answer: "The available evidence is not yet sufficient to confirm the idealization.",
        confidence: 0.72,
        clarificationQuestions: ["Does the structure consist of axial-only members?"],
        evidenceReferences: ["evidence-1"],
        proposedActions: [{
          kind: "ask-confirmation",
          question: "Is this member connected to node 1?",
          entityIds: ["node-1"],
        }],
        solverRecommendation: {
          capabilityId: "truss-2d",
          formulationId: "linear-static",
          reason: "The current evidence tentatively matches a truss.",
          evidenceIds: ["evidence-1"],
        },
      }),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Please inspect this structure.",
      context,
    });

    expect(result.status).toBe("completed");
    expect(result.workspaceId).toBe("workspace-1");
    expect(result.inputRevisionId).toBe("input-rev-3");
    expect(result.actionsRequireUserApproval).toBe(true);
    expect(result.response.proposedActions[0]?.kind).toBe("ask-confirmation");
    expect(result.response.solverRecommendation?.requiresEngineeringValidation).toBe(true);
  });

  it("accepts only canvas highlight actions that target a persisted workspace item or group", async () => {
    const canvasContext: CivilAIContext = {
      ...context,
      workspace: {
        ...context.workspace!,
        canvasTargets: [{ kind: "item", id: "beam-1" }, { kind: "group", id: "group-1" }],
      },
    };
    const result = await new CivilIntelligenceCore().respond({
      provider: localProvider({
        intent: "explain", answer: "I will point to the beam.", confidence: 1,
        clarificationQuestions: [], evidenceReferences: ["evidence-1"],
        proposedActions: [{
          kind: "highlight-canvas-target",
          target: { kind: "item", id: "beam-1" },
          reason: "This is the member being discussed.",
        }],
      }),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Point to the beam.",
      context: canvasContext,
    });
    expect(result.response.proposedActions).toEqual([{
      kind: "highlight-canvas-target",
      target: { kind: "item", id: "beam-1" },
      reason: "This is the member being discussed.",
    }]);
  });

  it("rejects canvas highlight actions that target an unknown group or item", async () => {
    const canvasContext: CivilAIContext = {
      ...context,
      workspace: { ...context.workspace!, canvasTargets: [{ kind: "item", id: "beam-1" }] },
    };
    await expect(new CivilIntelligenceCore().respond({
      provider: localProvider({
        intent: "explain", answer: "Unknown target.", confidence: 1,
        clarificationQuestions: [], evidenceReferences: [],
        proposedActions: [{
          kind: "highlight-canvas-target",
          target: { kind: "group", id: "invented-group" },
          reason: "This group does not exist.",
        }],
      }),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Highlight a group.",
      context: canvasContext,
    })).rejects.toThrow("unknown or malformed workspace entity");
  });

  it("rejects evidence references that are not in the supplied context", async () => {
    const core = new CivilIntelligenceCore();
    await expect(core.respond({
      provider: localProvider({
        intent: "explain",
        answer: "Unsupported claim.",
        confidence: 0.5,
        clarificationQuestions: [],
        evidenceReferences: ["invented-evidence"],
        proposedActions: [],
      }),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Explain the model.",
      context,
    })).rejects.toThrow("not present in the supplied Civil context");
  });

  it("blocks remote processing without explicit consent", async () => {
    const core = new CivilIntelligenceCore();
    const remote: CivilAIProvider = {
      ...localProvider({
        intent: "explain",
        answer: "This should never be returned.",
        confidence: 0.5,
        clarificationQuestions: [],
        evidenceReferences: [],
        proposedActions: [],
      }),
      capabilities: {
        providerId: "test-remote",
        providerVersion: "1",
        execution: "remote",
        supportsStructuredOutput: true,
        dataPolicy: { sourceTransmission: "none", retention: "not-retained" },
      },
    };
    await expect(core.respond({
      provider: remote,
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Explain the model.",
      context,
    })).rejects.toThrow("requires explicit user approval");
  });

  it("requires separate consent before sending source-derived context to a remote provider", async () => {
    const remote = {
      ...localProvider({
        intent: "explain",
        answer: "This should never be returned.",
        confidence: 0.5,
        clarificationQuestions: [],
        evidenceReferences: [],
        proposedActions: [],
      }),
      capabilities: {
        providerId: "test-remote",
        providerVersion: "1",
        execution: "remote" as const,
        supportsStructuredOutput: true,
        dataPolicy: { sourceTransmission: "selected-source-only" as const, retention: "not-retained" as const },
      },
    };
    await expect(new CivilIntelligenceCore().respond({
      provider: remote,
      consent: { remoteProcessingApproved: true, selectedSourceTransmissionApproved: false },
      userMessage: "Explain the model.",
      context,
    })).rejects.toThrow("separate explicit approval");
  });

  it("rejects model-change proposals that target unknown entities", async () => {
    const core = new CivilIntelligenceCore();
    await expect(core.respond({
      provider: localProvider({
        intent: "propose-edit",
        answer: "A change may be useful.",
        confidence: 0.6,
        clarificationQuestions: [],
        evidenceReferences: ["evidence-1"],
        proposedActions: [{
          kind: "propose-model-change",
          summary: "Change a support",
          changeDescription: "Change the support condition.",
          affectedEntityIds: ["unknown-node"],
        }],
      }),
      consent: { remoteProcessingApproved: false, selectedSourceTransmissionApproved: false },
      userMessage: "Fix the support.",
      context,
    })).rejects.toThrow("outside the current engineering model");
  });
});
