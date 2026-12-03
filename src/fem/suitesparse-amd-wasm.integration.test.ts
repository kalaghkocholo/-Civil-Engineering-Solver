// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { createSuiteSparseAmdAdapter } from "./suitesparse-amd-adapter";
import { createEmscriptenSuiteSparseAmdModule, type EmscriptenSuiteSparseAmdModule } from "./suitesparse-amd-wasm-runtime";
import { computeSparseCholeskyOrdering, solveSparseCholeskyWithPermutation } from "./sparse-cholesky";

const enabled = process.env.RUN_SUITE_SPARSE_AMD_INTEGRATION === "1";

function gridLaplacian(nx: number, ny: number) {
  const n = nx * ny;
  const rows = Array.from({ length: n }, () => new Map<number, number>());
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x;
    let degree = 0;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || xx >= nx || yy < 0 || yy >= ny) continue;
      const j = yy * nx + xx;
      rows[Math.max(i, j)].set(Math.min(i, j), -1);
      degree++;
    }
    rows[i].set(i, degree + 1);
  }
  return rows;
}

describe("real SuiteSparse AMD 3.3.4 WebAssembly integration", () => {
  it.skipIf(!enabled)("orders a structured SPD graph and preserves the sparse Cholesky solution", async () => {
    const modulePath = process.env.CIVIL_AMD_WASM_MODULE;
    if (!modulePath) throw new Error("CIVIL_AMD_WASM_MODULE must point to the built AMD ES module.");
    const imported = await import(/* @vite-ignore */ modulePath) as {
      default: () => Promise<EmscriptenSuiteSparseAmdModule>
    };
    const wasm = await imported.default();
    const adapter = createSuiteSparseAmdAdapter(createEmscriptenSuiteSparseAmdModule(wasm));
    const matrix = gridLaplacian(12, 12);
    const rhs = Array.from({ length: matrix.length }, (_, i) => Math.sin((i + 1) * 0.37));
    const measure = <T>(operation: () => T) => {
      operation(); // warm-up
      const samples: number[] = [];
      let value!: T;
      for (let i = 0; i < 5; i++) {
        const started = performance.now();
        value = operation();
        samples.push(performance.now() - started);
      }
      samples.sort((a, b) => a - b);
      return { value, medianMs: samples[2], minMs: samples[0], maxMs: samples[4] };
    };
    const naturalOrder = measure(() => computeSparseCholeskyOrdering(matrix, "natural"));
    const rcmOrder = measure(() => computeSparseCholeskyOrdering(matrix, "rcm"));
    const minimumDegreeOrder = measure(() => computeSparseCholeskyOrdering(matrix, "minimum-degree"));
    const amdOrder = measure(() => adapter.order(matrix));
    const orderings = [
      { name: "natural" as const, order: naturalOrder, permutation: naturalOrder.value },
      { name: "rcm" as const, order: rcmOrder, permutation: rcmOrder.value },
      { name: "minimum-degree" as const, order: minimumDegreeOrder, permutation: minimumDegreeOrder.value },
      { name: "amd" as const, order: amdOrder, permutation: amdOrder.value.permutation }
    ];
    const solutions = new Map<string, ReturnType<typeof solveSparseCholeskyWithPermutation>>();
    const metrics = orderings.map(({ name, order, permutation }) => {
      const solve = measure(() => solveSparseCholeskyWithPermutation(matrix, rhs, name, permutation));
      solutions.set(name, solve.value);
      return {
        ordering: name,
        orderingMs: order.medianMs,
        orderingMinMs: order.minMs,
        orderingMaxMs: order.maxMs,
        permutationFactorAndSolveMs: solve.medianMs,
        totalMs: order.medianMs + solve.medianMs,
        factorNonzeros: solve.value.factorNonzeros,
        fillInNonzeros: solve.value.fillInNonzeros,
        relativeResidual: solve.value.relativeResidual,
        amdInfo: name === "amd" ? amdOrder.value.info : undefined
      };
    });
    const natural = solutions.get("natural")!;
    const amd = solutions.get("amd")!;
    expect(amdOrder.value.version).toBe("3.3.4");
    expect(amdOrder.value.status).toBe("ok");
    expect(amdOrder.value.permutation).toHaveLength(matrix.length);
    expect(new Set(amdOrder.value.permutation).size).toBe(matrix.length);
    for (const candidate of solutions.values()) {
      expect(candidate.relativeResidual).toBeLessThan(1e-11);
      for (let i = 0; i < rhs.length; i++) {
        expect(candidate.solution[i]).toBeCloseTo(natural.solution[i], 10);
      }
    }

    console.log("SUITESPARSE_AMD_INTEGRATION_JSON", JSON.stringify({
      schemaVersion: 2,
      source: "actual SuiteSparse AMD 3.3.4 WebAssembly",
      matrix: {
        type: "12x12 structured graph Laplacian plus identity",
        dimension: matrix.length,
        offDiagonalEntries: amdOrder.value.inputNonzeros
      },
      repetitions: 5,
      warmupRunsPerStage: 1,
      metrics,
      numericalEquivalence: {
        naturalMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - natural.solution[i]))),
        rcmMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - solutions.get("rcm")!.solution[i]))),
        minimumDegreeMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - solutions.get("minimum-degree")!.solution[i])))
      },
      interpretation: [
        "Ordering time includes graph/CSC conversion and the ordering algorithm.",
        "Permutation-factor-and-solve time includes applying the permutation, sparse Cholesky factorization and triangular solves.",
        "Total time is the sum of those two measured stages; it excludes worker startup and message-transfer overhead.",
        "This is a graph-level SPD integration benchmark, not a production Q4 mesh performance benchmark."
      ]
    }));
  }, 60_000);
});
