import { describe, expect, it } from "vitest";
import { createBuiltInCapabilityRegistry } from "../engineering/capabilities";
import { classifyEngineeringProblem } from "../engineering/classification";
import type { RecognitionHypothesis, RecognitionValue } from "../input/recognition-schema";
import { deriveEngineeringFactsFromRecognition } from "./recognition-classification";

const base = (id: string, kind: RecognitionHypothesis["kind"], value: RecognitionValue,
  reviewState: RecognitionHypothesis["reviewState"] = "confirmed"): RecognitionHypothesis => ({
  id, kind, value, confidence: 1, confidenceCalibration: "uncalibrated", reviewState,
  ...(reviewState === "confirmed" ? {
    semanticAssessment: {
      state: "confirmed" as const,
      meaning: "Reviewed engineering meaning",
      relatedEntityIds: [],
      reviewedAt: "2026-12-23T12:01:00.000Z",
      reviewedBy: "user" as const,
    },
  } : {}),
  evidence: [{ kind: "canvas-item", itemId: "source-" + id }],
  createdAt: "2026-12-23T12:00:00.000Z",
});

const hypothesis = (id: string, text: string, reviewState: RecognitionHypothesis["reviewState"] = "confirmed") =>
  base(id, "text", { kind: "text", text }, reviewState);

const line = (id: string, a: { x: number; y: number }, b: { x: number; y: number },
  reviewState: RecognitionHypothesis["reviewState"] = "confirmed") =>
  base(id, "line", { kind: "line", points: [a, b], coordinateSpace: "logical-canvas" }, reviewState);

const relation = (id: string, name: string, targetHypothesisIds: string[],
  reviewState: RecognitionHypothesis["reviewState"] = "confirmed") =>
  base(id, "relationship", { kind: "relationship", relation: name, targetHypothesisIds }, reviewState);

const polygon = (id: string, points: Array<{ x: number; y: number }>) =>
  base(id, "shape", { kind: "shape", shape: "polygon", points, coordinateSpace: "logical-canvas" });

