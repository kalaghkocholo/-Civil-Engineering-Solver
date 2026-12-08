import { describe, expect, it } from "vitest";
import {
  Q4_DEFAULT_WORKING_SET_BUDGET_BYTES,
  assessQ4ResourceBudget,
  estimateRustQ4WorkingSetBytes,
  estimateTypeScriptQ4PcgWorkingSetBytes,
  estimateTypeScriptQ4SparseDirectWorkingSetBytes
} from "./q4-resource-budget";

function structuredCounts(divisions: number) {
  const side = divisions + 1;
  const id = (i: number, j: number) => "N" + i + "_" + j;
  const nodes = Array.from({ length: side * side }, (_, index) => ({
    id: id(index % side, Math.floor(index / side))
  }));
  const elements: Array<{ nodes: string[] }> = [];
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    elements.push({ nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)] });
  }
  const supports = nodes.filter((_, index) => {
    const i = index % side, j = Math.floor(index / side);
    return i === 0 || i === divisions || j === 0 || j === divisions;
  }).map(node => ({ node: node.id, ux: 0, uy: 0 }));
  return { nodes, elements, supports };
}

describe("algorithm-aware Q4 resource preflight", () => {
  it("uses a sparse-pattern upper bound for TypeScript PCG rather than a dense triangular matrix", () => {
    const mesh64 = structuredCounts(64);
    const estimate = estimateTypeScriptQ4PcgWorkingSetBytes(
      mesh64.nodes.length, mesh64.elements.length, mesh64.nodes.length * 2,
      mesh64.nodes.length * 2 - mesh64.supports.length * 2
    );
    expect(estimate.inputNonzerosUpperBound).toBe(mesh64.elements.length * 64);
    expect(estimate.bytes).toBeLessThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
  });

  it("rejects a 128x128 Q4 mesh under the current 384 MiB TypeScript PCG budget", () => {
    const mesh128 = structuredCounts(128);
    const assessment = assessQ4ResourceBudget(mesh128, "sparse-pcg");
    expect(assessment.totalDofs).toBe(33_282);
    expect(assessment.status).toBe("dof-and-memory-limit");
    expect(assessment.memoryWithinLimit).toBe(false);
    expect(assessment.estimatedWorkingSetBytes).toBeGreaterThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
  });

  it("accounts for recursive hanging-node MPC expansion in the sparse pattern upper bound", () => {
    const model = {
      nodes: ["A", "B", "C", "D", "H", "I"].map(id => ({ id })),
      elements: [
        { nodes: ["A", "B", "H", "D"] },
        { nodes: ["H", "B", "C", "I"] }
      ]
    };
    const withoutMpc = assessQ4ResourceBudget(model, "sparse-pcg");
    const withMpc = assessQ4ResourceBudget(model, "sparse-pcg", {
      hangingNodeConstraints: [
        { slaveNodeId: "H", masterNodeIds: ["A", "B"] },
        { slaveNodeId: "I", masterNodeIds: ["H", "C"] }
      ]
    });
    expect(withMpc.estimatedInputNonzerosUpperBound)
      .toBeGreaterThan(withoutMpc.estimatedInputNonzerosUpperBound);
    expect(withMpc.estimatedWorkingSetBytes).toBeGreaterThan(withoutMpc.estimatedWorkingSetBytes);
  });

  it("expands a deep acyclic MPC chain without recursive call-stack growth", () => {
    const depth = 6_000;
    const chainIds = Array.from({ length: depth }, (_, index) => "H" + index);
    const fixedIds = ["A", "B", "C"];
    const model = {
      nodes: [...chainIds, ...fixedIds].map(id => ({ id })),
      elements: [{ nodes: [chainIds[0], "A", "B", "C"] }]
    };
    const hangingNodeConstraints = chainIds.slice(0, -1).map((slaveNodeId, index) => ({
      slaveNodeId, masterNodeIds: [chainIds[index + 1], "A"] as [string, string]
    }));
    const assessment = assessQ4ResourceBudget(model, "sparse-pcg", { hangingNodeConstraints });
    expect(assessment.totalDofs).toBe((depth + fixedIds.length) * 2);
    expect(assessment.estimatedWorkingSetBytes).toBeGreaterThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
    expect(assessment.status).toBe("dof-and-memory-limit");
  });
  it("rejects cyclic MPC graphs during resource preflight", () => {
    const model = { nodes: ["A", "B", "C", "D", "H", "I"].map(id => ({ id })),
      elements: [{ nodes: ["A", "B", "H", "D"] }] };
    expect(() => assessQ4ResourceBudget(model, "sparse-pcg", {
      hangingNodeConstraints: [
        { slaveNodeId: "H", masterNodeIds: ["I", "A"] },
        { slaveNodeId: "I", masterNodeIds: ["H", "B"] }
      ]
    })).toThrow(/cyclic hanging-node MPC/);
  });
  it("applies different working-set estimates to LLT and LU", () => {
    const llt = estimateRustQ4WorkingSetBytes(2401, 2304, "sparse-direct-llt");
    const lu = estimateRustQ4WorkingSetBytes(2401, 2304, "sparse-direct-lu");
    expect(llt).toBe(384_327_776);
    expect(lu).toBeGreaterThan(llt);
    expect(llt).toBeLessThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
    expect(estimateRustQ4WorkingSetBytes(4225, 4096, "sparse-direct-llt"))
      .toBeGreaterThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
  });

  it("uses a full-fill Map workspace bound for TypeScript sparse Cholesky, distinct from Rust estimates", () => {
    const mesh32 = structuredCounts(32);
    const totalDofs = mesh32.nodes.length * 2;
    const freeDofs = totalDofs - mesh32.supports.length * 2;
    const estimate = estimateTypeScriptQ4SparseDirectWorkingSetBytes(
      mesh32.nodes.length, mesh32.elements.length, totalDofs, freeDofs
    );
    expect(estimate.factorNonzerosUpperBound).toBe(freeDofs * (freeDofs + 1) / 2);
    expect(estimate.bytes).toBeGreaterThan(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
    const assessment = assessQ4ResourceBudget(mesh32, "typescript-sparse-direct-llt", {
      maxDof: 10_000, maxFreeDof: 2_000
    });
    expect(assessment.algorithm).toBe("typescript-sparse-direct-llt");
    expect(assessment.status).toBe("memory-limit");
    expect(assessment.memoryWithinLimit).toBe(false);
    expect(assessment.estimateMethod).toContain("map-based-sparse-cholesky");
  });

  it("deduplicates repeated support entries when estimating free DOFs", () => {
    const model = {
      nodes: ["A", "B", "C", "D"].map(id => ({ id })),
      elements: [{ nodes: ["A", "B", "C", "D"] }],
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "A", ux: 0 },
        { node: "A", uy: 0 }
      ]
    };
    const assessment = assessQ4ResourceBudget(model, "sparse-direct-llt", { maxDof: 10_000, maxFreeDof: 6 });
    expect(assessment.freeDofUpperBound).toBe(6);
    expect(assessment.freeDofWithinLimit).toBe(true);
  });
  it("enforces sparse-direct limits against reduced free DOFs, not total DOFs", () => {
    const model = {
      nodes: ["A", "B", "C", "D"].map(id => ({ id })),
      elements: [{ nodes: ["A", "B", "C", "D"] }]
    };
    const assessment = assessQ4ResourceBudget(model, "sparse-direct-llt", {
      maxDof: 10_000, maxFreeDof: 4
    });
    expect(assessment.totalDofs).toBe(8);
    expect(assessment.configuredMaxDof).toBe(10_000);
    expect(assessment.freeDofUpperBound).toBe(8);
    expect(assessment.freeDofWithinLimit).toBe(false);
    expect(assessment.status).toBe("dof-limit");
  });
  it("reports memory-only, DOF-only and combined resource rejection distinctly", () => {
    const small = { nodes: Array.from({ length: 4 }, (_, i) => ({ id: String(i) })), elements: [{ nodes: ["0", "1", "2", "3"] }] };
    expect(assessQ4ResourceBudget(small, "dense-direct", { maxMemoryBytes: 1 }).status)
      .toBe("memory-limit");
    expect(assessQ4ResourceBudget(small, "dense-direct", { maxDof: 2 }).status)
      .toBe("dof-limit");
    expect(assessQ4ResourceBudget(small, "dense-direct", { maxDof: 2, maxMemoryBytes: 1 }).status)
      .toBe("dof-and-memory-limit");
  });

  it("rejects unsafe and inconsistent resource limits", () => {
    const small = { nodes: ["A", "B", "C", "D"].map(id => ({ id })), elements: [{ nodes: ["A", "B", "C", "D"] }] };
    expect(() => assessQ4ResourceBudget(small, "sparse-pcg", { maxDof: 0 })).toThrow(/positive safe integers/);
    expect(() => estimateTypeScriptQ4PcgWorkingSetBytes(0, 1)).toThrow(/positive, consistent/);
  });
});
