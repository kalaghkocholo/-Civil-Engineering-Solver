import { describe, expect, it } from "vitest";
import { createBuiltInCapabilityRegistry } from "../engineering/capabilities";
import { classifyEngineeringProblem } from "../engineering/classification";
import type { RecognitionHypothesis } from "../input/recognition-schema";
import { deriveEngineeringFactsFromRecognition } from "./recognition-classification";

const hypothesis = (id: string, text: string, reviewState: RecognitionHypothesis["reviewState"] = "confirmed"): RecognitionHypothesis => ({
  id,
  kind: "text",
  value: { kind: "text", text },
  confidence: 1,
  confidenceCalibration: "uncalibrated",
  reviewState,
  evidence: [{ kind: "canvas-item", itemId: "source-text" }],
  createdAt: "2026-12-23T12:00:00.000Z",
});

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
});