describe("explicit recognition to engineering classification", () => {
  it("classifies an explicitly confirmed Persian/English 2D truss description", () => {
    const facts = deriveEngineeringFactsFromRecognition([hypothesis("h1", "خرپا ۲D / Truss")]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["truss-2d"]);
    expect(result.candidates[0].evidenceIds).toContain("recognition:h1");
  });

  it("classifies an explicitly confirmed CST plane-stress description", () => {
    const facts = deriveEngineeringFactsFromRecognition([hypothesis("h2", "2D plane stress CST")]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["cst-2d"]);
  });


  it("does not turn OCR-confirmed text into engineering facts before semantic review", () => {
    const candidate = {
      ...hypothesis("semantic-pending", "2D truss"),
      semanticAssessment: {
        state: "candidate" as const,
        meaning: "Possibly a 2D truss",
        relatedEntityIds: [],
      },
    };
    expect(deriveEngineeringFactsFromRecognition([candidate])).toEqual([]);
  });

  it("emits only an explicitly reviewed semantic engineering fact", () => {
    const reviewed = {
      ...hypothesis("support-1", "support symbol"),
      semanticAssessment: {
        state: "confirmed" as const,
        meaning: "Pinned support at node A",
        engineeringFactKind: "support-type",
        engineeringFactValue: "pinned",
        relatedEntityIds: ["node-A"],
        reviewedAt: "2026-12-23T12:02:00.000Z",
        reviewedBy: "user" as const,
      },
    };
    expect(deriveEngineeringFactsFromRecognition([reviewed])).toContainEqual({
      id: "semantic:support-1", kind: "support-type", value: "pinned", confirmed: true,
    });
  });

  it("does not use unconfirmed visual or text hypotheses", () => {
    expect(deriveEngineeringFactsFromRecognition([hypothesis("h3", "2D truss", "needs_review")])).toEqual([]);
  });

  it("does not silently choose between contradictory confirmed descriptions", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("h4", "2D truss"),
      hypothesis("h5", "2D plane stress CST"),
    ]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("ambiguous");
    expect(result.candidates).toHaveLength(0);
  });

  it("asks for element discretization when only continuum idealization is explicit", () => {
    const facts = deriveEngineeringFactsFromRecognition([hypothesis("h6", "2D plane stress continuum")]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("insufficient-information");
    expect(result.missingInformation.join(" ")).toContain("discretization");
  });

  it("does not infer a truss from free lines without reviewed member relationships", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      line("a", { x: 0, y: 0 }, { x: 1, y: 0 }),
      line("b", { x: 1, y: 0 }, { x: 1, y: 1 }),
    ]);
    expect(facts.some(item => item.kind === "idealization")).toBe(false);
  });

  it("recognizes connected axial members only through a confirmed semantic relation", () => {
    const hypotheses = [
      hypothesis("dimension", "2D"),
      line("a", { x: 0, y: 0 }, { x: 1, y: 0 }),
      line("b", { x: 1, y: 0 }, { x: 1, y: 1 }),
      relation("members", "truss-member", ["a", "b"]),
    ];
    const facts = deriveEngineeringFactsFromRecognition(hypotheses);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["truss-2d"]);
    expect(facts.some(item => item.id.includes("members") && item.id.includes("a"))).toBe(true);
  });

  it("does not classify disconnected reviewed member lines as a truss", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      line("a", { x: 0, y: 0 }, { x: 1, y: 0 }),
      line("b", { x: 3, y: 0 }, { x: 4, y: 0 }),
      relation("members", "truss-member", ["a", "b"]),
    ]);
    expect(classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry()).status).toBe("insufficient-information");
  });

  it("rejects a member group containing a disconnected extra member", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      line("a", { x: 0, y: 0 }, { x: 1, y: 0 }),
      line("b", { x: 1, y: 0 }, { x: 1, y: 1 }),
      line("c", { x: 3, y: 0 }, { x: 4, y: 0 }),
      relation("members", "truss-member", ["a", "b", "c"]),
    ]);
    expect(classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry()).status).toBe("insufficient-information");
  });

  it("recognizes a reviewed three-node CST element from a valid polygon", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      polygon("triangle", [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }]),
      relation("cst", "cst-element", ["triangle"]),
    ]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["cst-2d"]);
  });

  it("rejects a CST relation whose target has the wrong node count", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      polygon("quad", [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]),
      relation("cst", "cst-element", ["quad"]),
    ]);
    expect(classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry()).status).toBe("insufficient-information");
  });

  it("ignores unconfirmed geometry and relations", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      line("a", { x: 0, y: 0 }, { x: 1, y: 0 }),
      line("b", { x: 1, y: 0 }, { x: 1, y: 1 }),
      relation("members", "truss-member", ["a", "b"], "needs_review"),
    ]);
    expect(facts.some(item => item.kind === "idealization")).toBe(false);
  });

  it("ignores relations with unresolved target IDs", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      relation("broken", "cst-element", ["missing-target"]),
    ]);
    expect(facts.some(item => item.kind === "idealization")).toBe(false);
  });
  it("rejects a self-intersecting four-node element boundary", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      polygon("crossed", [{ x: 0, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 3 }, { x: 2, y: 0 }]),
      relation("q4", "q4-element", ["crossed"]),
    ]);
    expect(facts.some(item => item.kind === "idealization")).toBe(false);
  });

  it("recognizes a valid Q4 boundary with four ordered corner nodes", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      polygon("q4-boundary", [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }]),
      relation("q4", "q4-element", ["q4-boundary"]),
    ]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["q4-2d"]);
  });

  it("recognizes a valid Q8 boundary with eight ordered perimeter nodes", () => {
    const facts = deriveEngineeringFactsFromRecognition([
      hypothesis("dimension", "2D"),
      polygon("q8-boundary", [
        { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
        { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 },
        { x: 0, y: 2 }, { x: 0, y: 1 },
      ]),
      relation("q8", "q8-element", ["q8-boundary"]),
    ]);
    const result = classifyEngineeringProblem(facts, createBuiltInCapabilityRegistry());
    expect(result.status).toBe("classified");
    expect(result.candidates.map(item => item.capabilityId)).toEqual(["q8-2d"]);
  });

});
