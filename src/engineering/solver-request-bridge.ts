/**
 * Explicit, fail-closed EngineeringModel -> SolverRequest bridge.
 *
 * This first bridge deliberately supports only a lossless, calibrated 2D
 * truss mapping. Other physics/load kinds are rejected rather than
 * approximated or silently converted.
 */
import {
  EngineeringCodecRegistry,
  createSemanticValidatorRegistry,
  quantityToSI,
  resolvePointGlobal,
  validateAnalysisExecutionOptions,
  type AnalysisExecutionOptions,
  type EngineeringModelDocument,
} from "./model";
import {
  SOLVER_CONTRACT_VERSION,
  type SolverRequest,
} from "../fem/solver-contract";
import type { Model } from "../domain/model";
import { createBuiltInCapabilityRegistry, type EngineeringCapabilityRegistry } from "./capabilities";
import type { EngineeringModelDraftApprovalResult } from "./engineering-model-draft";

export type EngineeringModelSolverBridgeResult =
  | { status: "ready"; sourceRevisionId: string; request: SolverRequest; adapterId?: string }
  | { status: "blocked"; sourceRevisionId: string; errors: string[] };

function blocked(model: EngineeringModelDocument, errors: string[]): EngineeringModelSolverBridgeResult {
  return { status: "blocked", sourceRevisionId: model.revision.id, errors: [...new Set(errors)] };
}

/**
 * Converts a user-approved, validated model revision into a versioned SI
 * SolverRequest. Approval is revision-specific and never inferred here.
 */
