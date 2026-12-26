import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../../domain/model";

// Vitest runs this file in Node; the project TS config intentionally omits @types/node.
declare const process: { env: Record<string, string | undefined> };
import {
  computeQ4EAS5ElementMatrices,
  evaluateQ4EAS5StateAtNaturalPoint,
  recoverQ4EAS5ElementState
} from "../q4-eas5";
import { computeQ4ElementMatrices } from "../q4-element";

type Quad = [Node2D, Node2D, Node2D, Node2D];

const material: PlaneStressMaterial2D = { id: "steel", E: 210e9, nu: 0.3, thickness: 0.2 };
const displacement: [number, number, number, number, number, number, number, number] = [
  1.2e-4, -3e-5, 4e-5, 8e-5, -6e-5, 1.1e-4, 2e-5, -7e-5
];
const geometries: Array<{ id: string; nodes: Quad }> = [
  {
    id: "rectangle",
    nodes: [{ id: "n1", x: 0, y: 0 }, { id: "n2", x: 2, y: 0 }, { id: "n3", x: 2, y: 1 }, { id: "n4", x: 0, y: 1 }]
  },
  {
    id: "skewed",
    nodes: [{ id: "n1", x: 0, y: 0 }, { id: "n2", x: 2, y: 0.25 }, { id: "n3", x: 2.2, y: 1.3 }, { id: "n4", x: 0.2, y: 1 }]
  },
  {
    id: "severely-distorted-convex",
    nodes: [{ id: "n1", x: 0, y: 0 }, { id: "n2", x: 4, y: 0 }, { id: "n3", x: 2.5, y: 0.45 }, { id: "n4", x: -0.2, y: 1 }]
  }
];
const gauss3 = [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)];

