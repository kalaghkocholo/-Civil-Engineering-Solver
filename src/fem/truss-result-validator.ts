import type { Model } from "../domain/model";
import type { SolverRequest, SolverResultEnvelope, SolverResultData } from "./solver-contract";

export class TrussResultValidationError extends Error {
  constructor(message: string) { super(message); this.name = "TrussResultValidationError"; }
}

const fail = (message: string): never => { throw new TrussResultValidationError(message); };

function finiteTree(value: unknown, path: string): void {
  if (typeof value === "number" && !Number.isFinite(value)) fail(`Truss result contains a non-finite value at ${path}.`);
  if (Array.isArray(value)) value.forEach((item, index) => finiteTree(item, `${path}[${index}]`));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) finiteTree(child, `${path}.${key}`);
  }
}

function exactIds(items: Array<{ entityId: string }> | undefined, expected: string[], label: string, required: boolean): void {
  if (!items) { if (required) fail(`Truss result is missing ${label}.`); return; }
  if (items.length !== expected.length) fail(`Truss ${label} length does not match the model.`);
  const ids = items.map(item => item.entityId);
  if (new Set(ids).size !== ids.length) fail(`Truss ${label} contains duplicate entity IDs.`);
  if (ids.some(id => !expected.includes(id)) || expected.some(id => !ids.includes(id))) {
    fail(`Truss ${label} entity IDs do not exactly match the model.`);
  }
}

