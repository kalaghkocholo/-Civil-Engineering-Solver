import type { EngineeringCapability, EngineeringCapabilityRegistry } from "./capabilities";

/** Facts are open records so applications can introduce new reviewed evidence kinds. */
export type EngineeringEvidenceFact = { id: string; kind: string; value: string | number | boolean; confirmed: boolean };
export type CapabilityEvidenceMatch = { matches: boolean; evidenceIds: string[]; reasons: string[]; missingInformation?: string[] };
export type CapabilityEvidencePredicate = { capabilityId: string; evaluate: (facts: readonly EngineeringEvidenceFact[]) => CapabilityEvidenceMatch };
export class CapabilityEvidenceRegistry {
  private readonly predicates = new Map<string, CapabilityEvidencePredicate>();
  register(predicate: CapabilityEvidencePredicate): void {
    if (!predicate.capabilityId.trim() || this.predicates.has(predicate.capabilityId)) throw new Error(`Invalid or duplicate evidence predicate for ${predicate.capabilityId}.`);
    this.predicates.set(predicate.capabilityId, predicate);
  }
  get(capabilityId: string) { return this.predicates.get(capabilityId); }
}
export type ClassificationResult = {
  status: "classified" | "ambiguous" | "insufficient-information" | "unsupported";
  candidates: Array<{ capabilityId: string; label: string; confidence: number; evidenceIds: string[]; reasons: string[] }>;
  missingInformation: string[];
  clarificationRequirements: string[];
};
export function createBuiltInCapabilityEvidenceRegistry(capabilities: EngineeringCapabilityRegistry): CapabilityEvidenceRegistry {
  const result = new CapabilityEvidenceRegistry();
  for (const capability of capabilities.list()) {
    result.register({ capabilityId: capability.id, evaluate: facts => {
      const confirmed = facts.filter(f => f.confirmed);
      const physical = confirmed.find(f => f.kind === "idealization");
      const dimension = confirmed.find(f => f.kind === "dimension");
      const expected = capability.idealization === "axial-network" ? "connected-axial-members" : "deformable-filled-region";
      const meshType: Record<string, string> = { "truss-2d": "member-connectivity", "cst-2d": "three-corner-regions", "q4-2d": "four-corner-regions", "q8-2d": "corner-and-edge-points" };
      const mesh = meshType[capability.id] ? confirmed.find(f => f.kind === "mesh-detail" && f.value === meshType[capability.id]) : undefined;
      const matches = physical?.value === expected && dimension?.value === 2 && (capability.idealization === "axial-network" || !meshType[capability.id] || !!mesh);
      return { matches, evidenceIds: confirmed.filter(f => f.kind === "idealization" || f.kind === "dimension" || f.kind === "mesh-detail").map(f => f.id), reasons: matches ? ["registered-capability-evidence-matched"] : ["registered-capability-evidence-did-not-match"], missingInformation: !physical || !dimension ? [!physical ? "physical idealization" : "", !dimension ? "problem dimension" : ""].filter(Boolean) : [] };
    } });
  }
  return result;
}
export function classifyEngineeringProblem(facts: readonly EngineeringEvidenceFact[], registry: EngineeringCapabilityRegistry, evidence: CapabilityEvidenceRegistry = createBuiltInCapabilityEvidenceRegistry(registry)): ClassificationResult {
  const confirmed = facts.filter(f => f.confirmed);
  const contradictions = ["idealization", "dimension", "mesh-detail"].flatMap(kind => {
    const values = new Set(confirmed.filter(f => f.kind === kind).map(f => String(f.value)));
    return values.size > 1 ? [kind] : [];
  });
  if (contradictions.length) {
    const clarificationRequirements = contradictions.map(kind => `Conflicting confirmed evidence exists for ${kind}; resolve it before classification.`);
    return { status: "ambiguous", candidates: [], missingInformation: contradictions, clarificationRequirements };
  }
  const idealization = confirmed.find(f => f.kind === "idealization")?.value;
  const dimension = confirmed.find(f => f.kind === "dimension")?.value;
  const candidates = registry.list().flatMap((capability: EngineeringCapability) => {
    const predicate = evidence.get(capability.id); if (!predicate) return [];
    const match = predicate.evaluate(confirmed); if (!match.matches) return [];
    return [{ capabilityId: capability.id, label: capability.label, confidence: match.reasons.includes("registered-capability-evidence-matched") ? 0.95 : 0.6, evidenceIds: match.evidenceIds, reasons: match.reasons }];
  });
  const missing = [
    !idealization ? "whether the structure behaves as connected slender members or as a deformable filled region" : "",
    !dimension ? "whether the problem is two-dimensional or three-dimensional" : "",
    idealization === "deformable-filled-region" && confirmed.some(f => f.kind === "mesh-detail" && f.value === "continuum-discretization-unspecified")
      ? "which continuum discretization is established (CST, Q4, or Q8)" : "",
  ].filter(Boolean);
  if (missing.length) return { status: "insufficient-information", candidates: [], missingInformation: missing, clarificationRequirements: missing.map(value => `Please clarify ${value}.`) };
  if (dimension !== 2) return { status: "unsupported", candidates: [], missingInformation: [], clarificationRequirements: ["This input foundation currently describes two-dimensional capabilities only."] };
  if (!candidates.length) return { status: "unsupported", candidates, missingInformation: [], clarificationRequirements: ["The confirmed evidence does not match any registered capability evidence predicate."] };
  if (candidates.length > 1) { const missingInformation = ["which registered discretization or formulation applies"]; return { status: "ambiguous", candidates, missingInformation, clarificationRequirements: ["Please clarify which discretization details are established in the engineering input."] }; }
  return { status: "classified", candidates, missingInformation: [], clarificationRequirements: [] };
}
