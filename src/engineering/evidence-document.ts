/**
 * Revision-bound evidence document built from validated recognition results.
 *
 * Observations, semantic interpretations and engineering facts remain
 * separate. This adapter never infers geometry, units, loads or supports.
 */
import {
  validateRecognitionResultSet,
  type RecognitionEvidenceReference,
  type RecognitionHypothesis,
  type RecognitionResultSet,
  type RecognitionValue,
} from "../input/recognition-schema";
import type { InputWorkspaceDocumentAny } from "../input/schema-v2";
import type { CivilExpertFact } from "./expert-policy";
import type { EngineeringEvidenceFact } from "./classification";

export const CIVIL_EVIDENCE_DOCUMENT_FORMAT = "CIVIL_EVIDENCE_DOCUMENT" as const;
export const CIVIL_EVIDENCE_DOCUMENT_VERSION = 1 as const;

export type EvidenceObservationStatus =
  | "unreviewed"
  | "accepted_observation"
  | "rejected"
  | "superseded";

export type SemanticInterpretationStatus =
  | "candidate"
  | "needs_clarification"
  | "accepted"
  | "rejected"
  | "superseded";

export type EvidenceRecord = Readonly<{
  evidenceId: string;
  sourceRevisionId: string;
  sourceRefs: readonly RecognitionEvidenceReference[];
  kind: RecognitionHypothesis["kind"];
  rawPayloadRef: string;
  extractedPayload: RecognitionValue;
  extractor: RecognitionResultSet["engine"];
  confidence: number;
  confidenceCalibration: RecognitionHypothesis["confidenceCalibration"];
  observedAt: string;
  status: EvidenceObservationStatus;
}>;

export type EvidenceSemanticInterpretation = Readonly<{
  interpretationId: string;
  hypothesisId: string;
  targetConcept: string;
  candidateValue?: string | number | boolean;
  evidenceIds: readonly string[];
  alternativeValues: readonly Readonly<{
    value: RecognitionValue;
    confidence: number;
    rationale?: string;
  }>[];
  status: SemanticInterpretationStatus;
  rationale: string;
  reviewedAt?: string;
  reviewedBy?: "user" | "deterministic-rule" | "expert-review";
}>;

export type EvidenceConflict = Readonly<{
  conflictId: string;
  hypothesisIds: readonly string[];
  resolution: "unresolved";
  reason: "recognition-hypotheses-declare-conflict";
}>;

export type EvidenceDocument = Readonly<{
  format: typeof CIVIL_EVIDENCE_DOCUMENT_FORMAT;
  schemaVersion: typeof CIVIL_EVIDENCE_DOCUMENT_VERSION;
  id: string;
  workspaceId: string;
  sourceRevisionId: string;
  recognitionResultSetId: string;
  createdAt: string;
  engine: RecognitionResultSet["engine"];
  records: readonly EvidenceRecord[];
  interpretations: readonly EvidenceSemanticInterpretation[];
  conflicts: readonly EvidenceConflict[];
}>;

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const observationStatus = (state: RecognitionHypothesis["reviewState"]): EvidenceObservationStatus => {
  if (state === "confirmed") return "accepted_observation";
  if (state === "rejected") return "rejected";
  return "unreviewed";
};

function interpretationStatus(
  hypothesis: RecognitionHypothesis,
  conflictedIds: ReadonlySet<string>,
): SemanticInterpretationStatus {
  const state = hypothesis.semanticAssessment?.state;
  if (state === "rejected" || hypothesis.reviewState === "rejected") return "rejected";
  if (conflictedIds.has(hypothesis.id) || (hypothesis.conflictsWith?.length ?? 0) > 0) {
    return "needs_clarification";
  }
  if (state === "confirmed" && hypothesis.reviewState === "confirmed") return "accepted";
  return "candidate";
}

/**
 * Validates recognition against the exact source workspace revision before
 * creating a detached evidence document. No stale or dangling reference passes.
 */
