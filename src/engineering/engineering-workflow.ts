/**
 * Cross-chapter engineering workflow coordinator.
 *
 * The coordinator joins revision-bound evidence, field-level model approval,
 * the four-layer expert decision and the lossless SolverRequest bridge.
 * It prepares a request but never starts a solver.
 */
import type { InputWorkspaceDocumentAny } from "../input/schema-v2";
import type { RecognitionResultSet } from "../input/recognition-schema";
import type { EngineeringCapabilityRegistry } from "./capabilities";
import type { AdapterQualificationRecord, CivilExpertDecision } from "./expert-decision";
import { decideCivilAnalysisFromEvidenceDocument, selectQualifiedNumericalPolicy } from "./expert-decision";
import {
  createEvidenceDocumentFromRecognition,
  type EvidenceDocument,
} from "./evidence-document";
import {
  approveEngineeringModelDraft,
  createEngineeringModelDraft,
  type DraftConflict,
  type DraftQuestion,
  type EngineeringModelDraft,
  type EngineeringModelDraftApprovalResult,
} from "./engineering-model-draft";
import type { AnalysisExecutionOptions, EngineeringModelDocument } from "./model";
import {
  buildSolverRequestFromApprovedDraft,
  type EngineeringModelSolverBridgeResult,
} from "./solver-request-bridge";
import type { CivilExpertPolicyRegistry } from "./expert-policy";

export type EngineeringReviewPreparation = Readonly<{
  evidenceDocument: EvidenceDocument;
  draft: EngineeringModelDraft;
}>;

/** Builds evidence and a review-only draft from exact source revisions. */
export function prepareEngineeringReview(options: {
  evidenceDocumentId: string;
  draftId: string;
  source: InputWorkspaceDocumentAny;
  recognitionResultSet: RecognitionResultSet;
  baseModel: EngineeringModelDocument | null;
  candidateModel: EngineeringModelDocument;
  evidenceByPath: Readonly<Record<string, readonly string[]>>;
  rationaleByPath?: Readonly<Record<string, string>>;
  questions?: readonly DraftQuestion[];
  conflicts?: readonly DraftConflict[];
  createdAt: string;
}): EngineeringReviewPreparation {
  const evidenceDocument = createEvidenceDocumentFromRecognition({
    id: options.evidenceDocumentId,
    resultSet: options.recognitionResultSet,
    source: options.source,
  });
  const draft = createEngineeringModelDraft({
    draftId: options.draftId,
    workspaceId: evidenceDocument.workspaceId,
    sourceRevisionId: evidenceDocument.sourceRevisionId,
    evidenceDocument,
    baseModel: options.baseModel,
    candidateModel: options.candidateModel,
    evidenceByPath: options.evidenceByPath,
    rationaleByPath: options.rationaleByPath,
    questions: options.questions,
    conflicts: options.conflicts,
    createdAt: options.createdAt,
  });
  return Object.freeze({ evidenceDocument, draft });
}

export type ApprovedSolverPreparationResult =
  | {
      status: "approval-required";
      approvalResult: EngineeringModelDraftApprovalResult;
    }
  | {
      status: "blocked";
      approvalResult: EngineeringModelDraftApprovalResult;
      expertDecision?: CivilExpertDecision;
      bridgeResult?: EngineeringModelSolverBridgeResult;
      reasons: readonly string[];
    }
  | {
      status: "ready-for-execution";
      approvalResult: Extract<EngineeringModelDraftApprovalResult, { status: "approved" }>;
      expertDecision: CivilExpertDecision;
      bridgeResult: Extract<EngineeringModelSolverBridgeResult, { status: "ready" }>;
    };

/**
 * Runs the full pre-execution gate. The solver is not invoked here.
 * All approvals and evidence must match the current workspace/model revisions.
 */
