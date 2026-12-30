/**
 * Field-level engineering model draft, provenance diff and explicit approval.
 *
 * The draft never mutates the base model. A candidate is promoted only after
 * every changed path is explicitly approved against the exact source/base
 * revisions and all structural/semantic validation passes.
 */
import {
  EngineeringCodecRegistry,
  createSemanticValidatorRegistry,
  type EngineeringModelDocument,
  type JsonValue,
} from "./model";
import type { EvidenceDocument } from "./evidence-document";

export const ENGINEERING_MODEL_DRAFT_FORMAT = "CIVIL_ENGINEERING_MODEL_DRAFT" as const;
export const ENGINEERING_MODEL_DRAFT_VERSION = 1 as const;

export type DraftQuestion = Readonly<{
  questionId: string;
  prompt: string;
  relatedEntityIds: readonly string[];
  blocking: boolean;
}>;

export type DraftConflict = Readonly<{
  conflictId: string;
  changedPaths: readonly string[];
  evidenceIds: readonly string[];
  severity: "blocking" | "major" | "minor" | "informational";
  status: "unresolved" | "resolved";
  resolutionNote?: string;
}>;

export type EngineeringModelDraftChange = Readonly<{
  changeId: string;
  path: string;
  beforePresent: boolean;
  beforeValue?: JsonValue;
  afterPresent: boolean;
  afterValue?: JsonValue;
  evidenceIds: readonly string[];
  rationale: string;
}>;

export type EngineeringModelDraft = Readonly<{
  format: typeof ENGINEERING_MODEL_DRAFT_FORMAT;
  schemaVersion: typeof ENGINEERING_MODEL_DRAFT_VERSION;
  draftId: string;
  workspaceId: string;
  sourceRevisionId: string;
  evidenceDocumentId: string;
  baseModelRevisionId: string | null;
  candidateModel: EngineeringModelDocument;
  changes: readonly EngineeringModelDraftChange[];
  questions: readonly DraftQuestion[];
  conflicts: readonly DraftConflict[];
  validationErrors: readonly string[];
  status: "blocked" | "needs_clarification" | "ready_for_review";
  createdAt: string;
}>;

export type EngineeringModelDraftApproval = Readonly<{
  draftId: string;
  sourceRevisionId: string;
  baseModelRevisionId: string | null;
  reviewedAt: string;
  reviewedBy: "user" | "authorized_expert";
  approvedChangeIds: readonly string[];
  rejectedChangeIds: readonly string[];
}>;

export type EngineeringModelDraftApprovalResult =
  | { status: "stale"; reason: string; draft: EngineeringModelDraft }
  | { status: "blocked"; reason: string; draft: EngineeringModelDraft }
  | { status: "rejected"; draft: EngineeringModelDraft; approval: EngineeringModelDraftApproval }
  | { status: "partially_approved"; draft: EngineeringModelDraft; approval: EngineeringModelDraftApproval }
  | {
      status: "approved";
      draft: EngineeringModelDraft;
      approval: EngineeringModelDraftApproval;
      approvedModel: EngineeringModelDocument;
    };

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const validDate = (value: unknown): value is string =>
  nonEmpty(value) && Number.isFinite(Date.parse(value));

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableValue).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + stableValue(record[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "undefined";
}

function collectChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  evidenceByPath: Readonly<Record<string, readonly string[]>>,
  rationaleByPath: Readonly<Record<string, string>>,
): EngineeringModelDraftChange[] {
  const changes: EngineeringModelDraftChange[] = [];
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])].sort();
  for (const key of keys) {
    // Revision identity and lifecycle status are metadata, not engineering edits.
    if (key === "format" || key === "schemaVersion" || key === "id" || key === "revision" || key === "status") continue;
    const beforePresent = !!before && Object.prototype.hasOwnProperty.call(before, key);
    const afterPresent = Object.prototype.hasOwnProperty.call(after, key);
    const left = beforePresent ? before![key] : undefined;
    const right = afterPresent ? after[key] : undefined;
    // Empty collections do not represent an engineering change and have no source value to cite.
    if (!beforePresent && Array.isArray(right) && right.length === 0) continue;
    if (stableValue(left) === stableValue(right) && beforePresent === afterPresent) continue;
    const path = key;
    const evidenceIds = [...new Set(evidenceByPath[path] ?? [])].sort();
    changes.push({
      changeId: "change:" + path,
      path,
      beforePresent,
      ...(beforePresent ? { beforeValue: structuredClone(left) as JsonValue } : {}),
      afterPresent,
      ...(afterPresent ? { afterValue: structuredClone(right) as JsonValue } : {}),
      evidenceIds,
      rationale: rationaleByPath[path] ?? "Candidate model differs from the base model at this field.",
    });
  }
  return changes;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

