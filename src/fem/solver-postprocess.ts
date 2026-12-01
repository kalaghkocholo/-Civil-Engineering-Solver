/**
 * Family-agnostic, read-only post-processing projection for normalized solver results.
 *
 * Raw integration-point states remain raw. This module deliberately does not
 * extrapolate, average, smooth, or recover stresses to nodes.
 */
import type { Node2D, PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import type {
  SolverModelEnvelope, SolverResultEnvelope, SolverResultData
} from "./solver-contract";

export type ContinuumScalarField =
  | "ux" | "uy" | "displacement"
  | "rx" | "ry" | "reaction"
  | "sx" | "sy" | "sz" | "txy" | "principal1" | "principal2" | "vonMises"
  | "ex" | "ey" | "gammaXY";

export type ContinuumPostprocessPoint = {
  /** Zero-based index in the solver's original element integration-point order. */
  index: number;
  naturalCoordinates?: Record<string, number>;
  jacobianDeterminant?: number;
  position?: { x: number; y: number; z?: number };
  /** Raw Cauchy stress tensor components in Pa. */
  stress?: { xx: number; yy: number; zz?: number; xy: number };
  /** Raw infinitesimal strain components (dimensionless). */
  strain?: Record<string, number>;
  equivalentStress?: number;
};

export type ContinuumPostprocessElement = {
  id: string;
  nodeIds: string[];
  materialId: string;
  measure?: number;
  integrationPoints: ContinuumPostprocessPoint[];
};

export type ContinuumPostprocessView = {
  contractVersion: 1;
  requestId: string;
  modelId: string;
  family: "cst-2d" | "q4-2d" | "q8-2d";
  formulation: "plane-stress" | "plane-strain";
  nodes: Array<Node2D & {
    displacement?: { ux: number; uy: number };
    reaction?: { rx: number; ry: number };
  }>;
  elements: ContinuumPostprocessElement[];
  solverDiagnostics: SolverResultData["solverDiagnostics"];
  solverDetails?: SolverResultData["solverDetails"];
  solverSelection?: SolverResultData["solverSelection"];
  equilibrium?: SolverResultData["equilibrium"];
  provenance: { engineId: string; engineVersion: string };
};

function finite(value: number | undefined, label: string): number {
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`Post-processing result is missing finite ${label}.`);
  }
  return value;
}

function uniqueMap<T>(items: T[], key: (item: T) => string, label: string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    if (!id.trim() || result.has(id)) throw new Error(`Post-processing ${label} IDs must be non-empty and unique.`);
    result.set(id, item);
  }
  return result;
}

function modelTopology(model: SolverModelEnvelope): {
  nodes: Node2D[];
  elements: Array<{ id: string; nodes: string[]; material: string }>;
} {
  switch (model.analysis.elementFamily) {
    case "cst-2d": {
      const value = model.model as PlaneStressCSTModel;
      return { nodes: value.nodes, elements: value.elements };
    }
    case "q4-2d": {
      const value = model.model as PlaneStressQ4Model;
      return { nodes: value.nodes, elements: value.elements };
    }
    case "q8-2d": {
      const value = model.model as Q8Model2D;
      return { nodes: value.nodes, elements: value.elements };
    }
    default:
      throw new Error("Post-processing view supports continuum CST, Q4 and Q8 models only.");
  }
}

