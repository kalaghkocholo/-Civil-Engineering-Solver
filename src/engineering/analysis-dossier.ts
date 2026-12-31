/**
 * Append-only engineering analysis dossier domain.
 *
 * The dossier is separate from editable project state. Events are revision-bound,
 * scenario-local and immutable. Project memory is a derived view of explicitly
 * confirmed facts only; observations and model/AI proposals are never promoted.
 */
export const ANALYSIS_DOSSIER_FORMAT = "CIVIL_ANALYSIS_DOSSIER" as const;
export const ANALYSIS_DOSSIER_SCHEMA_VERSION = 1 as const;

export type DossierJson = null | boolean | number | string | DossierJson[] | { [key: string]: DossierJson };
export type DossierEventKind =
  | "source-attached"
  | "evidence-recorded"
  | "fact-proposed"
  | "fact-confirmed"
  | "fact-rejected"
  | "model-revision-created"
  | "validation-completed"
  | "expert-decision-recorded"
  | "solver-run-recorded"
  | "result-validation-completed"
  | "report-created"
  | "scenario-created"
  | "scenario-event";

export type DossierEvent = Readonly<{
  eventId: string;
  sequence: number;
  kind: DossierEventKind;
  occurredAt: string;
  projectId: string;
  dossierId: string;
  scenarioId: string | null;
  sourceRevisionId: string;
  previousEventId: string | null;
  payload: DossierJson;
}>;

export type ConfirmedProjectMemoryFact = Readonly<{
  factId: string;
  kind: string;
  value: string | number | boolean;
  unit?: string;
  sourceRevisionId: string;
  sourceEventId: string;
  confirmedAt: string;
}>;

export type DossierScenario = Readonly<{
  scenarioId: string;
  label: string;
  baseRevisionId: string;
  createdAt: string;
  forkedFromEventId: string;
}>;