/**
 * Builds a review-only draft from an explicitly supplied candidate model.
 * Candidate generation is deliberately outside this approval function.
 */
export function createEngineeringModelDraft(options: {
  draftId: string;
  workspaceId: string;
  sourceRevisionId: string;
  evidenceDocument: EvidenceDocument;
  baseModel: EngineeringModelDocument | null;
  candidateModel: EngineeringModelDocument;
  evidenceByPath: Readonly<Record<string, readonly string[]>>;
  rationaleByPath?: Readonly<Record<string, string>>;
  questions?: readonly DraftQuestion[];
  conflicts?: readonly DraftConflict[];
  createdAt: string;
}): EngineeringModelDraft {
  const {
    draftId, workspaceId, sourceRevisionId, evidenceDocument, baseModel,
    candidateModel, evidenceByPath, rationaleByPath = {}, questions = [],
    conflicts = [], createdAt,
  } = options;
  if (![draftId, workspaceId, sourceRevisionId].every(nonEmpty) || !validDate(createdAt)) {
    throw new Error("Draft identity, source revision and creation timestamp are required.");
  }
  if (evidenceDocument.workspaceId !== workspaceId
    || evidenceDocument.sourceRevisionId !== sourceRevisionId) {
    throw new Error("Evidence document does not belong to the requested workspace/source revision.");
  }
  if (candidateModel.status !== "draft") throw new Error("Candidate model must remain in draft status until approval.");
  if (baseModel) {
    if (candidateModel.id !== baseModel.id
      || candidateModel.revision.id === baseModel.revision.id
      || candidateModel.revision.parentRevisionId !== baseModel.revision.id
      || candidateModel.revision.number !== baseModel.revision.number + 1) {
      throw new Error("Candidate model must be the next revision of the exact base model.");
    }
  } else if (candidateModel.revision.number !== 1 || candidateModel.revision.parentRevisionId !== undefined) {
    throw new Error("A new engineering model must begin at revision 1 without a parent.");
  }

  const registry = new EngineeringCodecRegistry();
  const validationErrors = registry.validate(candidateModel, createSemanticValidatorRegistry())
    .map(issue => `${issue.code}:${issue.path}`);
  const changes = collectChanges(
    baseModel as unknown as Record<string, unknown> | null,
    candidateModel as unknown as Record<string, unknown>,
    evidenceByPath,
    rationaleByPath,
  );
  const knownEvidence = new Set(evidenceDocument.records.map(record => record.evidenceId));
  for (const change of changes) {
    if (!change.evidenceIds.length || change.evidenceIds.some(id => !knownEvidence.has(id))) {
      validationErrors.push(`provenance-missing-or-unresolved:${change.path}`);
    }
  }
  for (const question of questions) {
    if (!nonEmpty(question.questionId) || !nonEmpty(question.prompt)
      || !Array.isArray(question.relatedEntityIds)
      || typeof question.blocking !== "boolean") {
      validationErrors.push("invalid-draft-question");
    }
  }
  for (const conflict of conflicts) {
    if (!nonEmpty(conflict.conflictId) || !Array.isArray(conflict.changedPaths)
      || !Array.isArray(conflict.evidenceIds)
      || !["blocking", "major", "minor", "informational"].includes(conflict.severity)
      || !["unresolved", "resolved"].includes(conflict.status)
      || (conflict.status === "resolved" && !nonEmpty(conflict.resolutionNote))) {
      validationErrors.push("invalid-draft-conflict");
    }
  }
  const blockingConflict = conflicts.some(conflict =>
    conflict.status === "unresolved" && (conflict.severity === "blocking" || conflict.severity === "major"));
  const blockingQuestion = questions.some(question => question.blocking);
  const status: EngineeringModelDraft["status"] = validationErrors.length || blockingConflict
    ? "blocked" : blockingQuestion ? "needs_clarification" : "ready_for_review";

  return deepFreeze({
    format: ENGINEERING_MODEL_DRAFT_FORMAT,
    schemaVersion: ENGINEERING_MODEL_DRAFT_VERSION,
    draftId,
    workspaceId,
    sourceRevisionId,
    evidenceDocumentId: evidenceDocument.id,
    baseModelRevisionId: baseModel?.revision.id ?? null,
    candidateModel: structuredClone(candidateModel),
    changes,
    questions: structuredClone([...questions]),
    conflicts: structuredClone([...conflicts]),
    validationErrors: [...new Set(validationErrors)].sort(),
    status,
    createdAt,
  });
}

