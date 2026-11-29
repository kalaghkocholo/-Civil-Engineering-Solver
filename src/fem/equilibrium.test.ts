import { describe, expect, it } from "vitest";
import { computePlanarMomentBalance } from "./equilibrium";

describe("planar global moment equilibrium", () => {
  it("balances external and nodal residual moments about the global origin", () => {
    const nodes = [
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 2, y: 0 },
      { id: "C", x: 0, y: 3 }
    ];
    const external = [0, 0, 0, 5, 0, 0];
    const residual = [0, 0, 0, -5, 0, 0];
    const result = computePlanarMomentBalance(nodes, external, residual);
    expect(result.appliedMoment).toBe(10);
    expect(result.nodalResidualMoment).toBe(-10);
    expect(result.residual).toBe(0);
  });

  it("rejects incomplete or non-finite nodal force vectors", () => {
    const nodes = [{ id: "A", x: 0, y: 0 }];
    expect(() => computePlanarMomentBalance(nodes, [], [0, 0])).toThrow(/two force components/);
    expect(() => computePlanarMomentBalance(nodes, [0, Number.NaN], [0, 0])).toThrow(/non-finite/);
  });
});