/** Validate result identity, dimensions, finite values, physical residuals and convergence. */
export function validateTrussResult(
  model: Model,
  data: SolverResultData,
  envelope?: Pick<SolverResultEnvelope, "requestId" | "modelId" | "modelRevisionId" | "status" | "diagnostics">,
  expected?: { requestId?: string; modelId?: string; modelRevisionId?: string },
  quantities: string[] = ["displacement", "reaction", "stress", "strain", "equilibrium", "strain-energy"]
): void {
  if (envelope) {
    if (expected?.requestId !== undefined && envelope.requestId !== expected.requestId) fail("Truss result request identity does not match the active request.");
    if (expected?.modelId !== undefined && envelope.modelId !== expected.modelId) fail("Truss result model identity does not match the active model.");
    if (expected?.modelRevisionId !== undefined && envelope.modelRevisionId !== expected.modelRevisionId) fail("Truss result model revision does not match the active revision.");
    if (!Array.isArray(envelope.diagnostics) || envelope.diagnostics.some(item =>
      !item || !["info", "warning", "error"].includes(item.severity) || typeof item.code !== "string" || !item.code.trim() || typeof item.message !== "string")) {
      fail("Truss result diagnostics are invalid.");
    }
  }
  const nodeIds = model.nodes.map(node => node.id);
  const memberIds = model.members.map(member => member.id);
  if (new Set(nodeIds).size !== nodeIds.length || new Set(memberIds).size !== memberIds.length) fail("Truss model identities must be unique before result validation.");
  exactIds(data.displacements, nodeIds, "displacements", quantities.includes("displacement"));
  exactIds(data.reactions, nodeIds, "reactions", quantities.includes("reaction"));
  exactIds(data.memberForces, memberIds, "member forces", true);
  exactIds(data.stresses?.map(item => ({ entityId: item.entityId })), memberIds, "stress", quantities.includes("stress"));
  exactIds(data.strains, memberIds, "strain", quantities.includes("strain"));
  finiteTree(data, "results");
  const diagnostics = data.solverDiagnostics;
  if (!diagnostics || typeof diagnostics.converged !== "boolean"
    || (envelope?.status === "completed" && diagnostics.converged !== true)
    || !Number.isFinite(diagnostics.absoluteResidual) || diagnostics.absoluteResidual < 0
    || !Number.isFinite(diagnostics.relativeResidual) || diagnostics.relativeResidual < 0
    || !Number.isFinite(diagnostics.runtimeMs) || diagnostics.runtimeMs < 0
    || diagnostics.factorizationStatus !== "success") fail("Truss result convergence or factorization diagnostics are invalid.");
  for (const estimate of [diagnostics.conditionEstimate1, diagnostics.conditionEstimate1Raw, diagnostics.conditionEstimate1Scaled]) {
    if (estimate !== undefined && estimate !== null && (!Number.isFinite(estimate) || estimate < 1)) fail("Truss result condition estimate is invalid.");
  }
  for (const ratio of [diagnostics.maximumMemberDisplacementRatio, diagnostics.maximumDisplacementOverShortestMember]) {
    if (ratio !== undefined && (!Number.isFinite(ratio) || ratio < 0)) fail("Truss result displacement ratio is invalid.");
  }
  if (diagnostics.criticalMemberId !== undefined && !memberIds.includes(diagnostics.criticalMemberId)) fail("Truss result critical member identity is not in the model.");
  if (quantities.includes("equilibrium") && (!data.equilibrium || !Number.isFinite(data.equilibrium.forceResidualN) || data.equilibrium.forceResidualN < 0
    || !data.equilibrium.forceResidualComponentsN)) fail("Truss result equilibrium residual is missing or invalid.");
  if (quantities.includes("strain-energy") && (data.strainEnergyJ === undefined || !Number.isFinite(data.strainEnergyJ) || data.strainEnergyJ < -Number.EPSILON)) fail("Truss strain energy is missing or invalid.");
  if (data.stresses && data.memberForces) {
    const members = new Map(model.members.map(member => [member.id, member]));
    const forces = new Map(data.memberForces.map(item => [item.entityId, item.axialForceN]));
    for (const stress of data.stresses) {
      const member = members.get(stress.entityId)!;
      const force = forces.get(stress.entityId)!;
      const reconstructed = (stress.components.xx + stress.components.yy) * member.A;
      const tolerance = 128 * Number.EPSILON * Math.max(1, Math.abs(force), Math.abs(reconstructed));
      if (Math.abs(force - reconstructed) > tolerance) fail(`Truss member force and stress disagree for member ${member.id}.`);
    }
  }

  if (!data.reactions) return;
  const supports = new Map(model.supports.map(item => [item.node, item]));
  const appliedScale = model.loads.reduce((sum, item) => sum + Math.hypot(item.fx, item.fy), 0);
  const reactionScale = data.reactions.reduce((sum, item) => sum + Math.hypot(item.rx, item.ry), 0);
  const freeReactionTolerance = 128 * Number.EPSILON * Math.max(Number.MIN_VALUE, appliedScale, reactionScale);
  for (const reaction of data.reactions) {
    const support = supports.get(reaction.entityId);
    if ((!support?.ux && Math.abs(reaction.rx) > freeReactionTolerance)
      || (!support?.uy && Math.abs(reaction.ry) > freeReactionTolerance)) fail(`Truss result contains a nonzero reaction on a free DOF at node ${reaction.entityId}.`);
  }
}

export function validateTrussRequestResult(request: SolverRequest, result: SolverResultEnvelope): void {
  if (result.requestId !== request.requestId || result.modelId !== request.model.modelId
    || result.modelRevisionId !== request.model.modelRevisionId) fail("Truss result identity or revision does not match its request.");
  if (result.status === "failed" && !result.diagnostics.some(item => item.severity === "error")) fail("Failed truss result has no error diagnostic.");
  if (result.status === "completed" && result.diagnostics.some(item => item.severity === "error")) fail("Completed truss result contains an error diagnostic.");
  if (result.results) validateTrussResult(request.model.model as Model, result.results, result, {
    requestId: request.requestId, modelId: request.model.modelId, modelRevisionId: request.model.modelRevisionId
  }, request.quantities);
  if (result.status === "completed" && !result.results) fail("Completed truss result has no result payload.");
}
