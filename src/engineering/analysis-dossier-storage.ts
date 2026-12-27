/**
 * IndexedDB persistence for the append-only Analysis Dossier.
 *
 * Metadata, event rows and scenario rows are stored separately. Appends use an
 * optimistic head-sequence check in one read/write transaction, so two tabs
 * cannot silently overwrite one another's event history.
 */
import {
  appendDossierEvent,
  validateAnalysisDossier,
  type AnalysisDossier,
  type DossierEvent,
} from "./analysis-dossier";

const DATABASE = "civil-analysis-dossiers";
const DATABASE_VERSION = 1;
const DOSSIERS = "dossiers";
const EVENTS = "events";
const SCENARIOS = "scenarios";

type DossierMetadata = Omit<AnalysisDossier, "events" | "scenarios">;
type StoredEvent = DossierEvent & { dossierId: string };
type StoredScenario = AnalysisDossier["scenarios"][number] & { dossierId: string };

export type AnalysisDossierEventInput = Omit<DossierEvent,
  "sequence" | "projectId" | "dossierId" | "previousEventId">;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined" || typeof indexedDB.open !== "function") {
      reject(new Error("IndexedDB is unavailable; the analysis dossier was not stored."));
      return;
    }
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DOSSIERS)) db.createObjectStore(DOSSIERS, { keyPath: "dossierId" });
      if (!db.objectStoreNames.contains(EVENTS)) {
        const store = db.createObjectStore(EVENTS, { keyPath: ["dossierId", "sequence"] });
        store.createIndex("byDossier", "dossierId", { unique: false });
        store.createIndex("byDossierEventId", ["dossierId", "eventId"], { unique: true });
      }
      if (!db.objectStoreNames.contains(SCENARIOS)) {
        const store = db.createObjectStore(SCENARIOS, { keyPath: ["dossierId", "scenarioId"] });
        store.createIndex("byDossier", "dossierId", { unique: false });
      }
    };
    request.onblocked = () => reject(new Error("Analysis dossier storage upgrade is blocked by another open tab."));
    request.onerror = () => reject(request.error ?? new Error("Could not open analysis dossier storage."));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Analysis dossier storage request failed."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Analysis dossier transaction was aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Analysis dossier transaction failed."));
  });
}

function metadataOf(dossier: AnalysisDossier): DossierMetadata {
  const { events: _events, scenarios: _scenarios, ...metadata } = dossier;
  return metadata;
}

