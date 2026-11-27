import type { PlaneStressCSTModel } from "../../domain/model";
import { solvePlaneStressCST, type PlaneStressCSTResult } from "../plane-stress-cst";

export type PlateHoleBenchmarkOptions = {
  radius?: number;
  halfWidth?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  radialBias?: number;
  farFieldStress?: number;
  E?: number;
  nu?: number;
  thickness?: number;
};

export type PlateHoleBenchmarkDefinition = {
  radius: number;
  halfWidth: number;
  circumferentialDivisions: number;
  radialDivisions: number;
  farFieldStress: number;
  E: number;
  nu: number;
  thickness: number;
};

export type KirschPolarStress = { sigmaRR: number; sigmaThetaTheta: number; tauRTheta: number };

export type PlateHoleBenchmarkEvaluation = {
  elementId: string;
  centroid: { x: number; y: number };
  radiusAtSample: number;
  angleRadians: number;
  finiteElementHoopStress: number;
  kirschHoopStress: number;
  absoluteError: number;
  relativeError: number;
};

export function kirschPolarStress(
  radius: number, angleRadians: number, holeRadius: number, farFieldStress: number
): KirschPolarStress {
  if (![radius, angleRadians, holeRadius, farFieldStress].every(Number.isFinite)
    || radius < holeRadius || holeRadius <= 0 || !Number.isFinite(farFieldStress)) {
    throw new Error("Kirsch evaluation requires finite values and a sample radius at or outside a positive hole radius.");
  }
  const q = (holeRadius / radius) ** 2;
  const cos2 = Math.cos(2 * angleRadians);
  const sin2 = Math.sin(2 * angleRadians);
  return {
    sigmaRR: farFieldStress / 2 * (1 - q) + farFieldStress / 2 * (1 - 4 * q + 3 * q * q) * cos2,
    sigmaThetaTheta: farFieldStress / 2 * (1 + q) - farFieldStress / 2 * (1 + 3 * q * q) * cos2,
    tauRTheta: -farFieldStress / 2 * (1 + 2 * q - 3 * q * q) * sin2
  };
}

export function kirschHoleBoundaryHoopStress(angleRadians: number, farFieldStress: number): number {
  if (!Number.isFinite(angleRadians) || !Number.isFinite(farFieldStress)) {
    throw new Error("Kirsch boundary stress inputs must be finite.");
  }
  return farFieldStress * (1 - 2 * Math.cos(2 * angleRadians));
}

export function generatePlateWithCircularHole(
  options: PlateHoleBenchmarkOptions = {}
): { model: PlaneStressCSTModel; definition: PlateHoleBenchmarkDefinition } {
  const definition: PlateHoleBenchmarkDefinition = {
    radius: options.radius ?? 1,
    halfWidth: options.halfWidth ?? 8,
    circumferentialDivisions: options.circumferentialDivisions ?? 16,
    radialDivisions: options.radialDivisions ?? 6,
    farFieldStress: options.farFieldStress ?? 1e6,
    E: options.E ?? 210e9,
    nu: options.nu ?? 0.3,
    thickness: options.thickness ?? 0.01
  };
  const { radius, halfWidth, circumferentialDivisions: nTheta, radialDivisions: nRadial,
    farFieldStress, E, nu, thickness } = definition;
  const radialBias = options.radialBias ?? 2.5;
  if (![radius, halfWidth, farFieldStress, E, nu, thickness, radialBias].every(Number.isFinite)
    || radius <= 0 || halfWidth <= radius || E <= 0 || thickness <= 0
    || nu <= -1 || nu >= 0.5 || radialBias < 1) {
    throw new Error("Plate-with-hole benchmark requires positive dimensions/material properties, -1 < nu < 0.5 and radial bias >= 1.");
  }
  if (!Number.isInteger(nTheta) || nTheta < 8 || nTheta % 8 !== 0
    || !Number.isInteger(nRadial) || nRadial < 2) {
    throw new Error("Circumferential divisions must be a multiple of 8 (at least 8); radial divisions must be an integer >= 2.");
  }
  if (nTheta * (nRadial + 1) > 5_000) {
    throw new Error("Generated benchmark exceeds the sparse solver safety limit of 5,000 nodes (10,000 DOFs).");
  }

  const nodes: PlaneStressCSTModel["nodes"] = [];
  const nodeId = (radialIndex: number, angularIndex: number) => `N${radialIndex}_${angularIndex}`;
  for (let radialIndex = 0; radialIndex <= nRadial; radialIndex++) {
    const fraction = (radialIndex / nRadial) ** radialBias;
    for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
      const theta = 2 * Math.PI * angularIndex / nTheta;
      const cosine = Math.cos(theta), sine = Math.sin(theta);
      const squareRadius = halfWidth / Math.max(Math.abs(cosine), Math.abs(sine));
      const radialDistance = radius + fraction * (squareRadius - radius);
      nodes.push({
        id: nodeId(radialIndex, angularIndex),
        x: radialDistance * cosine,
        y: radialDistance * sine
      });
    }
  }

  const elements: PlaneStressCSTModel["elements"] = [];
  for (let radialIndex = 0; radialIndex < nRadial; radialIndex++) {
    for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
      const next = (angularIndex + 1) % nTheta;
      const innerA = nodeId(radialIndex, angularIndex);
      const innerB = nodeId(radialIndex, next);
      const outerA = nodeId(radialIndex + 1, angularIndex);
      const outerB = nodeId(radialIndex + 1, next);
      elements.push({ id: `T${elements.length + 1}`, nodes: [innerA, outerA, outerB], material: "Benchmark material" });
      elements.push({ id: `T${elements.length + 1}`, nodes: [innerA, outerB, innerB], material: "Benchmark material" });
    }
  }

  const supports: PlaneStressCSTModel["supports"] = [];
  for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
    const node = nodes.find(item => item.id === nodeId(nRadial, angularIndex))!;
    supports.push({
      node: node.id,
      ux: farFieldStress * node.x / E,
      uy: -nu * farFieldStress * node.y / E
    });
  }

  return {
    definition,
    model: {
      nodes,
      materials: [{ id: "Benchmark material", E, nu, thickness }],
      elements,
      loads: [],
      supports
    }
  };
}

