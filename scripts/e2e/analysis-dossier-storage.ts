import {
  createAnalysisDossier,
  deriveConfirmedProjectMemory,
  validateAnalysisDossier,
} from "../../src/engineering/analysis-dossier";
import {
  appendAnalysisDossierEventsLocally,
  createAnalysisDossierLocally,
  loadAnalysisDossierLocally,
} from "../../src/engineering/analysis-dossier-storage";

const DOSSIER_ID = "browser-analysis-dossier";
const PROJECT_ID = "browser-analysis-project";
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
  assert(dossier.headSequence === 4, "The persisted event head must remain at sequence 4.");
  assert(dossier.headEventId === "scenario-event-1", "The persisted event head ID must remain stable.");
  assert(dossier.scenarios.length === 1 && dossier.scenarios[0].scenarioId === "scenario-A",
    "The scenario row must survive a full page reload.");
  assert(validateAnalysisDossier(dossier).length === 0, "The reloaded dossier must pass full domain validation.");
  assert(deriveConfirmedProjectMemory(dossier).some(fact =>
    fact.factId === "support-A" && fact.value === "hinge" && fact.sourceEventId === "fact-confirmed-1"),
  "Only the explicitly confirmed base-project fact should appear in project memory.");
  show("success", { persistenceAcrossReload: "passed", eventCount: dossier.events.length, scenarioCount: dossier.scenarios.length });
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

  show("success", {
    atomicBatchAppend: "passed",
    scenarioCreationAndIsolation: "passed",
    confirmedMemoryDerivation: "passed",
    staleConcurrentAppendRejected: true,
    transactionRollback: "passed",
    eventCount: afterAbort.events.length,
    scenarioCount: afterAbort.scenarios.length,
    reloadVerification: "pending-next-page-load",
  });
}

run().catch(error => show("error", error instanceof Error ? error.stack ?? error.message : String(error)));
