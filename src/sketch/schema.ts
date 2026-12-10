/**
 * Versioned, solver-neutral contracts for freehand sketch capture and review.
 *
 * Sketch geometry is deliberately separate from the canonical FEM domain model.
 * All engineering coordinates and physical quantities use SI units.
 */

export const SKETCH_SCHEMA_VERSION = 1 as const;
export const ENGINEERING_GRAPH_SCHEMA_VERSION = 1 as const;

export type Point2D = { x: number; y: number };

export type StrokePoint = Point2D & {
  /** Monotonic time from the start of this stroke, in milliseconds. */
  t: number;
  /** Normalized pen pressure when the device exposes it (0..1). */
  pressure?: number;
  /** Optional normalized pen/tilt angle in radians. */
  tiltX?: number;
  tiltY?: number;
};

export type Stroke = {
  id: string;
  points: StrokePoint[];
  pointer: "touch" | "pen" | "mouse" | "unknown";
  color: string;
  width: number;
  createdAt: string;
  /** Stable ordering within a document; independent of array reordering. */
  sequence: number;
  erased?: boolean;
};

export type SketchDocument = {
  schemaVersion: typeof SKETCH_SCHEMA_VERSION;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** World coordinates are SI metres; screen pixels are never persisted as model geometry. */
  coordinateSystem: { kind: "cartesian-2d"; unit: "m"; origin: Point2D; scale: number };
  strokes: Stroke[];
  /** Optional source raster for imported/photo sketches; capture-only documents omit it. */
  sourceImage?: { mimeType: string; width: number; height: number; dataUrl?: string };
};

export type ReviewState = "proposed" | "needs_review" | "confirmed" | "rejected";
export type RecognitionSource = "stroke-heuristic" | "vision-model" | "ocr" | "user";

export type RecognitionHypothesis = {
  id: string;
  targetEntityId: string;
  label: string;
  source: RecognitionSource;
  sourceModel: string;
  sourceVersion: string;
  /** Uncalibrated model score in [0,1]; never an engineering approval. */
  confidence: number;
  reviewState: ReviewState;
  evidenceStrokeIds: string[];
  alternatives?: Array<{ label: string; confidence: number }>;
};

export type EngineeringEntityKind =
  | "node"
  | "truss-member"
  | "point-load"
  | "distributed-load"
  | "moment-load"
  | "support"
  | "dimension"
  | "annotation";

export type EngineeringEntity = {
  id: string;
  kind: EngineeringEntityKind;
  label?: string;
  geometry: Point2D[]; // World coordinates in metres; dimensions/annotations may use anchor points.
  values?: Record<string, number | string | boolean>;
  units?: Record<string, string>;
  reviewState: ReviewState;
  provenance: { strokeIds: string[]; hypothesisIds: string[]; origin: "recognized" | "user-authored" };
};

export type EngineeringRelationKind =
  | "member-starts-at"
  | "member-ends-at"
  | "load-acts-at"
  | "load-acts-on"
  | "support-at"
  | "dimension-of"
  | "annotates";

export type EngineeringRelation = {
  id: string;
  kind: EngineeringRelationKind;
  fromEntityId: string;
  toEntityId: string;
  reviewState: ReviewState;
  provenance: { strokeIds: string[]; hypothesisIds: string[] };
};

export type EngineeringGraph = {
  schemaVersion: typeof ENGINEERING_GRAPH_SCHEMA_VERSION;
  id: string;
  units: "SI";
  entities: EngineeringEntity[];
  relations: EngineeringRelation[];
  hypotheses: RecognitionHypothesis[];
};

export type ValidationIssue = {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  entityId?: string;
  relationId?: string;
};

export type ModelApproval = {
  status: "unapproved" | "approved";
  approvedRevisionId?: string;
  approvedAt?: string;
  approvedBy?: string;
};

export type ModelRevision = {
  id: string;
  revision: number;
  parentRevisionId?: string;
  createdAt: string;
  graph: EngineeringGraph;
  validation: { status: "not-run" | "failed" | "passed"; issues: ValidationIssue[] };
  approval: ModelApproval;
};