/** Creates an empty dossier once. Existing histories are never replaced. */
export async function createAnalysisDossierLocally(dossier: AnalysisDossier): Promise<void> {
  const issues = validateAnalysisDossier(dossier);
  if (issues.length) throw new Error("Invalid analysis dossier: " + issues.join(", "));
  if (dossier.events.length || dossier.scenarios.length || dossier.headSequence !== 0 || dossier.headEventId !== null) {
    throw new Error("A new local dossier must start with an empty event and scenario history.");
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction(DOSSIERS, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(DOSSIERS).add(metadataOf(dossier));
    await done;
  } finally {
    db.close();
  }
}

/** Loads and validates the full local dossier and its separately stored event rows. */
export async function loadAnalysisDossierLocally(dossierId: string): Promise<AnalysisDossier | null> {
  if (!dossierId.trim()) throw new Error("Dossier ID is required.");
  const db = await openDatabase();
  try {
    const transaction = db.transaction([DOSSIERS, EVENTS, SCENARIOS], "readonly");
    const done = transactionDone(transaction);
    const metadataRequest = transaction.objectStore(DOSSIERS).get(dossierId);
    const eventsRequest = transaction.objectStore(EVENTS).index("byDossier").getAll(IDBKeyRange.only(dossierId));
    const scenariosRequest = transaction.objectStore(SCENARIOS).index("byDossier").getAll(IDBKeyRange.only(dossierId));
    const [metadata, events, scenarios] = await Promise.all([
      requestResult(metadataRequest),
      requestResult(eventsRequest),
      requestResult(scenariosRequest),
    ]);
    await done;
    if (!metadata) return null;
    const dossier = {
      ...(metadata as DossierMetadata),
      events: (events as StoredEvent[]).sort((a, b) => a.sequence - b.sequence),
      scenarios: scenarios as StoredScenario[],
    } as AnalysisDossier;
    const issues = validateAnalysisDossier(dossier);
    if (issues.length) throw new Error("Stored analysis dossier is invalid: " + issues.join(", "));
    return dossier;
  } finally {
    db.close();
  }
}

/**
 * Atomically appends one or more events against one expected dossier head.
 * The entire batch commits or aborts; scenario rows and event rows share the
 * same transaction. This is used for model approval/decision snapshots.
 */
export async function appendAnalysisDossierEventsLocally(
  dossierId: string,
  expectedHeadSequence: number,
  inputs: readonly AnalysisDossierEventInput[],
): Promise<AnalysisDossier> {
  if (!dossierId.trim() || !Number.isSafeInteger(expectedHeadSequence) || expectedHeadSequence < 0
    || inputs.length === 0) {
    throw new Error("Dossier ID, expected head sequence and at least one event are required.");
  }
  const db = await openDatabase();
  try {
    const transaction = db.transaction([DOSSIERS, EVENTS, SCENARIOS], "readwrite");
    const done = transactionDone(transaction);
    const dossierStore = transaction.objectStore(DOSSIERS);
    const eventStore = transaction.objectStore(EVENTS);
    const scenarioStore = transaction.objectStore(SCENARIOS);
    const metadataRequest = dossierStore.get(dossierId);
    const eventsRequest = eventStore.index("byDossier").getAll(IDBKeyRange.only(dossierId));
    const scenariosRequest = scenarioStore.index("byDossier").getAll(IDBKeyRange.only(dossierId));
    let completed = 0;
    let metadata: DossierMetadata | undefined;
    let events: StoredEvent[] = [];
    let scenarios: StoredScenario[] = [];
    let failure: Error | null = null;

    const abort = (error: unknown) => {
      failure = error instanceof Error ? error : new Error("Could not append analysis dossier event batch.");
      try { transaction.abort(); } catch { /* transaction may already be inactive */ }
    };
    const maybeAppend = () => {
      completed += 1;
      if (completed !== 3) return;
      try {
        if (!metadata) throw new Error("Analysis dossier does not exist.");
        if (metadata.headSequence !== expectedHeadSequence) {
          throw new Error("Analysis dossier changed in another tab; reload before appending.");
        }
        let current = {
          ...metadata,
          events: events.sort((a, b) => a.sequence - b.sequence),
          scenarios,
        } as AnalysisDossier;
        const appendedRows: StoredEvent[] = [];
        const newScenarioRows: StoredScenario[] = [];

        for (const input of inputs) {
          const next = appendDossierEvent(current, input);
          const appended = next.events[next.events.length - 1];
          appendedRows.push({ ...appended, dossierId } satisfies StoredEvent);
          current = next;

          if (input.kind === "scenario-created") {
            const payload = input.payload;
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
              throw new Error("Scenario creation event requires a structured payload.");
            }
            const data = payload as Record<string, unknown>;
            if (typeof data.scenarioId !== "string" || !data.scenarioId.trim()
              || typeof data.label !== "string" || !data.label.trim()
              || typeof data.baseRevisionId !== "string" || !data.baseRevisionId.trim()
              || typeof data.forkedFromEventId !== "string"
              || data.forkedFromEventId !== next.events[next.events.length - 2]?.eventId
              || data.baseRevisionId !== input.sourceRevisionId) {
              throw new Error("Scenario creation payload must identify the exact previous dossier head and base revision.");
            }
            const scenario: StoredScenario = {
              dossierId,
              scenarioId: data.scenarioId,
              label: data.label,
              baseRevisionId: data.baseRevisionId,
              createdAt: input.occurredAt,
              forkedFromEventId: data.forkedFromEventId,
            };
            if (current.scenarios.some(item => item.scenarioId === scenario.scenarioId)) {
              throw new Error("Scenario ID already exists.");
            }
            newScenarioRows.push(scenario);
            current = { ...current, scenarios: [...current.scenarios, scenario] };
          }
        }

        const validation = validateAnalysisDossier(current);
        if (validation.length) throw new Error("Appended dossier batch is invalid: " + validation.join(", "));
        for (const event of appendedRows) eventStore.add(event);
        for (const scenario of newScenarioRows) scenarioStore.add(scenario);
        dossierStore.put(metadataOf(current));
      } catch (error) {
        abort(error);
      }
    };

    metadataRequest.onsuccess = () => { metadata = metadataRequest.result as DossierMetadata | undefined; maybeAppend(); };
    eventsRequest.onsuccess = () => { events = eventsRequest.result as StoredEvent[]; maybeAppend(); };
    scenariosRequest.onsuccess = () => { scenarios = scenariosRequest.result as StoredScenario[]; maybeAppend(); };
    metadataRequest.onerror = () => abort(metadataRequest.error);
    eventsRequest.onerror = () => abort(eventsRequest.error);
    scenariosRequest.onerror = () => abort(scenariosRequest.error);

    try {
      await done;
    } catch (error) {
      throw failure ?? error;
    }
  } finally {
    db.close();
  }
  const updated = await loadAnalysisDossierLocally(dossierId);
  if (!updated) throw new Error("Appended analysis dossier could not be reloaded.");
  return updated;
}

/** Single-event convenience wrapper around the atomic batch operation. */
export async function appendAnalysisDossierEventLocally(
  dossierId: string,
  expectedHeadSequence: number,
  input: AnalysisDossierEventInput,
): Promise<AnalysisDossier> {
  return appendAnalysisDossierEventsLocally(dossierId, expectedHeadSequence, [input]);
}
