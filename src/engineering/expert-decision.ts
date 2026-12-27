import type { EngineeringCapabilityRegistry } from "./capabilities";
import { assessSolverCompatibility } from "./capabilities";
import {
  classifyEngineeringProblem,
  type ClassificationResult,
  type EngineeringEvidenceFact,
} from "./classification";
import type { EngineeringModelDocument } from "./model";
import {
  createBuiltInCivilExpertPolicyRegistry,
  evaluateCivilExpertPolicy,
  type CivilExpertFact,
  type CivilExpertPolicyDecision,
  type CivilExpertPolicyRegistry,
} from "./expert-policy";
import {
  createCivilExpertFactsFromEvidenceDocument,
  createEngineeringEvidenceFactsFromEvidenceDocument,
  type EvidenceDocument,
} from "./evidence-document";

/**
 * Qualification evidence is deliberately separate from adapter availability.
 * Registering or implementing an adapter does not make it safe for production.
 */
export type AdapterQualificationRecord = {
  readonly recordId: string;
  readonly version: number;
  readonly adapterId: string;
  readonly capabilityId: string;
  readonly capabilityVersion: number;
  readonly formulation: string;
  readonly numericalSolver: string;
  readonly status: "experimental" | "case-qualified" | "production-qualified";
  readonly evidenceIds: readonly string[];
  /** Required safety evidence when the iterative PCG route is qualified. */
  readonly solverDetails?: {
    readonly preconditioner?: "ic0";
    readonly diagonalShift?: boolean;
    readonly directFallback?: boolean;
  };
};

export type CivilExpertDecisionStatus =
  | "needs-clarification"
  | "unsupported"
  | "blocked"
  | "eligible-for-execution";

export type CivilExpertDecision = {
  readonly decisionVersion: 1;
  readonly status: CivilExpertDecisionStatus;
  readonly executionPermitted: boolean;
  readonly modelRevisionId: string;
  readonly classification: ClassificationResult;
  readonly physicalModel: {
    readonly selected: string | null;
    readonly source: "confirmed-engineering-evidence" | "not-selected";
    readonly evidenceIds: readonly string[];
  };
  readonly elementFormulation: {
    readonly selected: string | null;
    readonly source: "validated-model-declaration" | "not-selected";
    readonly evidenceIds: readonly string[];
  };
  readonly numericalAlgorithm: {
    readonly selected: string | null;
    readonly source: "numerical-policy-input" | "not-selected";
    readonly qualificationStatus: "not-evaluated" | "blocked" | "qualified";
  };
  readonly executionEngine: {
    readonly selectedAdapterId: string | null;
    readonly qualificationRecordId: string | null;
    readonly qualificationStatus: "not-evaluated" | "unqualified" | "ambiguous" | "production-qualified";
  };
  readonly reasons: readonly string[];
  readonly limitations: readonly string[];
  readonly expertPolicyDecision: CivilExpertPolicyDecision | null;
};

/**
 * Deterministic, fail-closed gate for the current 2D capability foundation.
 *
 * This function does not execute a solver, infer missing physical facts, or
 * upgrade experimental/case-bounded adapters. It only permits execution when
 * one exact adapter/formulation/algorithm combination has explicit,
 * evidence-backed production qualification.
 */
