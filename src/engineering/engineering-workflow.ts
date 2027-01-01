/**
 * Cross-chapter engineering workflow coordinator.
 *
 * The coordinator joins revision-bound evidence, field-level model approval,
 * the four-layer expert decision and the lossless SolverRequest bridge.
 * It prepares a request but never starts a solver.
 */
import type { InputWorkspaceDocumentAny } from "../input/schema-v2";
import {
  appendAnalysisDossierEventLocally,
  appendAnalysisDossierEventsLocally,
  createAnalysisDossierLocally,
  loadAnalysisDossierLocally,
  type AnalysisDossierEventInput,
} from "./analysis-dossier-storage";
import { createAnalysisDossier, type AnalysisDossier, type DossierJson } from "./analysis-dossier";
import { sha256CanonicalJson } from "./canonical-json";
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
import type { SolverRequest, SolverResultEnvelope } from "../fem/solver-contract";
import { TRUSS_CONDITION_RAW_WARN } from "../solver";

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


/** Atomically stores the evidence snapshot and all semantic proposals locally. */
export async function persistEngineeringReviewLocally(options: {
  projectId: string;
  dossierId: string;
  expectedHeadSequence: number;
  eventIdPrefix: string;
  occurredAt: string;
  preparation: EngineeringReviewPreparation;
}): Promise<AnalysisDossier> {
  const dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier) throw new Error("Analysis dossier does not exist in local storage.");
  if (dossier.projectId !== options.projectId) throw new Error("Analysis dossier belongs to another project.");
  if (dossier.headSequence !== options.expectedHeadSequence) {
    throw new Error("Analysis dossier changed; reload before storing this engineering review.");
  }
  if (!options.eventIdPrefix.trim()) throw new Error("A stable event ID prefix is required.");
  const document = options.preparation.evidenceDocument;
  const snapshot = JSON.parse(JSON.stringify(document)) as DossierJson;
  const events: AnalysisDossierEventInput[] = [{
    eventId: `${options.eventIdPrefix}:evidence`,
    kind: "evidence-recorded",
    occurredAt: options.occurredAt,
    sourceRevisionId: document.sourceRevisionId,
    scenarioId: null,
    payload: {
      evidenceDocumentId: document.id,
      recognitionResultSetId: document.recognitionResultSetId,
      workspaceId: document.workspaceId,
      sourceRevisionId: document.sourceRevisionId,
      recordCount: document.records.length,
      interpretationCount: document.interpretations.length,
      snapshot,
    },
  }];
  for (const interpretation of document.interpretations) {
    if (interpretation.candidateValue === undefined || interpretation.status === "rejected") continue;
    events.push({
      eventId: `${options.eventIdPrefix}:fact:${encodeURIComponent(interpretation.interpretationId)}`,
      kind: "fact-proposed",
      occurredAt: options.occurredAt,
      sourceRevisionId: document.sourceRevisionId,
      scenarioId: null,
      payload: {
        factId: interpretation.interpretationId,
        kind: interpretation.targetConcept,
        value: interpretation.candidateValue,
        evidenceIds: [...interpretation.evidenceIds],
      },
    });
  }
  return appendAnalysisDossierEventsLocally(
    options.dossierId,
    options.expectedHeadSequence,
    events,
  );
}

