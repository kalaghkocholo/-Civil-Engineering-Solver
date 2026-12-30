import type { DraftQuestion, EngineeringModelDraft } from "./engineering-model-draft";
import type { EngineeringModelDocument, Quantity, Unit } from "./model";
import type { EvidenceDocument } from "./evidence-document";
import { prepareEngineeringReview, type EngineeringReviewPreparation } from "./engineering-workflow";
import type { InputWorkspaceDocument } from "../input/schema";
import type { RecognitionResultSet } from "../input/recognition-schema";
import { prepareCivilText } from "../ai/multilingual-text";

export type TextDraftResult = { draft: EngineeringModelDraft; evidence: EvidenceDocument; preparation: EngineeringReviewPreparation; source: InputWorkspaceDocument; recognitionResultSet: RecognitionResultSet; parsed: { nodes: number; members: number; loads: number; supports: number }; unsupported: string[] };
const units: Record<string, Unit> = { m: "m", meter: "m", meters: "m", mm: "mm", cm: "cm", n: "N", kn: "kN", pa: "Pa", kpa: "kPa", mpa: "MPa", gpa: "GPa" };
const quantity = (raw: string, dimension: Quantity["dimension"]): Quantity | undefined => {
  const match = raw.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Z0-9/³]+)$/i);
  if (!match) return undefined;
  const numericValue = Number(match[1]);
  if (!Number.isFinite(numericValue)) return undefined;
  if (dimension === "area" && ["mm2", "cm2"].includes(match[2].toLowerCase())) {
    const scale = match[2].toLowerCase() === "mm2" ? 1e-6 : 1e-4;
    return { value: numericValue * scale, dimension: "area", unit: "m2" };
  }
  const unit = units[match[2].toLowerCase()];
  if (!unit) return undefined;
  const expected: Record<Unit, Quantity["dimension"]> = { m: "length", mm: "length", cm: "length", m2: "area", N: "force", kN: "force", Pa: "pressure", kPa: "pressure", MPa: "pressure", GPa: "pressure", "N/m3": "volume-force-density", "1": "dimensionless" };
  return expected[unit] === dimension ? { value: numericValue, dimension, unit } : undefined;
};
/** Deterministic, explicit-only text grammar. Unsupported prose stays a question; it is never guessed. */
export function createTextEngineeringDraft(options: { text: string; workspaceId: string; sourceRevisionId: string; draftId: string; createdAt: string }): TextDraftResult {
  const text = prepareCivilText(options.text).normalizedText;
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const points: EngineeringModelDocument["points"] = [], geometries: EngineeringModelDocument["geometries"] = [], materials: EngineeringModelDocument["materials"] = [], loads: EngineeringModelDocument["loads"] = [], constraints: EngineeringModelDocument["constraints"] = [];
  const evidenceByPath: Record<string, string[]> = {};
  const unsupported: string[] = [];
  const addEvidence = (lineNo: number, path: string) => {
    const id = `text-line-${lineNo + 1}`;
    (evidenceByPath[path] ??= []).push(id);
  };
  lines.forEach((line, lineNo) => {
    let m = line.match(/^(?:node|گره)\s+([\w-]+)\s*[:=]\s*\(?\s*([^,]+)\s*,\s*([^,)]+)\s*\)?$/i);
    if (m) {
      const x = quantity(m[2], "length"), y = quantity(m[3], "length");
      if (!x || !y) { unsupported.push(`Line ${lineNo + 1}: node coordinates need explicit supported length units.`); return; }
      points.push({ id: m[1], coordinates: [x.value, y.value], frameId: "global", source: "engineering" }); addEvidence(lineNo, "points"); return;
    }
    m = line.match(/^(?:member|عضو)\s+([\w-]+)\s*[:=]\s*([\w-]+)\s*[-–]\s*([\w-]+)\s*[,;]\s*E\s*=\s*([^,;]+)\s*[,;]\s*(?:A|area)\s*=\s*([^,;]+)\s*[,;]\s*(?:nu|ν)\s*=\s*([^,;]+)$/i);
    if (m) {
      const E = quantity(m[4], "pressure"), area = quantity(m[5], "area"), nu = Number(m[6]);
      if (!E || !area || !Number.isFinite(nu)) { unsupported.push(`Line ${lineNo + 1}: member requires E with pressure units, A with area units, and explicit nu.`); return; }
      const materialId = `mat-${m[1]}`; materials.push({ id: materialId, constitutiveModel: "isotropic-linear-elastic", parameters: { E, nu: { value: nu, dimension: "dimensionless", unit: "1" } } });
      // The approved truss bridge has an explicit `A` mapping contract.
      // Store the parser's area quantity under that canonical key so the
      // supported text input is losslessly bridgeable after approval.
      geometries.push({ id: m[1], kind: "truss-member-2d", pointIds: [m[2], m[3]], frameId: "global", materialId, attributes: { A: area } }); addEvidence(lineNo, "geometries"); addEvidence(lineNo, "materials"); return;
    }
    m = line.match(/^(?:fixed|تکیه\s*گاه\s*گیردار)\s+([\w-]+)$/i);
    if (m) { constraints.push({ id: `fixed-${m[1]}`, kind: "fixed", targetId: m[1], frameId: "global", direction: [1, 0], signConvention: "positive along direction", values: {}, dofs: ["ux", "uy"] }); addEvidence(lineNo, "constraints"); return; }
    m = line.match(/^(?:load|بار)\s+([\w-]+)\s*[:=]\s*\(?\s*([^,]+)\s*,\s*([^)]+)\s*\)?$/i);
    if (m) {
      const fx = quantity(m[2], "force"), fy = quantity(m[3], "force");
      if (!fx || !fy) { unsupported.push(`Line ${lineNo + 1}: load components need explicit supported force units.`); return; }
      // One vector action is not encoded as two fabricated scalar actions. Preserve explicit components as separate unit directions.
      for (const [axis, q] of [[0, fx], [1, fy]] as const) if (q.value !== 0) loads.push({ id: `load-${m[1]}-${axis}`, kind: "nodal-force", targetId: m[1], frameId: "global", direction: axis === 0 ? [1, 0] : [0, 1], signConvention: q.value >= 0 ? "positive along direction" : "negative along direction", values: { magnitude: { ...q, value: Math.abs(q.value) } } });
      addEvidence(lineNo, "loads"); return;
    }
    unsupported.push(`Line ${lineNo + 1}: not recognized; use explicit node, member, fixed, or load statements.`);
  });
  // The frame and analysis declaration are derived only from the explicit
  // coordinate/member statements above and retain those exact source records.
  evidenceByPath.coordinateFrames = [...new Set(evidenceByPath.points ?? [])];
  evidenceByPath.analysis = [...new Set(evidenceByPath.geometries ?? [])];
  const candidateModel: EngineeringModelDocument = { format: "CIVIL_ENGINEERING_MODEL", schemaVersion: 2, id: `model-${options.workspaceId}`, revision: { id: options.draftId, number: 1 }, status: "draft", coordinateFrames: [{ id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian", lengthUnit: "m", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true }], points, geometries, materials, loads, constraints, analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} }, extensions: [] };
  const questions: DraftQuestion[] = [];
  if (!points.length) questions.push({ questionId: "nodes-required", prompt: "Add node coordinates with explicit units, for example: node A: (0 m, 0 m).", relatedEntityIds: [], blocking: true });
  if (!geometries.length) questions.push({ questionId: "members-required", prompt: "Add member connectivity and explicit material properties: member AB: A-B, E=200 GPa, A=100 mm2, nu=0.3.", relatedEntityIds: [], blocking: true });
  if (!constraints.length) questions.push({ questionId: "supports-required", prompt: "Add explicit support statements, for example: fixed A.", relatedEntityIds: [], blocking: true });
  if (!loads.length) questions.push({ questionId: "loads-required", prompt: "Add explicit nodal load components and units, for example: load B: (0 N, -10 kN).", relatedEntityIds: [], blocking: true });
  const source: InputWorkspaceDocument = {
    format: "CIVIL_INPUT_WORKSPACE", schemaVersion: 1,
    metadata: { id: options.workspaceId, title: "Text engineering input", createdAt: options.createdAt, updatedAt: options.createdAt },
    revision: { id: options.sourceRevisionId, number: 1 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    items: lines.map((line, index) => ({ id: `text-line-${index + 1}`, kind: "text", sequence: index, createdAt: options.createdAt, position: { x: 0, y: index }, text: line })),
    assets: [],
  };
  const recognitionResultSet: RecognitionResultSet = {
    format: "CIVIL_RECOGNITION_RESULTS", schemaVersion: 1,
    id: `text-${options.draftId}`, workspaceId: options.workspaceId, inputRevisionId: options.sourceRevisionId,
    createdAt: options.createdAt,
    engine: { provider: "civil", model: "deterministic-text-parser", version: "1", method: "manual" },
    hypotheses: lines.map((line, index) => ({
      id: `text-line-${index + 1}`, kind: "text", value: { kind: "text", text: line }, confidence: 1,
      confidenceCalibration: "uncalibrated", reviewState: "confirmed",
      evidence: [{ kind: "canvas-item", itemId: `text-line-${index + 1}` }], createdAt: options.createdAt,
    })),
  };
  const preparation = prepareEngineeringReview({
    evidenceDocumentId: `evidence-${options.draftId}`, draftId: options.draftId,
    source, recognitionResultSet, baseModel: null, candidateModel, evidenceByPath, questions,
    createdAt: options.createdAt,
  });
  return { draft: preparation.draft, evidence: preparation.evidenceDocument, preparation, source, recognitionResultSet,
    parsed: { nodes: points.length, members: geometries.length, loads: loads.length, supports: constraints.length }, unsupported };
}