export type SketchTraceabilityRow = {
  sketchConcept: string;
  entityKind: EngineeringEntityKind;
  relationKinds: EngineeringRelationKind[];
  canonicalDomainTypes: string[];
  solverPath: "truss-2d" | "cst-2d" | "q4-2d" | "not-yet-mapped";
  phase: "first-slice" | "later";
};

/** Explicit initial traceability; continuum loads/supports remain gated until mapped and tested. */
export const SKETCH_TRACEABILITY: readonly SketchTraceabilityRow[] = [
  { sketchConcept: "joint/node", entityKind: "node", relationKinds: [], canonicalDomainTypes: ["Node2D"], solverPath: "truss-2d", phase: "first-slice" },
  { sketchConcept: "straight axial member", entityKind: "truss-member", relationKinds: ["member-starts-at", "member-ends-at"], canonicalDomainTypes: ["TrussMember2D", "Truss2DModel"], solverPath: "truss-2d", phase: "first-slice" },
  { sketchConcept: "concentrated force", entityKind: "point-load", relationKinds: ["load-acts-at"], canonicalDomainTypes: ["NodalLoad2D"], solverPath: "truss-2d", phase: "first-slice" },
  { sketchConcept: "pinned/fixed translational restraint", entityKind: "support", relationKinds: ["support-at"], canonicalDomainTypes: ["NodalSupport2D"], solverPath: "truss-2d", phase: "first-slice" },
  { sketchConcept: "distributed traction", entityKind: "distributed-load", relationKinds: ["load-acts-on"], canonicalDomainTypes: ["PlaneStressEdgeTraction2D", "PlaneStressQ4EdgeTraction2D"], solverPath: "not-yet-mapped", phase: "later" },
  { sketchConcept: "continuum boundary/support", entityKind: "support", relationKinds: ["support-at"], canonicalDomainTypes: ["PlaneStressSupport2D"], solverPath: "not-yet-mapped", phase: "later" },
  { sketchConcept: "dimension", entityKind: "dimension", relationKinds: ["dimension-of"], canonicalDomainTypes: [], solverPath: "not-yet-mapped", phase: "later" },
] as const;

const isFinite = (value: number): boolean => Number.isFinite(value);
const nonEmpty = (value: string): boolean => value.trim().length > 0;
const uniqueIds = <T extends { id: string }>(items: T[], label: string, issues: ValidationIssue[]) => {
  const seen = new Set<string>();
  for (const item of items) {
    if (!nonEmpty(item.id)) issues.push({ code: "EMPTY_ID", severity: "error", message: `${label} has an empty ID.` });
    else if (seen.has(item.id)) issues.push({ code: "DUPLICATE_ID", severity: "error", message: `Duplicate ${label} ID: ${item.id}.` });
    seen.add(item.id);
  }
};

