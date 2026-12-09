import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, it } from "vitest";
import type { PlaneStressQ4Model } from "../../src/domain/model";
import type { SolverElementResult, SolverRequest, SolverResultData, SolverResultEnvelope } from "../../src/fem/solver-contract";
import { TypeScriptContinuumSolverAdapter } from "../../src/fem/typescript-solver-adapter";

type RustWasmModule = {
  solve_q4_contract: (requestJson: string) => string;
  default: (input: Uint8Array) => Promise<unknown>;
};

const wasmGluePath = resolve(process.cwd(), "public/wasm/rust-q4/civil_rust_wasm_q4_prototype.js");
const wasmBinaryPath = resolve(process.cwd(), "public/wasm/rust-q4/civil_rust_wasm_q4_prototype_bg.wasm");
const wasmAvailable = existsSync(wasmGluePath) && existsSync(wasmBinaryPath);
if (process.env.RUST_Q4_QOI_REQUIRED === "1" && !wasmAvailable) {
  throw new Error("Required browser-target Rust/WASM files are missing: " + wasmGluePath);
}
const rustWasm = wasmAvailable
  ? await import(pathToFileURL(wasmGluePath).href) as RustWasmModule
  : undefined;
if (rustWasm) await rustWasm.default(readFileSync(wasmBinaryPath));
const runDescribe = wasmAvailable ? describe : describe.skip;

const FIELD_TOLERANCE = 5e-8;
const GEOMETRY_TOLERANCE = 1e-11;
const EQUILIBRIUM_TOLERANCE = 1e-8;

type ErrorMetrics = {
  maxAbsolute: number;
  relativeLinf: number;
  relativeL2: number;
};

type ScenarioMetrics = {
  scenario: string;
  nodes: number;
  elements: number;
  dofs: number;
  gaussPoints: number;
  displacement: ErrorMetrics;
  reactions: ErrorMetrics;
  stress: ErrorMetrics;
  strain: ErrorMetrics;
  vonMises: ErrorMetrics;
  elementArea: ErrorMetrics;
  gaussGeometry: ErrorMetrics;
  strainEnergy: { typescriptJ: number; rustJ: number; relativeDifference: number };
  equilibrium: {
    typescriptRelativeForce: number;
    rustRelativeForce: number;
    typescriptRelativeMoment: number;
    rustRelativeMoment: number;
    forceResidualDifference: number;
    momentResidualDifference: number;
  };
  solver: {
    typescriptMethod: string;
    rustMethod: string;
    typescriptRelativeResidual: number;
    rustRelativeResidual: number;
    rustConditionEstimate1?: number;
    typescriptRuntimeMs: number;
    rustRuntimeMs: number;
  };
};

const completedCases: Array<{
  name: string;
  request: SolverRequest;
  typescript: SolverResultEnvelope;
  rust: SolverResultEnvelope;
  metrics: ScenarioMetrics;
}> = [];
const failedCases: Array<{
  name: string;
  request: SolverRequest;
  typescript?: SolverResultEnvelope;
  rust?: SolverResultEnvelope;
  error: string;
}> = [];

function finite(value: unknown, label: string): number {
  assert.equal(typeof value, "number", label + " must be numeric");
  assert.ok(Number.isFinite(value), label + " must be finite");
  return value as number;
}

function resultData(envelope: SolverResultEnvelope, label: string): SolverResultData {
  assert.equal(envelope.status, "completed",
    label + " did not complete: " + envelope.diagnostics.map(item => item.message).join(" "));
  assert.ok(envelope.results, label + " returned no result data");
  assert.ok(envelope.results.solverDiagnostics, label + " returned no solver diagnostics");
  assert.equal(envelope.results.solverDiagnostics.converged, true, label + " did not converge");
  return envelope.results;
}

