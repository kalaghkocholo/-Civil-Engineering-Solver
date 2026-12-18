/**
 * Revision-bound lifecycle helpers for recognition results.
 *
 * A result set belongs to one exact input workspace revision. These helpers
 * never migrate, rewrite, or silently rebind recognition output to a newer
 * source document.
 */
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import {
  validateRecognitionResultSet,
  type RecognitionResultSet,
  type RecognitionValidationIssue,
} from "./recognition-schema";

export type RecognitionResultSetInspection =
  | { status: "empty"; issues: [] }
  | { status: "foreign-workspace"; issues: [] }
  | { status: "stale-revision"; issues: [] }
  | { status: "invalid"; issues: RecognitionValidationIssue[] }
  | { status: "current"; issues: [] };

type RecognitionResultSetIdentity = Pick<
  RecognitionResultSet,
  "workspaceId" | "inputRevisionId"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Inspect a candidate without allowing a stale result to be validated against
 * (or accidentally rebound to) a newer revision.
 */
export function inspectRecognitionResultSetForSource(
  candidate: unknown,
  source: InputWorkspaceDocumentAny,
): RecognitionResultSetInspection {
  if (candidate === null || candidate === undefined) {
    return { status: "empty", issues: [] };
  }
  if (!isRecord(candidate)) {
    return {
      status: "invalid",
      issues: [{
        code: "INVALID_RESULT_SET",
        severity: "error",
        message: "Recognition result set must be an object.",
      }],
    };
  }

  if (candidate.workspaceId !== source.metadata.id) {
    return { status: "foreign-workspace", issues: [] };
  }
  if (candidate.inputRevisionId !== source.revision.id) {
    return { status: "stale-revision", issues: [] };
  }

  const issues = validateRecognitionResultSet(candidate, source);
  if (issues.some(issue => issue.severity === "error")) {
    return { status: "invalid", issues };
  }
  return { status: "current", issues: [] };
}

/** True only for a valid result set bound to the exact current source revision. */
export function isRecognitionResultSetCurrent(
  candidate: unknown,
  source: InputWorkspaceDocumentAny,
): candidate is RecognitionResultSet {
  return inspectRecognitionResultSetForSource(candidate, source).status === "current";
}

/**
 * Keep a result set only when the source identity and revision are unchanged.
 * A workspace switch or any revision change invalidates the active result;
 * callers may archive the old result separately, but must not rebind it.
 */
export function retainRecognitionResultSetForSource(
  candidate: RecognitionResultSet | null | undefined,
  source: InputWorkspaceDocumentAny,
): RecognitionResultSet | null {
  if (!candidate) return null;
  return isRecognitionResultSetCurrent(candidate, source) ? candidate : null;
}

/** Assert exact source binding before a downstream consumer uses the results. */
export function assertRecognitionResultSetCurrent(
  candidate: unknown,
  source: InputWorkspaceDocumentAny,
): asserts candidate is RecognitionResultSet {
  const inspection = inspectRecognitionResultSetForSource(candidate, source);
  if (inspection.status === "current") return;

  const messages: Record<Exclude<RecognitionResultSetInspection["status"], "current" | "empty">, string> = {
    "foreign-workspace": "نتایج تشخیص متعلق به فضای ورودی دیگری هستند.",
    "stale-revision": "بوم ورودی پس از تولید نتایج تشخیص تغییر کرده است؛ تشخیص باید برای نسخهٔ فعلی دوباره انجام شود.",
    invalid: "ساختار یا شواهد نتایج تشخیص معتبر نیست.",
  };
  if (inspection.status === "empty") {
    throw new Error("نتایج تشخیصی برای این نسخه از فضای ورودی وجود ندارد.");
  }
  throw new Error(messages[inspection.status]);
}

/** A small immutable identity token useful for async recognition jobs. */
export function getRecognitionSourceIdentity(
  source: InputWorkspaceDocumentAny,
): RecognitionResultSetIdentity {
  return {
    workspaceId: source.metadata.id,
    inputRevisionId: source.revision.id,
  };
}

/** Check whether an async recognition job still targets the current document. */
export function isRecognitionSourceIdentityCurrent(
  identity: RecognitionResultSetIdentity,
  source: InputWorkspaceDocumentAny,
): boolean {
  return identity.workspaceId === source.metadata.id
    && identity.inputRevisionId === source.revision.id;
}