export function decideCivilAnalysis(options: {
  readonly model: EngineeringModelDocument;
  readonly facts: readonly EngineeringEvidenceFact[];
  readonly numericalSolver?: string;
  readonly capabilities: EngineeringCapabilityRegistry;
  readonly qualifications?: readonly AdapterQualificationRecord[];
  /** Optional four-layer policy evidence; when supplied it becomes a mandatory execution gate. */
  readonly expertPolicy?: {
    readonly registry: CivilExpertPolicyRegistry;
    readonly workspaceId: string;
    readonly facts: readonly CivilExpertFact[];
  };
}): CivilExpertDecision {
  const { model, facts, capabilities } = options;
  const classification = classifyEngineeringProblem(facts, capabilities);
  const expertPolicyDecision = options.expertPolicy
    ? evaluateCivilExpertPolicy({
      registry: options.expertPolicy.registry,
      workspaceId: options.expertPolicy.workspaceId,
      documentRevisionId: model.revision.id,
      facts: options.expertPolicy.facts,
    })
    : null;
  const base = {
    decisionVersion: 1 as const,
    modelRevisionId: model.revision.id,
    classification,
    physicalModel: {
      selected: null as string | null,
      source: "not-selected" as const,
      evidenceIds: [] as readonly string[],
    },
    elementFormulation: {
      selected: null as string | null,
      source: "not-selected" as const,
      evidenceIds: [] as readonly string[],
    },
    numericalAlgorithm: {
      selected: null as string | null,
      source: "not-selected" as const,
      qualificationStatus: "not-evaluated" as const,
    },
    executionEngine: {
      selectedAdapterId: null as string | null,
      qualificationRecordId: null as string | null,
      qualificationStatus: "not-evaluated" as const,
    },
    limitations: [
      "This decision gate covers only currently registered capabilities; it does not establish support for unregistered physics or formulations.",
      "Execution eligibility is not solver execution and does not guarantee numerical convergence or result validity.",
    ],
    expertPolicyDecision,
  };

  if (expertPolicyDecision && expertPolicyDecision.status !== "proposed") {
    const policyReasons = expertPolicyDecision.errors.length
      ? expertPolicyDecision.errors
      : Object.values(expertPolicyDecision.layers).flatMap(layer => [
        ...layer.reasonCodes,
        ...layer.questions,
      ]);
    return {
      ...base,
      status: expertPolicyDecision.status === "needs-clarification" ? "needs-clarification" : "blocked",
      executionPermitted: false,
      reasons: policyReasons.length ? policyReasons : ["expert-policy-did-not-produce-a-safe-proposal"],
    };
  }

  if (classification.status !== "classified" || classification.candidates.length !== 1) {
    const status: CivilExpertDecisionStatus = classification.status === "insufficient-information" || classification.status === "ambiguous"
      ? "needs-clarification"
      : "unsupported";
    return {
      ...base,
      status,
      executionPermitted: false,
      reasons: classification.clarificationRequirements,
    };
  }

  const candidate = classification.candidates[0];
  const capability = capabilities.get(candidate.capabilityId, model.analysis.capabilityVersion);
  if (!capability) {
    return { ...base, status: "unsupported", executionPermitted: false, reasons: ["classified-capability-not-registered"] };
  }

  const physicalModel = {
    selected: capability.idealization,
    source: "confirmed-engineering-evidence" as const,
    evidenceIds: candidate.evidenceIds,
  };
  if (model.analysis.capabilityId !== capability.id || model.analysis.capabilityVersion !== capability.version) {
    return {
      ...base,
      physicalModel,
      status: "blocked",
      executionPermitted: false,
      reasons: ["model-capability-does-not-match-classified-physical-model"],
    };
  }
  if (model.status !== "validated") {
    return {
      ...base,
      physicalModel,
      status: "blocked",
      executionPermitted: false,
      reasons: ["engineering-model-must-pass-validation-before-execution-qualification"],
    };
  }

  const formulation = model.analysis.formulationId;
  if (!formulation || !capability.formulations.includes(formulation)) {
    return {
      ...base,
      physicalModel,
      status: "blocked",
      executionPermitted: false,
      reasons: ["element-formulation-is-missing-or-unsupported"],
    };
  }
  const elementFormulation = { selected: formulation, source: "validated-model-declaration" as const, evidenceIds: [] as readonly string[] };
  if (!options.numericalSolver) {
    return {
      ...base,
      physicalModel,
      elementFormulation,
      status: "blocked",
      executionPermitted: false,
      reasons: ["numerical-algorithm-must-be-selected-by-a-qualified-numerical-policy"],
    };
  }

  const compatibleAdapters = capability.solverAdapters
    .map(adapter => ({
      adapter,
      compatibility: assessSolverCompatibility(model, capability, adapter.id, formulation, options.numericalSolver!),
    }))
    .filter(entry => entry.compatibility.accepted);
  if (compatibleAdapters.length === 0) {
    return {
      ...base,
      physicalModel,
      elementFormulation,
      numericalAlgorithm: { selected: options.numericalSolver, source: "numerical-policy-input", qualificationStatus: "blocked" },
      status: "blocked",
      executionPermitted: false,
      reasons: ["no-registered-adapter-supports-this-formulation-and-numerical-algorithm"],
    };
  }

  const qualifications = (options.qualifications ?? []).filter(record =>
    record.status === "production-qualified"
    && record.capabilityId === capability.id
    && record.capabilityVersion === capability.version
    && record.formulation === formulation
    && record.numericalSolver === options.numericalSolver
    && record.evidenceIds.length > 0
    && record.evidenceIds.every(id => id.trim().length > 0)
    && new Set(record.evidenceIds).size === record.evidenceIds.length
    && compatibleAdapters.some(entry => entry.adapter.id === record.adapterId && entry.adapter.maturity === "production")
    && record.recordId.trim().length > 0
    && Number.isSafeInteger(record.version) && record.version > 0,
  );

  if (qualifications.length !== 1) {
    return {
      ...base,
      physicalModel,
      elementFormulation,
      numericalAlgorithm: { selected: options.numericalSolver, source: "numerical-policy-input", qualificationStatus: "blocked" },
      executionEngine: {
        selectedAdapterId: null,
        qualificationRecordId: null,
        qualificationStatus: qualifications.length > 1 ? "ambiguous" : "unqualified",
      },
      status: "blocked",
      executionPermitted: false,
      reasons: qualifications.length > 1
        ? ["multiple-production-qualification-records-match; explicit-policy-resolution-is-required"]
        : ["no-evidence-backed-production-qualification-for-exact-adapter-formulation-algorithm-combination"],
    };
  }

  const qualification = qualifications[0];
  const qualifiedDecision = {
    ...base,
    physicalModel,
    elementFormulation,
    numericalAlgorithm: { selected: options.numericalSolver, source: "numerical-policy-input" as const, qualificationStatus: "qualified" as const },
    executionEngine: {
      selectedAdapterId: qualification.adapterId,
      qualificationRecordId: qualification.recordId,
      qualificationStatus: "production-qualified" as const,
    },
  };
  if (expertPolicyDecision) {
    const layers = expertPolicyDecision.layers;
    const policyMatches =
      layers["physical-model"].status === "selected"
      && layers["physical-model"].selectedCandidateId === capability.idealization
      && layers["element-formulation"].status === "selected"
      && layers["element-formulation"].selectedCandidateId === formulation
      && layers["numerical-algorithm"].status === "selected"
      && layers["numerical-algorithm"].selectedCandidateId === options.numericalSolver
      && layers["execution-engine"].status === "selected"
      && layers["execution-engine"].selectedCandidateId === qualification.adapterId;
    if (!policyMatches) {
      return {
        ...qualifiedDecision,
        status: "blocked",
        executionPermitted: false,
        reasons: ["expert-policy-layer-selection-is-incomplete-or-does-not-match-the-qualified-route"],
      };
    }
  }
  return {
    ...qualifiedDecision,
    status: "eligible-for-execution",
    executionPermitted: true,
    reasons: ["one-exact-production-qualified-adapter-formulation-algorithm-route-is-evidence-backed"],
  };
}


