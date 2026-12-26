import type { InputWorkspaceCanvasAIController } from "../input/InputWorkspace";

/** Returns true only while a request still belongs to the exact live Canvas revision. */
export function isCanvasChatRevisionCurrent(
  controller: InputWorkspaceCanvasAIController,
  workspaceId: string,
  revisionId: string,
): boolean {
  const snapshot = controller.getSnapshot();
  return snapshot !== null && snapshot.document.metadata.id === workspaceId
    && snapshot.document.revision.id === revisionId;
}

/** Remote message transmission is allowed only after provider availability and explicit consent. */
export function canSendCivilAIMessage(providerConfigured: boolean, remoteProcessingApproved: boolean): boolean {
  return providerConfigured && remoteProcessingApproved;
}