/** Build a checked, family-independent view from one completed v1 solve. */
export function createContinuumPostprocessView(
  model: SolverModelEnvelope,
  envelope: SolverResultEnvelope
): ContinuumPostprocessView {
  if (model.contractVersion !== 1 || envelope.contractVersion !== 1) {
    throw new Error("Post-processing requires Solver Contract v1 model and result envelopes.");
  }
  if (envelope.status !== "completed" || !envelope.results) {
    throw new Error(`Post-processing requires a completed solver result; received ${envelope.status}.`);
  }
  if (envelope.modelId !== model.modelId) throw new Error("Post-processing result model ID does not match the requested model.");
  if (!envelope.requestId.trim() || !envelope.engine.engineId.trim() || !envelope.engine.engineVersion.trim()) {
    throw new Error("Post-processing result provenance is incomplete.");
  }

  if (model.analysis.elementFamily === "truss-2d") throw new Error("Post-processing view supports continuum CST, Q4 and Q8 models only.");
  const analysis = model.analysis;
  const topology = modelTopology(model);
  const nodesById = uniqueMap(topology.nodes, node => node.id, "node");
  const elementsById = uniqueMap(topology.elements, element => element.id, "element");
  const data = envelope.results;
  const displacementById = data.displacements
    ? uniqueMap(data.displacements, item => item.entityId, "displacement")
    : new Map();
  const reactionById = data.reactions
    ? uniqueMap(data.reactions, item => item.entityId, "reaction")
    : new Map();

  for (const id of displacementById.keys()) if (!nodesById.has(id)) throw new Error(`Displacement references unknown node ${id}.`);
  for (const id of reactionById.keys()) if (!nodesById.has(id)) throw new Error(`Reaction references unknown node ${id}.`);
  if (data.displacements && displacementById.size !== nodesById.size) throw new Error("Post-processing displacement data does not cover every model node.");
  if (data.reactions && reactionById.size !== nodesById.size) throw new Error("Post-processing reaction data does not cover every model node.");

  if (!data.elementResults) throw new Error("Post-processing result is missing normalized element integration-point states.");
  const statesById = uniqueMap(data.elementResults, item => item.entityId, "element-state");
  if (statesById.size !== elementsById.size) throw new Error("Post-processing element-state data does not cover every model element.");
  for (const id of statesById.keys()) if (!elementsById.has(id)) throw new Error(`Element state references unknown element ${id}.`);

  const family = analysis.elementFamily;
  const expectedPointCounts = family === "cst-2d" ? [1] : family === "q4-2d" ? [4] : [9, 25];
  const elements: ContinuumPostprocessElement[] = topology.elements.map(element => {
    const state = statesById.get(element.id)!;
    if (!Array.isArray(state.integrationPoints) || !expectedPointCounts.includes(state.integrationPoints.length)) {
      throw new Error(`${family} element ${element.id} must preserve ${expectedPointCounts.join(" or ")} raw integration-point states.`);
    }
    for (const nodeId of element.nodes) if (!nodesById.has(nodeId)) {
      throw new Error(`Element ${element.id} references unknown node ${nodeId}.`);
    }
    const measure = state.measure === undefined ? undefined : finite(state.measure, `measure for element ${element.id}`);
    if (measure !== undefined && measure <= 0) throw new Error(`Element ${element.id} has a non-positive measure.`);
    const integrationPoints = state.integrationPoints.map((point, index) => {
      if (point.naturalCoordinates && Object.values(point.naturalCoordinates).some(value => !Number.isFinite(value))) {
        throw new Error(`Element ${element.id} integration point ${index + 1} has non-finite natural coordinates.`);
      }
      const position = point.position
        ? { x: finite(point.position.x, `x position for ${element.id} point ${index + 1}`),
            y: finite(point.position.y, `y position for ${element.id} point ${index + 1}`),
            ...(point.position.z === undefined ? {} : { z: finite(point.position.z, `z position for ${element.id} point ${index + 1}`) }) }
        : undefined;
      const jacobianDeterminant = point.jacobianDeterminant === undefined
        ? undefined : finite(point.jacobianDeterminant, `Jacobian determinant for ${element.id} point ${index + 1}`);
      const stress = point.stress ? {
        xx: finite(point.stress.xx, `sigma-x for ${element.id} point ${index + 1}`),
        yy: finite(point.stress.yy, `sigma-y for ${element.id} point ${index + 1}`),
        ...(point.stress.zz === undefined ? {} : { zz: finite(point.stress.zz, `sigma-z for ${element.id} point ${index + 1}`) }),
        xy: finite(point.stress.xy, `tau-xy for ${element.id} point ${index + 1}`)
      } : undefined;
      const strain = point.strain
        ? Object.fromEntries(Object.entries(point.strain).map(([key, value]) => [key, finite(value, `${key} strain for ${element.id} point ${index + 1}`)]))
        : undefined;
      const equivalentStress = point.equivalentStress === undefined
        ? undefined : finite(point.equivalentStress, `equivalent stress for ${element.id} point ${index + 1}`);
      return { index, naturalCoordinates: point.naturalCoordinates, jacobianDeterminant, position, stress, strain, equivalentStress };
    });
    return { id: element.id, nodeIds: [...element.nodes], materialId: element.material, measure, integrationPoints };
  });

  const nodes = topology.nodes.map(node => {
    const displacement = displacementById.get(node.id);
    const reaction = reactionById.get(node.id);
    return {
      ...node,
      ...(displacement ? { displacement: {
        ux: finite(displacement.ux, `ux for node ${node.id}`),
        uy: finite(displacement.uy, `uy for node ${node.id}`)
      } } : {}),
      ...(reaction ? { reaction: {
        rx: finite(reaction.rx, `rx for node ${node.id}`),
        ry: finite(reaction.ry, `ry for node ${node.id}`)
      } } : {})
    };
  });

  return {
    contractVersion: 1,
    requestId: envelope.requestId,
    modelId: model.modelId,
    family,
    formulation: analysis.formulation,
    nodes,
    elements,
    solverDiagnostics: data.solverDiagnostics,
    solverDetails: data.solverDetails,
    solverSelection: data.solverSelection,
    equilibrium: data.equilibrium,
    provenance: { ...envelope.engine }
  };
}