export type AnalysisDossier = Readonly<{
  format: typeof ANALYSIS_DOSSIER_FORMAT;
  schemaVersion: typeof ANALYSIS_DOSSIER_SCHEMA_VERSION;
  dossierId: string;
  projectId: string;
  createdAt: string;
  headSequence: number;
  headEventId: string | null;
  events: readonly DossierEvent[];
  scenarios: readonly DossierScenario[];
}>;

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const validDate = (value: unknown): value is string =>
  nonEmpty(value) && Number.isFinite(Date.parse(value));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function cloneJson<T extends DossierJson>(value: T): T {
  if (Array.isArray(value)) return value.map(item => cloneJson(item)) as T;
  if (isRecord(value)) {
    const result: Record<string, DossierJson> = {};
    for (const [key, child] of Object.entries(value)) result[key] = cloneJson(child as DossierJson);
    return result as T;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Dossier payload cannot contain non-finite numbers.");
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}


function isHash(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

function payloadRecord(value: DossierJson): Record<string, DossierJson> | null {
  return isRecord(value) ? value as Record<string, DossierJson> : null;
}

function validateExecutionEventPayload(
  kind: DossierEventKind,
  payload: DossierJson,
): string | null {
  const data = payloadRecord(payload);
  if (!data) return "dossier-event-payload-must-be-an-object";
  const evidenceIdsValid = Array.isArray(data.evidenceIds)
    && data.evidenceIds.length > 0 && data.evidenceIds.every(nonEmpty);
  if (kind === "fact-proposed") {
    if (![data.factId, data.kind].every(nonEmpty)
      || !(typeof data.value === "string" || typeof data.value === "boolean"
        || (typeof data.value === "number" && Number.isFinite(data.value)))
      || !evidenceIdsValid) return "proposed-fact-requires-value-and-source-evidence";
  }
  if (kind === "fact-confirmed") {
    if (![data.factId, data.kind, data.confirmedBy].every(nonEmpty)
      || !["user", "authorized_expert"].includes(String(data.confirmedBy))
      || !validDate(data.confirmedAt) || !evidenceIdsValid
      || !(typeof data.value === "string" || typeof data.value === "boolean"
        || (typeof data.value === "number" && Number.isFinite(data.value)))) {
      return "confirmed-fact-requires-reviewer-time-value-and-source-evidence";
    }
  }
  if (kind === "fact-rejected") {
    if (!nonEmpty(data.factId) || !nonEmpty(data.reason) || !evidenceIdsValid) {
      return "rejected-fact-requires-reason-and-source-evidence";
    }
  }
  if (kind === "evidence-recorded") {
    if (![data.evidenceDocumentId, data.recognitionResultSetId, data.workspaceId, data.sourceRevisionId].every(nonEmpty)) {
      return "evidence-record-requires-document-recognition-workspace-and-source-revision";
    }
  }
  if (kind === "model-revision-created") {
    if (!nonEmpty(data.modelRevisionId) || !isHash(data.canonicalModelHash)
      || !(data.parentModelRevisionId === null || nonEmpty(data.parentModelRevisionId))) {
      return "model-revision-record-requires-revision-hash-and-parent-provenance";
    }
  }
  if (kind === "validation-completed") {
    if (![data.validationId, data.modelRevisionId].every(nonEmpty)
      || !isHash(data.canonicalModelHash)
      || !["passed", "failed"].includes(String(data.validationStatus))) {
      return "validation-record-requires-validation-model-hash-and-status";
    }
  }
  if (kind === "expert-decision-recorded") {
    if (![data.decisionId, data.modelRevisionId, data.policyVersion].every(nonEmpty)
      || !["eligible-for-execution", "blocked", "needs-clarification", "unsupported"].includes(String(data.decisionStatus))
      || !evidenceIdsValid) {
      return "expert-decision-record-requires-policy-model-status-and-evidence";
    }
  }
  if (kind === "scenario-created") {
    if (![data.scenarioId, data.label, data.baseRevisionId, data.forkedFromEventId].every(nonEmpty)) {
      return "scenario-fork-event-requires-scenario-label-base-revision-and-fork-event";
    }
  }
  if (kind === "solver-run-recorded") {
    if (![data.runId, data.requestId, data.modelRevisionId, data.engineId, data.engineBuildId].every(nonEmpty)
      || !isHash(data.solverRequestHash)
      || !["queued", "running", "completed", "cancelled", "failed"].includes(String(data.executionStatus))) {
      return "solver-run-record-requires-run-request-model-hash-engine-build-and-status";
    }
    if (data.formulation === "axial-only-2d-truss") {
      const finiteOrNull = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));
      if (!isHash(data.modelHash)
        || !nonEmpty(data.engineVersion) || !nonEmpty(data.algorithm)
        || data.units !== "SI" || !nonEmpty(data.analysisScope)
        || data.qualificationStatus !== "experimental / not production-qualified"
        || !["passed", "failed", "not-run"].includes(String(data.resultValidationOutcome))
        || !nonEmpty(data.conditioningStatus) || !nonEmpty(data.physicalValidityStatus)
        || !finiteOrNull(data.cond_raw) || !finiteOrNull(data.cond_scaled)
        || !finiteOrNull(data.r_member_max) || !finiteOrNull(data.r_u)
        || !(data.worstMemberId === null || nonEmpty(data.worstMemberId))
        || !data.diagnostics || typeof data.diagnostics !== "object"
        || !nonEmpty(data.timestamp) || !Number.isFinite(Date.parse(String(data.timestamp)))) {
        return "truss-run-record-requires-complete-execution-provenance-and-diagnostics";
      }
    }
  }
  if (kind === "result-validation-completed") {
    if (![data.runId, data.resultSetId, data.modelRevisionId].every(nonEmpty)
      || !isHash(data.solverRequestHash)
      || !["passed", "failed"].includes(String(data.validationStatus))) {
      return "result-validation-record-requires-run-result-model-hash-and-validation-status";
    }
  }
  if (kind === "report-created") {
    if (![data.reportId, data.runId, data.resultSetId, data.modelRevisionId].every(nonEmpty)
      || !isHash(data.solverRequestHash)
      || !["draft", "final"].includes(String(data.reportStatus))) {
      return "report-record-requires-report-run-result-model-hash-and-status";
    }
  }
  return null;
}