export function evaluateKirschBenchmark(
  model: PlaneStressCSTModel,
  result: PlaneStressCSTResult,
  definition: PlateHoleBenchmarkDefinition,
  targetAngleRadians = Math.PI / 2
): PlateHoleBenchmarkEvaluation {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const candidates: { id: string; x: number; y: number; angle: number; angleDifference: number; radius: number; sx: number; sy: number; txy: number }[] = [];
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (nodes.some(node => !node)) continue;
    const [a, b, c] = nodes as NonNullable<typeof nodes[number]>[];
    const x = (a.x + b.x + c.x) / 3;
    const y = (a.y + b.y + c.y) / 3;
    const radius = Math.hypot(x, y);
    let angle = Math.atan2(y, x);
    while (angle - targetAngleRadians > Math.PI) angle -= 2 * Math.PI;
    while (angle - targetAngleRadians < -Math.PI) angle += 2 * Math.PI;
    const stress = result.elements[element.id]?.stress;
    if (!stress) continue;
    candidates.push({
      id: element.id, x, y, angle, angleDifference: Math.abs(angle - targetAngleRadians),
      radius, sx: stress.sx, sy: stress.sy, txy: stress.txy
    });
  }
  const angularWindow = 2 * Math.PI / definition.circumferentialDivisions * 1.25;
  const nearAngle = candidates.filter(candidate => candidate.angleDifference <= angularWindow);
  const pool = nearAngle.length ? nearAngle : candidates;
  const selected = [...pool].sort((a, b) =>
    nearAngle.length
      ? a.radius - b.radius || a.angleDifference - b.angleDifference
      : a.angleDifference - b.angleDifference || a.radius - b.radius
  )[0];
  if (!selected) throw new Error("No valid solved element was found for the Kirsch comparison.");
  const { x, y, radius, angle, sx, sy, txy } = selected;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const finiteElementHoopStress = sx * sin * sin + sy * cos * cos - 2 * txy * sin * cos;
  const exact = kirschPolarStress(radius, angle, definition.radius, definition.farFieldStress).sigmaThetaTheta;
  const absoluteError = Math.abs(finiteElementHoopStress - exact);
  return {
    elementId: selected.id,
    centroid: { x, y },
    radiusAtSample: radius,
    angleRadians: angle,
    finiteElementHoopStress,
    kirschHoopStress: exact,
    absoluteError,
    relativeError: Math.abs(exact) > 1e-12 ? absoluteError / Math.abs(exact) : Number.NaN
  };
}


export type KirschConvergenceRow = {
  circumferentialDivisions: number;
  radialDivisions: number;
  nodes: number;
  elements: number;
  dofs: number;
  sampleRadius: number;
  finiteElementHoopStress: number;
  kirschHoopStress: number;
  relativeError: number;
};

/** Runs a reproducible sequence of meshes; reported errors are pointwise diagnostics, not a norm proof. */
export function runKirschConvergenceStudy(
  resolutions: { circumferentialDivisions: number; radialDivisions: number }[] = [
    { circumferentialDivisions: 8, radialDivisions: 3 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 5 }
  ]
): KirschConvergenceRow[] {
  if (resolutions.length < 2) throw new Error("A convergence study requires at least two mesh resolutions.");
  return resolutions.map(resolution => {
    const { model, definition } = generatePlateWithCircularHole(resolution);
    const result = solvePlaneStressCST(model);
    const comparison = evaluateKirschBenchmark(model, result, definition);
    return {
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      dofs: model.nodes.length * 2,
      sampleRadius: comparison.radiusAtSample,
      finiteElementHoopStress: comparison.finiteElementHoopStress,
      kirschHoopStress: comparison.kirschHoopStress,
      relativeError: comparison.relativeError
    };
  });
}