export function getContinuumNodalScalarValues(
  view: ContinuumPostprocessView,
  field: Extract<ContinuumScalarField, "ux" | "uy" | "displacement" | "rx" | "ry" | "reaction">
): Array<{ nodeId: string; x: number; y: number; value: number }> {
  return view.nodes.map(node => {
    const value = field === "ux" ? finite(node.displacement?.ux, `ux for node ${node.id}`)
      : field === "uy" ? finite(node.displacement?.uy, `uy for node ${node.id}`)
      : field === "displacement" ? Math.hypot(
        finite(node.displacement?.ux, `ux for node ${node.id}`),
        finite(node.displacement?.uy, `uy for node ${node.id}`)
      )
      : field === "rx" ? finite(node.reaction?.rx, `rx for node ${node.id}`)
      : field === "ry" ? finite(node.reaction?.ry, `ry for node ${node.id}`)
      : Math.hypot(finite(node.reaction?.rx, `rx for node ${node.id}`), finite(node.reaction?.ry, `ry for node ${node.id}`));
    return { nodeId: node.id, x: node.x, y: node.y, value };
  });
}

export function getContinuumIntegrationPointScalars(
  view: ContinuumPostprocessView,
  field: Exclude<ContinuumScalarField, "ux" | "uy" | "displacement" | "rx" | "ry" | "reaction">
): Array<{ elementId: string; pointIndex: number; x?: number; y?: number; value: number }> {
  return view.elements.flatMap(element => element.integrationPoints.map(point => {
    const stress = point.stress;
    const strain = point.strain;
    let value: number;
    switch (field) {
      case "sx": value = finite(stress?.xx, `sigma-x for ${element.id} point ${point.index + 1}`); break;
      case "sy": value = finite(stress?.yy, `sigma-y for ${element.id} point ${point.index + 1}`); break;
      case "sz": value = finite(stress?.zz, `sigma-z for ${element.id} point ${point.index + 1}`); break;
      case "txy": value = finite(stress?.xy, `tau-xy for ${element.id} point ${point.index + 1}`); break;
      case "principal1":
      case "principal2": {
        const xx = finite(stress?.xx, `sigma-x for ${element.id} point ${point.index + 1}`);
        const yy = finite(stress?.yy, `sigma-y for ${element.id} point ${point.index + 1}`);
        const xy = finite(stress?.xy, `tau-xy for ${element.id} point ${point.index + 1}`);
        const radius = Math.hypot((xx - yy) / 2, xy);
        value = (xx + yy) / 2 + (field === "principal1" ? radius : -radius);
        break;
      }
      case "vonMises": value = finite(point.equivalentStress, `equivalent stress for ${element.id} point ${point.index + 1}`); break;
      case "ex": value = finite(strain?.xx, `ex for ${element.id} point ${point.index + 1}`); break;
      case "ey": value = finite(strain?.yy, `ey for ${element.id} point ${point.index + 1}`); break;
      case "gammaXY": value = finite(strain?.xy, `gamma-xy for ${element.id} point ${point.index + 1}`); break;
    }
    return {
      elementId: element.id,
      pointIndex: point.index,
      ...(point.position ? { x: point.position.x, y: point.position.y } : {}),
      value
    };
  }));
}

/**
 * Explicit arithmetic sample mean for element-level colour maps.
 * This is a display reduction, not a quadrature-integrated average or a recovered nodal value.
 */
export function getContinuumElementSampleMeanScalars(
  view: ContinuumPostprocessView,
  field: Exclude<ContinuumScalarField, "ux" | "uy" | "displacement" | "rx" | "ry" | "reaction">
): Array<{ elementId: string; value: number; sampleCount: number; reduction: "arithmetic-sample-mean" }> {
  return view.elements.map(element => {
    const points = element.integrationPoints;
    if (points.length === 0) throw new Error(`Element ${element.id} has no raw integration-point samples.`);
    const pointView: ContinuumPostprocessView = {
      ...view,
      elements: [{ ...element, integrationPoints: points }]
    };
    const values = getContinuumIntegrationPointScalars(pointView, field).map(item => item.value);
    return {
      elementId: element.id,
      value: values.reduce((sum, value) => sum + value, 0) / values.length,
      sampleCount: values.length,
      reduction: "arithmetic-sample-mean" as const
    };
  });
}
