import { describe, expect, it } from "vitest";
import type { Node2D } from "../domain/model";
import { evaluateQ4ElementQuality, summarizeQ4MeshQuality } from "./q4-mesh-quality";

const regular: [Node2D, Node2D, Node2D, Node2D] = [
  { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
  { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
];

describe("Q4 mesh quality", () => {
  it("reports regular rectangle metrics without warnings", () => {
    const quality = evaluateQ4ElementQuality("Q1", regular);
    expect(quality.area).toBeCloseTo(2, 12);
    expect(quality.minJacobian).toBeCloseTo(0.5, 12);
    expect(quality.maxJacobian).toBeCloseTo(0.5, 12);
    expect(quality.minScaledJacobian).toBeCloseTo(1, 12);
    expect(quality.maxAspectRatio).toBeCloseTo(2, 12);
    expect(quality.maxSkewness).toBeCloseTo(0, 12);
    expect(quality.warnings).toEqual([]);
  });

  it("flags a valid but highly stretched element instead of rejecting it", () => {
    const stretched: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 100, y: 0 },
      { id: "C", x: 100, y: 1 }, { id: "D", x: 0, y: 1 }
    ];
    const quality = evaluateQ4ElementQuality("Q-stretched", stretched);
    expect(quality.area).toBeCloseTo(100, 10);
    expect(quality.warnings).toContain("high-edge-aspect-ratio");
    expect(() => evaluateQ4ElementQuality("Q-stretched", stretched)).not.toThrow();
  });

  it("rejects inverted, collapsed and duplicate-node geometry", () => {
    const inverted: [Node2D, Node2D, Node2D, Node2D] = [regular[0], regular[3], regular[2], regular[1]];
    expect(() => evaluateQ4ElementQuality("Q-inverted", inverted)).toThrow(/Jacobian/);
    const collapsed: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 2, y: 0 }, { id: "D", x: 3, y: 0 }
    ];
    expect(() => evaluateQ4ElementQuality("Q-flat", collapsed)).toThrow(/Jacobian|edge/);
    expect(() => evaluateQ4ElementQuality("Q-duplicate", [regular[0], regular[1], regular[1], regular[3]])).toThrow(/distinct/);
  });

  it("summarizes per-element warnings and global extrema", () => {
    const good = evaluateQ4ElementQuality("Q-good", regular);
    const long: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "E", x: 0, y: 0 }, { id: "F", x: 20, y: 0 },
      { id: "G", x: 20, y: 1 }, { id: "H", x: 0, y: 1 }
    ];
    const bad = evaluateQ4ElementQuality("Q-long", long);
    const summary = summarizeQ4MeshQuality([good, bad]);
    expect(summary.elementCount).toBe(2);
    expect(summary.warningCount).toBe(1);
    expect(summary.warningElementIds).toEqual(["Q-long"]);
    expect(summary.maxAspectRatio).toBeGreaterThan(10);
  });
});
