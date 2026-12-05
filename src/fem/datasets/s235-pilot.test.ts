import { describe, expect, it } from "vitest";
import type { Node2D, Q8Element2D } from "../../domain/model";
import { identifyVerticalQ8BoundaryEdges } from "./s235-pilot";

describe("S235 Q8 pilot boundary audit helpers", () => {
  it("uses the same Q8 local edge convention as the global solver", () => {
    const nodes: Node2D[] = [
      { id: "1", x: 0, y: 0 }, { id: "2", x: 2, y: 0 }, { id: "3", x: 2, y: 1 }, { id: "4", x: 0, y: 1 },
      { id: "5", x: 1, y: 0 }, { id: "6", x: 2, y: 0.5 }, { id: "7", x: 1, y: 1 }, { id: "8", x: 0, y: 0.5 }
    ];
    const elements: Q8Element2D[] = [{ id: "1", nodes: ["1", "2", "3", "4", "5", "6", "7", "8"], material: "steel" }];
    const audit = identifyVerticalQ8BoundaryEdges(nodes, elements);
    expect(audit.minX).toBe(0); expect(audit.maxX).toBe(2);
    expect(audit.leftNodeIds).toEqual(["1", "4", "8"]);
    expect(audit.rightNodeIds).toEqual(["2", "3", "6"]);
    expect(audit.leftEdges).toEqual([{ element: "1", edge: 3 }]);
    expect(audit.rightEdges).toEqual([{ element: "1", edge: 1 }]);
  });
  it("rejects empty or horizontally degenerate meshes", () => {
    expect(() => identifyVerticalQ8BoundaryEdges([], [])).toThrow(/non-empty mesh/);
    const nodes: Node2D[] = Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), x: 1, y: i }));
    const elements: Q8Element2D[] = [{ id: "1", nodes: ["1", "2", "3", "4", "5", "6", "7", "8"], material: "steel" }];
    expect(() => identifyVerticalQ8BoundaryEdges(nodes, elements)).toThrow(/horizontal extent/);
  });
});
