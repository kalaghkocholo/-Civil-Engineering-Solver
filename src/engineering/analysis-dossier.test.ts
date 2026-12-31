import { describe, expect, it } from "vitest";
import {
  appendDossierEvent,
  appendScenarioEvent,
  createAnalysisDossier,
  deriveConfirmedProjectMemory,
  deriveDossierAnalysisCompletion,
  forkDossierScenario,
  validateAnalysisDossier,
} from "./analysis-dossier";

const seed = () => appendDossierEvent(createAnalysisDossier({
  dossierId: "dossier-1", projectId: "project-1", createdAt: "2026-01-01T00:00:00.000Z",
}), {
  eventId: "event-1",
  kind: "fact-proposed",
  occurredAt: "2026-01-01T00:01:00.000Z",
  sourceRevisionId: "revision-1",
  scenarioId: null,
  payload: { factId: "support-A", kind: "support-type", value: "hinge", evidenceIds: ["source-support-A"], confirmedBy: "user", confirmedAt: "2026-01-01T00:02:00.000Z" },
});

describe("engineering analysis dossier", () => {
  it("appends immutable, sequential events without changing the prior snapshot", () => {
    const first = seed();
    const second = appendDossierEvent(first, {
      eventId: "event-2", kind: "fact-confirmed", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "support-A", kind: "support-type", value: "hinge", evidenceIds: ["source-support-A"], confirmedBy: "user", confirmedAt: "2026-01-01T00:02:00.000Z" },
    });
    expect(first.headSequence).toBe(1);
    expect(second.headSequence).toBe(2);
    expect(first.events).toHaveLength(1);
    expect(Object.isFrozen(second.events[1].payload)).toBe(true);
    expect(validateAnalysisDossier(second)).toEqual([]);
  });

  it("rejects duplicate event IDs and malformed event chains", () => {
    const first = seed();
    expect(() => appendDossierEvent(first, {
      eventId: "event-1", kind: "evidence-recorded", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null, payload: {},
    })).toThrow(/unique/);
    const corrupted = { ...first, headSequence: 4 };
    expect(validateAnalysisDossier(corrupted)).toContain("invalid-dossier-head-sequence");
  });


  it("rejects confirmed facts without explicit reviewer provenance and evidence references", () => {
    const dossier = seed();
    expect(() => appendDossierEvent(dossier, {
      eventId: "unreviewed-fact", kind: "fact-confirmed",
      occurredAt: "2026-01-01T00:02:00.000Z", sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "support-B", kind: "support-type", value: "fixed" },
    })).toThrow(/reviewer-time-value-and-source-evidence/);
  });

  it("derives project memory only from explicitly confirmed base-project facts", () => {
    let dossier = seed();
    dossier = appendDossierEvent(dossier, {
      eventId: "event-2", kind: "fact-confirmed", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "E", kind: "elastic-modulus", value: 200, unit: "GPa", evidenceIds: ["source-E"], confirmedBy: "user", confirmedAt: "2026-01-01T00:02:00.000Z" },
    });
    const withScenario = forkDossierScenario({
      dossier, scenarioId: "scenario-A", label: "Alternative support",
      baseRevisionId: "revision-1", createdAt: "2026-01-01T00:03:00.000Z", eventId: "event-3",
    });
    const scenarioOnly = appendScenarioEvent({
      dossier: withScenario, scenarioId: "scenario-A", eventId: "event-4",
      occurredAt: "2026-01-01T00:04:00.000Z", sourceRevisionId: "scenario-revision-2",
      payload: { factId: "E", kind: "elastic-modulus", value: 100, unit: "GPa" },
    });
    expect(deriveConfirmedProjectMemory(scenarioOnly)).toEqual([{
      factId: "E", kind: "elastic-modulus", value: 200, unit: "GPa",
      sourceRevisionId: "revision-1", sourceEventId: "event-2",
      confirmedAt: "2026-01-01T00:02:00.000Z",
    }]);
  });


  it("removes a previously confirmed fact from project memory after an explicit rejection event", () => {
    let dossier = appendDossierEvent(createAnalysisDossier({
      dossierId: "dossier-reject", projectId: "project-1", createdAt: "2026-01-01T00:00:00.000Z",
    }), {
      eventId: "event-confirmed", kind: "fact-confirmed", occurredAt: "2026-01-01T00:01:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "support-A", kind: "support-type", value: "fixed", evidenceIds: ["source-support-A"], confirmedBy: "user", confirmedAt: "2026-01-01T00:01:00.000Z" },
    });
    dossier = appendDossierEvent(dossier, {
      eventId: "event-rejected", kind: "fact-rejected", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-2", scenarioId: null,
      payload: { factId: "support-A", reason: "review found conflicting source evidence", evidenceIds: ["source-conflict"] },
    });
    expect(deriveConfirmedProjectMemory(dossier)).toEqual([]);
  });


  it("does not mark an analysis complete until a matching completed run and passed result validation exist", () => {
    const hash = "a".repeat(64);
    let dossier = appendDossierEvent(seed(), {
      eventId: "run-1", kind: "solver-run-recorded", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        runId: "run-1", requestId: "request-1", modelRevisionId: "model-r2",
        solverRequestHash: hash, engineId: "engine-wasm", engineBuildId: "build-17",
        executionStatus: "completed",
      },
    });
    expect(deriveDossierAnalysisCompletion(dossier).status).toBe("incomplete");
    dossier = appendDossierEvent(dossier, {
      eventId: "validation-1", kind: "result-validation-completed",
      occurredAt: "2026-01-01T00:03:00.000Z", sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        runId: "run-1", resultSetId: "results-1", modelRevisionId: "model-r2",
        solverRequestHash: hash, validationStatus: "passed",
      },
    });
    expect(deriveDossierAnalysisCompletion(dossier)).toEqual({
      status: "completed", runId: "run-1", resultSetId: "results-1", modelRevisionId: "model-r2",
    });
    dossier = appendDossierEvent(dossier, {
      eventId: "report-1", kind: "report-created",
      occurredAt: "2026-01-01T00:04:00.000Z", sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        reportId: "report-1", runId: "run-1", resultSetId: "results-1",
        modelRevisionId: "model-r2", solverRequestHash: hash, reportStatus: "final",
      },
    });
    expect(validateAnalysisDossier(dossier)).toEqual([]);
  });


  it("requires complete provenance and diagnostics for every truss run record", () => {
    const payload = {
      runId: "truss-run", requestId: "request-truss", modelRevisionId: "model-r3",
      solverRequestHash: "a".repeat(64), modelHash: "b".repeat(64),
      engineId: "typescript-truss-dense", engineVersion: "1.0.0", engineBuildId: "1.0.0",
      formulation: "axial-only-2d-truss", algorithm: "cholesky", units: "SI",
      analysisScope: "2D linear static axial truss",
      qualificationStatus: "experimental / not production-qualified",
      resultValidationOutcome: "passed", cond_raw: 2, cond_scaled: 1.5,
      conditioningStatus: "below-warning-threshold", r_member_max: 0.001, r_u: 0.001,
      worstMemberId: "AB", physicalValidityStatus: "below-warning-screen",
      diagnostics: { solver: { converged: true } }, executionStatus: "completed",
      timestamp: "2026-12-31T12:00:00.000Z",
    };
    const accepted = appendDossierEvent(seed(), {
      eventId: "truss-run-record", kind: "solver-run-recorded",
      occurredAt: "2026-12-31T12:00:00.000Z", sourceRevisionId: "model-r3",
      scenarioId: null, payload,
    });
    expect(validateAnalysisDossier(accepted)).toEqual([]);
    const incomplete = { ...payload };
    delete (incomplete as Partial<typeof payload>).modelHash;
    expect(() => appendDossierEvent(seed(), {
      eventId: "truss-run-incomplete", kind: "solver-run-recorded",
      occurredAt: "2026-12-31T12:00:00.000Z", sourceRevisionId: "model-r3",
      scenarioId: null, payload: incomplete,
    })).toThrow(/complete-execution-provenance-and-diagnostics/);
  });

  it("rejects result validation or reports detached from the exact run and request hash", () => {
    const hash = "b".repeat(64);
    const run = appendDossierEvent(seed(), {
      eventId: "run-2", kind: "solver-run-recorded", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        runId: "run-2", requestId: "request-2", modelRevisionId: "model-r2",
        solverRequestHash: hash, engineId: "engine-wasm", engineBuildId: "build-17",
        executionStatus: "completed",
      },
    });
    expect(() => appendDossierEvent(run, {
      eventId: "validation-wrong", kind: "result-validation-completed",
      occurredAt: "2026-01-01T00:03:00.000Z", sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        runId: "run-2", resultSetId: "results-2", modelRevisionId: "model-r2",
        solverRequestHash: "c".repeat(64), validationStatus: "passed",
      },
    })).toThrow(/hash-does-not-match/);
    expect(() => appendDossierEvent(run, {
      eventId: "report-early", kind: "report-created",
      occurredAt: "2026-01-01T00:03:00.000Z", sourceRevisionId: "canvas-r1", scenarioId: null,
      payload: {
        reportId: "report-2", runId: "run-2", resultSetId: "results-2",
        modelRevisionId: "model-r2", solverRequestHash: hash, reportStatus: "final",
      },
    })).toThrow(/passed-result-validation/);
  });

  it("requires a scenario to fork from a recorded event and use its own revision", () => {
    const dossier = seed();
    const forked = forkDossierScenario({
      dossier, scenarioId: "scenario-A", label: "What if",
      baseRevisionId: "revision-1", createdAt: "2026-01-01T00:03:00.000Z", eventId: "event-2",
    });
    expect(() => appendScenarioEvent({
      dossier: forked, scenarioId: "scenario-A", eventId: "event-3",
      occurredAt: "2026-01-01T00:04:00.000Z", sourceRevisionId: "revision-1", payload: {},
    })).toThrow(/own revision/);
  });
});
