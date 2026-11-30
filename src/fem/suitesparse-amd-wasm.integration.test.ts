declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { createSuiteSparseAmdAdapter } from "./suitesparse-amd-adapter";
import { createEmscriptenSuiteSparseAmdModule, type EmscriptenSuiteSparseAmdModule } from "./suitesparse-amd-wasm-runtime";
import { solveSparseCholesky } from "./sparse-cholesky";
import { solveSparseCholeskyWithAmdPermutation } from "./suitesparse-amd-solver";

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
    const ordering = adapter.order(matrix);
    expect(ordering.version).toBe("3.3.4");
    expect(ordering.status).toBe("ok");
    expect(ordering.permutation).toHaveLength(matrix.length);
    expect(new Set(ordering.permutation).size).toBe(matrix.length);

    const natural = solveSparseCholesky(matrix, rhs, { ordering: "natural" });
    const rcm = solveSparseCholesky(matrix, rhs, { ordering: "rcm" });
    const minimumDegree = solveSparseCholesky(matrix, rhs, { ordering: "minimum-degree" });
    const amd = solveSparseCholeskyWithAmdPermutation(matrix, rhs, ordering);
    expect(amd.ordering).toBe("amd");
    expect(amd.relativeResidual).toBeLessThan(1e-11);
    for (const candidate of [rcm, minimumDegree, amd]) {
      expect(candidate.relativeResidual).toBeLessThan(1e-11);
      for (let i = 0; i < rhs.length; i++) {
        expect(candidate.solution[i]).toBeCloseTo(natural.solution[i], 10);
      }
    }

    console.log("SUITESPARSE_AMD_INTEGRATION_JSON", JSON.stringify({
      schemaVersion: 1,
      source: "actual SuiteSparse AMD 3.3.4 WebAssembly",
      matrix: { type: "12x12 structured graph Laplacian plus identity", dimension: matrix.length,
        offDiagonalEntries: ordering.inputNonzeros },
      amd: {
        status: ordering.status,
        permutationBijection: true,
        approximateFactorOffDiagonalNonzeros: ordering.info.approximateFactorOffDiagonalNonzeros,
        memoryBytes: ordering.info.memoryBytes,
        factorNonzeros: amd.factorNonzeros,
        fillInNonzeros: amd.fillInNonzeros,
        relativeResidual: amd.relativeResidual
      },
      numericalEquivalence: {
        naturalMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - natural.solution[i]))),
        rcmMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - rcm.solution[i]))),
        minimumDegreeMaxDifference: Math.max(...amd.solution.map((value, i) => Math.abs(value - minimumDegree.solution[i])))
      },
      note: "This is a graph-level native/WASM-to-Cholesky integration check, not a production Q4 mesh benchmark."
    }));
  }, 60_000);
});