function matchingCompletedRun(
  events: readonly DossierEvent[],
  scenarioId: string | null,
  runId: string,
): DossierEvent | undefined {
  return [...events].reverse().find(event => event.kind === "solver-run-recorded"
    && event.scenarioId === scenarioId
    && payloadRecord(event.payload)?.runId === runId
    && payloadRecord(event.payload)?.executionStatus === "completed");
}

function validateExecutionEventReferences(
  events: readonly DossierEvent[],
  event: Pick<DossierEvent, "kind" | "scenarioId" | "payload">,
): string | null {
  const data = payloadRecord(event.payload);
  if (!data) return null;
  if (event.kind === "result-validation-completed" || event.kind === "report-created") {
    const run = matchingCompletedRun(events, event.scenarioId, String(data.runId));
    if (!run) return "result-or-report-requires-a-completed-run-in-the-same-scenario";
    const runData = payloadRecord(run.payload)!;
    if (runData.modelRevisionId !== data.modelRevisionId
      || runData.solverRequestHash !== data.solverRequestHash) {
      return "result-or-report-model-revision-or-solver-request-hash-does-not-match-run";
    }
  }
  if (event.kind === "report-created") {
    const validated = events.some(existing => existing.kind === "result-validation-completed"
      && existing.scenarioId === event.scenarioId
      && payloadRecord(existing.payload)?.runId === data.runId
      && payloadRecord(existing.payload)?.resultSetId === data.resultSetId
      && payloadRecord(existing.payload)?.modelRevisionId === data.modelRevisionId
      && payloadRecord(existing.payload)?.solverRequestHash === data.solverRequestHash
      && payloadRecord(existing.payload)?.validationStatus === "passed");
    if (!validated) return "final-report-requires-passed-result-validation-for-the-same-run-and-result";
    if (data.reportStatus === "final" && !validated) return "final-report-requires-validated-results";
  }
  return null;
}

/** Analysis is complete only after a real completed run and matching passed result validation. */
export function deriveDossierAnalysisCompletion(
  dossier: AnalysisDossier,
  scenarioId: string | null = null,
): { status: "incomplete" | "completed"; runId?: string; resultSetId?: string; modelRevisionId?: string } {
  const events = dossier.events.filter(event => event.scenarioId === scenarioId);
  for (const run of [...events].reverse().filter(event => event.kind === "solver-run-recorded")) {
    const runData = payloadRecord(run.payload);
    if (!runData || runData.executionStatus !== "completed" || typeof runData.runId !== "string") continue;
    const validation = events.find(event => event.kind === "result-validation-completed"
      && payloadRecord(event.payload)?.runId === runData.runId
      && payloadRecord(event.payload)?.modelRevisionId === runData.modelRevisionId
      && payloadRecord(event.payload)?.solverRequestHash === runData.solverRequestHash
      && payloadRecord(event.payload)?.validationStatus === "passed");
    if (validation) {
      const validationData = payloadRecord(validation.payload)!;
      return {
        status: "completed",
        runId: runData.runId,
        resultSetId: String(validationData.resultSetId),
        modelRevisionId: String(runData.modelRevisionId),
      };
    }
  }
  return { status: "incomplete" };
}

export function createAnalysisDossier(options: {
  dossierId: string;
  projectId: string;
  createdAt: string;
}): AnalysisDossier {
  if (!nonEmpty(options.dossierId) || !nonEmpty(options.projectId) || !validDate(options.createdAt)) {
    throw new Error("Dossier identity and creation timestamp are required.");
  }
  return deepFreeze({
    format: ANALYSIS_DOSSIER_FORMAT,
    schemaVersion: ANALYSIS_DOSSIER_SCHEMA_VERSION,
    dossierId: options.dossierId,
    projectId: options.projectId,
    createdAt: options.createdAt,
    headSequence: 0,
    headEventId: null,
    events: [],
    scenarios: [],
  });
}