/** Persists approved model, validation and expert decision as one local event batch. */
export async function persistApprovedDecisionLocally(options: {
  projectId: string;
  dossierId: string;
  expectedHeadSequence: number;
  eventIdPrefix: string;
  occurredAt: string;
  result: Extract<ApprovedSolverPreparationResult, { status: "ready-for-execution" }>;
}): Promise<AnalysisDossier> {
  const dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier) throw new Error("Analysis dossier does not exist in local storage.");
  if (dossier.projectId !== options.projectId) throw new Error("Analysis dossier belongs to another project.");
  if (dossier.headSequence !== options.expectedHeadSequence) {
    throw new Error("Analysis dossier changed; reload before storing the approved model.");
  }
  if (!options.eventIdPrefix.trim()) throw new Error("A stable event ID prefix is required.");
  const { approvalResult, expertDecision } = options.result;
  const model = approvalResult.approvedModel;
  const policyDecision = expertDecision.expertPolicyDecision;
  if (!policyDecision || expertDecision.status !== "eligible-for-execution") {
    throw new Error("Only a complete expert-qualified decision can be persisted as approved.");
  }
  const canonicalModelHash = await sha256CanonicalJson(model);
  const evidenceIds = [...new Set(Object.values(policyDecision.layers)
    .flatMap(layer => layer.evidenceIds))].sort();
  if (!evidenceIds.length) throw new Error("Approved expert decision has no evidence lineage.");
  const sourceRevisionId = approvalResult.draft.sourceRevisionId;
  const events: AnalysisDossierEventInput[] = [
    {
      eventId: `${options.eventIdPrefix}:model-revision`,
      kind: "model-revision-created",
      occurredAt: options.occurredAt,
      sourceRevisionId,
      scenarioId: null,
      payload: {
        modelRevisionId: model.revision.id,
        canonicalModelHash,
        parentModelRevisionId: approvalResult.draft.baseModelRevisionId,
        draftId: approvalResult.draft.draftId,
        approvedChangeIds: [...approvalResult.approval.approvedChangeIds],
      },
    },
    {
      eventId: `${options.eventIdPrefix}:validation`,
      kind: "validation-completed",
      occurredAt: options.occurredAt,
      sourceRevisionId,
      scenarioId: null,
      payload: {
        validationId: `${options.eventIdPrefix}:validation`,
        modelRevisionId: model.revision.id,
        canonicalModelHash,
        validationStatus: "passed",
        validator: "EngineeringCodecRegistry+SemanticValidatorRegistry",
      },
    },
    {
      eventId: `${options.eventIdPrefix}:expert-decision`,
      kind: "expert-decision-recorded",
      occurredAt: options.occurredAt,
      sourceRevisionId,
      scenarioId: null,
      payload: {
        decisionId: `${options.eventIdPrefix}:expert-decision`,
        modelRevisionId: model.revision.id,
        policyVersion: policyDecision.ruleSetVersion,
        decisionStatus: expertDecision.status,
        evidenceIds,
        selectedAdapterId: expertDecision.executionEngine.selectedAdapterId,
        qualificationRecordId: expertDecision.executionEngine.qualificationRecordId,
      },
    },
  ];
  return appendAnalysisDossierEventsLocally(
    options.dossierId,
    options.expectedHeadSequence,
    events,
  );
}

/** Explicit user/expert confirmation is the only route into confirmed project memory. */
export async function confirmProjectFactLocally(options: {
  projectId: string;
  dossierId: string;
  expectedHeadSequence: number;
  eventId: string;
  sourceRevisionId: string;
  occurredAt: string;
  factId: string;
  kind: string;
  value: string | number | boolean;
  evidenceIds: readonly string[];
  confirmedBy: "user" | "authorized_expert";
}): Promise<AnalysisDossier> {
  const dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier || dossier.projectId !== options.projectId) {
    throw new Error("The requested project dossier is unavailable.");
  }
  return appendAnalysisDossierEventLocally(options.dossierId, options.expectedHeadSequence, {
    eventId: options.eventId,
    kind: "fact-confirmed",
    occurredAt: options.occurredAt,
    sourceRevisionId: options.sourceRevisionId,
    scenarioId: null,
    payload: {
      factId: options.factId,
      kind: options.kind,
      value: options.value,
      evidenceIds: [...options.evidenceIds],
      confirmedBy: options.confirmedBy,
      confirmedAt: options.occurredAt,
    },
  });
}

/** Rejection appends a superseding event; it never deletes the original fact. */
export async function rejectProjectFactLocally(options: {
  projectId: string;
  dossierId: string;
  expectedHeadSequence: number;
  eventId: string;
  sourceRevisionId: string;
  occurredAt: string;
  factId: string;
  reason: string;
  evidenceIds: readonly string[];
}): Promise<AnalysisDossier> {
  const dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier || dossier.projectId !== options.projectId) {
    throw new Error("The requested project dossier is unavailable.");
  }
  return appendAnalysisDossierEventLocally(options.dossierId, options.expectedHeadSequence, {
    eventId: options.eventId,
    kind: "fact-rejected",
    occurredAt: options.occurredAt,
    sourceRevisionId: options.sourceRevisionId,
    scenarioId: null,
    payload: {
      factId: options.factId,
      reason: options.reason,
      evidenceIds: [...options.evidenceIds],
    },
  });
}

/**
 * Persists validated recognition evidence before any engineering-model draft
 * exists. Only semantic interpretations explicitly marked as accepted by the
 * EvidenceDocument adapter become fact proposals; candidate interpretations
 * remain reviewable and never enter confirmed project memory automatically.
 */