export function buildApprovedTrussSolverRequest(options: {
  model: EngineeringModelDocument;
  approvedRevisionId: string;
  requestId: string;
  execution: AnalysisExecutionOptions;
  capabilities?: EngineeringCapabilityRegistry;
  expectedAdapterId?: string;
}): EngineeringModelSolverBridgeResult {
  const { model, approvedRevisionId, requestId, execution } = options;
  const errors: string[] = [];
  if (!requestId.trim()) errors.push("solver-request-id-required");
  if (model.status !== "validated") errors.push("engineering-model-not-validated");
  if (approvedRevisionId !== model.revision.id) errors.push("approval-does-not-match-current-model-revision");
  if (model.analysis.capabilityId !== "truss-2d") errors.push("bridge-supports-only-truss-2d");
  if (model.analysis.formulationId !== "linear-static") errors.push("TRUSS_ANALYSIS_SCOPE_UNSUPPORTED: only small-displacement linear-static analysis is supported.");
  if (model.extensions.length) errors.push("truss-bridge-does-not-accept-unmapped-extension-payloads");
  if (model.coordinateFrames.filter(frame => frame.role === "global").length !== 1) {
    errors.push("exactly-one-global-coordinate-frame-required");
  }

  const registry = new EngineeringCodecRegistry();
  const validation = registry.validate(model, createSemanticValidatorRegistry());
  if (validation.length) errors.push(...validation.map(issue => `model-validation:${issue.code}:${issue.path}`));
  const capabilityRegistry = options.capabilities ?? createBuiltInCapabilityRegistry();
  const capability = capabilityRegistry.get("truss-2d", model.analysis.capabilityVersion);
  if (!capability) errors.push("truss-capability-version-not-registered");
  else errors.push(...capability.validateModel(model).map(message => `capability-validation:${message}`));
  const candidateAdapters = capability
    ? capability.solverAdapters.filter(adapter => !options.expectedAdapterId || adapter.id === options.expectedAdapterId)
    : [];
  if (options.expectedAdapterId && !candidateAdapters.length) {
    errors.push("expert-selected-adapter-is-not-registered-for-truss-capability");
  }
  if (options.expectedAdapterId && candidateAdapters.length === 1
    && (!candidateAdapters[0].formulations.includes(model.analysis.formulationId ?? "")
      || !candidateAdapters[0].numericalSolvers.includes(execution.numericalSolver))) {
    errors.push("expert-selected-adapter-does-not-support-the-approved-formulation-and-algorithm");
  }
  const supportedNumericalSolvers = [...new Set(candidateAdapters.flatMap(adapter => adapter.numericalSolvers))];
  errors.push(...validateAnalysisExecutionOptions(execution, supportedNumericalSolvers));

  const globalFrame = model.coordinateFrames.find(frame => frame.role === "global");
  if (!globalFrame || !globalFrame.calibrated) {
    errors.push("TRUSS_CALIBRATED_GLOBAL_FRAME_REQUIRED");
  } else if (globalFrame.dimension !== 2) {
    errors.push("TRUSS_3D_UNSUPPORTED: only a two-dimensional global frame is supported.");
  }
  if (globalFrame && globalFrame.lengthUnit !== "m" && globalFrame.lengthUnit !== "mm" && globalFrame.lengthUnit !== "cm") {
    errors.push("unsupported-global-length-unit");
  }

  const pointIds = new Set(model.points.map(point => point.id));
  const memberIds = new Set<string>();
  const nodes: Model["nodes"] = [];
  const members: Model["members"] = [];
  const materials = new Map(model.materials.map(material => [material.id, material]));
  const referencedPoints = new Set<string>();

  if (globalFrame) {
    for (const point of model.points) {
      try {
        const globalCoordinates = resolvePointGlobal(point, model.coordinateFrames);
        if (globalCoordinates.length !== 2) throw new Error("point-not-2d");
        nodes.push({
          id: point.id,
          x: quantityToSI({ value: globalCoordinates[0], dimension: "length", unit: globalFrame.lengthUnit }),
          y: quantityToSI({ value: globalCoordinates[1], dimension: "length", unit: globalFrame.lengthUnit }),
        });
      } catch {
        errors.push(`point-cannot-be-resolved-to-calibrated-global-frame:${point.id}`);
      }
    }
  }

  for (const geometry of model.geometries) {
    if (geometry.kind !== "truss-member-2d") {
      errors.push(geometry.kind.toLowerCase().includes("frame") || geometry.kind.toLowerCase().includes("beam")
        ? `TRUSS_FRAME_BEHAVIOR_UNSUPPORTED:${geometry.id}:${geometry.kind}`
        : `TRUSS_UNSUPPORTED_GEOMETRY_KIND:${geometry.id}:${geometry.kind}`);
      continue;
    }
    if (geometry.frameId !== globalFrame?.id
      || Object.keys(geometry.attributes ?? {}).some(key => key !== "A")) {
      errors.push(`member-has-unmapped-frame-or-attributes:${geometry.id}`);
      continue;
    }
    if (geometry.pointIds.length !== 2 || geometry.pointIds.some(id => !pointIds.has(id))) {
      errors.push(`invalid-truss-member-connectivity:${geometry.id}`);
      continue;
    }
    if (memberIds.has(geometry.id)) errors.push(`duplicate-member-id:${geometry.id}`);
    memberIds.add(geometry.id);
    const material = geometry.materialId ? materials.get(geometry.materialId) : undefined;
    if (!material || material.constitutiveModel !== "isotropic-linear-elastic"
      || Object.keys(material.parameters).some(key => key !== "E" && key !== "nu")) {
      errors.push(`unsupported-or-missing-member-material:${geometry.id}`);
      continue;
    }
    const E = material.parameters.E;
    const A = geometry.attributes?.A;
    if (!E || !A) {
      errors.push(`member-requires-explicit-E-and-A:${geometry.id}`);
      continue;
    }
    try {
      const modulus = quantityToSI(E);
      const area = quantityToSI(A);
      if (E.dimension !== "pressure" || A.dimension !== "area" || modulus <= 0 || area <= 0) {
        errors.push(`invalid-member-material-or-area:${geometry.id}`);
        continue;
      }
      members.push({ id: geometry.id, a: geometry.pointIds[0], b: geometry.pointIds[1], E: modulus, A: area });
      geometry.pointIds.forEach(id => referencedPoints.add(id));
    } catch {
      errors.push(`invalid-member-quantity:${geometry.id}`);
    }
  }

  const loads: Model["loads"] = [];
  for (const action of model.loads) {
    if (action.kind !== "nodal-force" || !pointIds.has(action.targetId) || action.frameId !== globalFrame?.id) {
      if (action.kind === "distributed-force") errors.push(`TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED:${action.id}`);
      else if (action.kind.toLowerCase().includes("thermal")) errors.push(`TRUSS_THERMAL_LOAD_UNSUPPORTED:${action.id}`);
      else if (["self-weight", "gravity", "gravity-load"].includes(action.kind)) errors.push(`TRUSS_SELF_WEIGHT_UNSUPPORTED:${action.id}`);
      else errors.push(`TRUSS_UNSUPPORTED_LOAD_KIND:${action.id}:${action.kind}`);
      continue;
    }
    const magnitude = action.values.magnitude;
    if (Object.keys(action.values).length !== 1 || !magnitude || magnitude.dimension !== "force" || action.direction.length !== 2
      || !Number.isFinite(action.direction[0]) || !Number.isFinite(action.direction[1])
      || Math.abs(Math.hypot(...action.direction) - 1) > 1e-8
      || !["positive along direction", "negative along direction"].includes(action.signConvention)) {
      errors.push(`nodal-force-requires-SI-convertible-magnitude-unit-direction-and-sign:${action.id}`);
      continue;
    }
    try {
      const sign = action.signConvention === "positive along direction" ? 1 : -1;
      const force = quantityToSI(magnitude) * sign;
      loads.push({ node: action.targetId, fx: force * action.direction[0], fy: force * action.direction[1] });
      referencedPoints.add(action.targetId);
    } catch {
      errors.push(`invalid-nodal-force-quantity:${action.id}`);
    }
  }

  const supportsByNode = new Map<string, { ux: boolean; uy: boolean }>();
  for (const action of model.constraints) {
    if (action.kind !== "fixed" || Object.keys(action.values).length !== 0
      || !pointIds.has(action.targetId) || action.frameId !== globalFrame?.id
      || !action.dofs?.length || action.dofs.some(dof => dof !== "ux" && dof !== "uy")) {
      if (action.kind === "prescribed-displacement"
        && Object.values(action.values).some(quantity => quantity.value !== 0)) {
        errors.push(`TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED:${action.id}`);
      } else {
        errors.push(`TRUSS_BOOLEAN_RESTRAINTS_REQUIRED:${action.id}:${action.kind}`);
      }
      continue;
    }
    const support = supportsByNode.get(action.targetId) ?? { ux: false, uy: false };
    if (action.dofs.includes("ux")) support.ux = true;
    if (action.dofs.includes("uy")) support.uy = true;
    supportsByNode.set(action.targetId, support);
    referencedPoints.add(action.targetId);
  }
  const supports: Model["supports"] = [...supportsByNode.entries()].map(([node, flags]) => ({ node, ...flags }));

  if (model.points.some(point => !referencedPoints.has(point.id))) errors.push("isolated-or-unmapped-engineering-points-present");
  if (!members.length) errors.push("truss-model-requires-at-least-one-member");
  if (errors.length) return blocked(model, errors);

  const modelData: Model = { nodes, members, loads, supports };
  const request: SolverRequest = {
    requestId,
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION,
      modelId: model.id,
      modelRevisionId: model.revision.id,
      units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: modelData,
    },
    quantities: [...execution.quantities],
    tolerances: { ...execution.tolerances },
    resourceLimits: { ...execution.resourceLimits },
    solverPreferences: { algorithm: execution.numericalSolver as NonNullable<SolverRequest["solverPreferences"]>["algorithm"] },
  };
  return {
    status: "ready",
    sourceRevisionId: model.revision.id,
    request,
    ...(options.expectedAdapterId ? { adapterId: options.expectedAdapterId } : {}),
  };
}


