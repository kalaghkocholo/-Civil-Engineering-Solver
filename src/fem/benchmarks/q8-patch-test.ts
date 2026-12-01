import type { Node2D, PlaneStressMaterial2D } from "../../domain/model";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "../plane-stress-cst";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { evaluateQ8ElementStateAtNaturalPoint } from "../q8-element";
import { solveQ8_2D, type Q8Model2D } from "../q8-global";

export type Q8PatchMode =
  | "rigid-translation-x"
  | "rigid-translation-y"
  | "rigid-rotation"
  | "uniform-x-extension"
  | "uniform-y-extension"
  | "uniform-shear"
  | "combined-affine";

export type Q8PatchGeometry = "regular" | "skewed" | "distorted";

export type Q8PatchTestOptions = {
  mode: Q8PatchMode;
  geometry?: Q8PatchGeometry;
  formulation?: CSTFormulation;
  divisionsX?: number;
  divisionsY?: number;
  distortionAmplitude?: number;
};

export type Q8PatchTestResult = {
  mode: Q8PatchMode;
  geometry: Q8PatchGeometry;
  formulation: CSTFormulation;
  nodeCount: number;
  elementCount: number;
  interiorNodeCount: number;
  freeDofCount: number;
  maximumDisplacementErrorRelative: number;
  maximumStrainErrorAbsolute: number;
  maximumStressErrorRelative: number;
  solverRelativeResidual: number;
  freeDofResidualRelative: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  minimumSampledDeterminantJ: number;
  jacobianStatus: "valid" | "invalid" | "uncertain";
};

const MATERIAL: PlaneStressMaterial2D = {
  id: "Q8 patch-test material",
  E: 200e9,
  nu: 0.3,
  thickness: 0.1
};

type AffineField = {
  tx: number;
  ty: number;
  ex: number;
  ey: number;
  gamma: number;
  omega: number;
};

function fieldForMode(mode: Q8PatchMode): AffineField {
  switch (mode) {
    case "rigid-translation-x":
      return { tx: 1.25e-3, ty: -0.75e-3, ex: 0, ey: 0, gamma: 0, omega: 0 };
    case "rigid-translation-y":
      return { tx: -0.6e-3, ty: 1.1e-3, ex: 0, ey: 0, gamma: 0, omega: 0 };
    case "rigid-rotation":
      return { tx: 0, ty: 0, ex: 0, ey: 0, gamma: 0, omega: 2e-4 };
    case "uniform-x-extension":
      return { tx: 0, ty: 0, ex: 1e-4, ey: 0, gamma: 0, omega: 0 };
    case "uniform-y-extension":
      return { tx: 0, ty: 0, ex: 0, ey: 1e-4, gamma: 0, omega: 0 };
    case "uniform-shear":
      return { tx: 0, ty: 0, ex: 0, ey: 0, gamma: 1e-4, omega: 0 };
    case "combined-affine":
      return { tx: 2.5e-4, ty: -1.7e-4, ex: 1.2e-4, ey: -0.7e-4, gamma: 0.9e-4, omega: 0 };
  }
}

function exactDisplacement(field: AffineField, x: number, y: number) {
  return {
    ux: field.tx + field.ex * x + 0.5 * field.gamma * y - field.omega * y,
    uy: field.ty + 0.5 * field.gamma * x + field.ey * y + field.omega * x
  };
}

function maxAbs(values: number[]): number {
  return Math.max(0, ...values.map(value => Math.abs(value)));
}

/**
 * Solve a multi-element Q8 affine patch with exact Dirichlet data on its outer
 * boundary and genuinely free interior DOFs. The affine field is represented
 * exactly by Q8 interpolation even when interior mesh nodes are perturbed.
 */
