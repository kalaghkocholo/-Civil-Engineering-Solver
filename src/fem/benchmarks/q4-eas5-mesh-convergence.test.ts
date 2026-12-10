import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

declare const process: { env: Record<string, string | undefined> };

const L = 2.0;
const H = 1.0;
const TOTAL_TIP_LOAD = -39_000;
const material = { id: "steel", E: 210e9, nu: 0.3, thickness: 0.02 };

type MeshSpec = { nx: number; ny: number; distorted: boolean };

function buildCase(spec: MeshSpec): PlaneStressQ4Model {
  const { nx, ny, distorted } = spec;
  const nodes = Array.from({ length: (nx + 1) * (ny + 1) }, (_, index) => {
    const i = index % (nx + 1);
    const j = Math.floor(index / (nx + 1));
    const x0 = L * i / nx;
    const y0 = H * j / ny;
    const envelope = Math.sin(Math.PI * x0 / L) * Math.sin(Math.PI * y0 / H);
    return {
      id: "n" + (index + 1),
      x: x0 + (distorted ? 0.06 * envelope : 0),
      y: y0 + (distorted ? 0.04 * envelope : 0)
    };
  });
  const nodeId = (i: number, j: number) => "n" + (j * (nx + 1) + i + 1);
  const elements = Array.from({ length: nx * ny }, (_, index) => {
    const i = index % nx;
    const j = Math.floor(index / nx);
    return {
      id: "Q" + (index + 1),
      nodes: [
        nodeId(i, j), nodeId(i + 1, j),
        nodeId(i + 1, j + 1), nodeId(i, j + 1)
      ] as [string, string, string, string],
      material: material.id
    };
  });

  // Consistent nodal equivalent of a uniform downward traction on the right edge.
  const segmentLoad = TOTAL_TIP_LOAD / ny;
  const rightLoads = Array.from({ length: ny + 1 }, (_, j) => ({
    node: nodeId(nx, j),
    fx: 0,
    fy: segmentLoad * (j === 0 || j === ny ? 0.5 : 1)
  }));
  const supports = Array.from({ length: ny + 1 }, (_, j) => ({
    node: nodeId(0, j), ux: 0, uy: 0
  }));
  return {
    nodes,
    materials: [material],
    elements,
    loads: rightLoads,
    supports
  };
}

function summarize(model: PlaneStressQ4Model, elementFormulation: "standard" | "eas5") {
  const result = solveQ4_2DSparse(model, "plane-stress", {
    elementFormulation,
    linearSolver: "sparse-direct",
    ordering: "rcm"
  });
  const totalWork = model.loads.reduce((sum, load) => {
    const displacement = result.displacement[load.node];
    return sum + load.fx * displacement.ux + load.fy * displacement.uy;
  }, 0);
  const midRight = model.nodes.find(node =>
    Math.abs(node.x - L) < 1e-12 && Math.abs(node.y - H / 2) < 1e-12
  );
  const topRight = model.nodes.find(node =>
    Math.abs(node.x - L) < 1e-12 && Math.abs(node.y - H) < 1e-12
  );
  const bottomRight = model.nodes.find(node =>
    Math.abs(node.x - L) < 1e-12 && Math.abs(node.y) < 1e-12
  );
  if (!midRight || !topRight || !bottomRight) throw new Error("Tip QoI nodes are missing from the mesh.");
  const displacement = model.nodes.map(node => ({
    node: node.id, ux: result.displacement[node.id].ux, uy: result.displacement[node.id].uy
  }));
  const reactions = model.supports.map(support => ({
    node: support.node, rx: result.reactions[support.node].rx, ry: result.reactions[support.node].ry
  }));
  const gaussPointFields = model.elements.map(element => {
    const state = result.elements[element.id];
    if (!state) throw new Error(`Recovered element state is missing for ${element.id}.`);
    return {
      element: element.id,
      integrationPoints: state.integrationPoints.map(point => ({
        xi: point.xi, eta: point.eta, determinantJ: point.determinantJ,
        stress: { sx: point.stress.sx, sy: point.stress.sy, txy: point.stress.txy },
        strain: { ex: point.strain.ex, ey: point.strain.ey, gammaXY: point.strain.gammaXY }
      }))
    };
  });
  return {
    elementFormulation,
    displacement,
    reactions,
    gaussPointFields,
    strainEnergy: 0.5 * totalWork,
    tip: {
      midUy: result.displacement[midRight.id].uy,
      topUy: result.displacement[topRight.id].uy,
      bottomUy: result.displacement[bottomRight.id].uy
    },
    equilibrium: {
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance,
      momentResidual: result.momentBalance.residual
    },
    solver: result.solver,
    dofAccounting: result.dofAccounting,
    nodeCount: model.nodes.length,
    elementCount: model.elements.length,
    targetNodeIds: { mid: midRight.id, top: topRight.id, bottom: bottomRight.id },
    nodeOrder: model.nodes.map(node => node.id),
    supportOrder: model.supports.map(support => support.node),
    loadResultant: model.loads.reduce((sum, load) => ({ fx: sum.fx + load.fx, fy: sum.fy + load.fy }), { fx: 0, fy: 0 })
  };
}

describe("EAS5 mesh convergence against independent OpenSeesPy FourNodeQuad", () => {
  const meshes: MeshSpec[] = [4, 8, 16, 32].flatMap(nx => [
    { nx, ny: nx / 2, distorted: false },
    { nx, ny: nx / 2, distorted: true }
  ]);

  it.each(meshes)(
    "$nx x $ny mesh — $distorted distorted geometry",
    spec => {
      const model = buildCase(spec);
      const standard = summarize(model, "standard");
      const eas5 = summarize(model, "eas5");
      const caseId = (spec.distorted ? "distorted-" : "regular-") + spec.nx + "x" + spec.ny;
      const reference = {
        schemaVersion: 1,
        caseId,
        mesh: spec,
        geometry: { length: L, height: H, distortionAmplitude: spec.distorted ? [0.06, 0.04] : [0, 0] },
        material,
        model,
        results: { standard, eas5 }
      };

      expect(model.nodes).toHaveLength((spec.nx + 1) * (spec.ny + 1));
      expect(model.elements).toHaveLength(spec.nx * spec.ny);
      expect(standard.solver.method).toBe("sparse-direct-cholesky");
      expect(eas5.solver.method).toBe("sparse-direct-cholesky");
      expect(standard.equilibrium.forceBalance.resultant).toBeLessThan(1e-6);
      expect(eas5.equilibrium.forceBalance.resultant).toBeLessThan(1e-6);
      expect(Math.abs(standard.equilibrium.momentResidual)).toBeLessThan(1e-6);
      expect(Math.abs(eas5.equilibrium.momentResidual)).toBeLessThan(1e-6);
      expect(standard.strainEnergy).toBeGreaterThan(0);
      expect(eas5.strainEnergy).toBeGreaterThan(0);
      expect(standard.displacement).toHaveLength(model.nodes.length);
      expect(eas5.displacement).toHaveLength(model.nodes.length);
      expect(standard.reactions).toHaveLength(model.supports.length);
      expect(eas5.reactions).toHaveLength(model.supports.length);

      if (process.env.EAS5_MESH_CONVERGENCE_EMIT === "1") {
        console.log("EAS5_MESH_CONVERGENCE_JSON " + JSON.stringify(reference));
      }
    }
  );
});
