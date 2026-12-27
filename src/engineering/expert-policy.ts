/**
 * Versioned deterministic expert-policy evaluation.
 *
 * The policy engine consumes reviewed engineering facts, never raw OCR or LLM
 * output. It evaluates physical model, element formulation, numerical method,
 * and execution engine as independent decision layers. It does not execute a
 * solver and does not grant user approval.
 */
export const CIVIL_EXPERT_POLICY_FORMAT = "CIVIL_EXPERT_POLICY" as const;
export const CIVIL_EXPERT_POLICY_VERSION = 1 as const;

export type CivilDecisionLayer =
  | "physical-model"
  | "element-formulation"
  | "numerical-algorithm"
  | "execution-engine";

export type CivilFactEpistemicStatus =
  | "observed"
  | "inferred"
  | "confirmed"
  | "rejected"
  | "conflicted";

export type CivilExpertFact = {
  readonly id: string;
  readonly kind: string;
  readonly value: string | number | boolean;
  readonly epistemicStatus: CivilFactEpistemicStatus;
  readonly sourceRevisionId: string;
  readonly sourceRef: string;
  readonly unit?: string;
  readonly negated?: boolean;
  readonly quoted?: boolean;
  readonly historical?: boolean;
};

export type CivilPolicyRuleEvaluation = {
  readonly outcome: "support" | "reject" | "clarify" | "abstain";
  readonly candidateId?: string;
  readonly evidenceIds: readonly string[];
  readonly reasonCode: string;
  readonly question?: string;
};

export type CivilExpertPolicyRule = {
  readonly id: string;
  readonly version: number;
  readonly layer: CivilDecisionLayer;
  readonly priority: number;
  readonly evaluate: (facts: readonly CivilExpertFact[]) => CivilPolicyRuleEvaluation;
};

export type CivilExpertPolicyLayerResult = {
  readonly layer: CivilDecisionLayer;
  readonly status: "selected" | "needs-clarification" | "no-supported-option" | "blocked";
  readonly selectedCandidateId: string | null;
  readonly supportedCandidates: readonly string[];
  readonly rejectedCandidates: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly reasonCodes: readonly string[];
  readonly questions: readonly string[];
};

export type CivilExpertPolicyDecision = {
  readonly format: typeof CIVIL_EXPERT_POLICY_FORMAT;
  readonly version: typeof CIVIL_EXPERT_POLICY_VERSION;
  readonly ruleSetVersion: string;
  readonly workspaceId: string;
  readonly documentRevisionId: string;
  readonly status: "proposed" | "needs-clarification" | "blocked";
  readonly executionPermitted: false;
  readonly layers: Readonly<Record<CivilDecisionLayer, CivilExpertPolicyLayerResult>>;
  readonly staleEvidenceIds: readonly string[];
  readonly ignoredEvidenceIds: readonly string[];
  readonly errors: readonly string[];
};

const LAYERS: readonly CivilDecisionLayer[] = [
  "physical-model",
  "element-formulation",
  "numerical-algorithm",
  "execution-engine",
];

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const uniqueSorted = (values: readonly string[]) =>
  [...new Set(values)].sort(compareText);

export class CivilExpertPolicyRegistry {
  private readonly rules = new Map<string, CivilExpertPolicyRule>();

  constructor(readonly version: string) {
    if (!nonEmpty(version)) throw new Error("Policy registry requires a non-empty version.");
  }

  register(rule: CivilExpertPolicyRule): void {
    if (!nonEmpty(rule.id) || !Number.isSafeInteger(rule.version) || rule.version < 1
      || !Number.isSafeInteger(rule.priority) || !LAYERS.includes(rule.layer)
      || typeof rule.evaluate !== "function") {
      throw new Error("Expert policy rule metadata is invalid.");
    }
    const key = `${rule.id}@${rule.version}`;
    if (this.rules.has(key)) throw new Error(`Expert policy rule ${key} is already registered.`);
    this.rules.set(key, rule);
  }

  list(layer?: CivilDecisionLayer): readonly CivilExpertPolicyRule[] {
    return [...this.rules.values()]
      .filter(rule => layer === undefined || rule.layer === layer)
      .sort((a, b) => b.priority - a.priority || compareText(a.id, b.id) || a.version - b.version);
  }
}

/**
 * Evaluates all registered rules against facts confirmed for the exact source
 * revision. Any malformed or duplicate evidence identity fails closed.
 */