export function runQ8PatchTest(options: Q8PatchTestOptions): Q8PatchTestResult {
  const geometry = options.geometry ?? "regular";
  const formulation = options.formulation ?? "plane-stress";
  const divisionsX = options.divisionsX ?? 2;
  const divisionsY = options.divisionsY ?? 2;
  const distortionAmplitude = options.distortionAmplitude ?? 0.035;

  if (!["rigid-translation-x", "rigid-translation-y", "rigid-rotation", "uniform-x-extension", "uniform-y-extension", "uniform-shear", "combined-affine"].includes(options.mode)) {
    throw new Error("Unsupported Q8 patch field.");
  }
  if (!["regular", "skewed", "distorted"].includes(geometry)) {
    throw new Error("Unsupported Q8 patch geometry.");
  }
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 2
    || !Number.isSafeInteger(divisionsY) || divisionsY < 2
    || divisionsX * divisionsY > 64) {
    throw new Error("Q8 patch test requires at least a 2x2 mesh and at most 64 elements.");
  }
  if (!Number.isFinite(distortionAmplitude) || distortionAmplitude < 0 || distortionAmplitude > 0.08) {
    throw new Error("Q8 patch distortion amplitude must lie between 0 and 0.08.");
  }

  const width = 2;
  const height = 1;
  const mesh = generateStructuredQ8Rectangle({
    width, height, divisionsX, divisionsY, materialId: MATERIAL.id
  });
  const boundaryIds = new Set<string>();
  const interiorIds = new Set<string>();

  for (const node of mesh.nodes) {
    const onBoundary = Math.abs(node.x) < 1e-12 || Math.abs(node.x - width) < 1e-12
      || Math.abs(node.y) < 1e-12 || Math.abs(node.y - height) < 1e-12;
    if (onBoundary) {
      boundaryIds.add(node.id);
      continue;
    }
    interiorIds.add(node.id);
    if (geometry === "skewed") {
      node.x += 0.22 * node.y;
    } else if (geometry === "distorted") {
      const x = node.x / width;
      const y = node.y / height;
      node.x += distortionAmplitude * width * Math.sin(1.7 * x + 0.3) * Math.cos(1.3 * y);
      node.y += distortionAmplitude * height * Math.cos(1.1 * x) * Math.sin(1.9 * y + 0.2);
    }
  }

  const field = fieldForMode(options.mode);
  const model: Q8Model2D = {
    ...mesh,
    materials: [{ ...MATERIAL }],
    loads: [],
    supports: mesh.nodes.filter(node => boundaryIds.has(node.id)).map(node => {
      const value = exactDisplacement(field, node.x, node.y);
      return { node: node.id, ux: value.ux, uy: value.uy };
    }),
    edgeTractions: [],
    edgePressures: [],
    bodyForces: []
  };

  const result = solveQ8_2D(model, formulation, { integrationOrder: 3, maxDof: 4000 });
  const exactStrain = [field.ex, field.ey, field.gamma];
  const D = getCSTConstitutiveMatrix(MATERIAL, formulation);
  const exactStress = D.map(row => row.reduce((sum, value, index) => sum + value * exactStrain[index], 0));
  const nodeById = new Map<string, Node2D>(model.nodes.map(node => [node.id, node]));

  let maximumDisplacementError = 0;
  let maximumStrainError = 0;
  let maximumStressError = 0;
  let maximumExactDisplacement = 0;
  for (const node of model.nodes) {
    const exact = exactDisplacement(field, node.x, node.y);
    const actual = result.displacement[node.id];
    maximumDisplacementError = Math.max(
      maximumDisplacementError,
      Math.abs(actual.ux - exact.ux),
      Math.abs(actual.uy - exact.uy)
    );
    maximumExactDisplacement = Math.max(maximumExactDisplacement, Math.abs(exact.ux), Math.abs(exact.uy));
  }

  for (const element of model.elements) {
    const nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error(`Q8 patch element ${element.id} references missing node ${id}.`);
      return node;
    }) as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
    const displacement = element.nodes.flatMap(id => {
      const value = result.displacement[id];
      if (!value) throw new Error(`Q8 patch solution is missing node ${id}.`);
      return [value.ux, value.uy];
    }) as [number, number, number, number, number, number, number, number,
      number, number, number, number, number, number, number, number];
    for (const xi of [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)]) {
      for (const eta of [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)]) {
        const state = evaluateQ8ElementStateAtNaturalPoint(nodes, MATERIAL, displacement, xi, eta, formulation);
        maximumStrainError = Math.max(
          maximumStrainError,
          Math.abs(state.strain.ex - exactStrain[0]),
          Math.abs(state.strain.ey - exactStrain[1]),
          Math.abs(state.strain.gammaXY - exactStrain[2])
        );
        maximumStressError = Math.max(
          maximumStressError,
          Math.abs(state.stress.sx - exactStress[0]),
          Math.abs(state.stress.sy - exactStress[1]),
          Math.abs(state.stress.txy - exactStress[2])
        );
      }
    }
  }

  const strainScale = maxAbs(exactStrain);
  const stressScale = maxAbs(exactStress);
  const lengthScale = Math.max(width, height);
  const displacementScale = Math.max(maximumExactDisplacement, 1e-12);
  // Scale reactions and free-DOF residuals by stiffness times displacement,
  // including the zero-strain rigid-body patch cases.
  const forceScale = Math.max(1, MATERIAL.E * displacementScale * MATERIAL.thickness);
  return {
    mode: options.mode,
    geometry,
    formulation,
    nodeCount: model.nodes.length,
    elementCount: model.elements.length,
    interiorNodeCount: interiorIds.size,
    freeDofCount: result.dofAccounting.solverDofs,
    maximumDisplacementErrorRelative: maximumDisplacementError / displacementScale,
    maximumStrainErrorAbsolute: maximumStrainError,
    maximumStressErrorRelative: maximumStressError / Math.max(1, stressScale, MATERIAL.E * 1e-8),
    solverRelativeResidual: result.solver.relativeResidual,
    freeDofResidualRelative: result.freeDofResidual / forceScale,
    forceBalanceRelative: result.forceBalance.resultant / forceScale,
    momentBalanceRelative: Math.abs(result.momentBalance.residual) / (forceScale * lengthScale),
    minimumSampledDeterminantJ: result.meshQuality.minimumSampledDeterminant,
    jacobianStatus: result.meshQuality.jacobianStatus
  };
}
