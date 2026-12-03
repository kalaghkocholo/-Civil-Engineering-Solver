// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import type { Q4HangingNodeConstraint } from "../q4-hanging-node";
import {
  solveQ4_2DSparse,
  solveQ4_2DSparseWithAmdNativeModule
} from "../plane-stress-q4-sparse";
import {
  createEmscriptenSuiteSparseAmdModule,
  type EmscriptenSuiteSparseAmdModule
} from "../suitesparse-amd-wasm-runtime";

const enabled = process.env.RUN_SUITE_SPARSE_AMD_INTEGRATION === "1";

function loadedCantilever(): PlaneStressQ4Model {
  const divisionsX = 12, divisionsY = 4, length = 4, height = 0.2, tipLoad = 1_000;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisionsY; j++) for (let i = 0; i <= divisionsX; i++) {
    nodes.push({ id: `N${i}_${j}`, x: length * i / divisionsX, y: height * j / divisionsY });
  }
  const id = (i: number, j: number) => `N${i}_${j}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    elements.push({
      id: `Q${elements.length + 1}`,
      nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
      material: "mat"
    });
  }
  const rightElements = elements.filter(element =>
    element.nodes[1].startsWith(`N${divisionsX}_`)
    && element.nodes[2].startsWith(`N${divisionsX}_`)
  );
  return {
    nodes,
    elements,
    materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
    loads: [],
    supports: nodes.filter(node => node.x === 0).map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: rightElements.map(element => ({
      id: `tip-${element.id}`, element: element.id, edge: 1,
      tx: 0, ty: -tipLoad / (height * 0.01)
    }))
  };
}


function hangingCantilever(): { model: PlaneStressQ4Model; constraints: Q4HangingNodeConstraint[] } {
  const model: PlaneStressQ4Model = {
    nodes: [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "F", x: 2, y: 0 }, { id: "G", x: 2, y: 0.5 },
      { id: "E", x: 1, y: 0.5 }, { id: "H", x: 2, y: 1 }
    ],
    elements: [
      { id: "C0", nodes: ["A", "B", "C", "D"], material: "mat" },
      { id: "R1", nodes: ["B", "F", "G", "E"], material: "mat" },
      { id: "R2", nodes: ["E", "G", "H", "C"], material: "mat" }
    ],
    materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
    loads: [],
    supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }],
    edgeTractions: [
      { id: "right-bottom", element: "R1", edge: 1, tx: 0, ty: -100_000 },
      { id: "right-top", element: "R2", edge: 1, tx: 0, ty: -100_000 }
    ]
  };
  const constraints: Q4HangingNodeConstraint[] = [{
    slaveNodeId: "E", x: 1, y: 0.5,
    masterNodeIds: ["B", "C"], weights: [0.5, 0.5],
    dofs: ["ux", "uy"], refinedElementId: "R1", coarseElementId: "C0", edgeKey: "B|C"
  }];
  return { model, constraints };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function measure<T>(operation: () => T, repetitions = 5) {
  operation(); // warm-up
  const samples: Array<{ elapsedMs: number; value: T }> = [];
  for (let index = 0; index < repetitions; index++) {
    const started = performance.now();
    const value = operation();
    samples.push({ elapsedMs: performance.now() - started, value });
  }
  return {
    value: samples[samples.length - 1].value,
    samples,
    medianMs: median(samples.map(sample => sample.elapsedMs)),
    minMs: Math.min(...samples.map(sample => sample.elapsedMs)),
    maxMs: Math.max(...samples.map(sample => sample.elapsedMs))
  };
}

function solutionDifferences(
  reference: ReturnType<typeof solveQ4_2DSparse>,
  candidate: ReturnType<typeof solveQ4_2DSparse>,
  model: PlaneStressQ4Model
) {
  let displacement = 0, reaction = 0;
  let displacementScale = 0, reactionScale = 0;
  for (const node of model.nodes) {
    displacement = Math.max(displacement,
      Math.abs(reference.displacement[node.id].ux - candidate.displacement[node.id].ux),
      Math.abs(reference.displacement[node.id].uy - candidate.displacement[node.id].uy));
    reaction = Math.max(reaction,
      Math.abs(reference.reactions[node.id].rx - candidate.reactions[node.id].rx),
      Math.abs(reference.reactions[node.id].ry - candidate.reactions[node.id].ry));
    displacementScale = Math.max(displacementScale,
      Math.abs(reference.displacement[node.id].ux), Math.abs(reference.displacement[node.id].uy));
    reactionScale = Math.max(reactionScale,
      Math.abs(reference.reactions[node.id].rx), Math.abs(reference.reactions[node.id].ry));
  }
  return {
    maximumAbsoluteDisplacementDifference: displacement,
    maximumRelativeDisplacementDifference: displacement / Math.max(displacementScale, Number.MIN_VALUE),
    maximumAbsoluteReactionDifference: reaction,
    maximumRelativeReactionDifference: reaction / Math.max(reactionScale, 1)
  };
}

describe("real SuiteSparse AMD 3.3.4 Q4 reduced-system integration", () => {
  it.skipIf(!enabled)("benchmarks actual AMD on the assembled Q4 cantilever reduced stiffness matrix", async () => {
    const modulePath = process.env.CIVIL_AMD_WASM_MODULE;
    if (!modulePath) throw new Error("CIVIL_AMD_WASM_MODULE must point to the built AMD ES module.");
    const imported = await import(/* @vite-ignore */ modulePath) as {
      default: () => Promise<EmscriptenSuiteSparseAmdModule>
    };
    const wasm = await imported.default();
    const native = createEmscriptenSuiteSparseAmdModule(wasm);
    const model = loadedCantilever();

    const natural = measure(() => solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "natural"
    }));
    const rcm = measure(() => solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    }));
    const minimumDegree = measure(() => solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "minimum-degree"
    }));
    const amd = measure(() => solveQ4_2DSparseWithAmdNativeModule(model, native, "plane-stress"));

    const reference = natural.value;
    const candidates = [
      { name: "rcm", result: rcm.value },
      { name: "minimum-degree", result: minimumDegree.value },
      { name: "amd", result: amd.value }
    ];
    const equivalence = Object.fromEntries(candidates.map(candidate => [
      candidate.name, solutionDifferences(reference, candidate.result, model)
    ]));
    for (const candidate of [reference, rcm.value, minimumDegree.value, amd.value]) {
      expect(candidate.solver.method).toBe("sparse-direct-cholesky");
      expect(candidate.solver.relativeResidual).toBeLessThan(1e-9);
      expect(candidate.freeDofResidual).toBeLessThan(1e-3);
      expect(candidate.forceBalance.resultant).toBeLessThan(1e-5);
      expect(candidate.solver.factorNonzeros).toBeGreaterThan(0);
    }
    expect(amd.value.amdOrdering?.version).toBe("3.3.4");
    expect(amd.value.amdOrdering?.status).toBe("ok");
    expect(amd.value.solver.ordering).toBe("amd");
    expect(amd.value.amdTimings).toBeDefined();
    for (const difference of Object.values(equivalence)) {
      expect(difference.maximumRelativeDisplacementDifference).toBeLessThan(1e-8);
      expect(difference.maximumRelativeReactionDifference).toBeLessThan(1e-8);
    }

    const { model: mpcModel, constraints } = hangingCantilever();
    const mpcNatural = solveQ4_2DSparse(mpcModel, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "natural"
    }, constraints);
    const mpcAmd = solveQ4_2DSparseWithAmdNativeModule(
      mpcModel, native, "plane-stress", {}, constraints
    );
    const mpcEquivalence = solutionDifferences(mpcNatural, mpcAmd, mpcModel);
    for (const candidate of [mpcNatural, mpcAmd]) {
      expect(candidate.solver.method).toBe("sparse-direct-cholesky");
      expect(candidate.solver.relativeResidual).toBeLessThan(1e-9);
      expect(candidate.freeDofResidual).toBeLessThan(1e-3);
      expect(candidate.forceBalance.resultant).toBeLessThan(1e-5);
    }
    expect(mpcAmd.dofAccounting.mpcDependentDofs).toBe(2);
    expect(mpcAmd.solver.ordering).toBe("amd");
    expect(mpcAmd.solver.relativeResidual).toBeLessThan(1e-9);
    expect(mpcAmd.freeDofResidual).toBeLessThan(1e-3);
    expect(mpcAmd.forceBalance.resultant).toBeLessThan(1e-5);
    expect(mpcEquivalence.maximumRelativeDisplacementDifference).toBeLessThan(1e-8);
    expect(mpcEquivalence.maximumRelativeReactionDifference).toBeLessThan(1e-8);

    const amdStage = {
      assemblyMs: median(amd.samples.map(sample => sample.value.amdTimings!.assemblyMs)),
      orderingMs: median(amd.samples.map(sample => sample.value.amdTimings!.orderingMs)),
      permutationFactorAndSolveMs: median(amd.samples.map(sample => sample.value.amdTimings!.permutationFactorAndSolveMs)),
      resultRecoveryMs: median(amd.samples.map(sample => sample.value.amdTimings!.resultRecoveryMs)),
      totalMs: median(amd.samples.map(sample => sample.value.amdTimings!.totalMs))
    };
    console.log("SUITESPARSE_AMD_Q4_INTEGRATION_JSON", JSON.stringify({
      schemaVersion: 1,
      source: "actual SuiteSparse AMD 3.3.4 WebAssembly",
      fixture: {
        type: "Q4 plane-stress cantilever",
        mesh: "12x4",
        nodes: model.nodes.length,
        elements: model.elements.length,
        nodalDofs: model.nodes.length * 2,
        solverDofs: amd.value.dofAccounting.solverDofs,
        lengthM: 4,
        heightM: 0.2,
        thicknessM: 0.01,
        tipLoadN: 1_000
      },
      repetitions: 5,
      warmupRunsPerOrdering: 1,
      orderings: {
        natural: { medianTotalMs: natural.medianMs, minTotalMs: natural.minMs, maxTotalMs: natural.maxMs,
          factorNonzeros: natural.value.solver.factorNonzeros, fillInNonzeros: natural.value.solver.fillInNonzeros },
        rcm: { medianTotalMs: rcm.medianMs, minTotalMs: rcm.minMs, maxTotalMs: rcm.maxMs,
          factorNonzeros: rcm.value.solver.factorNonzeros, fillInNonzeros: rcm.value.solver.fillInNonzeros },
        minimumDegree: { medianTotalMs: minimumDegree.medianMs, minTotalMs: minimumDegree.minMs, maxTotalMs: minimumDegree.maxMs,
          factorNonzeros: minimumDegree.value.solver.factorNonzeros, fillInNonzeros: minimumDegree.value.solver.fillInNonzeros },
        amd: { medianTotalMs: amd.medianMs, minTotalMs: amd.minMs, maxTotalMs: amd.maxMs,
          factorNonzeros: amd.value.solver.factorNonzeros, fillInNonzeros: amd.value.solver.fillInNonzeros,
          stageMedians: amdStage, info: amd.value.amdOrdering?.info }
      },
      numericalEquivalence: equivalence,
      mpcIntegration: {
        fixture: "nonconforming 3-element Q4 cantilever with one hanging-node edge MPC",
        nodes: mpcModel.nodes.length,
        elements: mpcModel.elements.length,
        mpcDependentDofs: mpcAmd.dofAccounting.mpcDependentDofs,
        solverDofs: mpcAmd.dofAccounting.solverDofs,
        amdVersion: mpcAmd.amdOrdering?.version,
        amdStatus: mpcAmd.amdOrdering?.status,
        numericalEquivalence: mpcEquivalence,
        relativeResidual: mpcAmd.solver.relativeResidual,
        forceBalanceN: mpcAmd.forceBalance.resultant
      },
      acceptance: {
        allResidualsBelow1eMinus9: true,
        allForceImbalancesBelow1eMinus5N: true,
        relativeDisplacementAndReactionDifferencesBelow1eMinus8: true
      },
      interpretation: [
        "All four ordering strategies use the same assembled Q4 model and the same TypeScript sparse Cholesky numeric kernel.",
        "AMD is called from the actual generated SuiteSparse 3.3.4 WebAssembly module; the test-only synchronous hook runs in Node, not on the browser UI thread.",
        "AMD stage timings separate Q4 assembly, reduced-system/CSC conversion plus AMD ordering, permutation/factor/triangular solve, and result recovery.",
        "Full solve medians include assembly and result recovery for every strategy; AMD full timing excludes no stage.",
        "This is a representative 2D Q4 cantilever evidence case, not a universal ordering ranking or a 3D performance result."
      ]
    }));
  }, 60_000);
});