export function approveAndPrepareSolverRequest(options: {
  preparation: EngineeringReviewPreparation;
  currentSourceRevisionId: string;
  currentBaseModelRevisionId: string | null;
  approvedChangeIds: readonly string[];
  rejectedChangeIds?: readonly string[];
  reviewedAt: string;
  reviewedBy: "user" | "authorized_expert";
  capabilities: EngineeringCapabilityRegistry;
  qualifications?: readonly AdapterQualificationRecord[];
  requestId: string;
  execution: Omit<AnalysisExecutionOptions, "numericalSolver">;
  policyRegistry?: CivilExpertPolicyRegistry;
}): ApprovedSolverPreparationResult {
  const { preparation } = options;
  if (preparation.draft.evidenceDocumentId !== preparation.evidenceDocument.id
    || preparation.draft.workspaceId !== preparation.evidenceDocument.workspaceId
    || preparation.draft.sourceRevisionId !== preparation.evidenceDocument.sourceRevisionId) {
    return {
      status: "blocked",
      approvalResult: {
        status: "blocked",
        reason: "Evidence document and model draft identities do not match.",
        draft: preparation.draft,
      },
      reasons: ["evidence-document-and-model-draft-identity-mismatch"],
    };
  }

  const approvalResult = approveEngineeringModelDraft({
    draft: preparation.draft,
    currentSourceRevisionId: options.currentSourceRevisionId,
    currentBaseModelRevisionId: options.currentBaseModelRevisionId,
    approvedChangeIds: options.approvedChangeIds,
    rejectedChangeIds: options.rejectedChangeIds,
    reviewedAt: options.reviewedAt,
    reviewedBy: options.reviewedBy,
  });
  if (approvalResult.status === "stale" || approvalResult.status === "blocked"
    || approvalResult.status === "rejected") {
    return {
      status: "blocked",
      approvalResult,
      reasons: [approvalResult.status === "stale" || approvalResult.status === "blocked"
        ? approvalResult.reason
        : "engineering-model-draft-was-rejected"],
    };
  }
  if (approvalResult.status === "partially_approved") {
    return { status: "approval-required", approvalResult };
  }

  const numericalPolicy = selectQualifiedNumericalPolicy({
    model: approvalResult.approvedModel,
    capabilities: options.capabilities,
    qualifications: options.qualifications ?? [],
  });
  if (numericalPolicy.status !== "selected") {
    return {
      status: "blocked",
      approvalResult,
      reasons: [...numericalPolicy.reasons],
    };
  }
  const execution: AnalysisExecutionOptions = {
    ...options.execution,
    numericalSolver: numericalPolicy.selection.algorithm,
  };
  const expertDecision = decideCivilAnalysisFromEvidenceDocument({
    model: approvalResult.approvedModel,
    numericalPolicySelection: numericalPolicy.selection,
    capabilities: options.capabilities,
    qualifications: options.qualifications,
    evidenceDocument: preparation.evidenceDocument,
    ...(options.policyRegistry ? { policyRegistry: options.policyRegistry } : {}),
  });
  if (!expertDecision.executionPermitted || expertDecision.status !== "eligible-for-execution") {
    return {
      status: "blocked",
      approvalResult,
      expertDecision,
      reasons: [...expertDecision.reasons],
    };
  }

  const selectedAdapterId = expertDecision.executionEngine.selectedAdapterId;
  if (!selectedAdapterId) {
    return {
      status: "blocked",
      approvalResult,
      expertDecision,
      reasons: ["expert-decision-did-not-select-an-execution-adapter"],
    };
  }
  const bridgeResult = buildSolverRequestFromApprovedDraft({
    approvalResult,
    currentSourceRevisionId: options.currentSourceRevisionId,
    currentBaseModelRevisionId: options.currentBaseModelRevisionId,
    requestId: options.requestId,
    execution,
    capabilities: options.capabilities,
    expectedAdapterId: selectedAdapterId,
  });
  if (bridgeResult.status !== "ready") {
    return {
      status: "blocked",
      approvalResult,
      expertDecision,
      bridgeResult,
      reasons: [...bridgeResult.errors],
    };
  }

  return {
    status: "ready-for-execution",
    approvalResult,
    expertDecision,
    bridgeResult,
  };
}