/** Deterministic, non-AI structural validation of the engineering graph. */
export function validateEngineeringGraph(graph: EngineeringGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (graph.schemaVersion !== ENGINEERING_GRAPH_SCHEMA_VERSION) {
    issues.push({ code: "UNSUPPORTED_GRAPH_VERSION", severity: "error", message: "Unsupported engineering graph schema version." });
  }
  if (graph.units !== "SI") issues.push({ code: "UNSUPPORTED_UNITS", severity: "error", message: "Engineering graph must use SI units." });
  uniqueIds(graph.entities, "entity", issues);
  uniqueIds(graph.relations, "relation", issues);
  uniqueIds(graph.hypotheses, "hypothesis", issues);

  const entities = new Map(graph.entities.map(entity => [entity.id, entity]));
  // A proposed recognition hypothesis keeps its target unconfirmed even if a stale entity flag says otherwise.
  const pendingHypothesisTargets = new Set(
    graph.hypotheses.filter(hypothesis => hypothesis.reviewState !== "confirmed").map(hypothesis => hypothesis.targetEntityId),
  );
  for (const entity of graph.entities) {
    if (!entity.geometry.every(point => isFinite(point.x) && isFinite(point.y))) {
      issues.push({ code: "NON_FINITE_GEOMETRY", severity: "error", entityId: entity.id, message: `Entity ${entity.id} contains non-finite coordinates.` });
    }
    if (entity.kind === "node" && entity.geometry.length !== 1) {
      issues.push({ code: "NODE_GEOMETRY", severity: "error", entityId: entity.id, message: `Node ${entity.id} must have exactly one coordinate.` });
    }
    if (entity.kind === "truss-member" && entity.geometry.length !== 2) {
      issues.push({ code: "MEMBER_GEOMETRY", severity: "error", entityId: entity.id, message: `Truss member ${entity.id} must have exactly two endpoints.` });
    }
    if (entity.reviewState === "rejected") {
      issues.push({ code: "REJECTED_ENTITY", severity: "error", entityId: entity.id, message: `Entity ${entity.id} was rejected and must be removed or replaced.` });
    } else if (entity.reviewState !== "confirmed" || pendingHypothesisTargets.has(entity.id)) {
      issues.push({ code: "ENTITY_REVIEW_REQUIRED", severity: "error", entityId: entity.id, message: `Entity ${entity.id} has not been confirmed by the user.` });
    }
    for (const strokeId of entity.provenance.strokeIds) {
      if (!nonEmpty(strokeId)) issues.push({ code: "INVALID_PROVENANCE", severity: "error", entityId: entity.id, message: `Entity ${entity.id} has invalid stroke provenance.` });
    }
  }

  for (const relation of graph.relations) {
    const from = entities.get(relation.fromEntityId);
    const to = entities.get(relation.toEntityId);
    if (!from || !to) {
      issues.push({ code: "DANGLING_RELATION", severity: "error", relationId: relation.id, message: `Relation ${relation.id} references a missing entity.` });
      continue;
    }
    if (relation.reviewState !== "confirmed") {
      issues.push({ code: "RELATION_REVIEW_REQUIRED", severity: "error", relationId: relation.id, message: `Relation ${relation.id} has not been confirmed by the user.` });
    }
    const valid =
      (relation.kind === "member-starts-at" && from.kind === "truss-member" && to.kind === "node") ||
      (relation.kind === "member-ends-at" && from.kind === "truss-member" && to.kind === "node") ||
      (relation.kind === "load-acts-at" && from.kind === "point-load" && to.kind === "node") ||
      (relation.kind === "load-acts-on" && from.kind === "distributed-load" && (to.kind === "truss-member" || to.kind === "annotation")) ||
      (relation.kind === "support-at" && from.kind === "support" && to.kind === "node") ||
      (relation.kind === "dimension-of" && from.kind === "dimension") ||
      (relation.kind === "annotates" && from.kind === "annotation");
    if (!valid) issues.push({ code: "RELATION_TYPE_MISMATCH", severity: "error", relationId: relation.id, message: `Relation ${relation.id} has incompatible entity types.` });
  }

  for (const hypothesis of graph.hypotheses) {
    if (!isFinite(hypothesis.confidence) || hypothesis.confidence < 0 || hypothesis.confidence > 1) {
      issues.push({ code: "INVALID_CONFIDENCE", severity: "error", entityId: hypothesis.targetEntityId, message: `Hypothesis ${hypothesis.id} confidence must be between 0 and 1.` });
    }
    if (!entities.has(hypothesis.targetEntityId)) {
      issues.push({ code: "HYPOTHESIS_TARGET_MISSING", severity: "error", message: `Hypothesis ${hypothesis.id} references a missing entity.` });
    }
    if (hypothesis.reviewState === "rejected") {
      issues.push({ code: "REJECTED_HYPOTHESIS", severity: "error", entityId: hypothesis.targetEntityId, message: `Hypothesis ${hypothesis.id} was rejected.` });
    }
  }
  return issues;
}

export function createModelRevision(input: Omit<ModelRevision, "validation" | "approval">): ModelRevision {
  const issues = validateEngineeringGraph(input.graph);
  return {
    ...input,
    validation: { status: issues.some(issue => issue.severity === "error") ? "failed" : "passed", issues },
    approval: { status: "unapproved" },
  };
}

