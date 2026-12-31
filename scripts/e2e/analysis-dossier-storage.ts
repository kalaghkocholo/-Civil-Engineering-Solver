import {
  createAnalysisDossier,
  deriveConfirmedProjectMemory,
  deriveDossierAnalysisCompletion,
  validateAnalysisDossier,
} from "../../src/engineering/analysis-dossier";
import { persistTrussRunProvenanceLocally } from "../../src/engineering/engineering-workflow";
import { sha256CanonicalJson } from "../../src/engineering/canonical-json";
import {
  appendAnalysisDossierEventsLocally,
  createAnalysisDossierLocally,
  loadAnalysisDossierLocally,
} from "../../src/engineering/analysis-dossier-storage";

const DOSSIER_ID = "browser-analysis-dossier";
const PROJECT_ID = "browser-analysis-project";
const FAILED_DOSSIER_ID = "browser-failed-truss-dossier";
const output = document.querySelector<HTMLPreElement>("#result");

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function show(status: "success" | "error", value: unknown) {
  if (!output) return;
  output.dataset.status = status;
  output.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

async function verifyPersistedState() {
  const dossier = await loadAnalysisDossierLocally(DOSSIER_ID);
  assert(dossier, "The dossier must survive a full page reload.");
  assert(dossier.headSequence === 6, "The persisted event head must include the truss execution and validation events.");
  assert(dossier.headEventId === "truss-run:truss-run-1:validation", "The persisted provenance event head ID must remain stable.");
  assert(dossier.scenarios.length === 1 && dossier.scenarios[0].scenarioId === "scenario-A",
    "The scenario row must survive a full page reload.");
  assert(validateAnalysisDossier(dossier).length === 0, "The reloaded dossier must pass full domain validation.");
  assert(deriveConfirmedProjectMemory(dossier).some(fact =>
    fact.factId === "support-A" && fact.value === "hinge" && fact.sourceEventId === "fact-confirmed-1"),
  "Only the explicitly confirmed base-project fact should appear in project memory.");
  const run = dossier.events.find(event => event.eventId === "truss-run:truss-run-1:execution");
  assert(run && run.kind === "solver-run-recorded", "The truss execution provenance event must survive reload.");
  const runPayload = run.payload as Record<string, unknown>;
  assert(runPayload.qualificationStatus === "experimental / not production-qualified", "Qualification state must be retained.");
  assert(runPayload.solverRequestHash === await sha256CanonicalJson({
    requestId: "truss-run-1",
    model: {
      contractVersion: 1, modelId: "truss-model", modelRevisionId: "model-r3", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: {
        nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
        members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
        loads: [{ node: "B", fx: 1000, fy: 0 }],
        supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
      }
    },
    quantities: ["displacement"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 4 }
  }), "The persisted hash must match the exact original solver request.");
  assert(runPayload.cond_raw === 2 && runPayload.cond_scaled === 1.5, "Conditioning diagnostics must round-trip.");
  assert(runPayload.r_member_max === 0.001 && runPayload.worstMemberId === "AB", "Displacement validity diagnostics must round-trip.");
  assert(deriveDossierAnalysisCompletion(dossier).status === "completed", "A completed validated run must restore as completed.");
  const failedDossier = await loadAnalysisDossierLocally(FAILED_DOSSIER_ID);
  assert(failedDossier?.headSequence === 1, "A failed solver execution must also survive reload.");
  const failedRun = failedDossier.events.find(event => event.eventId === "truss-run:truss-run-failed:execution");
  assert(failedRun?.kind === "solver-run-recorded", "The failed run identity must be persisted.");
  const failedPayload = failedRun.payload as Record<string, unknown>;
  assert(failedPayload.executionStatus === "failed" && failedPayload.resultValidationOutcome === "not-run",
    "Failed execution must be distinguished from result validation failure.");
  assert(failedPayload.cond_raw === null && failedPayload.r_member_max === null,
    "Unavailable failed-run diagnostics must be stored explicitly as null, not empty hashes or omitted fields.");
  assert(!failedDossier.events.some(event => event.kind === "result-validation-completed"),
    "A failed execution without results must not fabricate a result-validation event.");
  assert(validateAnalysisDossier(failedDossier).length === 0, "The failed-run dossier must pass validation.");
  show("success", { persistenceAcrossReload: "passed", runHashConsistency: "passed", diagnosticsRecovery: "passed",
    failedRunPersistence: "passed", eventCount: dossier.events.length, scenarioCount: dossier.scenarios.length });
}

async function run() {
  if (new URLSearchParams(location.search).get("verify") === "1") {
    await verifyPersistedState();
    return;
  }

  const initial = createAnalysisDossier({
    dossierId: DOSSIER_ID,
    projectId: PROJECT_ID,
    createdAt: "2026-12-28T00:00:00.000Z",
  });
  await createAnalysisDossierLocally(initial);
  const created = await loadAnalysisDossierLocally(DOSSIER_ID);
  assert(created?.headSequence === 0, "A new dossier must be stored with an empty event history.");

  const afterBatch = await appendAnalysisDossierEventsLocally(DOSSIER_ID, 0, [
    {
      eventId: "fact-proposed-1", kind: "fact-proposed", occurredAt: "2026-12-28T00:01:00.000Z",
      sourceRevisionId: "model-r1", scenarioId: null,
      payload: { factId: "support-A", kind: "support-type", value: "hinge", evidenceIds: ["evidence-support-A"] },
    },
    {
      eventId: "fact-confirmed-1", kind: "fact-confirmed", occurredAt: "2026-12-28T00:02:00.000Z",
      sourceRevisionId: "model-r1", scenarioId: null,
      payload: {
        factId: "support-A", kind: "support-type", value: "hinge", evidenceIds: ["evidence-support-A"],
        confirmedBy: "user", confirmedAt: "2026-12-28T00:02:00.000Z",
      },
    },
    {
      eventId: "scenario-created-1", kind: "scenario-created", occurredAt: "2026-12-28T00:03:00.000Z",
      sourceRevisionId: "model-r1", scenarioId: null,
      payload: {
        scenarioId: "scenario-A", label: "Alternative support",
        baseRevisionId: "model-r1", forkedFromEventId: "fact-confirmed-1",
      },
    },
  ]);
  assert(afterBatch.headSequence === 3, "The three-event batch must commit as one sequential history.");
  assert(afterBatch.scenarios.length === 1, "Scenario metadata must commit with its creation event.");

  const afterScenarioEvent = await appendAnalysisDossierEventsLocally(DOSSIER_ID, 3, [{
    eventId: "scenario-event-1", kind: "scenario-event", occurredAt: "2026-12-28T00:04:00.000Z",
    sourceRevisionId: "scenario-model-r2", scenarioId: "scenario-A",
    payload: { change: "support-type", value: "fixed", parentRevisionId: "model-r1" },
  }]);
  assert(afterScenarioEvent.headSequence === 4, "A scenario-local event must append to the dossier event chain.");
  assert(deriveConfirmedProjectMemory(afterScenarioEvent).length === 1,
    "Scenario-only changes must not overwrite confirmed base-project memory.");

  let staleAppendRejected = false;
  try {
    await appendAnalysisDossierEventsLocally(DOSSIER_ID, 3, [{
      eventId: "stale-event", kind: "source-attached", occurredAt: "2026-12-28T00:05:00.000Z",
      sourceRevisionId: "model-r1", scenarioId: null, payload: { sourceId: "stale" },
    }]);
  } catch (error) {
    staleAppendRejected = error instanceof Error && error.message.includes("changed in another tab");
  }
  assert(staleAppendRejected, "An append using a stale head sequence must be rejected as a concurrent-tab conflict.");
  const afterStaleAttempt = await loadAnalysisDossierLocally(DOSSIER_ID);
  assert(afterStaleAttempt?.headSequence === 4 && afterStaleAttempt.headEventId === "scenario-event-1",
    "A stale concurrent append must not alter the committed history.");

  const prototype = IDBObjectStore.prototype;
  const originalAdd = prototype.add;
  let abortInjected = false;
  prototype.add = function (...args: Parameters<IDBObjectStore["add"]>) {
    const request = Reflect.apply(originalAdd, this, args);
    if (!abortInjected && this.transaction.db.name === "civil-analysis-dossiers"
      && this.name === "events" && this.transaction.mode === "readwrite") {
      abortInjected = true;
      const transaction = this.transaction;
      queueMicrotask(() => {
        try { transaction.abort(); } catch { /* transaction may already have completed */ }
      });
    }
    return request;
  };
  let abortedBatchRejected = false;
  try {
    await appendAnalysisDossierEventsLocally(DOSSIER_ID, 4, [
      {
        eventId: "atomic-abort-1", kind: "source-attached", occurredAt: "2026-12-28T00:06:00.000Z",
        sourceRevisionId: "model-r1", scenarioId: null, payload: { sourceId: "atomic-test-1" },
      },
      {
        eventId: "atomic-abort-2", kind: "source-attached", occurredAt: "2026-12-28T00:06:01.000Z",
        sourceRevisionId: "model-r1", scenarioId: null, payload: { sourceId: "atomic-test-2" },
      },
    ]);
  } catch {
    abortedBatchRejected = true;
  } finally {
    prototype.add = originalAdd;
  }
  assert(abortInjected, "The IndexedDB abort injector must intercept the event-store write.");
  assert(abortedBatchRejected, "An aborted IndexedDB batch must reject.");
  const afterAbort = await loadAnalysisDossierLocally(DOSSIER_ID);
  assert(afterAbort?.headSequence === 4 && afterAbort.headEventId === "scenario-event-1",
    "An aborted multi-event transaction must leave the dossier head unchanged.");
  assert(afterAbort.events.length === 4, "An aborted batch must not leave partial event rows.");
  assert(afterAbort.scenarios.length === 1, "An aborted batch must not remove or duplicate scenario rows.");
  assert(validateAnalysisDossier(afterAbort).length === 0, "The dossier must remain valid after rollback.");

  const request = {
    requestId: "truss-run-1",
    model: {
      contractVersion: 1 as const, modelId: "truss-model", modelRevisionId: "model-r3", units: "SI" as const,
      analysis: { type: "linear-static" as const, elementFamily: "truss-2d" as const },
      model: {
        nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
        members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
        loads: [{ node: "B", fx: 1000, fy: 0 }],
        supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
      }
    },
    quantities: ["displacement" as const],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 4 }
  };
  const envelope = {
    contractVersion: 1 as const, requestId: "truss-run-1", modelId: "truss-model", modelRevisionId: "model-r3",
    engine: { engineId: "typescript-truss-dense", engineVersion: "1.0.0" },
    status: "completed" as const,
    results: {
      solverDiagnostics: {
        matrixClass: "spd" as const, method: "cholesky", relativeResidual: 0, absoluteResidual: 0,
        runtimeMs: 1, converged: true, conditionEstimate1Raw: 2, conditionEstimate1Scaled: 1.5,
        maximumMemberDisplacementRatio: 0.001, maximumDisplacementOverShortestMember: 0.001,
        criticalMemberId: "AB"
      }
    },
    diagnostics: []
  };
  const afterRun = await persistTrussRunProvenanceLocally({
    projectId: PROJECT_ID, dossierId: DOSSIER_ID, request, envelope,
    occurredAt: "2026-12-28T00:07:00.000Z", resultValidationOutcome: "passed"
  });
  assert(afterRun.headSequence === 6, "The completed run and result validation must append atomically.");
  assert(deriveDossierAnalysisCompletion(afterRun).status === "completed",
    "The dossier must link the completed run to its passed result validation.");

  const failedRequest = { ...request, requestId: "truss-run-failed" };
  const failedEnvelope = {
    contractVersion: 1 as const,
    requestId: "truss-run-failed",
    modelId: "truss-model",
    modelRevisionId: "model-r3",
    engine: { engineId: "typescript-truss-dense", engineVersion: "1.0.0" },
    status: "failed" as const,
    diagnostics: [{ code: "truss-factorization-failed", severity: "error" as const, message: "deterministic failure fixture" }],
  };
  const failedStored = await persistTrussRunProvenanceLocally({
    projectId: "browser-failed-project", dossierId: FAILED_DOSSIER_ID,
    request: failedRequest, envelope: failedEnvelope,
    occurredAt: "2026-12-28T00:08:00.000Z", resultValidationOutcome: "not-run"
  });
  assert(failedStored.headSequence === 1, "A failed execution must append one execution event without a fabricated result-validation event.");

  show("success", {
    atomicBatchAppend: "passed",
    scenarioCreationAndIsolation: "passed",
    confirmedMemoryDerivation: "passed",
    staleConcurrentAppendRejected: true,
    transactionRollback: "passed",
    eventCount: afterRun.events.length,
    scenarioCount: afterRun.scenarios.length,
    trussRunProvenance: "appended-and-linked",
    reloadVerification: "pending-next-page-load",
  });
}

run().catch(error => show("error", error instanceof Error ? error.stack ?? error.message : String(error)));