export function evaluateCivilExpertPolicy(options: {
  readonly registry: CivilExpertPolicyRegistry;
  readonly workspaceId: string;
  readonly documentRevisionId: string;
  readonly facts: readonly CivilExpertFact[];
}): CivilExpertPolicyDecision {
  const { registry, workspaceId, documentRevisionId, facts } = options;
  const errors: string[] = [];
  if (!nonEmpty(workspaceId) || !nonEmpty(documentRevisionId)) {
    errors.push("workspace-and-document-revision-are-required");
  }

  const seen = new Set<string>();
  for (const fact of facts) {
    if (!nonEmpty(fact.id) || !nonEmpty(fact.kind) || !nonEmpty(fact.sourceRevisionId)
      || !nonEmpty(fact.sourceRef) || !["string", "number", "boolean"].includes(typeof fact.value)
      || !["observed", "inferred", "confirmed", "rejected", "conflicted"].includes(fact.epistemicStatus)
      || (fact.unit !== undefined && typeof fact.unit !== "string")
      || (fact.negated !== undefined && typeof fact.negated !== "boolean")
      || (fact.quoted !== undefined && typeof fact.quoted !== "boolean")
      || (fact.historical !== undefined && typeof fact.historical !== "boolean")
      || (typeof fact.value === "number" && !Number.isFinite(fact.value))) {
      errors.push("malformed-engineering-evidence");
      continue;
    }
    if (seen.has(fact.id)) errors.push("duplicate-evidence-id");
    seen.add(fact.id);
  }

  const staleEvidenceIds = uniqueSorted(facts
    .filter(fact => fact.sourceRevisionId !== documentRevisionId)
    .map(fact => fact.id));
  const eligibleFacts = facts.filter(fact =>
    fact.sourceRevisionId === documentRevisionId
    && fact.epistemicStatus === "confirmed"
    && fact.negated !== true
    && fact.quoted !== true
    && fact.historical !== true);
  const ignoredEvidenceIds = uniqueSorted(facts
    .filter(fact => fact.sourceRevisionId === documentRevisionId && !eligibleFacts.includes(fact))
    .map(fact => fact.id));

  const layerResults = {} as Record<CivilDecisionLayer, CivilExpertPolicyLayerResult>;
  for (const layer of LAYERS) {
    const rules = registry.list(layer);
    const evaluations: Array<{ rule: CivilExpertPolicyRule; result: CivilPolicyRuleEvaluation }> = [];
    if (!errors.length) {
      for (const rule of rules) {
        try {
          const result = rule.evaluate(eligibleFacts);
          if (!result || !["support", "reject", "clarify", "abstain"].includes(result.outcome)
            || !nonEmpty(result.reasonCode)
            || !Array.isArray(result.evidenceIds)
            || result.evidenceIds.some(id => !nonEmpty(id) || !eligibleFacts.some(fact => fact.id === id))
            || (result.outcome !== "abstain" && !nonEmpty(result.candidateId))
            || (result.outcome === "clarify" && !nonEmpty(result.question))) {
            errors.push(`invalid-policy-result:${rule.id}@${rule.version}`);
            continue;
          }
          evaluations.push({ rule, result });
        } catch {
          errors.push(`policy-rule-failed:${rule.id}@${rule.version}`);
        }
      }
    }

    const supported = uniqueSorted(evaluations
      .filter(item => item.result.outcome === "support")
      .map(item => item.result.candidateId!));
    const rejected = uniqueSorted(evaluations
      .filter(item => item.result.outcome === "reject")
      .map(item => item.result.candidateId!));
    const questions = uniqueSorted(evaluations
      .filter(item => item.result.outcome === "clarify")
      .map(item => item.result.question!));
    const evidenceIds = uniqueSorted(evaluations.flatMap(item => item.result.evidenceIds));
    const reasonCodes = uniqueSorted(evaluations.map(item => item.result.reasonCode));

    let status: CivilExpertPolicyLayerResult["status"] = "no-supported-option";
    let selectedCandidateId: string | null = null;
    if (errors.length) status = "blocked";
    else if (questions.length || supported.length > 1) status = "needs-clarification";
    else if (supported.length === 1 && !rejected.includes(supported[0])) {
      status = "selected";
      selectedCandidateId = supported[0];
    } else if (supported.length === 1 && rejected.includes(supported[0])) {
      status = "needs-clarification";
    }

    layerResults[layer] = {
      layer,
      status,
      selectedCandidateId,
      supportedCandidates: supported,
      rejectedCandidates: rejected,
      evidenceIds,
      reasonCodes,
      questions,
    };
  }

  const hasClarification = LAYERS.some(layer => layerResults[layer].status === "needs-clarification");
  const hasSelection = LAYERS.some(layer => layerResults[layer].status === "selected");
  return {
    format: CIVIL_EXPERT_POLICY_FORMAT,
    version: CIVIL_EXPERT_POLICY_VERSION,
    ruleSetVersion: registry.version,
    workspaceId,
    documentRevisionId,
    status: errors.length || staleEvidenceIds.length ? "blocked"
      : hasClarification ? "needs-clarification"
        : hasSelection ? "proposed" : "blocked",
    executionPermitted: false,
    layers: layerResults,
    staleEvidenceIds,
    ignoredEvidenceIds,
    errors: uniqueSorted(errors),
  };
}