export function validateAnalysisDossier(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value) || value.format !== ANALYSIS_DOSSIER_FORMAT
    || value.schemaVersion !== ANALYSIS_DOSSIER_SCHEMA_VERSION) return ["unsupported-dossier-format"];
  if (!nonEmpty(value.dossierId) || !nonEmpty(value.projectId) || !validDate(value.createdAt)) errors.push("invalid-dossier-metadata");
  if (!Array.isArray(value.events) || !Array.isArray(value.scenarios)) return [...errors, "invalid-dossier-collections"];
  const events = value.events as DossierEvent[];
  if (!Number.isSafeInteger(value.headSequence) || (value.headSequence as number) !== events.length) errors.push("invalid-dossier-head-sequence");
  const eventIds = new Set<string>();
  const allowedEventKinds: readonly string[] = [
    "source-attached", "evidence-recorded", "fact-proposed", "fact-confirmed",
    "fact-rejected", "model-revision-created", "validation-completed",
    "expert-decision-recorded", "solver-run-recorded", "result-validation-completed",
    "report-created", "scenario-created", "scenario-event",
  ];
  let previous: string | null = null;
  value.events.forEach((raw, index) => {
    if (!isRecord(raw)) { errors.push("invalid-event"); return; }
    if (!nonEmpty(raw.eventId) || eventIds.has(raw.eventId)) errors.push("duplicate-or-invalid-event-id");
    else eventIds.add(raw.eventId);
    if (raw.sequence !== index + 1 || raw.previousEventId !== previous) errors.push("broken-event-chain");
    if (raw.projectId !== value.projectId || raw.dossierId !== value.dossierId
      || !nonEmpty(raw.sourceRevisionId) || !validDate(raw.occurredAt)
      || (raw.scenarioId !== null && !nonEmpty(raw.scenarioId))
      || !nonEmpty(raw.kind) || !allowedEventKinds.includes(String(raw.kind))
      || !("payload" in raw)) errors.push("invalid-event-metadata");
    if ((raw.scenarioId !== null && raw.kind !== "scenario-event")
      || (raw.kind === "scenario-event" && raw.scenarioId === null)
      || (raw.kind === "scenario-created" && raw.scenarioId !== null)) {
      errors.push("scenario-event-scope-mismatch");
    }
    const payloadError = validateExecutionEventPayload(raw.kind as DossierEventKind, raw.payload as DossierJson);
    if (payloadError) errors.push(payloadError);
    const referenceError = validateExecutionEventReferences(events.slice(0, index), raw as unknown as DossierEvent);
    if (referenceError) errors.push(referenceError);
    previous = nonEmpty(raw.eventId) ? raw.eventId : previous;
  });
  if (value.headEventId !== previous) errors.push("invalid-dossier-head-event");
  const scenarios = new Set<string>();
  for (const raw of value.scenarios) {
    if (!isRecord(raw) || !nonEmpty(raw.scenarioId) || scenarios.has(raw.scenarioId)
      || !nonEmpty(raw.label) || !nonEmpty(raw.baseRevisionId)
      || !validDate(raw.createdAt) || !nonEmpty(raw.forkedFromEventId)
      || !eventIds.has(raw.forkedFromEventId)) {
      errors.push("invalid-scenario");
      continue;
    }
    scenarios.add(raw.scenarioId);
    const forkIndex = events.findIndex(event => isRecord(event) && event.eventId === raw.forkedFromEventId);
    const createdIndex = value.events.findIndex(event => isRecord(event) && event.kind === "scenario-created"
      && isRecord(event.payload) && event.payload.scenarioId === raw.scenarioId);
    const creationEvent = createdIndex >= 0 ? value.events[createdIndex] : null;
    const payload = isRecord(creationEvent) && isRecord(creationEvent.payload) ? creationEvent.payload : null;
    if (createdIndex <= forkIndex || !payload || !isRecord(creationEvent) || creationEvent.scenarioId !== null
      || payload.label !== raw.label || payload.baseRevisionId !== raw.baseRevisionId
      || payload.forkedFromEventId !== raw.forkedFromEventId
      || !validDate(raw.createdAt) || (isRecord(creationEvent) && creationEvent.occurredAt !== raw.createdAt)) {
      errors.push("scenario-fork-provenance-mismatch");
    }
  }
  for (const raw of value.events) {
    if (isRecord(raw) && raw.kind === "scenario-created"
      && isRecord(raw.payload) && !scenarios.has(String(raw.payload.scenarioId))) {
      errors.push("scenario-creation-event-has-no-matching-scenario-record");
    }
    if (isRecord(raw) && raw.scenarioId !== null) {
      const scenario = value.scenarios.find(item => isRecord(item) && item.scenarioId === raw.scenarioId);
      if (scenario && raw.sourceRevisionId === scenario.baseRevisionId) errors.push("scenario-event-reuses-base-revision");
      if (!scenarios.has(String(raw.scenarioId))) {
      // Scenario creation is recorded before scenario-local events.
      const created = events.some(event => isRecord(event) && event.kind === "scenario-created"
        && isRecord(event.payload) && event.payload.scenarioId === raw.scenarioId);
      if (!created) errors.push("event-references-unknown-scenario");
      }
    }
  }
  return [...new Set(errors)].sort();
}