function scaledError(reference: number[], candidate: number[], scaleFloor = 0): ErrorMetrics {
  assert.equal(candidate.length, reference.length, "Compared fields have different lengths");
  assert.ok(reference.length > 0, "Compared field must not be empty");
  const maxAbsolute = Math.max(...reference.map((value, index) => Math.abs(value - candidate[index])));
  const scale = Math.max(
    scaleFloor,
    ...reference.map(Math.abs),
    ...candidate.map(Math.abs),
    Number.MIN_VALUE
  );
  const referenceNorm = Math.sqrt(reference.reduce((sum, value) => sum + value * value, 0));
  const differenceNorm = Math.sqrt(reference.reduce(
    (sum, value, index) => sum + (value - candidate[index]) ** 2, 0
  ));
  const l2Scale = Math.max(referenceNorm, scale * Math.sqrt(reference.length) * 1e-12, Number.MIN_VALUE);
  return {
    maxAbsolute,
    relativeLinf: maxAbsolute / scale,
    relativeL2: differenceNorm / l2Scale
  };
}

function nodeId(i: number, j: number): string {
  return "n-" + i + "-" + j;
}

function elementId(i: number, j: number): string {
  return "e-" + i + "-" + j;
}

function makeModel(
  divisionsX: number,
  divisionsY: number,
  options: { distorted?: boolean; distributedLoads?: boolean } = {}
): PlaneStressQ4Model {
  const width = 2;
  const height = 1;
  const dx = width / divisionsX;
  const dy = height / divisionsY;
  const nodes: PlaneStressQ4Model["nodes"] = [];

  for (let j = 0; j <= divisionsY; j++) {
    for (let i = 0; i <= divisionsX; i++) {
      let x = i * dx;
      let y = j * dy;
      if (options.distorted && i > 0 && i < divisionsX && j > 0 && j < divisionsY) {
        x += 0.035 * dx * Math.sin(i * 3 + j * 5);
        y += 0.025 * dy * Math.cos(i * 7 + j * 2);
      }
      nodes.push({ id: nodeId(i, j), x, y });
    }
  }

  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisionsY; j++) {
    for (let i = 0; i < divisionsX; i++) {
      elements.push({
        id: elementId(i, j),
        nodes: [
          nodeId(i, j),
          nodeId(i + 1, j),
          nodeId(i + 1, j + 1),
          nodeId(i, j + 1)
        ],
        material: "steel"
      });
    }
  }

  const supports: PlaneStressQ4Model["supports"] = [];
  for (let j = 0; j <= divisionsY; j++) {
    supports.push({ node: nodeId(0, j), ux: 0, uy: 0 });
  }

  const loads: PlaneStressQ4Model["loads"] = [];
  const edgeTractions: NonNullable<PlaneStressQ4Model["edgeTractions"]> = [];
  const bodyForces: NonNullable<PlaneStressQ4Model["bodyForces"]> = [];
  if (options.distributedLoads) {
    for (let j = 0; j < divisionsY; j++) {
      edgeTractions.push({
        id: "right-traction-" + j,
        element: elementId(divisionsX - 1, j),
        edge: 1,
        tx: 0,
        ty: -2e5
      });
    }
    for (const element of elements) {
      bodyForces.push({
        id: "body-" + element.id,
        element: element.id,
        bx: 1.5e3,
        by: -3.5e3
      });
    }
  } else {
    const nodalLoad = -1000 / (divisionsY + 1);
    for (let j = 0; j <= divisionsY; j++) {
      loads.push({ node: nodeId(divisionsX, j), fx: 0, fy: nodalLoad });
    }
  }

  return {
    nodes,
    materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
    elements,
    loads,
    supports,
    ...(edgeTractions.length ? { edgeTractions } : {}),
    ...(bodyForces.length ? { bodyForces } : {})
  };
}

