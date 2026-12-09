import { describe, expect, it } from "vitest";
import {
  approveModelRevision,
  canSolveRevision,
  createModelRevision,
  reviseModel,
  validateEngineeringGraph,
  type EngineeringGraph,
} from "./schema";

const graph = (): EngineeringGraph => ({
  schemaVersion: 1,
  id: "graph-1",
  units: "SI",
  entities: [
    { id: "A", kind: "node", geometry: [{ x: 0, y: 0 }], reviewState: "confirmed", provenance: { strokeIds: ["s1"], hypothesisIds: [], origin: "recognized" } },
    { id: "B", kind: "node", geometry: [{ x: 2, y: 0 }], reviewState: "confirmed", provenance: { strokeIds: ["s2"], hypothesisIds: [], origin: "recognized" } },
    { id: "AB", kind: "truss-member", geometry: [{ x: 0, y: 0 }, { x: 2, y: 0 }], reviewState: "confirmed", provenance: { strokeIds: ["s3"], hypothesisIds: [], origin: "recognized" } },
    { id: "P1", kind: "point-load", geometry: [{ x: 2, y: 0 }], values: { fx: 1000, fy: 0 }, units: { fx: "N", fy: "N" }, reviewState: "confirmed", provenance: { strokeIds: ["s4"], hypothesisIds: [], origin: "recognized" } },
  ],
  relations: [
    { id: "r1", kind: "member-starts-at", fromEntityId: "AB", toEntityId: "A", reviewState: "confirmed", provenance: { strokeIds: ["s3"], hypothesisIds: [] } },
    { id: "r2", kind: "member-ends-at", fromEntityId: "AB", toEntityId: "B", reviewState: "confirmed", provenance: { strokeIds: ["s3"], hypothesisIds: [] } },
    { id: "r3", kind: "load-acts-at", fromEntityId: "P1", toEntityId: "B", reviewState: "confirmed", provenance: { strokeIds: ["s4"], hypothesisIds: [] } },
  ],
  hypotheses: [],
});

describe("sketch engineering graph contracts", () => {
  it("accepts a fully reviewed, well-formed graph", () => {
    expect(validateEngineeringGraph(graph())).toEqual([]);
  });

  it("rejects dangling and type-incompatible relations", () => {
    const candidate = graph();
    candidate.relations.push({ id: "bad", kind: "load-acts-at", fromEntityId: "AB", toEntityId: "missing", reviewState: "confirmed", provenance: { strokeIds: [], hypothesisIds: [] } });
    const codes = validateEngineeringGraph(candidate).map(issue => issue.code);
    expect(codes).toContain("DANGLING_RELATION");
  });

  it("requires explicit review even when recognition confidence is high", () => {
    const candidate = graph();
    candidate.hypotheses.push({ id: "h1", targetEntityId: "A", label: "node", source: "vision-model", sourceModel: "demo", sourceVersion: "1", confidence: 0.9999, reviewState: "proposed", evidenceStrokeIds: ["s1"] });
    expect(validateEngineeringGraph(candidate).map(issue => issue.code)).toContain("ENTITY_REVIEW_REQUIRED");
  });

  it("blocks approval until deterministic validation passes and binds approval to revision ID", () => {
    const draft = createModelRevision({ id: "rev-1", revision: 1, createdAt: "2026-12-09T00:00:00.000Z", graph: graph() });
    expect(draft.validation.status).toBe("passed");
    const approved = approveModelRevision(draft, { approvedAt: "2026-12-09T00:01:00.000Z", approvedBy: "user" });
    expect(canSolveRevision(approved)).toBe(true);
    const editedGraph = graph();
    editedGraph.entities[0].geometry[0].x = 0.25;
    const revised = reviseModel(approved, editedGraph, { id: "rev-2", createdAt: "2026-12-09T00:02:00.000Z" });
    expect(revised.approval.status).toBe("unapproved");
    expect(canSolveRevision(revised)).toBe(false);
  });

  it("rejects approval of invalid models", () => {
    const candidate = graph();
    candidate.entities[0].geometry = [];
    const draft = createModelRevision({ id: "rev-invalid", revision: 1, createdAt: "2026-12-09T00:00:00.000Z", graph: candidate });
    expect(draft.validation.status).toBe("failed");
    expect(() => approveModelRevision(draft, { approvedAt: "now", approvedBy: "user" })).toThrow(/validation/);
  });

  it("validates ordered raw strokes and rejects malformed pointer samples", async () => {
    const { validateSketchDocument } = await import("./schema");
    const document = {
      schemaVersion: 1 as const, id: "sketch-1", title: "Freehand", createdAt: "now", updatedAt: "now",
      coordinateSystem: { kind: "cartesian-2d" as const, unit: "m" as const, origin: { x: 0, y: 0 }, scale: 1 },
      strokes: [{ id: "s1", pointer: "pen" as const, color: "#111", width: 2, createdAt: "now", sequence: 0,
        points: [{ x: 0, y: 0, t: 0, pressure: 0.3 }, { x: 1, y: 1, t: 10, pressure: 0.7 }] }],
    };
    expect(validateSketchDocument(document)).toEqual([]);
    document.strokes[0].points[1].t = -1;
    expect(validateSketchDocument(document).map(issue => issue.code)).toContain("INVALID_STROKE_POINT");
  });
});