export function createEvidenceDocumentFromRecognition(options: {
  id: string;
  resultSet: RecognitionResultSet;
  source: InputWorkspaceDocumentAny;
}): EvidenceDocument {
  const { id, resultSet, source } = options;
  if (!nonEmpty(id)) throw new Error("Evidence document ID is required.");
  const issues = validateRecognitionResultSet(resultSet, source);
  const errors = issues.filter(issue => issue.severity === "error");
  if (errors.length) {
    throw new Error("Recognition result set is not valid for this source revision: "
      + errors.map(issue => issue.code).join(", "));
  }

  const records: EvidenceRecord[] = resultSet.hypotheses.map(hypothesis => ({
    evidenceId: hypothesis.id,
    sourceRevisionId: resultSet.inputRevisionId,
    sourceRefs: hypothesis.evidence.map(reference => structuredClone(reference)),
    kind: hypothesis.kind,
    rawPayloadRef: `recognition-result:${resultSet.id}/hypothesis:${hypothesis.id}`,
    extractedPayload: structuredClone(hypothesis.value),
    extractor: { ...resultSet.engine },
    confidence: hypothesis.confidence,
    confidenceCalibration: hypothesis.confidenceCalibration,
    observedAt: resultSet.createdAt,
    status: observationStatus(hypothesis.reviewState),
  }));

  const conflictedIds = new Set(resultSet.hypotheses.flatMap(hypothesis => [
    ...(hypothesis.conflictsWith ?? []),
    ...((hypothesis.conflictsWith?.length ?? 0) > 0 ? [hypothesis.id] : []),
  ]));
  const interpretations: EvidenceSemanticInterpretation[] = resultSet.hypotheses.flatMap(hypothesis => {
    const assessment = hypothesis.semanticAssessment;
    if (!assessment) return [];
    return [{
      interpretationId: `${resultSet.id}:semantic:${hypothesis.id}`,
      hypothesisId: hypothesis.id,
      targetConcept: assessment.engineeringFactKind ?? assessment.meaning,
      ...(assessment.engineeringFactValue !== undefined
        ? { candidateValue: assessment.engineeringFactValue }
        : {}),
      evidenceIds: [hypothesis.id],
      alternativeValues: (hypothesis.alternatives ?? []).map(alternative => ({
        value: structuredClone(alternative.value),
        confidence: alternative.confidence,
        ...(alternative.note !== undefined ? { rationale: alternative.note } : {}),
      })),
      status: interpretationStatus(hypothesis, conflictedIds),
      rationale: assessment.rationale ?? assessment.meaning,
      ...(assessment.reviewedAt !== undefined ? { reviewedAt: assessment.reviewedAt } : {}),
      ...(assessment.reviewedBy !== undefined ? { reviewedBy: assessment.reviewedBy } : {}),
    }];
  });

  const byId = new Map(resultSet.hypotheses.map(hypothesis => [hypothesis.id, hypothesis]));
  const conflicts: EvidenceConflict[] = [];
  const seenConflicts = new Set<string>();
  for (const hypothesis of resultSet.hypotheses) {
    for (const otherId of hypothesis.conflictsWith ?? []) {
      if (!byId.has(otherId)) continue;
      const pair = [hypothesis.id, otherId].sort();
      const key = pair.join("|");
      if (seenConflicts.has(key)) continue;
      seenConflicts.add(key);
      conflicts.push({
        conflictId: `${resultSet.id}:conflict:${pair[0]}:${pair[1]}`,
        hypothesisIds: pair,
        resolution: "unresolved",
        reason: "recognition-hypotheses-declare-conflict",
      });
    }
  }

  return deepFreeze({
    format: CIVIL_EVIDENCE_DOCUMENT_FORMAT,
    schemaVersion: CIVIL_EVIDENCE_DOCUMENT_VERSION,
    id,
    workspaceId: resultSet.workspaceId,
    sourceRevisionId: resultSet.inputRevisionId,
    recognitionResultSetId: resultSet.id,
    createdAt: resultSet.createdAt,
    engine: { ...resultSet.engine },
    records,
    interpretations,
    conflicts,
  });
}

/** Only explicitly accepted semantic interpretations become expert facts. */
export function createCivilExpertFactsFromEvidenceDocument(
  document: EvidenceDocument,
  decisionRevisionId = document.sourceRevisionId,
): CivilExpertFact[] {
  if (document.format !== CIVIL_EVIDENCE_DOCUMENT_FORMAT
    || document.schemaVersion !== CIVIL_EVIDENCE_DOCUMENT_VERSION
    || !nonEmpty(document.workspaceId) || !nonEmpty(document.sourceRevisionId)
    || !nonEmpty(decisionRevisionId)) {
    throw new Error("Unsupported or malformed evidence document.");
  }
  const recordIds = new Set(document.records.map(record => record.evidenceId));
  return document.interpretations.flatMap(interpretation => {
    if (interpretation.status !== "accepted"
      || interpretation.candidateValue === undefined
      || !nonEmpty(interpretation.targetConcept)
      || !interpretation.reviewedAt
      || !Number.isFinite(Date.parse(interpretation.reviewedAt))
      || !interpretation.reviewedBy
      || interpretation.evidenceIds.length === 0
      || interpretation.evidenceIds.some(id => !recordIds.has(id))) return [];
    return [{
      id: interpretation.interpretationId,
      kind: interpretation.targetConcept,
      value: interpretation.candidateValue,
      epistemicStatus: "confirmed" as const,
      sourceRevisionId: decisionRevisionId,
      sourceRef: `evidence-document:${document.id}/source-revision:${document.sourceRevisionId}/interpretation:${interpretation.interpretationId}`,
    }];
  });
}

/** Compatibility adapter for the existing capability classifier. */
export function createEngineeringEvidenceFactsFromEvidenceDocument(
  document: EvidenceDocument,
): EngineeringEvidenceFact[] {
  return createCivilExpertFactsFromEvidenceDocument(document).map(fact => ({
    id: fact.id,
    kind: fact.kind,
    value: fact.value,
    confirmed: true,
  }));
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}