/**
 * Default deterministic rules for the four decision layers. Rules consume
 * only exact-revision confirmed facts; they never guess missing choices.
 */
export function createBuiltInCivilExpertPolicyRegistry(
  version = "civil-expert-policy-v1",
): CivilExpertPolicyRegistry {
  const registry = new CivilExpertPolicyRegistry(version);
  const registerMappedFactRule = (
    id: string,
    layer: CivilDecisionLayer,
    factKind: string,
    candidates: Readonly<Record<string, string>>,
    question: string,
    trustedSource: (fact: CivilExpertFact) => boolean,
  ) => {
    registry.register({
      id,
      version: 1,
      layer,
      priority: 100,
      evaluate: facts => {
        const matches = facts.filter(fact => fact.kind === factKind
          && trustedSource(fact)
          && typeof fact.value === "string"
          && Object.prototype.hasOwnProperty.call(candidates, fact.value));
        const values = uniqueSorted(matches.map(fact => candidates[String(fact.value)]));
        const evidenceIds = uniqueSorted(matches.map(fact => fact.id));
        if (values.length > 1) {
          return { outcome: "clarify", evidenceIds, reasonCode: `conflicting-${factKind}-evidence`, question };
        }
        if (values.length === 1) {
          return { outcome: "support", candidateId: values[0], evidenceIds, reasonCode: `confirmed-${factKind}` };
        }
        return { outcome: "abstain", evidenceIds: [], reasonCode: `missing-${factKind}-evidence` };
      },
    });
  };

  registerMappedFactRule(
    "physical-model-from-reviewed-idealization",
    "physical-model",
    "idealization",
    {
      "connected-axial-members": "axial-network",
      "deformable-filled-region": "two-dimensional-continuum",
    },
    "Is the physical idealization an axial-member network or a deformable continuum?",
    fact => fact.sourceRef.startsWith("evidence-document:"),
  );
  registerMappedFactRule(
    "element-formulation-from-explicit-declaration",
    "element-formulation",
    "formulation",
    {
      "linear-static": "linear-static",
      "plane-stress": "plane-stress",
      "plane-strain": "plane-strain",
      "standard": "standard",
      "pian-sumihara": "pian-sumihara",
      "eas5": "eas5",
      "bbar": "bbar",
    },
    "Which element formulation has been explicitly selected and validated?",
    fact => fact.sourceRef.startsWith("validated-model:"),
  );
  registerMappedFactRule(
    "numerical-algorithm-from-qualified-policy",
    "numerical-algorithm",
    "numerical-algorithm",
    {
      "automatic": "automatic",
      "dense-direct": "dense-direct",
      "sparse-pcg": "sparse-pcg",
      "sparse-direct": "sparse-direct",
      "sparse-direct-lu": "sparse-direct-lu",
    },
    "Which registered numerical algorithm is qualified for this model?",
    fact => fact.sourceRef.startsWith("numerical-policy:"),
  );
  // Engine identifiers are registry-defined, so accept any explicit non-empty ID.
  registry.register({
    id: "execution-engine-explicit-id",
    version: 1,
    layer: "execution-engine",
    priority: 90,
    evaluate: facts => {
      const matches = facts.filter(fact => fact.kind === "execution-engine"
        && fact.sourceRef.startsWith("qualification:")
        && typeof fact.value === "string" && fact.value.trim().length > 0);
      const values = uniqueSorted(matches.map(fact => String(fact.value)));
      const evidenceIds = uniqueSorted(matches.map(fact => fact.id));
      if (values.length > 1) return {
        outcome: "clarify", evidenceIds, reasonCode: "conflicting-execution-engine-evidence",
        question: "Which exact execution engine has a matching qualification record?",
      };
      if (values.length === 1) return {
        outcome: "support", candidateId: values[0], evidenceIds, reasonCode: "confirmed-execution-engine",
      };
      return { outcome: "abstain", evidenceIds: [], reasonCode: "missing-execution-engine-evidence" };
    },
  });
  return registry;
}