/**
 * Preferred execution bridge: accepts only the successful output of the
 * revision-bound field approval workflow, then rechecks current revisions.
 */
export function buildSolverRequestFromApprovedDraft(options: {
  approvalResult: EngineeringModelDraftApprovalResult;
  currentSourceRevisionId: string;
  currentBaseModelRevisionId: string | null;
  requestId: string;
  execution: AnalysisExecutionOptions;
  capabilities?: EngineeringCapabilityRegistry;
  expectedAdapterId?: string;
}): EngineeringModelSolverBridgeResult {
  const { approvalResult, currentSourceRevisionId, currentBaseModelRevisionId, requestId, execution } = options;
  if (approvalResult.status !== "approved") {
    const sourceRevisionId = "draft" in approvalResult ? approvalResult.draft.sourceRevisionId : "";
    return { status: "blocked", sourceRevisionId, errors: ["engineering-draft-has-no-complete-approval"] };
  }
  const { draft, approval, approvedModel } = approvalResult;
  const expectedChangeIds = draft.changes.map(change => change.changeId).sort();
  const approvedChangeIds = [...approval.approvedChangeIds].sort();
  const sameApprovedCandidate = JSON.stringify({
    ...draft.candidateModel,
    status: "validated",
  }) === JSON.stringify(approvedModel);
  const errors: string[] = [];
  if (draft.status !== "ready_for_review" || draft.validationErrors.length) {
    errors.push("engineering-draft-was-not-reviewable");
  }
  if (currentSourceRevisionId !== draft.sourceRevisionId
    || approval.sourceRevisionId !== draft.sourceRevisionId) {
    errors.push("source-revision-changed-after-approval");
  }
  if (currentBaseModelRevisionId !== draft.baseModelRevisionId
    || approval.baseModelRevisionId !== draft.baseModelRevisionId) {
    errors.push("base-model-revision-changed-after-approval");
  }
  if (approval.draftId !== draft.draftId) errors.push("approval-draft-identity-mismatch");
  if (approvedChangeIds.length !== expectedChangeIds.length
    || approvedChangeIds.some((id, index) => id !== expectedChangeIds[index])
    || approval.rejectedChangeIds.length) {
    errors.push("approval-does-not-cover-every-draft-change");
  }
  if (!sameApprovedCandidate || approvedModel.revision.id !== draft.candidateModel.revision.id
    || approvedModel.status !== "validated") {
    errors.push("approved-model-does-not-match-the-reviewed-candidate");
  }
  if (errors.length) return blocked(approvedModel, errors);
  return buildApprovedTrussSolverRequest({
    model: approvedModel,
    approvedRevisionId: approvalResult.approvedModel.revision.id,
    requestId,
    execution,
    capabilities: options.capabilities,
    expectedAdapterId: options.expectedAdapterId,
  });
}
