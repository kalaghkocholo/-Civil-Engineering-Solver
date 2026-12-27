import type { CivilAIConversationMessage, CivilAIConsent, CivilAIProvider, CivilAIResult } from "./intelligence-core";
import { CivilAIService, civilAIService } from "./civil-ai-service";
import { createBuiltInCapabilityRegistry } from "../engineering/capabilities";
import type { InputWorkspaceCanvasAIController, InputWorkspaceCanvasAIResolution } from "../input/InputWorkspace";
import { createCivilCanvasTarget, type CivilCanvasTarget } from "./spatial-interaction";

export type CivilCanvasAskResult =
  | { readonly status: "completed"; readonly result: CivilAIResult; readonly workspaceId: string; readonly inputRevisionId: string }
  | { readonly status: "canvas-unavailable" }
  | {
      readonly status: "stale";
      readonly requestedWorkspaceId: string;
      readonly requestedRevisionId: string;
      readonly currentWorkspaceId: string | null;
      readonly currentRevisionId: string | null;
      readonly result: CivilAIResult;
    };

export type CivilCanvasTargetAction = "focus" | "select" | "highlight";
export type CivilCanvasTargetActionResult =
  | { readonly status: "approval-required" }
  | { readonly status: "stale-target" }
  | { readonly status: "canvas-unavailable" }
  | InputWorkspaceCanvasAIResolution;

/**
 * Runs one provider-backed AI request against the live V1 canvas snapshot.
 * The provider is mandatory and consent is always explicit. A response is
 * returned as current only when the workspace and input revision still match.
 */
export async function askCivilAIFromCanvas(options: {
  readonly controller: InputWorkspaceCanvasAIController;
  readonly provider: CivilAIProvider;
  readonly consent: CivilAIConsent;
  readonly userMessage: string;
  readonly conversation?: readonly CivilAIConversationMessage[];
  readonly signal?: AbortSignal;
  readonly service?: CivilAIService;
}): Promise<CivilCanvasAskResult> {
  const snapshot = options.controller.getSnapshot();
  if (!snapshot) return { status: "canvas-unavailable" };

  const workspaceId = snapshot.document.metadata.id;
  const inputRevisionId = snapshot.document.revision.id;
  const result = await (options.service ?? civilAIService).ask({
    provider: options.provider,
    consent: options.consent,
    userMessage: options.userMessage,
    context: {
      workspace: snapshot.document,
      capabilityRegistry: createBuiltInCapabilityRegistry(),
    },
    ...(options.conversation ? { conversation: options.conversation } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const current = options.controller.getSnapshot();
  if (!current) {
    return {
      status: "stale",
      requestedWorkspaceId: workspaceId,
      requestedRevisionId: inputRevisionId,
      currentWorkspaceId: null,
      currentRevisionId: null,
      result,
    };
  }
  if (current.document.metadata.id !== workspaceId || current.document.revision.id !== inputRevisionId) {
    return {
      status: "stale",
      requestedWorkspaceId: workspaceId,
      requestedRevisionId: inputRevisionId,
      currentWorkspaceId: current.document.metadata.id,
      currentRevisionId: current.document.revision.id,
      result,
    };
  }

  return { status: "completed", result, workspaceId, inputRevisionId };
}

/**
 * Applies a spatial action only to the exact workspace revision that produced
 * the question/answer. The controller performs a second geometry resolution
 * against its live document before changing the viewport or highlight.
 */
export function applyCivilCanvasTarget(options: {
  readonly controller: InputWorkspaceCanvasAIController;
  readonly target: CivilCanvasTarget;
  readonly expectedWorkspaceId: string;
  readonly expectedRevisionId: string;
  readonly action: CivilCanvasTargetAction;
  readonly userApproved: boolean;
}): CivilCanvasTargetActionResult {
  if (!options.userApproved) return { status: "approval-required" };
  const snapshot = options.controller.getSnapshot();
  if (!snapshot) return { status: "canvas-unavailable" };
  if (snapshot.document.metadata.id !== options.expectedWorkspaceId
    || snapshot.document.revision.id !== options.expectedRevisionId
    || options.target.workspaceId !== options.expectedWorkspaceId
    || options.target.sourceRevisionId !== options.expectedRevisionId) {
    return { status: "stale-target" };
  }
  return options.controller[options.action](options.target);
}


/**
 * Converts a validated AI canvas-target proposal into a live highlight only
 * after explicit user approval and exact workspace/revision matching.
 */
export function applyCivilCanvasProposal(options: {
  readonly controller: InputWorkspaceCanvasAIController;
  readonly target: { readonly kind: "item" | "group"; readonly id: string };
  readonly expectedWorkspaceId: string;
  readonly expectedRevisionId: string;
  readonly userApproved: boolean;
}): CivilCanvasTargetActionResult {
  if (!options.userApproved) return { status: "approval-required" };
  const snapshot = options.controller.getSnapshot();
  if (!snapshot) return { status: "canvas-unavailable" };
  if (snapshot.document.metadata.id !== options.expectedWorkspaceId
    || snapshot.document.revision.id !== options.expectedRevisionId) {
    return { status: "stale-target" };
  }
  const target = createCivilCanvasTarget(snapshot.document, options.target);
  if (!target || target.sourceRevisionId !== options.expectedRevisionId) return { status: "stale-target" };
  return options.controller.highlight(target);
}
