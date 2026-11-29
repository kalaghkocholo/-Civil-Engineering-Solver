import { describe, expect, it } from "vitest";
import { assessQ4ConvergenceIndex, assessQ4ObservedOrderStability } from "./q4-convergence-index";

describe("Q4 three-level convergence index", () => {
  it("recovers the order and exact Richardson limit for a synthetic second-order sequence", () => {
    const result = assessQ4ConvergenceIndex([
      { h: 1, value: 10.4, dofCount: 20 },
      { h: 0.5, value: 10.1, dofCount: 60 },
      { h: 0.25, value: 10.025, dofCount: 200 }
    ]);
    expect(result.observedOrder).toBeCloseTo(2, 12);
    expect(result.extrapolatedValue).toBeCloseTo(10, 12);
    expect(result.fineGridConvergenceIndexPercent).toBeGreaterThan(0);
    expect(result.status).toBe("converged");
  });

  it("withholds GCI for nonuniform refinement or oscillatory QoI", () => {
    const nonuniform = assessQ4ConvergenceIndex([
      { h: 1, value: 8 }, { h: 0.6, value: 9.5 }, { h: 0.2, value: 9.9 }
    ]);
    expect(nonuniform.status).toBe("insufficient-data");
    expect(nonuniform.fineGridConvergenceIndexPercent).toBeNull();

    const oscillatory = assessQ4ConvergenceIndex([
      { h: 1, value: 8 }, { h: 0.5, value: 10 }, { h: 0.25, value: 9.5 }
    ]);
    expect(oscillatory.status).toBe("insufficient-data");
    expect(oscillatory.monotonic).toBe(false);
  });

  it("distinguishes a review result when the target tolerance is not met", () => {
    const result = assessQ4ConvergenceIndex([
      { h: 1, value: 8 }, { h: 0.5, value: 9.5 }, { h: 0.25, value: 9.9 }
    ], { targetTolerancePercent: 0.01 });
    expect(result.status).toBe("review");
    expect(result.fineGridConvergenceIndexPercent).toBeGreaterThan(0.01);
  });

  it("validates level order, metadata and option ranges", () => {
    expect(() => assessQ4ConvergenceIndex([{ h: 1, value: 1 }, { h: 0.5, value: 2 }]))
      .toThrow(/exactly three/);
    expect(() => assessQ4ConvergenceIndex([
      { h: 1, value: 1 }, { h: 0.5, value: 2 }, { h: 0.25, value: 3 }
    ], { refinementRatioTolerance: 1 })).toThrow(/less than one/);
    expect(() => assessQ4ConvergenceIndex([
      { h: 0.25, value: 1 }, { h: 0.5, value: 2 }, { h: 1, value: 3 }
    ])).toThrow(/coarse-to-fine/);
    expect(() => assessQ4ConvergenceIndex([
      { h: 1, value: 1, dofCount: 20 }, { h: 0.5, value: 2, dofCount: 18 },
      { h: 0.25, value: 3, dofCount: 50 }
    ])).toThrow(/DOF counts must increase/);
  });
});


describe("Q4 four-level observed-order stability", () => {
  it("recognizes a stable second-order sequence across overlapping windows", () => {
    const result = assessQ4ObservedOrderStability([
      { h: 1, value: 10.4 }, { h: 0.5, value: 10.1 },
      { h: 0.25, value: 10.025 }, { h: 0.125, value: 10.00625 }
    ], { labels: ["coarse", "medium", "fine", "finest"] });
    expect(result.status).toBe("stable");
    expect(result.coarseObservedOrder).toBeCloseTo(2, 12);
    expect(result.fineObservedOrder).toBeCloseTo(2, 12);
    expect(result.relativeOrderChange).toBeCloseTo(0, 12);
    expect(result.levels).toEqual(["coarse", "medium", "fine", "finest"]);
  });

  it("flags changing observed order and withholds results for nonuniform or oscillatory sequences", () => {
    const changing = assessQ4ObservedOrderStability([
      { h: 1, value: 11.1 }, { h: 0.5, value: 10.275 },
      { h: 0.25, value: 10.065625 }, { h: 0.125, value: 10.014453125 }
    ], { orderStabilityTolerance: 0.001 });
    expect(changing.status).toBe("unstable");
    expect(changing.relativeOrderChange).toBeGreaterThan(0.001);

    const nonuniform = assessQ4ObservedOrderStability([
      { h: 1, value: 8 }, { h: 0.6, value: 9 },
      { h: 0.3, value: 9.7 }, { h: 0.1, value: 9.9 }
    ]);
    expect(nonuniform.status).toBe("insufficient-data");

    const oscillatory = assessQ4ObservedOrderStability([
      { h: 1, value: 8 }, { h: 0.5, value: 10 },
      { h: 0.25, value: 9.5 }, { h: 0.125, value: 9.8 }
    ]);
    expect(oscillatory.status).toBe("insufficient-data");
    expect(oscillatory.monotonic).toBe(false);
  });

  it("validates four-level order, refinement and tolerance inputs", () => {
    expect(() => assessQ4ObservedOrderStability([
      { h: 0.5, value: 1 }, { h: 1, value: 2 },
      { h: 0.25, value: 3 }, { h: 0.125, value: 4 }
    ])).toThrow(/coarse-to-fine/);
    expect(() => assessQ4ObservedOrderStability([
      { h: 1, value: 1 }, { h: 0.5, value: 2 },
      { h: 0.25, value: 3 }, { h: 0.125, value: 4 }
    ], { orderStabilityTolerance: 1 })).toThrow(/between zero and one/);
  });
});