export type NumericalPolicySelection = Readonly<{
  policyId: string;
  policyVersion: string;
  algorithm: string;
  status: "selected";
  evidenceIds: readonly string[];
}>;

/**
 * End-to-end evidence entry point: only accepted, revision-bound semantic
 * interpretations are admitted to both capability classification and the
 * four-layer expert policy. Raw OCR and candidate interpretations stay out.
 */
export function decideCivilAnalysisFromEvidenceDocument(options:
  Omit<Parameters<typeof decideCivilAnalysis>[0], "facts" | "expertPolicy" | "numericalSolver"> & {
    evidenceDocument: EvidenceDocument;
    numericalPolicySelection: NumericalPolicySelection;
    policyRegistry?: CivilExpertPolicyRegistry;
  },
): CivilExpertDecision {
  const {
    evidenceDocument,
    numericalPolicySelection,
    policyRegistry = createBuiltInCivilExpertPolicyRegistry(),
    ...decisionOptions
  } = options;
  const { model, capabilities, qualifications = [] } = decisionOptions;
  const facts = createEngineeringEvidenceFactsFromEvidenceDocument(evidenceDocument);
  const expertFacts = createCivilExpertFactsFromEvidenceDocument(
    evidenceDocument,
    model.revision.id,
  ).filter(fact => fact.kind === "idealization");

  if (typeof model.analysis.formulationId === "string" && model.analysis.formulationId.trim()) {
    expertFacts.push({
      id: `validated-model-formulation:${model.revision.id}`,
      kind: "formulation",
      value: model.analysis.formulationId,
      epistemicStatus: "confirmed",
      sourceRevisionId: model.revision.id,
      sourceRef: `validated-model:${model.revision.id}`,
    });
  }

  const selectionValid = numericalPolicySelection.status === "selected"
    && typeof numericalPolicySelection.policyId === "string" && numericalPolicySelection.policyId.trim().length > 0
    && typeof numericalPolicySelection.policyVersion === "string" && numericalPolicySelection.policyVersion.trim().length > 0
    && typeof numericalPolicySelection.algorithm === "string" && numericalPolicySelection.algorithm.trim().length > 0
    && numericalPolicySelection.evidenceIds.length > 0
    && numericalPolicySelection.evidenceIds.every(id => typeof id === "string" && id.trim().length > 0)
    && new Set(numericalPolicySelection.evidenceIds).size === numericalPolicySelection.evidenceIds.length;
  if (selectionValid) {
    expertFacts.push({
      id: `numerical-policy:${numericalPolicySelection.policyId}@${numericalPolicySelection.policyVersion}`,
      kind: "numerical-algorithm",
      value: numericalPolicySelection.algorithm,
      epistemicStatus: "confirmed",
      sourceRevisionId: model.revision.id,
      sourceRef: `numerical-policy:${numericalPolicySelection.policyId}@${numericalPolicySelection.policyVersion}#evidence:${numericalPolicySelection.evidenceIds.join(",")}`,
    });
  }

  const capability = capabilities.get(model.analysis.capabilityId, model.analysis.capabilityVersion);
  const matchingQualifications = qualifications.filter(record => {
    const adapter = capability?.solverAdapters.find(item => item.id === record.adapterId);
    return !!capability && !!adapter
      && record.status === "production-qualified"
      && record.capabilityId === capability.id
      && record.capabilityVersion === capability.version
      && record.formulation === model.analysis.formulationId
      && record.numericalSolver === numericalPolicySelection.algorithm
      && adapter.maturity === "production"
      && adapter.formulations.includes(model.analysis.formulationId ?? "")
      && adapter.numericalSolvers.includes(numericalPolicySelection.algorithm);
  });
  for (const qualification of matchingQualifications) {
    expertFacts.push({
      id: `qualification:${qualification.recordId}@${qualification.version}`,
      kind: "execution-engine",
      value: qualification.adapterId,
      epistemicStatus: "confirmed",
      sourceRevisionId: model.revision.id,
      sourceRef: `qualification:${qualification.recordId}@${qualification.version}#evidence:${qualification.evidenceIds.join(",")}`,
    });
  }

  return decideCivilAnalysis({
    ...decisionOptions,
    numericalSolver: selectionValid ? numericalPolicySelection.algorithm : undefined,
    facts,
    expertPolicy: {
      registry: policyRegistry,
      workspaceId: evidenceDocument.workspaceId,
      facts: expertFacts,
    },
  });
}


