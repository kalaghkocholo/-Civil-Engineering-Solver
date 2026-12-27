import { describe, expect, it } from "vitest";
import {
  appendDossierEvent,
  appendScenarioEvent,
  createAnalysisDossier,
  deriveConfirmedProjectMemory,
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
  payload: { factId: "support-A", kind: "support-type", value: "hinge" },
});

describe("engineering analysis dossier", () => {
  it("appends immutable, sequential events without changing the prior snapshot", () => {
    const first = seed();
    const second = appendDossierEvent(first, {
      eventId: "event-2", kind: "fact-confirmed", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "support-A", kind: "support-type", value: "hinge" },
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

  it("derives project memory only from explicitly confirmed base-project facts", () => {
    let dossier = seed();
    dossier = appendDossierEvent(dossier, {
      eventId: "event-2", kind: "fact-confirmed", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-1", scenarioId: null,
      payload: { factId: "E", kind: "elastic-modulus", value: 200, unit: "GPa" },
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
      payload: { factId: "support-A", kind: "support-type", value: "fixed" },
    });
    dossier = appendDossierEvent(dossier, {
      eventId: "event-rejected", kind: "fact-rejected", occurredAt: "2026-01-01T00:02:00.000Z",
      sourceRevisionId: "revision-2", scenarioId: null,
      payload: { factId: "support-A", reason: "review found conflicting source evidence" },
    });
    expect(deriveConfirmedProjectMemory(dossier)).toEqual([]);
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
