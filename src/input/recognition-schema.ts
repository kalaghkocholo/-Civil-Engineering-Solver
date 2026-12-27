/**
 * Solver-neutral recognition result contract.
 *
 * Recognition is an interpretation layer over an immutable input-workspace
 * revision. It never mutates the source canvas or creates solver-ready data.
 */
import type { InputWorkspaceDocumentAny } from "./schema-v2";

export const RECOGNITION_RESULT_FORMAT = "CIVIL_RECOGNITION_RESULTS" as const;
export const RECOGNITION_RESULT_SCHEMA_VERSION = 1 as const;
export const MAX_RECOGNITION_RESULT_JSON_BYTES = 10 * 1024 * 1024;

export type RecognitionReviewState = "proposed" | "needs_review" | "confirmed" | "rejected";
export type RecognitionKind =
  | "text"
  | "number"
  | "formula"
  | "point"
  | "line"
  | "shape"
  | "symbol"
  | "diagram"
  | "table"
  | "graph"
  | "relationship"
  | "unknown";

export type RecognitionValue =
  | { kind: "text"; text: string }
  | { kind: "number"; value: number; unit?: string }
  | { kind: "formula"; latex: string }
  | { kind: "point"; x: number; y: number; coordinateSpace: "logical-canvas" }
  | { kind: "line"; points: Array<{ x: number; y: number }>; coordinateSpace: "logical-canvas" }
  | { kind: "shape"; shape: "rectangle" | "circle" | "polygon" | "unknown"; points: Array<{ x: number; y: number }>; coordinateSpace: "logical-canvas" }
  | { kind: "symbol"; symbol: string; parameters?: Record<string, string | number | boolean> }
  | { kind: "table"; rows: string[][] }
  | { kind: "graph"; description: string; data?: Array<{ x: number | string; y: number | string }> }
  | { kind: "relationship"; relation: string; targetHypothesisIds: string[] }
  | { kind: "unknown"; description?: string };

export type RecognitionEvidenceReference =
  | { kind: "canvas-item"; itemId: string }
  | { kind: "stroke-range"; itemId: string; startPointIndex: number; endPointIndex: number }
  | { kind: "text-range"; itemId: string; startChar: number; endChar: number }
  | { kind: "asset"; assetId: string }
  | {
      kind: "asset-region";
      assetId: string;
      /** Optional PDF page; omitted for raster images. */
      pageIndex?: number;
      /** Polygon normalized to [0,1] in the original image/page frame. */
      polygon: Array<{ u: number; v: number }>;
      sourceRegionId?: string;
    };

export type RecognitionAlternative = {
  value: RecognitionValue;
  confidence: number;
  note?: string;
};

export type RecognitionSemanticAssessment = {
  state: "not-reviewed" | "candidate" | "confirmed" | "rejected";
  meaning: string;
  engineeringFactKind?: string;
  engineeringFactValue?: string | number | boolean;
  relatedEntityIds: string[];
  reviewedAt?: string;
  reviewedBy?: "user" | "deterministic-rule" | "expert-review";
  rationale?: string;
};

export type RecognitionHypothesis = {
  id: string;
  kind: RecognitionKind;
  value: RecognitionValue;
  /** Confidence is only a ranking signal unless explicitly calibrated. */
  confidence: number;
  confidenceCalibration: "uncalibrated" | "calibrated";
  reviewState: RecognitionReviewState;
  /**
   * Separate approval of engineering meaning. A user confirming OCR/text
   * recognition alone must never confirm the underlying engineering fact.
   */
  semanticAssessment?: RecognitionSemanticAssessment;
  evidence: RecognitionEvidenceReference[];
  alternatives?: RecognitionAlternative[];
  /** IDs of other hypotheses that may describe the same source evidence incompatibly. */
  conflictsWith?: string[];
  createdAt: string;
};

export type RecognitionEngine = {
  provider: string;
  model: string;
  version: string;
  method: "ocr" | "vision" | "heuristic" | "manual" | "hybrid";
};

export type RecognitionResultSet = {
  format: typeof RECOGNITION_RESULT_FORMAT;
  schemaVersion: typeof RECOGNITION_RESULT_SCHEMA_VERSION;
  id: string;
  workspaceId: string;
  /** Recognition is bound to this exact source revision; it never overwrites it. */
  inputRevisionId: string;
  createdAt: string;
  engine: RecognitionEngine;
  hypotheses: RecognitionHypothesis[];
};