export type NumericalPolicySelectionResult =
  | { status: "selected"; selection: NumericalPolicySelection; estimatedDof: number }
  | { status: "blocked"; reasons: readonly string[]; estimatedDof: number };

/**
 * Deterministic numerical-route selection from production-qualified adapters.
 * It never accepts a user-selected algorithm and excludes PCG unless the
 * qualification explicitly records IC(0), diagonal shift and direct fallback.
 */
export function selectQualifiedNumericalPolicy(options: {
  model: EngineeringModelDocument;
  capabilities: EngineeringCapabilityRegistry;
  qualifications: readonly AdapterQualificationRecord[];
}): NumericalPolicySelectionResult {
  const { model, capabilities, qualifications } = options;
  const estimatedDof = model.points.length * 2;
  if (model.status !== "validated") {
    return { status: "blocked", reasons: ["numerical-policy-requires-a-validated-model"], estimatedDof };
  }
  const capability = capabilities.get(model.analysis.capabilityId, model.analysis.capabilityVersion);
  if (!capability || !model.analysis.formulationId) {
    return { status: "blocked", reasons: ["numerical-policy-capability-or-formulation-is-missing"], estimatedDof };
  }
  const eligible = qualifications.filter(record => {
    const adapter = capability.solverAdapters.find(item => item.id === record.adapterId);
    if (!adapter || adapter.maturity !== "production"
      || record.status !== "production-qualified"
      || record.capabilityId !== capability.id
      || record.capabilityVersion !== capability.version
      || record.formulation !== model.analysis.formulationId
      || !adapter.formulations.includes(model.analysis.formulationId)
      || !adapter.numericalSolvers.includes(record.numericalSolver)
      || !record.recordId.trim() || !Number.isSafeInteger(record.version) || record.version < 1
      || !record.evidenceIds.length || record.evidenceIds.some(id => !id.trim())
      || new Set(record.evidenceIds).size !== record.evidenceIds.length) return false;
    if (record.numericalSolver === "sparse-pcg") {
      return record.solverDetails?.preconditioner === "ic0"
        && record.solverDetails.diagonalShift === true
        && record.solverDetails.directFallback === true;
    }
    return true;
  });
  const preference = estimatedDof <= 256
    ? ["sparse-direct", "dense-direct", "sparse-pcg", "sparse-direct-lu"]
    : ["sparse-direct", "sparse-pcg", "sparse-direct-lu", "dense-direct"];
  const algorithm = preference.find(candidate => eligible.some(record => record.numericalSolver === candidate));
  if (!algorithm) {
    return {
      status: "blocked",
      reasons: ["no-production-qualified-numerical-route-matches-this-model-and-resource-policy"],
      estimatedDof,
    };
  }
  const matching = eligible.filter(record => record.numericalSolver === algorithm);
  const evidenceIds = [...new Set(matching.flatMap(record => record.evidenceIds))].sort();
  if (!evidenceIds.length) {
    return { status: "blocked", reasons: ["numerical-policy-selection-has-no-qualification-evidence"], estimatedDof };
  }
  return {
    status: "selected",
    estimatedDof,
    selection: {
      policyId: "civil-qualified-numerical-route",
      policyVersion: "1",
      algorithm,
      status: "selected",
      evidenceIds,
    },
  };
}