describe("Q4 EAS5 independent element reference export", () => {
  it("rejects the concave corner-Jacobian regression through Q4 and EAS5 entry points", () => {
    const concave: Quad = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 2 }, { id: "D", x: 1, y: 0.8 }
    ];
    expect(() => computeQ4ElementMatrices(concave, material)).toThrow(/Jacobian/);
    expect(() => computeQ4EAS5ElementMatrices(concave, material)).toThrow(/Jacobian/);
  });

  it("rejects non-finite displacement data at the EAS5 state entry point", () => {
    const rectangle = geometries[0].nodes;
    const matrices = computeQ4EAS5ElementMatrices(rectangle, material);
    expect(() => evaluateQ4EAS5StateAtNaturalPoint(
      rectangle, matrices, [NaN, 0, 0, 0, 0, 0, 0, 0], material, 0, 0
    )).toThrow(/finite/);
  });

  it("preserves recovered fields under large rigid translations", () => {
    const nodes = geometries[0].nodes;
    const offsets = [[1e6, -2e6], [-3e6, 1.5e6]] as const;
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const baseMatrices = computeQ4EAS5ElementMatrices(nodes, material, formulation);
      const baseFields = gauss3.flatMap(xi => gauss3.map(eta =>
        evaluateQ4EAS5StateAtNaturalPoint(nodes, baseMatrices, displacement, material, xi, eta, formulation)
      ));
      for (const [dx, dy] of offsets) {
        const movedNodes = nodes.map(node => ({ ...node, x: node.x + dx, y: node.y + dy })) as Quad;
        const movedMatrices = computeQ4EAS5ElementMatrices(movedNodes, material, formulation);
        const movedFields = gauss3.flatMap(xi => gauss3.map(eta =>
          evaluateQ4EAS5StateAtNaturalPoint(movedNodes, movedMatrices, displacement, material, xi, eta, formulation)
        ));
        for (let index = 0; index < baseFields.length; index++) {
          const base = baseFields[index], moved = movedFields[index];
          const pairs = [
            [moved.strain.ex, base.strain.ex], [moved.strain.ey, base.strain.ey],
            [moved.strain.gammaXY, base.strain.gammaXY],
            [moved.stress.sx, base.stress.sx], [moved.stress.sy, base.stress.sy],
            [moved.stress.txy, base.stress.txy], [moved.stress.sz, base.stress.sz],
            [moved.vonMises, base.vonMises]
          ];
          for (const [actual, expected] of pairs) {
            expect(Math.abs(actual - expected)).toBeLessThan(1e-10 * Math.max(1, Math.abs(expected)));
          }
        }
      }
    }
  });

  it("emits deterministic local matrices and 2x2/3x3 stress samples", () => {
    const cases = [];
    for (const geometry of geometries) for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const matrices = computeQ4EAS5ElementMatrices(geometry.nodes, material, formulation, { includeDiagnostics: true });
      const diagnostics = matrices.diagnostics;
      expect(diagnostics).toBeDefined();
      expect(diagnostics?.stiffnessQuadratureOrder).toBe(3);
      expect(diagnostics?.reportingQuadratureOrder).toBe(2);
      expect(diagnostics?.preSymmetrySkew).toBeLessThan(1e-12);
      const recovered2x2 = recoverQ4EAS5ElementState(matrices, displacement, material, formulation);
      const reportingSamples = matrices.integrationPoints.map(point =>
        evaluateQ4EAS5StateAtNaturalPoint(
          geometry.nodes, matrices, displacement, material, point.xi, point.eta, formulation
        )
      );
      for (let index = 0; index < reportingSamples.length; index++) {
        expect(reportingSamples[index].strain.ex).toBeCloseTo(recovered2x2.integrationPoints[index].strain.ex, 12);
        expect(reportingSamples[index].strain.ey).toBeCloseTo(recovered2x2.integrationPoints[index].strain.ey, 12);
        expect(reportingSamples[index].strain.gammaXY).toBeCloseTo(recovered2x2.integrationPoints[index].strain.gammaXY, 12);
      }
      const stiffnessSamples = gauss3.flatMap(xi => gauss3.map(eta =>
        evaluateQ4EAS5StateAtNaturalPoint(geometry.nodes, matrices, displacement, material, xi, eta, formulation)
      ));
      const rotateNodes = (angle: number): Quad => geometry.nodes.map(node => ({
        ...node, x: Math.cos(angle) * node.x - Math.sin(angle) * node.y,
        y: Math.sin(angle) * node.x + Math.cos(angle) * node.y
      })) as Quad;
      const translationOffsets = [[1e6, -2e6], [-3e6, 1.5e6]] as const;
      const coordinateScales = [1e-2, 1e2] as const;
      const rotations = [17, 31, 67, 123].map(degrees => {
        const angle = degrees * Math.PI / 180;
        const c = Math.cos(angle), s = Math.sin(angle);
        const nodes = rotateNodes(angle);
        const rotatedMatrices = computeQ4EAS5ElementMatrices(nodes, material, formulation);
        const u = displacement.map((_, index) => {
          const ux = displacement[index - (index % 2)];
          const uy = displacement[index - (index % 2) + 1];
          return index % 2 === 0 ? c * ux - s * uy : s * ux + c * uy;
        }) as typeof displacement;
        return { degrees, stiffness: rotatedMatrices.stiffness,
          fields: gauss3.flatMap(xi => gauss3.map(eta =>
            evaluateQ4EAS5StateAtNaturalPoint(nodes, rotatedMatrices, u, material, xi, eta, formulation)
          )) };
      });
      const translations = translationOffsets.map(([dx, dy]) => {
        const nodes = geometry.nodes.map(node => ({ ...node, x: node.x + dx, y: node.y + dy })) as Quad;
        const movedMatrices = computeQ4EAS5ElementMatrices(nodes, material, formulation);
        return { offset: [dx, dy], stiffness: movedMatrices.stiffness,
          fields: gauss3.flatMap(xi => gauss3.map(eta =>
            evaluateQ4EAS5StateAtNaturalPoint(nodes, movedMatrices, displacement, material, xi, eta, formulation)
          )) };
      });
      const scales = coordinateScales.map(factor => {
        const nodes = geometry.nodes.map(node => ({ ...node, x: node.x * factor, y: node.y * factor })) as Quad;
        const scaledMatrices = computeQ4EAS5ElementMatrices(nodes, material, formulation);
        const u = displacement.map(value => value * factor) as typeof displacement;
        return { factor, displacementScale: factor, stiffness: scaledMatrices.stiffness,
          fields: gauss3.flatMap(xi => gauss3.map(eta =>
            evaluateQ4EAS5StateAtNaturalPoint(nodes, scaledMatrices, u, material, xi, eta, formulation)
          )) };
      });
      const mutatedStiffness = matrices.stiffness.map(row => [...row]);
      mutatedStiffness[0][0] *= 1.01;
      const mutatedFields = stiffnessSamples.map(sample => structuredClone(sample));
      mutatedFields[0].strain.ex *= 1.01;
      const finiteValues = [
        ...matrices.D.flat(),
        ...matrices.stiffness.flat(),
        ...matrices.internalH.flat(),
        ...matrices.couplingR.flat(),
        ...diagnostics!.compatibleStiffness.flat(),
        ...diagnostics!.rawStiffness.flat(),
        ...reportingSamples.flatMap(sample => [sample.strain.ex, sample.strain.ey, sample.strain.gammaXY, sample.stress.sx, sample.stress.sy, sample.stress.txy, sample.stress.sz, sample.vonMises]),
        ...stiffnessSamples.flatMap(sample => [sample.strain.ex, sample.strain.ey, sample.strain.gammaXY, sample.stress.sx, sample.stress.sy, sample.stress.txy, sample.stress.sz, sample.vonMises])
      ];
      expect(finiteValues.every(Number.isFinite)).toBe(true);
      cases.push({
        id: geometry.id + "-" + formulation,
        nodes: geometry.nodes,
        material,
        formulation,
        displacement,
        D: matrices.D,
        stiffness: matrices.stiffness,
        transformedStiffness: { rotations, translations, scales },
        negativeControl: { mutation: "K[0,0] multiplied by 1.01", stiffness: mutatedStiffness, fieldMutation: "first sample strain.ex multiplied by 1.01", fields: mutatedFields },
        internalH: matrices.internalH,
        couplingR: matrices.couplingR,
        diagnostics,
        reportingSamples2x2: reportingSamples,
        stiffnessSamples3x3: stiffnessSamples
      });
    }
    expect(cases).toHaveLength(6);
    if (process.env.EAS5_REFERENCE_EMIT === "1") {
      console.log("EAS5_REFERENCE_JSON " + JSON.stringify(cases));
    }
  });
});