export async function persistRecognitionEvidenceLocally(options: {
  projectId: string;
  dossierId: string;
  expectedHeadSequence: number;
  eventIdPrefix: string;
  occurredAt: string;
  evidenceDocument: EvidenceDocument;
}): Promise<AnalysisDossier> {
  const dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier) throw new Error("Analysis dossier does not exist in local storage.");
  if (dossier.projectId !== options.projectId || dossier.projectId !== options.evidenceDocument.workspaceId) {
    throw new Error("Recognition evidence belongs to another project.");
  }
  if (dossier.headSequence !== options.expectedHeadSequence) {
    throw new Error("Analysis dossier changed; reload before storing recognition evidence.");
  }
  if (!options.eventIdPrefix.trim()) throw new Error("A stable event ID prefix is required.");
  const document = options.evidenceDocument;
  const alreadyRecorded = dossier.events.some(event => event.kind === "evidence-recorded"
    && event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
    && (event.payload as Record<string, unknown>).evidenceDocumentId === document.id);
  if (alreadyRecorded) throw new Error("این سند شواهد قبلاً در پرونده ثبت شده است.");
  if (document.format !== "CIVIL_EVIDENCE_DOCUMENT" || document.schemaVersion !== 1
    || !document.id.trim() || !document.sourceRevisionId.trim()
    || document.records.some(record => record.sourceRevisionId !== document.sourceRevisionId)) {
    throw new Error("Recognition evidence document is malformed or mixes source revisions.");
  }
  const snapshot = JSON.parse(JSON.stringify(document)) as DossierJson;
  const events: AnalysisDossierEventInput[] = [{
    eventId: `${options.eventIdPrefix}:evidence`,
    kind: "evidence-recorded",
    occurredAt: options.occurredAt,
    sourceRevisionId: document.sourceRevisionId,
    scenarioId: null,
    payload: {
      evidenceDocumentId: document.id,
      recognitionResultSetId: document.recognitionResultSetId,
      workspaceId: document.workspaceId,
      sourceRevisionId: document.sourceRevisionId,
      recordCount: document.records.length,
      interpretationCount: document.interpretations.length,
      snapshot,
    },
  }];
  for (const interpretation of document.interpretations) {
    if (interpretation.candidateValue === undefined || interpretation.status === "rejected") continue;
    events.push({
      eventId: `${options.eventIdPrefix}:fact:${encodeURIComponent(interpretation.interpretationId)}`,
      kind: "fact-proposed",
      occurredAt: options.occurredAt,
      sourceRevisionId: document.sourceRevisionId,
      scenarioId: null,
      payload: {
        factId: interpretation.interpretationId,
        kind: interpretation.targetConcept,
        value: interpretation.candidateValue,
        evidenceIds: [...interpretation.evidenceIds],
      },
    });
  }
  return appendAnalysisDossierEventsLocally(
    options.dossierId,
    options.expectedHeadSequence,
    events,
  );
}



/**
 * Persists each truss execution through the append-only Analysis Dossier.
 * Local records are not tamper-evident and do not imply certification.
 */
