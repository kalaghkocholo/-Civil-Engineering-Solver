import { createEngineeringModelDraft, type DraftQuestion, type EngineeringModelDraft } from "./engineering-model-draft";
import type { EngineeringModelDocument, Quantity, Unit } from "./model";
import type { EvidenceDocument } from "./evidence-document";
import { prepareCivilText } from "../ai/multilingual-text";

export type TextDraftResult = { draft: EngineeringModelDraft; evidence: EvidenceDocument; parsed: { nodes: number; members: number; loads: number; supports: number }; unsupported: string[] };
const units: Record<string, Unit> = { m: "m", meter: "m", meters: "m", mm: "mm", cm: "cm", n: "N", kn: "kN", pa: "Pa", kpa: "kPa", mpa: "MPa", gpa: "GPa" };
const quantity = (raw: string, dimension: Quantity["dimension"]): Quantity | undefined => {
  const match = raw.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Z0-9/³]+)$/i);
  if (!match) return undefined;
  if (dimension === "area" && ["mm2", "cm2"].includes(match[2].toLowerCase())) {
    const scale = match[2].toLowerCase() === "mm2" ? 1e-6 : 1e-4;
    return { value: Number(match[1]) * scale, dimension: "area", unit: "m2" };
  }
  const unit = units[match[2].toLowerCase()];
  if (!unit) return undefined;
  const expected: Record<Unit, Quantity["dimension"]> = { m: "length", mm: "length", cm: "length", m2: "area", N: "force", kN: "force", Pa: "pressure", kPa: "pressure", MPa: "pressure", GPa: "pressure", "N/m3": "volume-force-density", "1": "dimensionless" };
  return expected[unit] === dimension ? { value: Number(match[1]), dimension, unit } : undefined;
};
/** Deterministic, explicit-only text grammar. Unsupported prose stays a question; it is never guessed. */
export function createTextEngineeringDraft(options: { text: string; workspaceId: string; sourceRevisionId: string; draftId: string; createdAt: string }): TextDraftResult {
  const text = prepareCivilText(options.text).normalizedText;
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const points: EngineeringModelDocument["points"] = [], geometries: EngineeringModelDocument["geometries"] = [], materials: EngineeringModelDocument["materials"] = [], loads: EngineeringModelDocument["loads"] = [], constraints: EngineeringModelDocument["constraints"] = [];
  const evidenceRecords: EvidenceDocument["records"][number][] = [];
  const evidenceByPath: Record<string, string[]> = {};
  const unsupported: string[] = [];
  const addEvidence = (line: string, lineNo: number, path: string) => {
    const id = `text-line-${lineNo + 1}`;
    evidenceRecords.push({ evidenceId: id, sourceRevisionId: options.sourceRevisionId, sourceRefs: [], kind: "text", rawPayloadRef: `text-input:${lineNo + 1}`, extractedPayload: { kind: "text", text: line }, extractor: { provider: "civil", model: "deterministic-text-parser", version: "1", method: "manual" }, confidence: 1, confidenceCalibration: "uncalibrated", observedAt: options.createdAt, status: "unreviewed" });
    (evidenceByPath[path] ??= []).push(id);
  };
  lines.forEach((line, lineNo) => {
    let m = line.match(/^(?:node|گره)\s+([\w-]+)\s*[:=]\s*\(?\s*([^,]+)\s*,\s*([^,)]+)\s*\)?$/i);
    if (m) {
      const x = quantity(m[2], "length"), y = quantity(m[3], "length");
      if (!x || !y) { unsupported.push(`Line ${lineNo + 1}: node coordinates need explicit supported length units.`); return; }
      points.push({ id: m[1], coordinates: [x.value, y.value], frameId: "global", source: "engineering" }); addEvidence(line, lineNo, "points"); return;
    }
    m = line.match(/^(?:member|عضو)\s+([\w-]+)\s*[:=]\s*([\w-]+)\s*[-–]\s*([\w-]+)\s*[,;]\s*E\s*=\s*([^,;]+)\s*[,;]\s*(?:A|area)\s*=\s*([^,;]+)\s*[,;]\s*(?:nu|ν)\s*=\s*([^,;]+)$/i);
    if (m) {
      const E = quantity(m[4], "pressure"), area = quantity(m[5], "area"), nu = Number(m[6]);
      if (!E || !area || !Number.isFinite(nu)) { unsupported.push(`Line ${lineNo + 1}: member requires E with pressure units, A with area units, and explicit nu.`); return; }
      const materialId = `mat-${m[1]}`; materials.push({ id: materialId, constitutiveModel: "isotropic-linear-elastic", parameters: { E, nu: { value: nu, dimension: "dimensionless", unit: "1" } } });
      geometries.push({ id: m[1], kind: "truss-member-2d", pointIds: [m[2], m[3]], frameId: "global", materialId, attributes: { area } }); addEvidence(line, lineNo, "geometries"); addEvidence(line, lineNo, "materials"); return;
    }
    m = line.match(/^(?:fixed|تکیه\s*گاه\s*گیردار)\s+([\w-]+)$/i);
    if (m) { constraints.push({ id: `fixed-${m[1]}`, kind: "fixed", targetId: m[1], frameId: "global", direction: [1, 0], signConvention: "positive along direction", values: {}, dofs: ["ux", "uy"] }); addEvidence(line, lineNo, "constraints"); return; }
    m = line.match(/^(?:load|بار)\s+([\w-]+)\s*[:=]\s*\(?\s*([^,]+)\s*,\s*([^)]+)\s*\)?$/i);
    if (m) {
      const fx = quantity(m[2], "force"), fy = quantity(m[3], "force");
      if (!fx || !fy) { unsupported.push(`Line ${lineNo + 1}: load components need explicit supported force units.`); return; }
      // One vector action is not encoded as two fabricated scalar actions. Preserve explicit components as separate unit directions.
      for (const [axis, q] of [[0, fx], [1, fy]] as const) if (q.value !== 0) loads.push({ id: `load-${m[1]}-${axis}`, kind: "nodal-force", targetId: m[1], frameId: "global", direction: axis === 0 ? [1, 0] : [0, 1], signConvention: q.value >= 0 ? "positive along direction" : "negative along direction", values: { magnitude: { ...q, value: Math.abs(q.value) } } });
      addEvidence(line, lineNo, "loads"); return;
    }
    unsupported.push(`Line ${lineNo + 1}: not recognized; use explicit node, member, fixed, or load statements.`);
  });
  // The frame and analysis declaration are derived only from the explicit
  // coordinate/member statements above and retain those exact source records.
  evidenceByPath.coordinateFrames = [...new Set(evidenceByPath.points ?? [])];
  evidenceByPath.analysis = [...new Set(evidenceByPath.geometries ?? [])];
  const candidate: EngineeringModelDocument = { format: "CIVIL_ENGINEERING_MODEL", schemaVersion: 2, id: `model-${options.workspaceId}`, revision: { id: options.draftId, number: 1 }, status: "draft", coordinateFrames: [{ id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian", lengthUnit: "m", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true }], points, geometries, materials, loads, constraints, analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} }, extensions: [] };
  const questions: DraftQuestion[] = [];
  if (!points.length) questions.push({ questionId: "nodes-required", prompt: "Add node coordinates with explicit units, for example: node A: (0 m, 0 m).", relatedEntityIds: [], blocking: true });
  if (!geometries.length) questions.push({ questionId: "members-required", prompt: "Add member connectivity and explicit material properties: member AB: A-B, E=200 GPa, A=100 mm2, nu=0.3.", relatedEntityIds: [], blocking: true });
  if (!constraints.length) questions.push({ questionId: "supports-required", prompt: "Add explicit support statements, for example: fixed A.", relatedEntityIds: [], blocking: true });
  if (!loads.length) questions.push({ questionId: "loads-required", prompt: "Add explicit nodal load components and units, for example: load B: (0 N, -10 kN).", relatedEntityIds: [], blocking: true });
  const evidence: EvidenceDocument = { format: "CIVIL_EVIDENCE_DOCUMENT", schemaVersion: 1, id: `evidence-${options.draftId}`, workspaceId: options.workspaceId, sourceRevisionId: options.sourceRevisionId, recognitionResultSetId: `text-${options.draftId}`, createdAt: options.createdAt, engine: { provider: "civil", model: "deterministic-text-parser", version: "1", method: "manual" }, records: evidenceRecords, interpretations: [], conflicts: [] };
  const draft = createEngineeringModelDraft({ draftId: options.draftId, workspaceId: options.workspaceId, sourceRevisionId: options.sourceRevisionId, evidenceDocument: evidence, baseModel: null, candidateModel: candidate, evidenceByPath, questions, createdAt: options.createdAt });
  return { draft, evidence, parsed: { nodes: points.length, members: geometries.length, loads: loads.length, supports: constraints.length }, unsupported };
}