export function appendDossierEvent(
  dossier: AnalysisDossier,
  input: Omit<DossierEvent, "sequence" | "projectId" | "dossierId" | "previousEventId">,
): AnalysisDossier {
  const validation = validateAnalysisDossier(dossier);
  if (validation.length) throw new Error("Cannot append to invalid dossier: " + validation.join(", "));
  if (!nonEmpty(input.eventId) || !validDate(input.occurredAt) || !nonEmpty(input.sourceRevisionId)
    || !isRecord(input) || !["source-attached", "evidence-recorded", "fact-proposed", "fact-confirmed",
      "fact-rejected", "model-revision-created", "validation-completed", "expert-decision-recorded",
      "solver-run-recorded", "result-validation-completed", "report-created", "scenario-created", "scenario-event"].includes(input.kind)) {
    throw new Error("Dossier event metadata is invalid.");
  }
  if (dossier.events.some(event => event.eventId === input.eventId)) throw new Error("Dossier event IDs are append-only and must be unique.");
  const payloadError = validateExecutionEventPayload(input.kind, input.payload);
  if (payloadError) throw new Error(payloadError);
  const referenceError = validateExecutionEventReferences(dossier.events, input as DossierEvent);
  if (referenceError) throw new Error(referenceError);
  if (input.kind === "scenario-created") {
    const payload = payloadRecord(input.payload);
    if (!payload || input.scenarioId !== null || !dossier.headEventId
      || payload.forkedFromEventId !== dossier.headEventId
      || payload.baseRevisionId !== input.sourceRevisionId
      || dossier.scenarios.some(scenario => scenario.scenarioId === payload.scenarioId)) {
      throw new Error("Scenario creation must fork the current dossier head and use a unique scenario ID.");
    }
  }
  const event = deepFreeze({
    ...input,
    payload: cloneJson(input.payload),
    sequence: dossier.headSequence + 1,
    projectId: dossier.projectId,
    dossierId: dossier.dossierId,
    previousEventId: dossier.headEventId,
  }) as DossierEvent;
  const next = deepFreeze({
    ...dossier,
    headSequence: event.sequence,
    headEventId: event.eventId,
    events: [...dossier.events, event],
  });
  return next;
}