/** Approves only an exact draft/source/base revision and an explicit field diff. */
export function approveEngineeringModelDraft(options: {
  draft: EngineeringModelDraft;
  currentSourceRevisionId: string;
  currentBaseModelRevisionId: string | null;
  approvedChangeIds: readonly string[];
  rejectedChangeIds?: readonly string[];
  reviewedAt: string;
  reviewedBy: "user" | "authorized_expert";
}): EngineeringModelDraftApprovalResult {
  const {
    draft, currentSourceRevisionId, currentBaseModelRevisionId,
    approvedChangeIds, rejectedChangeIds = [], reviewedAt, reviewedBy,
  } = options;
  if (currentSourceRevisionId !== draft.sourceRevisionId
    || currentBaseModelRevisionId !== draft.baseModelRevisionId) {
    return { status: "stale", reason: "Source or base model revision changed after this draft was created.", draft };
  }
  if (draft.status !== "ready_for_review" || draft.validationErrors.length
    || draft.questions.some(question => question.blocking)
    || draft.conflicts.some(conflict => conflict.status === "unresolved"
      && (conflict.severity === "blocking" || conflict.severity === "major"))) {
    return { status: "blocked", reason: "Draft has unresolved validation, question or conflict blockers.", draft };
  }
  if (!validDate(reviewedAt) || !["user", "authorized_expert"].includes(reviewedBy)) {
    return { status: "blocked", reason: "Approval reviewer and timestamp are invalid.", draft };
  }
  const known = new Set(draft.changes.map(change => change.changeId));
  const approved = [...new Set(approvedChangeIds)];
  const rejected = [...new Set(rejectedChangeIds)];
  if (approved.some(id => !known.has(id)) || rejected.some(id => !known.has(id))
    || approved.some(id => rejected.includes(id))) {
    return { status: "blocked", reason: "Approval references unknown or contradictory change IDs.", draft };
  }
  const approval: EngineeringModelDraftApproval = deepFreeze({
    draftId: draft.draftId,
    sourceRevisionId: draft.sourceRevisionId,
    baseModelRevisionId: draft.baseModelRevisionId,
    reviewedAt,
    reviewedBy,
    approvedChangeIds: approved.sort(),
    rejectedChangeIds: rejected.sort(),
  });
  if (rejected.length === draft.changes.length && draft.changes.length > 0) {
    return { status: "rejected", draft, approval };
  }
  if (approved.length !== draft.changes.length || rejected.length > 0) {
    return { status: "partially_approved", draft, approval };
  }
  const approvedModel = deepFreeze({
    ...structuredClone(draft.candidateModel),
    status: "validated" as const,
  });
  return { status: "approved", draft, approval, approvedModel };
}