export async function persistTrussRunProvenanceLocally(options: {
  projectId: string;
  dossierId: string;
  request: SolverRequest;
  envelope: SolverResultEnvelope;
  occurredAt: string;
  resultValidationOutcome: "passed" | "failed" | "not-run";
}): Promise<AnalysisDossier> {
  const { request, envelope } = options;
  if (request.model.analysis.elementFamily !== "truss-2d"
    || request.model.analysis.type !== "linear-static"
    || request.model.units !== "SI") {
    throw new Error("Truss run provenance accepts only the declared SI 2D linear-static truss request.");
  }
  const modelRevisionId = request.model.modelRevisionId;
  if (!modelRevisionId || envelope.requestId !== request.requestId
    || envelope.modelId !== request.model.modelId
    || envelope.modelRevisionId !== modelRevisionId) {
    throw new Error("Truss result identity does not match the exact solver request.");
  }
  if (!options.projectId.trim() || !options.dossierId.trim()
    || !Number.isFinite(Date.parse(options.occurredAt))) {
    throw new Error("Truss run provenance requires project/dossier identity and a valid timestamp.");
  }

  const solverDiagnostics = envelope.results?.solverDiagnostics;
  const condRaw = typeof solverDiagnostics?.conditionEstimate1Raw === "number"
    && Number.isFinite(solverDiagnostics.conditionEstimate1Raw) ? solverDiagnostics.conditionEstimate1Raw : null;
  const condScaled = typeof solverDiagnostics?.conditionEstimate1Scaled === "number"
    && Number.isFinite(solverDiagnostics.conditionEstimate1Scaled) ? solverDiagnostics.conditionEstimate1Scaled
    : typeof solverDiagnostics?.conditionEstimate1 === "number" && Number.isFinite(solverDiagnostics.conditionEstimate1)
      ? solverDiagnostics.conditionEstimate1 : null;
  const memberRatio = typeof solverDiagnostics?.maximumMemberDisplacementRatio === "number"
    && Number.isFinite(solverDiagnostics.maximumMemberDisplacementRatio)
      ? solverDiagnostics.maximumMemberDisplacementRatio : null;
  const displacementRatio = typeof solverDiagnostics?.maximumDisplacementOverShortestMember === "number"
    && Number.isFinite(solverDiagnostics.maximumDisplacementOverShortestMember)
      ? solverDiagnostics.maximumDisplacementOverShortestMember : null;
  const rawConditionStatus = condRaw === null ? "unavailable"
    : condRaw >= TRUSS_CONDITION_RAW_WARN ? "warning — extreme stiffness contrast (non-failing)" : "below-warning-threshold";
  const conditionStatus = condScaled === null ? "unavailable"
    : condScaled >= 1e12 ? "failure-threshold" : condScaled >= 1e8 ? "warning-threshold" : "below-warning-threshold";
  const physicalValidityStatus = memberRatio === null ? "unavailable"
    : memberRatio >= 1e-1 ? "failure-screen" : memberRatio >= 1e-2 ? "warning-screen" : "below-warning-screen";
  const solverRequestHash = await sha256CanonicalJson(request);
  const modelHash = await sha256CanonicalJson(request.model.model);

  let dossier = await loadAnalysisDossierLocally(options.dossierId);
  if (!dossier) {
    const empty = createAnalysisDossier({
      dossierId: options.dossierId,
      projectId: options.projectId,
      createdAt: options.occurredAt,
    });
    try { await createAnalysisDossierLocally(empty); }
    catch {
      // A concurrent tab may have created the same dossier; reload and validate it below.
    }
    dossier = await loadAnalysisDossierLocally(options.dossierId);
  }
  if (!dossier || dossier.projectId !== options.projectId) {
    throw new Error("The truss analysis dossier could not be created or belongs to another project.");
  }

  const runId = request.requestId;
  const resultSetId = "truss-result:" + runId;
  const eventPrefix = "truss-run:" + runId;
  const diagnosticsSnapshot = JSON.parse(JSON.stringify({
    envelopeDiagnostics: envelope.diagnostics,
    solverDiagnostics: solverDiagnostics ?? null,
  })) as DossierJson;
  const events: AnalysisDossierEventInput[] = [
    {
      eventId: eventPrefix + ":execution",
      kind: "solver-run-recorded",
      occurredAt: options.occurredAt,
      sourceRevisionId: modelRevisionId,
      scenarioId: null,
      payload: {
        runId,
        requestId: request.requestId,
        modelRevisionId,
        modelHash,
        solverRequestHash,
        engineId: envelope.engine.engineId,
        engineVersion: envelope.engine.engineVersion,
        engineBuildId: envelope.engine.engineVersion,
        formulation: "axial-only-2d-truss",
        algorithm: solverDiagnostics?.method ?? "not-run",
        units: "SI",
        analysisScope: "2D linear static; small-displacement linear-elastic; axial-only members; nodal force loads; Boolean zero-displacement restraints.",
        qualificationStatus: "experimental / not production-qualified",
        resultValidationOutcome: options.resultValidationOutcome,
        cond_raw: condRaw,
        cond_scaled: condScaled,
        rawConditioningStatus: rawConditionStatus,
        conditioningStatus: conditionStatus,
        r_member_max: memberRatio,
        r_u: displacementRatio,
        worstMemberId: solverDiagnostics?.criticalMemberId ?? null,
        physicalValidityStatus,
        diagnostics: diagnosticsSnapshot,
        executionStatus: envelope.status === "completed" ? "completed"
          : envelope.status === "cancelled" ? "cancelled" : "failed",
        resultSetId,
        timestamp: options.occurredAt,
      },
    },
  ];
  if (envelope.status === "completed" && envelope.results && options.resultValidationOutcome !== "not-run") {
    events.push({
      eventId: eventPrefix + ":validation",
      kind: "result-validation-completed",
      occurredAt: options.occurredAt,
      sourceRevisionId: modelRevisionId,
      scenarioId: null,
      payload: {
        runId,
        resultSetId,
        modelRevisionId,
        solverRequestHash,
        validationStatus: options.resultValidationOutcome,
        validationOutcome: options.resultValidationOutcome,
        qualificationStatus: "experimental / not production-qualified",
      },
    });
  }
  return appendAnalysisDossierEventsLocally(options.dossierId, dossier.headSequence, events);
}