function makeRequest(name: string, model: PlaneStressQ4Model): SolverRequest {
  return {
    requestId: "rust-q4-qoi-" + name,
    model: {
      contractVersion: 1,
      modelId: "model-" + name,
      units: "SI",
      analysis: {
        type: "linear-static",
        elementFamily: "q4-2d",
        formulation: "plane-stress",
        elementFormulation: "standard"
      },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: {
      maxDof: model.nodes.length * 2,
      maxRuntimeMs: 60_000
    },
    solverPreferences: { algorithm: "sparse-direct" }
  };
}

function elementResultMap(data: SolverResultData, label: string): Map<string, SolverElementResult> {
  assert.ok(data.elementResults, label + " omitted element results");
  const result = new Map(data.elementResults.map(element => [element.entityId, element]));
  assert.equal(result.size, data.elementResults.length, label + " returned duplicate element IDs");
  return result;
}

function gaussPointMap(
  elements: Map<string, SolverElementResult>,
  label: string
): Map<string, NonNullable<SolverElementResult["integrationPoints"]>[number]> {
  const points = new Map<string, NonNullable<SolverElementResult["integrationPoints"]>[number]>();
  for (const [id, element] of elements) {
    assert.ok(element.integrationPoints, label + " omitted integration points for " + id);
    assert.equal(element.integrationPoints.length, 4, label + " must return four Q4 Gauss points for " + id);
    for (const point of element.integrationPoints) {
      const xi = finite(point.naturalCoordinates?.xi, label + " " + id + " xi");
      const eta = finite(point.naturalCoordinates?.eta, label + " " + id + " eta");
      const key = id + "|" + xi.toPrecision(14) + "|" + eta.toPrecision(14);
      assert.ok(!points.has(key), label + " returned a duplicate Gauss point " + key);
      points.set(key, point);
    }
  }
  return points;
}

function elementArea(model: PlaneStressQ4Model, targetElementId: string): number {
  const element = model.elements.find(item => item.id === targetElementId);
  assert.ok(element, "Missing model element " + targetElementId);
  const nodes = element.nodes.map(id => model.nodes.find(node => node.id === id));
  assert.ok(nodes.every(Boolean), "Element " + targetElementId + " references missing nodes");
  let twiceArea = 0;
  for (let i = 0; i < 4; i++) {
    const a = nodes[i]!;
    const b = nodes[(i + 1) % 4]!;
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) * 0.5;
}

function integrateStrainEnergy(model: PlaneStressQ4Model, elements: Map<string, SolverElementResult>): number {
  const thicknessById = new Map(model.materials.map(material => [material.id, material.thickness]));
  let energy = 0;
  for (const element of model.elements) {
    const result = elements.get(element.id);
    assert.ok(result?.integrationPoints, "Missing energy integration points for " + element.id);
    const thickness = thicknessById.get(element.material);
    assert.ok(thickness !== undefined, "Missing material thickness for " + element.id);
    for (const point of result.integrationPoints) {
      const determinant = finite(point.jacobianDeterminant, element.id + " Jacobian");
      const stress = point.stress;
      const strain = point.strain;
      assert.ok(stress && strain, "Missing stress/strain at " + element.id);
      const density = finite(stress.xx, "sigma_x") * finite(strain.xx, "epsilon_x")
        + finite(stress.yy, "sigma_y") * finite(strain.yy, "epsilon_y")
        + finite(stress.xy, "tau_xy") * finite(strain.xy, "gamma_xy");
      energy += 0.5 * density * determinant * thickness;
    }
  }
  return energy;
}

function externalForceScale(model: PlaneStressQ4Model): { force: number; length: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  let scale = model.loads.reduce((sum, load) => sum + Math.hypot(load.fx, load.fy), 0);
  const edgePairs: Array<[number, number]> = [[0, 1], [1, 2], [2, 3], [3, 0]];

  for (const traction of model.edgeTractions ?? []) {
    const element = elementById.get(traction.element);
    assert.ok(element, "Missing traction element " + traction.element);
    const material = materialById.get(element.material);
    assert.ok(material, "Missing traction material " + element.material);
    const pair = edgePairs[traction.edge];
    const a = nodeById.get(element.nodes[pair[0]]);
    const b = nodeById.get(element.nodes[pair[1]]);
    assert.ok(a && b, "Missing edge nodes for traction " + traction.id);
    scale += Math.hypot(traction.tx, traction.ty) * material.thickness * Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (const body of model.bodyForces ?? []) {
    const element = elementById.get(body.element);
    assert.ok(element, "Missing body-force element " + body.element);
    const material = materialById.get(element.material);
    assert.ok(material, "Missing body-force material " + element.material);
    scale += Math.hypot(body.bx, body.by) * material.thickness * elementArea(model, element.id);
  }

  const xs = model.nodes.map(node => node.x);
  const ys = model.nodes.map(node => node.y);
  const length = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return { force: Math.max(scale, Number.MIN_VALUE), length: Math.max(length, Number.MIN_VALUE) };
}

function compareScenario(
  name: string,
  model: PlaneStressQ4Model,
  typescriptEnvelope: SolverResultEnvelope,
  rustEnvelope: SolverResultEnvelope
): ScenarioMetrics {
  const ts = resultData(typescriptEnvelope, name + " TypeScript");
  const rust = resultData(rustEnvelope, name + " Rust/WASM");
  assert.equal(ts.elementFormulation, "standard");
  assert.equal(rust.elementFormulation, "standard");

  const tsDisplacements = new Map((ts.displacements ?? []).map(item => [item.entityId, item]));
  const rustDisplacements = new Map((rust.displacements ?? []).map(item => [item.entityId, item]));
  assert.equal(tsDisplacements.size, model.nodes.length, name + " TypeScript displacement count");
  assert.equal(rustDisplacements.size, model.nodes.length, name + " Rust displacement count");
  const displacementReference: number[] = [];
  const displacementCandidate: number[] = [];
  for (const node of model.nodes) {
    const a = tsDisplacements.get(node.id);
    const b = rustDisplacements.get(node.id);
    assert.ok(a && b, name + " missing displacement at " + node.id);
    displacementReference.push(finite(a.ux, "TypeScript ux"), finite(a.uy, "TypeScript uy"));
    displacementCandidate.push(finite(b.ux, "Rust ux"), finite(b.uy, "Rust uy"));
  }
  const displacementScale = Math.max(...displacementReference.map(Math.abs), ...displacementCandidate.map(Math.abs));
  const displacement = scaledError(displacementReference, displacementCandidate, displacementScale * 1e-12);

  const tsReactions = new Map((ts.reactions ?? []).map(item => [item.entityId, item]));
  const rustReactions = new Map((rust.reactions ?? []).map(item => [item.entityId, item]));
  const reactionReference: number[] = [];
  const reactionCandidate: number[] = [];
  for (const node of model.nodes) {
    const a = tsReactions.get(node.id);
    const b = rustReactions.get(node.id);
    reactionReference.push(finite(a?.rx ?? 0, "TypeScript rx"), finite(a?.ry ?? 0, "TypeScript ry"));
    reactionCandidate.push(finite(b?.rx ?? 0, "Rust rx"), finite(b?.ry ?? 0, "Rust ry"));
  }
  const reactionScale = Math.max(...reactionReference.map(Math.abs), ...reactionCandidate.map(Math.abs));
  const reactions = scaledError(reactionReference, reactionCandidate, reactionScale * 1e-12);

  const tsElements = elementResultMap(ts, name + " TypeScript");
  const rustElements = elementResultMap(rust, name + " Rust");
  assert.equal(tsElements.size, model.elements.length);
  assert.equal(rustElements.size, model.elements.length);
  const tsPoints = gaussPointMap(tsElements, name + " TypeScript");
  const rustPoints = gaussPointMap(rustElements, name + " Rust");
  assert.equal(tsPoints.size, model.elements.length * 4);
  assert.equal(rustPoints.size, model.elements.length * 4);
  assert.deepEqual([...tsPoints.keys()].sort(), [...rustPoints.keys()].sort());

  const tsStress: number[] = [];
  const rustStress: number[] = [];
  const tsStrain: number[] = [];
  const rustStrain: number[] = [];
  const tsVonMises: number[] = [];
  const rustVonMises: number[] = [];
  const tsAreas: number[] = [];
  const rustAreas: number[] = [];
  const tsGeometry: number[] = [];
  const rustGeometry: number[] = [];

  for (const element of model.elements) {
    const tsElement = tsElements.get(element.id)!;
    const rustElement = rustElements.get(element.id)!;
    tsAreas.push(finite(tsElement.measure, element.id + " TypeScript area"));
    rustAreas.push(finite(rustElement.measure, element.id + " Rust area"));
    for (const point of tsElement.integrationPoints ?? []) {
      const xi = finite(point.naturalCoordinates?.xi, "TypeScript xi");
      const eta = finite(point.naturalCoordinates?.eta, "TypeScript eta");
      const key = element.id + "|" + xi.toPrecision(14) + "|" + eta.toPrecision(14);
      const rustPoint = rustPoints.get(key);
      assert.ok(rustPoint, "Rust missing Gauss point " + key);
      const tsStressPoint = point.stress;
      const rustStressPoint = rustPoint.stress;
      const tsStrainPoint = point.strain;
      const rustStrainPoint = rustPoint.strain;
      assert.ok(tsStressPoint && rustStressPoint && tsStrainPoint && rustStrainPoint,
        "Missing stress or strain at " + key);
      for (const field of ["xx", "yy", "xy"] as const) {
        tsStress.push(finite(tsStressPoint[field], "TypeScript stress " + field));
        rustStress.push(finite(rustStressPoint[field], "Rust stress " + field));
      }
      for (const field of ["xx", "yy", "xy"] as const) {
        tsStrain.push(finite(tsStrainPoint[field], "TypeScript strain " + field));
        rustStrain.push(finite(rustStrainPoint[field], "Rust strain " + field));
      }
      tsVonMises.push(finite(point.equivalentStress, "TypeScript von Mises"));
      rustVonMises.push(finite(rustPoint.equivalentStress, "Rust von Mises"));
      tsGeometry.push(
        finite(point.position?.x, "TypeScript Gauss x"),
        finite(point.position?.y, "TypeScript Gauss y"),
        finite(point.jacobianDeterminant, "TypeScript Jacobian")
      );
      rustGeometry.push(
        finite(rustPoint.position?.x, "Rust Gauss x"),
        finite(rustPoint.position?.y, "Rust Gauss y"),
        finite(rustPoint.jacobianDeterminant, "Rust Jacobian")
      );
    }
  }

  const stressScale = Math.max(...tsStress.map(Math.abs), ...rustStress.map(Math.abs));
  const strainScale = Math.max(...tsStrain.map(Math.abs), ...rustStrain.map(Math.abs));
  const vonMisesScale = Math.max(...tsVonMises.map(Math.abs), ...rustVonMises.map(Math.abs));
  const stress = scaledError(tsStress, rustStress, Math.max(stressScale * 1e-12, Number.MIN_VALUE));
  const strain = scaledError(tsStrain, rustStrain, Math.max(strainScale * 1e-12, Number.MIN_VALUE));
  const vonMises = scaledError(tsVonMises, rustVonMises, Math.max(vonMisesScale * 1e-12, Number.MIN_VALUE));
  const elementAreaMetrics = scaledError(tsAreas, rustAreas);
  const gaussGeometry = scaledError(tsGeometry, rustGeometry);
  const typescriptEnergyJ = integrateStrainEnergy(model, tsElements);
  const rustEnergyJ = integrateStrainEnergy(model, rustElements);
  const strainEnergyRelativeDifference = Math.abs(typescriptEnergyJ - rustEnergyJ)
    / Math.max(Math.abs(typescriptEnergyJ), Math.abs(rustEnergyJ), Number.MIN_VALUE);

  assert.ok(displacement.relativeLinf <= FIELD_TOLERANCE,
    name + " displacement relative L-infinity error " + displacement.relativeLinf);
  assert.ok(displacement.relativeL2 <= FIELD_TOLERANCE,
    name + " displacement relative L2 error " + displacement.relativeL2);
  assert.ok(reactions.relativeLinf <= FIELD_TOLERANCE,
    name + " reaction relative L-infinity error " + reactions.relativeLinf);
  assert.ok(stress.relativeLinf <= FIELD_TOLERANCE,
    name + " stress relative L-infinity error " + stress.relativeLinf);
  assert.ok(strain.relativeLinf <= FIELD_TOLERANCE,
    name + " strain relative L-infinity error " + strain.relativeLinf);
  assert.ok(vonMises.relativeLinf <= FIELD_TOLERANCE,
    name + " von Mises relative L-infinity error " + vonMises.relativeLinf);
  assert.ok(elementAreaMetrics.relativeLinf <= GEOMETRY_TOLERANCE,
    name + " element area relative error " + elementAreaMetrics.relativeLinf);
  assert.ok(gaussGeometry.relativeLinf <= GEOMETRY_TOLERANCE,
    name + " Gauss geometry relative error " + gaussGeometry.relativeLinf);
  assert.ok(strainEnergyRelativeDifference <= FIELD_TOLERANCE,
    name + " strain-energy relative difference " + strainEnergyRelativeDifference);

  const tsEquilibrium = ts.equilibrium;
  const rustEquilibrium = rust.equilibrium;
  assert.ok(tsEquilibrium && rustEquilibrium, name + " missing equilibrium diagnostics");
  const scales = externalForceScale(model);
  const forceScale = scales.force;
  const momentScale = forceScale * scales.length;
  const tsForce = finite(tsEquilibrium.forceResidualN, "TypeScript force residual");
  const rustForce = finite(rustEquilibrium.forceResidualN, "Rust force residual");
  const tsMoment = finite(tsEquilibrium.momentBalance?.residualNm, "TypeScript moment residual");
  const rustMoment = finite(rustEquilibrium.momentBalance?.residualNm, "Rust moment residual");
  const tsRelativeForce = tsForce / forceScale;
  const rustRelativeForce = rustForce / forceScale;
  const tsRelativeMoment = Math.abs(tsMoment) / momentScale;
  const rustRelativeMoment = Math.abs(rustMoment) / momentScale;
  assert.ok(tsRelativeForce <= EQUILIBRIUM_TOLERANCE, name + " TypeScript force balance " + tsRelativeForce);
  assert.ok(rustRelativeForce <= EQUILIBRIUM_TOLERANCE, name + " Rust force balance " + rustRelativeForce);
  assert.ok(tsRelativeMoment <= EQUILIBRIUM_TOLERANCE, name + " TypeScript moment balance " + tsRelativeMoment);
  assert.ok(rustRelativeMoment <= EQUILIBRIUM_TOLERANCE, name + " Rust moment balance " + rustRelativeMoment);

  const tsDiagnostics = ts.solverDiagnostics!;
  const rustDiagnostics = rust.solverDiagnostics!;
  const tsRelativeResidual = finite(tsDiagnostics.relativeResidual, "TypeScript relative residual");
  const rustRelativeResidual = finite(rustDiagnostics.relativeResidual, "Rust relative residual");
  assert.ok(tsRelativeResidual <= 1e-8, name + " TypeScript relative residual " + tsRelativeResidual);
  assert.ok(rustRelativeResidual <= 1e-8, name + " Rust relative residual " + rustRelativeResidual);

  const rustCondition = rustDiagnostics.conditionEstimate1;
  return {
    scenario: name,
    nodes: model.nodes.length,
    elements: model.elements.length,
    dofs: model.nodes.length * 2,
    gaussPoints: tsPoints.size,
    displacement,
    reactions,
    stress,
    strain,
    vonMises,
    elementArea: elementAreaMetrics,
    gaussGeometry,
    strainEnergy: {
      typescriptJ: typescriptEnergyJ,
      rustJ: rustEnergyJ,
      relativeDifference: strainEnergyRelativeDifference
    },
    equilibrium: {
      typescriptRelativeForce: tsRelativeForce,
      rustRelativeForce,
      typescriptRelativeMoment: tsRelativeMoment,
      rustRelativeMoment,
      forceResidualDifference: Math.abs(tsForce - rustForce) / forceScale,
      momentResidualDifference: Math.abs(tsMoment - rustMoment) / momentScale
    },
    solver: {
      typescriptMethod: tsDiagnostics.method,
      rustMethod: rustDiagnostics.method,
      typescriptRelativeResidual: tsRelativeResidual,
      rustRelativeResidual,
      ...(typeof rustCondition === "number" ? { rustConditionEstimate1: rustCondition } : {}),
      typescriptRuntimeMs: finite(tsDiagnostics.runtimeMs, "TypeScript runtime"),
      rustRuntimeMs: finite(rustDiagnostics.runtimeMs, "Rust runtime")
    }
  };
}

function writeArtifacts(): void {
  if (completedCases.length === 0 && failedCases.length === 0) return;
  const outputDirectory = resolve(process.cwd(), "artifacts/rust-q4-qoi");
  mkdirSync(outputDirectory, { recursive: true });
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    comparison: "same Solver Contract v1 request; TypeScript continuum adapter versus Rust/WASM contract export",
    tolerances: {
      fieldRelativeLinfAndL2: FIELD_TOLERANCE,
      geometryRelative: GEOMETRY_TOLERANCE,
      equilibriumRelative: EQUILIBRIUM_TOLERANCE,
      solverRelativeResidual: 1e-8
    },
    cases: completedCases,
    failedCases
  };
  writeFileSync(resolve(outputDirectory, "results.json"), JSON.stringify(payload, null, 2) + "\n");

  const headers = [
    "scenario", "nodes", "elements", "dofs", "gauss_points",
    "displacement_linf", "displacement_l2", "reaction_linf",
    "stress_linf", "strain_linf", "von_mises_linf",
    "element_area_linf", "gauss_geometry_linf", "strain_energy_relative",
    "ts_force_balance_relative", "rust_force_balance_relative",
    "ts_moment_balance_relative", "rust_moment_balance_relative",
    "ts_solver_residual", "rust_solver_residual",
    "ts_runtime_ms", "rust_runtime_ms", "rust_condition_estimate_1"
  ];
  const rows = completedCases.map(item => {
    const m = item.metrics;
    return [
      m.scenario, m.nodes, m.elements, m.dofs, m.gaussPoints,
      m.displacement.relativeLinf, m.displacement.relativeL2, m.reactions.relativeLinf,
      m.stress.relativeLinf, m.strain.relativeLinf, m.vonMises.relativeLinf,
      m.elementArea.relativeLinf, m.gaussGeometry.relativeLinf, m.strainEnergy.relativeDifference,
      m.equilibrium.typescriptRelativeForce, m.equilibrium.rustRelativeForce,
      m.equilibrium.typescriptRelativeMoment, m.equilibrium.rustRelativeMoment,
      m.solver.typescriptRelativeResidual, m.solver.rustRelativeResidual,
      m.solver.typescriptRuntimeMs, m.solver.rustRuntimeMs,
      m.solver.rustConditionEstimate1 ?? ""
    ];
  });
  const csv = [
    headers.join(","),
    ...rows.map(row => row.map(value => {
      const stringValue = String(value);
      return /[",\n]/.test(stringValue) ? "\"" + stringValue.replaceAll("\"", "\"\"") + "\"" : stringValue;
    }).join(","))
  ].join("\n") + "\n";
  writeFileSync(resolve(outputDirectory, "summary.csv"), csv);

  const report = [
    "# گزارش مقایسه‌ی کمیت‌های خروجی Rust/WASM و TypeScript",
    "",
    "## روش",
    "",
    "- هر دو موتور دقیقاً یک درخواست Solver Contract v1 و یک مدل SI دریافت می‌کنند.",
    "- موتور TypeScript از آداپتور مرجع پیوسته و الگوریتم sparse-direct استفاده می‌کند.",
    "- موتور Rust از خروجی واقعی WASM و حل‌گر sparse LLT استفاده می‌کند.",
    "- مقایسه‌ی میدان‌ها با شناسه‌ی گره، شناسه‌ی المان و مختصات طبیعی نقطه‌ی گاوس انجام می‌شود؛ نه با اتکا به ترتیب آرایه‌ها.",
    "- انرژی کرنشی مستقل از خروجی هر دو موتور، از انتگرال‌گیری تنش-کرنش نقاط گاوس محاسبه می‌شود.",
    "",
    "## تلرانس‌های از پیش تعیین‌شده",
    "",
    "- خطای نسبی L∞ و L2 میدان‌ها: " + FIELD_TOLERANCE,
    "- خطای نسبی هندسه و مساحت: " + GEOMETRY_TOLERANCE,
    "- عدم‌تعادل نسبی نیرو و لنگر: " + EQUILIBRIUM_TOLERANCE,
    "- باقیمانده‌ی نسبی هر حل‌گر: 1e-8",
    "",
    "## نتایج",
    "",
    "| سناریو | گره | المان | DOF | خطای جابه‌جایی | خطای واکنش | خطای تنش | خطای کرنش | خطای انرژی |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...completedCases.map(({ metrics: m }) =>
      "| " + m.scenario + " | " + m.nodes + " | " + m.elements + " | " + m.dofs
      + " | " + m.displacement.relativeLinf.toExponential(3)
      + " | " + m.reactions.relativeLinf.toExponential(3)
      + " | " + m.stress.relativeLinf.toExponential(3)
      + " | " + m.strain.relativeLinf.toExponential(3)
      + " | " + m.strainEnergy.relativeDifference.toExponential(3) + " |"
    ),
    "",
    "## دامنه‌ی نتیجه",
    "",
    ...(failedCases.length ? ["", "## سناریوهای ناموفق", "", ...failedCases.map(item => "- " + item.name + ": " + item.error)] : []),
    "",
    "عبور از این آزمون فقط شواهد هم‌ارزی عددی دو پیاده‌سازی در سناریوهای ثبت‌شده است؛ به‌تنهایی اعتبارسنجی تجربی، پوشش همه‌ی هندسه‌ها یا صلاحیت Production را اثبات نمی‌کند.",
    ""
  ].join("\n");
  writeFileSync(resolve(outputDirectory, "report-fa.md"), report);
}

runDescribe("Rust/WASM Q4 independent quantities-of-interest qualification", () => {
  it("compares full Q4 result fields against the TypeScript reference on reproducible meshes", async () => {
    assert.ok(rustWasm, "Rust/WASM binding must be available in the qualification workflow");
    const typescriptAdapter = new TypeScriptContinuumSolverAdapter();
    const scenarios: Array<{ name: string; nx: number; ny: number; distorted?: boolean; distributedLoads?: boolean }> = [
      { name: "regular-1x1", nx: 1, ny: 1 },
      { name: "regular-2x1", nx: 2, ny: 1 },
      { name: "regular-4x4", nx: 4, ny: 4 },
      { name: "regular-8x8", nx: 8, ny: 8 },
      { name: "regular-16x16", nx: 16, ny: 16 },
      { name: "distorted-8x8", nx: 8, ny: 8, distorted: true },
      { name: "distributed-loads-4x4", nx: 4, ny: 4, distributedLoads: true }
    ];

    try {
      for (const scenario of scenarios) {
        const model = makeModel(scenario.nx, scenario.ny, {
          distorted: scenario.distorted,
          distributedLoads: scenario.distributedLoads
        });
        const request = makeRequest(scenario.name, model);
        let typescriptEnvelope: SolverResultEnvelope | undefined;
        let rustEnvelope: SolverResultEnvelope | undefined;
        try {
          typescriptEnvelope = await typescriptAdapter.solve(request);
          const rustJson = rustWasm.solve_q4_contract(JSON.stringify(request));
          rustEnvelope = JSON.parse(rustJson) as SolverResultEnvelope;
          const metrics = compareScenario(
            scenario.name, model, typescriptEnvelope, rustEnvelope
          );
          completedCases.push({
            name: scenario.name,
            request,
            typescript: typescriptEnvelope,
            rust: rustEnvelope,
            metrics
          });
        } catch (error) {
          failedCases.push({
            name: scenario.name,
            request,
            ...(typescriptEnvelope ? { typescript: typescriptEnvelope } : {}),
            ...(rustEnvelope ? { rust: rustEnvelope } : {}),
            error: error instanceof Error ? error.message : String(error)
          });
          throw error;
        }
      }
    } finally {
      writeArtifacts();
    }
  }, 180_000);
});

afterAll(() => {
  writeArtifacts();
});