export type RecognitionValidationIssue = {
  code: string;
  severity: "error" | "warning";
  message: string;
  hypothesisId?: string;
  evidenceIndex?: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const validDate = (value: unknown): value is string =>
  nonEmpty(value) && Number.isFinite(Date.parse(value));
const reviewStates = new Set<RecognitionReviewState>(["proposed", "needs_review", "confirmed", "rejected"]);
const recognitionKinds = new Set<RecognitionKind>([
  "text", "number", "formula", "point", "line", "shape", "symbol",
  "diagram", "table", "graph", "relationship", "unknown",
]);

function validateValue(value: unknown): boolean {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "text": return typeof value.text === "string";
    case "number": return finite(value.value) && (value.unit === undefined || typeof value.unit === "string");
    case "formula": return typeof value.latex === "string";
    case "point":
      return finite(value.x) && finite(value.y) && value.coordinateSpace === "logical-canvas";
    case "line":
      return value.coordinateSpace === "logical-canvas" && Array.isArray(value.points)
        && value.points.length >= 2 && value.points.every(point => isRecord(point) && finite(point.x) && finite(point.y));
    case "shape":
      return ["rectangle", "circle", "polygon", "unknown"].includes(String(value.shape))
        && value.coordinateSpace === "logical-canvas" && Array.isArray(value.points)
        && value.points.every(point => isRecord(point) && finite(point.x) && finite(point.y));
    case "symbol":
      return nonEmpty(value.symbol) && (value.parameters === undefined || isRecord(value.parameters));
    case "table":
      return Array.isArray(value.rows) && value.rows.every(row => Array.isArray(row) && row.every(cell => typeof cell === "string"));
    case "graph":
      return nonEmpty(value.description) && (value.data === undefined || (Array.isArray(value.data)
        && value.data.every(point => isRecord(point)
          && (finite(point.x) || typeof point.x === "string")
          && (finite(point.y) || typeof point.y === "string"))));
    case "relationship":
      return nonEmpty(value.relation) && Array.isArray(value.targetHypothesisIds)
        && value.targetHypothesisIds.every(nonEmpty);
    case "unknown": return value.description === undefined || typeof value.description === "string";
    default: return false;
  }
}

function evidenceExists(
  evidence: unknown,
  document: InputWorkspaceDocumentAny,
): boolean {
  if (!isRecord(evidence) || !nonEmpty(evidence.kind)) return false;
  if (evidence.kind === "canvas-item") {
    return nonEmpty(evidence.itemId) && document.items.some(item => item.id === evidence.itemId);
  }
  if (evidence.kind === "stroke-range") {
    if (!nonEmpty(evidence.itemId) || !Number.isInteger(evidence.startPointIndex)
      || !Number.isInteger(evidence.endPointIndex)) return false;
    const item = document.items.find(candidate => candidate.id === evidence.itemId);
    return item?.kind === "stroke" && (evidence.startPointIndex as number) >= 0
      && (evidence.endPointIndex as number) > (evidence.startPointIndex as number)
      && (evidence.endPointIndex as number) < item.points.length;
  }
  if (evidence.kind === "text-range") {
    if (!nonEmpty(evidence.itemId) || !Number.isInteger(evidence.startChar)
      || !Number.isInteger(evidence.endChar)) return false;
    const item = document.items.find(candidate => candidate.id === evidence.itemId);
    return item?.kind === "text" && (evidence.startChar as number) >= 0
      && (evidence.endChar as number) > (evidence.startChar as number)
      && (evidence.endChar as number) <= item.text.length;
  }
  if (evidence.kind === "asset") {
    return nonEmpty(evidence.assetId) && document.assets.some(asset => asset.id === evidence.assetId);
  }
  if (evidence.kind === "asset-region") {
    if (!nonEmpty(evidence.assetId) || !document.assets.some(asset => asset.id === evidence.assetId)
      || !Array.isArray(evidence.polygon) || evidence.polygon.length < 3) return false;
    if (evidence.pageIndex !== undefined && (!Number.isInteger(evidence.pageIndex) || (evidence.pageIndex as number) < 0)) return false;
    if (!evidence.polygon.every(point => isRecord(point) && finite(point.u) && finite(point.v)
      && point.u >= 0 && point.u <= 1 && point.v >= 0 && point.v <= 1)) return false;
    if (evidence.sourceRegionId !== undefined) {
      if (document.schemaVersion !== 2 || !nonEmpty(evidence.sourceRegionId)
        || !document.sourceRegions.some(region => region.id === evidence.sourceRegionId && region.assetId === evidence.assetId)) return false;
    }
    return true;
  }
  return false;
}