/** Forks a scenario at an existing event; subsequent scenario events use a separate stream. */
export function forkDossierScenario(options: {
  dossier: AnalysisDossier;
  scenarioId: string;
  label: string;
  baseRevisionId: string;
  createdAt: string;
  eventId: string;
}): AnalysisDossier {
  const { dossier } = options;
  if (!nonEmpty(options.scenarioId) || !nonEmpty(options.label) || !nonEmpty(options.baseRevisionId)
    || !validDate(options.createdAt) || !nonEmpty(options.eventId)
    || dossier.scenarios.some(scenario => scenario.scenarioId === options.scenarioId)) {
    throw new Error("Scenario identity is invalid or already exists.");
  }
  if (!dossier.headEventId) throw new Error("A scenario can only fork from a dossier with a recorded event.");
  const scenario: DossierScenario = deepFreeze({
    scenarioId: options.scenarioId,
    label: options.label,
    baseRevisionId: options.baseRevisionId,
    createdAt: options.createdAt,
    forkedFromEventId: dossier.headEventId,
  });
  const withEvent = appendDossierEvent(dossier, {
    eventId: options.eventId,
    kind: "scenario-created",
    occurredAt: options.createdAt,
    sourceRevisionId: options.baseRevisionId,
    scenarioId: null,
    payload: { scenarioId: scenario.scenarioId, label: scenario.label, baseRevisionId: scenario.baseRevisionId, forkedFromEventId: scenario.forkedFromEventId },
  });
  return deepFreeze({ ...withEvent, scenarios: [...withEvent.scenarios, scenario] });
}

/** Scenario-local events cannot alter the base project event stream's meaning or revision. */
export function appendScenarioEvent(options: {
  dossier: AnalysisDossier;
  scenarioId: string;
  eventId: string;
  occurredAt: string;
  sourceRevisionId: string;
  payload: DossierJson;
}): AnalysisDossier {
  const scenario = options.dossier.scenarios.find(item => item.scenarioId === options.scenarioId);
  if (!scenario) throw new Error("Unknown scenario.");
  if (!nonEmpty(options.sourceRevisionId) || options.sourceRevisionId === scenario.baseRevisionId) {
    throw new Error("Scenario changes require their own revision identity.");
  }
  return appendDossierEvent(options.dossier, {
    eventId: options.eventId,
    kind: "scenario-event",
    occurredAt: options.occurredAt,
    sourceRevisionId: options.sourceRevisionId,
    scenarioId: options.scenarioId,
    payload: options.payload,
  });
}

/** Only explicit fact-confirmed events contribute to durable project memory. */
export function deriveConfirmedProjectMemory(dossier: AnalysisDossier): ConfirmedProjectMemoryFact[] {
  const validation = validateAnalysisDossier(dossier);
  if (validation.length) throw new Error("Cannot derive memory from invalid dossier: " + validation.join(", "));
  const latest = new Map<string, ConfirmedProjectMemoryFact>();
  for (const event of dossier.events) {
    if (event.scenarioId !== null
      || (event.kind !== "fact-confirmed" && event.kind !== "fact-rejected")
      || !isRecord(event.payload)) continue;
    const payload = event.payload;
    if (!nonEmpty(payload.factId)) continue;
    if (event.kind === "fact-rejected") {
      latest.delete(payload.factId);
      continue;
    }
    if (!nonEmpty(payload.kind)
      || !(typeof payload.value === "string" || typeof payload.value === "boolean"
        || (typeof payload.value === "number" && Number.isFinite(payload.value)))) continue;
    latest.set(payload.factId, deepFreeze({
      factId: payload.factId,
      kind: payload.kind,
      value: payload.value,
      ...(typeof payload.unit === "string" ? { unit: payload.unit } : {}),
      sourceRevisionId: event.sourceRevisionId,
      sourceEventId: event.eventId,
      confirmedAt: event.occurredAt,
    }));
  }
  return [...latest.values()].sort((a, b) => a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0);
}