/** Approval is bound to the exact immutable revision ID; confidence never bypasses review. */
export function approveModelRevision(
  revision: ModelRevision,
  approval: { approvedAt: string; approvedBy: string },
): ModelRevision {
  if (revision.validation.status !== "passed" || revision.validation.issues.some(issue => issue.severity === "error")) {
    throw new Error("Cannot approve a model revision that has not passed deterministic validation.");
  }
  if (!nonEmpty(approval.approvedAt) || !nonEmpty(approval.approvedBy)) {
    throw new Error("Approval timestamp and approving user are required.");
  }
  return { ...revision, approval: { status: "approved", approvedRevisionId: revision.id, ...approval } };
}

/** Any edited graph must be wrapped in a new revision; approval is never carried forward. */
export function reviseModel(previous: ModelRevision, nextGraph: EngineeringGraph, input: { id: string; createdAt: string }): ModelRevision {
  if (input.id === previous.id) throw new Error("An edited model must receive a new revision ID.");
  return createModelRevision({
    id: input.id,
    revision: previous.revision + 1,
    parentRevisionId: previous.id,
    createdAt: input.createdAt,
    graph: nextGraph,
  });
}

export function canSolveRevision(revision: ModelRevision): boolean {
  return revision.validation.status === "passed"
    && revision.approval.status === "approved"
    && revision.approval.approvedRevisionId === revision.id
    && !revision.validation.issues.some(issue => issue.severity === "error");
}


/** Validate raw capture independently from recognition and engineering-model validation. */
export function validateSketchDocument(document: SketchDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (document.schemaVersion !== SKETCH_SCHEMA_VERSION) {
    issues.push({ code: "UNSUPPORTED_SKETCH_VERSION", severity: "error", message: "Unsupported sketch document schema version." });
  }
  if (!nonEmpty(document.id) || !nonEmpty(document.title)) {
    issues.push({ code: "INVALID_SKETCH_METADATA", severity: "error", message: "Sketch ID and title are required." });
  }
  if (document.coordinateSystem.kind !== "cartesian-2d" || document.coordinateSystem.unit !== "m"
    || !isFinite(document.coordinateSystem.scale) || document.coordinateSystem.scale <= 0
    || !isFinite(document.coordinateSystem.origin.x) || !isFinite(document.coordinateSystem.origin.y)) {
    issues.push({ code: "INVALID_COORDINATE_SYSTEM", severity: "error", message: "Sketch coordinate system must be finite Cartesian SI coordinates with positive scale." });
  }
  uniqueIds(document.strokes, "stroke", issues);
  const sequences = new Set<number>();
  for (const stroke of document.strokes) {
    if (!Number.isInteger(stroke.sequence) || stroke.sequence < 0 || sequences.has(stroke.sequence)) {
      issues.push({ code: "INVALID_STROKE_SEQUENCE", severity: "error", message: `Stroke ${stroke.id} has a missing or duplicate sequence number.` });
    }
    sequences.add(stroke.sequence);
    if (!isFinite(stroke.width) || stroke.width <= 0 || stroke.points.length < 2) {
      issues.push({ code: "INVALID_STROKE", severity: "error", message: `Stroke ${stroke.id} must have positive width and at least two points.` });
    }
    let previousTime = -Infinity;
    for (const point of stroke.points) {
      if (![point.x, point.y, point.t].every(isFinite) || point.t < previousTime) {
        issues.push({ code: "INVALID_STROKE_POINT", severity: "error", message: `Stroke ${stroke.id} has non-finite coordinates/time or non-monotonic timestamps.` });
        break;
      }
      if (point.pressure !== undefined && (!isFinite(point.pressure) || point.pressure < 0 || point.pressure > 1)) {
        issues.push({ code: "INVALID_STROKE_PRESSURE", severity: "error", message: `Stroke ${stroke.id} pressure must be normalized to [0,1].` });
        break;
      }
      previousTime = point.t;
    }
  }
  return issues;
}