/** Deterministic validation only; this function performs no OCR or semantic inference. */
export function validateRecognitionResultSet(
  value: unknown,
  source: InputWorkspaceDocumentAny,
): RecognitionValidationIssue[] {
  const issues: RecognitionValidationIssue[] = [];
  const add = (code: string, message: string, hypothesisId?: string, evidenceIndex?: number) =>
    issues.push({ code, severity: "error", message, ...(hypothesisId ? { hypothesisId } : {}), ...(evidenceIndex === undefined ? {} : { evidenceIndex }) });

  if (!isRecord(value)) return [{ code: "INVALID_RESULT_SET", severity: "error", message: "Recognition result set must be an object." }];
  if (value.format !== RECOGNITION_RESULT_FORMAT) add("INVALID_FORMAT", "Unsupported recognition result format.");
  if (value.schemaVersion !== RECOGNITION_RESULT_SCHEMA_VERSION) add("UNSUPPORTED_SCHEMA_VERSION", "Unsupported recognition result schema version.");
  if (!nonEmpty(value.id) || !nonEmpty(value.workspaceId) || !nonEmpty(value.inputRevisionId) || !validDate(value.createdAt)) {
    add("INVALID_RESULT_METADATA", "Result set requires IDs and a valid creation timestamp.");
  }
  if (value.workspaceId !== source.metadata.id || value.inputRevisionId !== source.revision.id) {
    add("SOURCE_REVISION_MISMATCH", "Recognition results must reference the exact source workspace and revision.");
  }
  const engine = value.engine;
  if (!isRecord(engine) || !nonEmpty(engine.provider) || !nonEmpty(engine.model) || !nonEmpty(engine.version)
    || !["ocr", "vision", "heuristic", "manual", "hybrid"].includes(String(engine.method))) {
    add("INVALID_RECOGNITION_ENGINE", "Recognition engine provider, model, version and method are required.");
  }
  if (!Array.isArray(value.hypotheses)) {
    add("INVALID_HYPOTHESES", "hypotheses must be an array.");
    return issues;
  }

  const ids = new Set<string>();
  const hypotheses = value.hypotheses.filter(isRecord);
  if (hypotheses.length !== value.hypotheses.length) {
    add("INVALID_HYPOTHESIS_ENTRY", "Every hypotheses entry must be an object.");
  }
  for (const hypothesis of hypotheses) {
    const id = nonEmpty(hypothesis.id) ? hypothesis.id : undefined;
    if (!id) add("INVALID_HYPOTHESIS_ID", "Every hypothesis requires a non-empty ID.");
    else if (ids.has(id)) add("DUPLICATE_HYPOTHESIS_ID", "Hypothesis IDs must be unique.", id);
    else ids.add(id);
    const kindMatchesValue = isRecord(hypothesis.value) && (
      hypothesis.kind === hypothesis.value.kind
      || (hypothesis.kind === "diagram" && ["line", "shape", "symbol", "unknown"].includes(String(hypothesis.value.kind)))
      || (hypothesis.kind === "unknown" && hypothesis.value.kind === "unknown")
    );
    if (!recognitionKinds.has(hypothesis.kind as RecognitionKind) || !validateValue(hypothesis.value) || !kindMatchesValue) {
      add("INVALID_HYPOTHESIS_VALUE", "Hypothesis kind must match its valid proposed value.", id);
    }
    if (!finite(hypothesis.confidence) || hypothesis.confidence < 0 || hypothesis.confidence > 1) {
      add("INVALID_CONFIDENCE", "Confidence must be a finite number in [0,1].", id);
    }
    if (hypothesis.confidenceCalibration !== "uncalibrated" && hypothesis.confidenceCalibration !== "calibrated") {
      add("INVALID_CONFIDENCE_CALIBRATION", "Confidence calibration state must be explicit.", id);
    }
    if (!reviewStates.has(hypothesis.reviewState as RecognitionReviewState)) {
      add("INVALID_REVIEW_STATE", "Hypothesis review state is invalid.", id);
    }
    if (hypothesis.semanticAssessment !== undefined) {
      const assessment = hypothesis.semanticAssessment;
      if (!isRecord(assessment)
        || !["not-reviewed", "candidate", "confirmed", "rejected"].includes(String(assessment.state))
        || !nonEmpty(assessment.meaning)
        || !Array.isArray(assessment.relatedEntityIds)
        || !assessment.relatedEntityIds.every(nonEmpty)
        || (assessment.engineeringFactKind !== undefined && !nonEmpty(assessment.engineeringFactKind))
        || (assessment.engineeringFactValue !== undefined
          && !(typeof assessment.engineeringFactValue === "string"
            || typeof assessment.engineeringFactValue === "boolean"
            || finite(assessment.engineeringFactValue)))
        || ((assessment.engineeringFactKind === undefined) !== (assessment.engineeringFactValue === undefined))
        || (assessment.reviewedAt !== undefined && !validDate(assessment.reviewedAt))
        || (assessment.reviewedBy !== undefined
          && !["user", "deterministic-rule", "expert-review"].includes(String(assessment.reviewedBy)))
        || (assessment.rationale !== undefined && typeof assessment.rationale !== "string")
        || (assessment.state === "confirmed" && (!validDate(assessment.reviewedAt)
          || !["user", "deterministic-rule", "expert-review"].includes(String(assessment.reviewedBy))))) {
        add("INVALID_SEMANTIC_ASSESSMENT", "Semantic assessment is malformed or lacks reviewer provenance.", id);
      }
    }
    if (!validDate(hypothesis.createdAt)) add("INVALID_HYPOTHESIS_TIMESTAMP", "Hypothesis timestamp is invalid.", id);
    if (!Array.isArray(hypothesis.evidence) || hypothesis.evidence.length === 0) {
      add("MISSING_EVIDENCE", "Every hypothesis must cite at least one source evidence reference.", id);
    } else {
      hypothesis.evidence.forEach((reference, index) => {
        if (!evidenceExists(reference, source)) add("INVALID_EVIDENCE_REFERENCE", "Evidence reference does not resolve in the source workspace revision.", id, index);
      });
    }
    if (hypothesis.alternatives !== undefined) {
      if (!Array.isArray(hypothesis.alternatives)) add("INVALID_ALTERNATIVES", "Alternatives must be an array.", id);
      else hypothesis.alternatives.forEach((alternative, index) => {
        if (!isRecord(alternative) || !validateValue(alternative.value) || !finite(alternative.confidence)
          || alternative.confidence < 0 || alternative.confidence > 1
          || (alternative.note !== undefined && typeof alternative.note !== "string")) {
          add("INVALID_ALTERNATIVE", "Alternative value and confidence are invalid.", id, index);
        }
      });
    }
    if (hypothesis.conflictsWith !== undefined
      && (!Array.isArray(hypothesis.conflictsWith) || !hypothesis.conflictsWith.every(nonEmpty))) {
      add("INVALID_CONFLICT_REFERENCES", "conflictsWith must contain non-empty hypothesis IDs.", id);
    }
  }

  for (const hypothesis of hypotheses) {
    if (Array.isArray(hypothesis.conflictsWith)) {
      for (const conflictId of hypothesis.conflictsWith) {
        if (conflictId === hypothesis.id || !ids.has(String(conflictId))) {
          add("DANGLING_CONFLICT_REFERENCE", "Conflict references must point to a different hypothesis in this result set.", nonEmpty(hypothesis.id) ? hypothesis.id : undefined);
        }
      }
    }
    if (isRecord(hypothesis.value) && hypothesis.value.kind === "relationship"
      && Array.isArray(hypothesis.value.targetHypothesisIds)) {
      for (const targetId of hypothesis.value.targetHypothesisIds) {
        if (targetId === hypothesis.id || !ids.has(String(targetId))) {
          add("DANGLING_RELATIONSHIP_TARGET", "Relationship targets must reference another hypothesis in this result set.", nonEmpty(hypothesis.id) ? hypothesis.id : undefined);
        }
      }
    }
  }

  return issues;
}

export function parseRecognitionResultSetJson(
  sourceJson: string,
  source: InputWorkspaceDocumentAny,
): RecognitionResultSet {
  if (new TextEncoder().encode(sourceJson).byteLength > MAX_RECOGNITION_RESULT_JSON_BYTES) {
    throw new Error("Recognition result JSON exceeds the 10 MB limit.");
  }
  let value: unknown;
  try {
    value = JSON.parse(sourceJson);
  } catch {
    throw new Error("Recognition result is not valid JSON.");
  }
  const issues = validateRecognitionResultSet(value, source);
  if (issues.some(issue => issue.severity === "error")) {
    throw new Error("Invalid recognition result set: " + issues.map(issue => issue.code).join(", ") + ".");
  }
  return value as RecognitionResultSet;
}
