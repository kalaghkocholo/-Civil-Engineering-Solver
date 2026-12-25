import type { PlaneStressQ4Model } from "../domain/model";
import type { CSTFormulation } from "./plane-stress-cst";
import { evaluateQ4ElementQuality, summarizeQ4MeshQuality, type Q4MeshQuality } from "./q4-mesh-quality";
import type { Q4ElementFormulation } from "./plane-stress-q4";

export type Q4FormulationBehavior = "general" | "bending-dominant";
export type Q4FormulationSelection = {
  strategy: "evidence-informed-rules-v1";
  selectedFormulation: Q4ElementFormulation;
  behavior: Q4FormulationBehavior;
  confidence: "low" | "moderate";
  maxPoissonRatio: number;
  maxBulkToShearRatio: number;
  nearIncompressibleScreen: boolean;
  meshQuality: Q4MeshQuality;
  candidateOrder: Q4ElementFormulation[];
  reasons: string[];
  warnings: string[];
  evidenceNotes: string[];
};

export type Q4FormulationAdvisorOptions = {
  /** Must be supplied by the analyst; bending dominance is not inferred from a generic load vector. */
  behavior?: Q4FormulationBehavior;
};

/**
 * Conservative, explainable Q4 formulation advisor.
 *
 * This is a screening policy, not a universal element-performance predictor.
 * It never changes the mesh, material, analysis type, or linear solver.
 * The 0.475 Poisson-ratio screen is a warning threshold for review, not a
 * mathematical boundary and not a direct Abaqus element equivalence.
 */
export function assessQ4Formulation(
  model: PlaneStressQ4Model,
  analysis: CSTFormulation = "plane-stress",
  options: Q4FormulationAdvisorOptions = {}
): Q4FormulationSelection {
  if (analysis !== "plane-stress" && analysis !== "plane-strain") {
    throw new Error("Q4 formulation advisor requires plane-stress or plane-strain analysis.");
  }
  if (!model.nodes.length || !model.elements.length || !model.materials.length) {
    throw new Error("Q4 formulation advisor requires nodes, elements and materials.");
  }
  const behavior = options.behavior ?? "general";
  if (behavior !== "general" && behavior !== "bending-dominant") {
    throw new Error("Q4 formulation advisor behavior must be general or bending-dominant.");
  }

  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  if (nodeById.size !== model.nodes.length || model.nodes.some(node =>
    !node.id.trim() || !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q4 formulation advisor requires unique node IDs and finite coordinates.");
  }
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  if (materialById.size !== model.materials.length) {
    throw new Error("Q4 formulation advisor requires unique material IDs.");
  }
  const usedMaterials = model.elements.map(element => {
    const material = materialById.get(element.material);
    if (!material) throw new Error(`Q4 element ${element.id} references missing material ${element.material}.`);
    if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
      || material.nu <= -1 || material.nu >= 0.5
      || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error(`Q4 material ${material.id} has invalid elastic properties.`);
    }
    return material;
  });
  const maxPoissonRatio = Math.max(...usedMaterials.map(material => material.nu));
  const maxBulkToShearRatio = Math.max(...usedMaterials.map(material =>
    2 * (1 + material.nu) / (3 * (1 - 2 * material.nu))));
  const qualityRecords = model.elements.map(element => {
    if (new Set(element.nodes).size !== 4) {
      throw new Error(`Q4 element ${element.id} must reference four distinct nodes.`);
    }
    const nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error(`Q4 element ${element.id} references missing node ${id}.`);
      return node;
    }) as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
    return evaluateQ4ElementQuality(element.id, nodes);
  });
  const meshQuality = summarizeQ4MeshQuality(qualityRecords);
  const hasMeshWarnings = meshQuality.warningCount > 0;
  const nearIncompressibleScreen = maxPoissonRatio >= 0.475;
  const reasons: string[] = [];
  const warnings: string[] = [];
  const evidenceNotes: string[] = [];
  let selectedFormulation: Q4ElementFormulation = "standard";
  let confidence: "low" | "moderate" = "low";

  if (hasMeshWarnings) {
    reasons.push("Standard Q4 is retained as the conservative baseline because the mesh-quality screen raised warnings.");
    warnings.push("Mesh-quality warnings must be reviewed; changing formulation is not a substitute for repairing distorted or stretched elements.");
    evidenceNotes.push("The current quality limits are project screening thresholds, not proven formulation-specific failure boundaries.");
  } else {
    reasons.push("Standard Q4 remains the automatic baseline; no experimental formulation is selected automatically.");
  }

  if (behavior === "bending-dominant") {
    warnings.push("EAS5 remains experimental and opt-in. The current qualification evidence does not cover trapezoidal bending and does not justify automatic EAS5 selection, even when geometric mesh warnings are absent.");
    evidenceNotes.push("A mesh can pass generic Jacobian, aspect-ratio and skewness screens while still exhibiting formulation-specific bending locking. Select EAS5 only by explicit analyst choice and verify the response on refined and shape-appropriate benchmarks.");
  }

  // Automatic selection must not promote EAS5 until its documented failure
  // envelope and post-processing/report traceability have been qualified.
  const candidateOrder: Q4ElementFormulation[] = ["standard", "pian-sumihara", "eas5"];

  if (nearIncompressibleScreen) {
    warnings.push(`At least one active material has nu=${maxPoissonRatio}; the nu >= 0.475 screen flags possible volumetric-locking sensitivity, especially in plane strain. This is a review trigger, not an automatic formulation rule.`);
    evidenceNotes.push("The Lamé-cylinder sweep showed that standard Q4 can outperform EAS5 and Pian-Sumihara on a coarse mesh; compare formulations and mesh convergence rather than selecting by Poisson ratio alone.");
    if (analysis === "plane-strain") {
      warnings.push("Near-incompressible plane strain requires particular scrutiny; the current Q4 set does not include a dedicated hybrid pressure/displacement element.");
    }
  }
  if (behavior === "bending-dominant" && nearIncompressibleScreen) {
    warnings.push("Bending and near-incompressible effects are both flagged; no single formulation is selected automatically because the current evidence does not validate this combined regime.");
    reasons.push("The general baseline is retained pending a like-for-like benchmark or mesh-convergence comparison.");
  }
  if (behavior === "general") {
    evidenceNotes.push("Bending dominance is not inferred from arbitrary nodal loads; provide the behavior hint only when supported by engineering interpretation.");
  }
  if (!evidenceNotes.length) {
    evidenceNotes.push("Selection is a conservative baseline recommendation and must be checked against solution convergence, equilibrium and engineering expectations.");
  }

  return {
    strategy: "evidence-informed-rules-v1",
    selectedFormulation,
    behavior,
    confidence,
    maxPoissonRatio,
    maxBulkToShearRatio,
    nearIncompressibleScreen,
    meshQuality,
    candidateOrder,
    reasons,
    warnings,
    evidenceNotes
  };
}
