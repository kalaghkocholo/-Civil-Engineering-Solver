/**
 * Builds a bounded, revision-bound AI context from Civil's deterministic
 * input, recognition, engineering-model and solver contracts.
 *
 * No source image bytes, PDF bytes, raw stroke coordinates or solver arrays
 * are copied into the provider context. The source workspace is never mutated.
 */
import type {
  CivilAIContext,
  CivilAIEvidenceSummary,
} from "./intelligence-core";
import { prepareCivilText } from "./multilingual-text";
import {
  createWorkspaceEvidenceSnapshot,
} from "../input/workspace-evidence-snapshot";
import type { InputWorkspaceDocumentAny } from "../input/schema-v2";
import {
  inspectRecognitionResultSetForSource,
  isRecognitionResultSetCurrent,
} from "../input/recognition-session";
import type {
  RecognitionHypothesis,
  RecognitionResultSet,
  RecognitionValue,
} from "../input/recognition-schema";
import type {
  EngineeringModelDocument,
  EngineeringValidationIssue,
} from "../engineering/model";
import {
  createSemanticValidatorRegistry,
  EngineeringCodecRegistry,
} from "../engineering/model";
import type { EngineeringCapabilityRegistry } from "../engineering/capabilities";
import { classifyEngineeringProblem, type ClassificationResult, type EngineeringEvidenceFact } from "../engineering/classification";
import { deriveEngineeringFactsFromRecognition } from "./recognition-classification";
import type { SolverResultData, SolverResultEnvelope } from "../fem/solver-contract";

const MAX_EVIDENCE_ITEMS = 500;
const MAX_MODEL_ENTITIES = 500;
const MAX_CAPABILITIES = 100;
const MAX_TEXT_LENGTH = 1_200;
const MAX_VALIDATION_ISSUES = 50;
const MAX_V2_ORDER_ITEMS = 500;
const MAX_V2_GROUPS = 500;
const MAX_V2_MEMBERSHIPS = 500;
const MAX_V2_SOURCE_REGIONS = 100;
const MAX_V2_RELATIONSHIPS = 500;
const MAX_V2_PROVENANCE = 500;
const MAX_SOURCE_REGION_VERTICES = 64;
const MAX_CANVAS_TARGETS = 1_000;

function summarizeV2Context(
  source: NonNullable<ReturnType<typeof createWorkspaceEvidenceSnapshot>["v2Context"]>,
): NonNullable<NonNullable<CivilAIContext["workspace"]>["v2Context"]> {
  const regions = source.sourceRegions.slice(0, MAX_V2_SOURCE_REGIONS);
  return {
    zOrder: source.zOrder.slice(0, MAX_V2_ORDER_ITEMS),
    groups: source.groups.slice(0, MAX_V2_GROUPS).map(group => ({
      id: group.id,
      ...(group.label !== undefined ? { label: boundedText(group.label, 80) } : {}),
    })),
    groupMemberships: source.groupMemberships.slice(0, MAX_V2_MEMBERSHIPS).map(item => ({
      id: item.id, groupId: item.groupId, itemId: item.itemId,
    })),
    sourceRegions: regions.map(region => ({
      id: region.id,
      assetId: region.assetId,
      frameKind: region.sourceFrame.kind,
      ...(region.sourceFrame.kind === "pdf-visible-page"
        ? { pageIndex: region.sourceFrame.pageIndex, rotationDeg: region.sourceFrame.rotationDeg }
        : {}),
      polygon: region.polygon.slice(0, MAX_SOURCE_REGION_VERTICES).map(point => ({ u: point.u, v: point.v })),
      omittedVertexCount: Math.max(0, region.polygon.length - MAX_SOURCE_REGION_VERTICES),
    })),
    spatialRelationships: source.spatialRelationships.slice(0, MAX_V2_RELATIONSHIPS).map(item => ({
      id: item.id, type: item.type, from: { ...item.from }, to: { ...item.to },
    })),
    provenance: source.provenance.slice(0, MAX_V2_PROVENANCE).map(item => ({
      id: item.id, entity: { ...item.entity }, source: { ...item.source },
      activity: item.activity,
      ...(item.agent !== undefined ? { agent: boundedText(item.agent, 120) } : {}),
    })),
    omittedCounts: {
      zOrder: Math.max(0, source.zOrder.length - MAX_V2_ORDER_ITEMS),
      groups: Math.max(0, source.groups.length - MAX_V2_GROUPS),
      groupMemberships: Math.max(0, source.groupMemberships.length - MAX_V2_MEMBERSHIPS),
      sourceRegions: Math.max(0, source.sourceRegions.length - MAX_V2_SOURCE_REGIONS),
      spatialRelationships: Math.max(0, source.spatialRelationships.length - MAX_V2_RELATIONSHIPS),
      provenance: Math.max(0, source.provenance.length - MAX_V2_PROVENANCE),
    },
  };
}

function boundedText(value: string, max = MAX_TEXT_LENGTH): string {
  const normalized = value.replace(/\\s+/g, " ").trim();
  return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1)}…`;
}

function summarizeRecognitionValue(value: RecognitionValue): string {
  switch (value.kind) {
    case "text": {
      const prepared = prepareCivilText(value.text);
      return `Recognized text (original): ${boundedText(prepared.rawText)}${prepared.normalizedText !== prepared.rawText ? `; analysis-normalized: ${boundedText(prepared.normalizedText)}` : ""}`;
    }
    case "number": return `Recognized number: ${value.value}${value.unit ? ` ${boundedText(prepareCivilText(value.unit).normalizedText, 40)}` : ""}`;
    case "formula": return `Recognized formula (LaTeX): ${boundedText(value.latex)}`;
    case "point": return "Recognized 2D canvas point; raw pixel/logical coordinates withheld.";
    case "line": return `Recognized line with ${value.points.length} canvas points; raw coordinates withheld.`;
    case "shape": return `Recognized ${value.shape} shape with ${value.points.length} canvas points; raw coordinates withheld.`;
    case "symbol": return `Recognized symbol: ${boundedText(value.symbol, 120)}.`;
    case "table": {
      const rowLimit = 8;
      const columnLimit = 8;
      const rows = value.rows.slice(0, rowLimit).map(row =>
        row.slice(0, columnLimit).map(cell => {
          const prepared = prepareCivilText(cell);
          return prepared.normalizedText === prepared.rawText
            ? boundedText(prepared.rawText, 80)
            : `${boundedText(prepared.rawText, 40)} [analysis: ${boundedText(prepared.normalizedText, 40)}]`;
        }).join(" | "),
      );
      const omittedRows = Math.max(0, value.rows.length - rowLimit);
      const omittedCells = value.rows.slice(0, rowLimit)
        .reduce((count, row) => count + Math.max(0, row.length - columnLimit), 0);
      const summary = `Recognized table (${value.rows.length} rows): ${rows.join(" ; ")}`;
      const omissions = omittedRows || omittedCells
        ? ` [omitted rows=${omittedRows}, cells=${omittedCells}]`
        : "";
      return boundedText(summary + omissions);
    }
    case "graph": {
      const points = value.data?.slice(0, 20).map(point =>
        `(${String(point.x)}, ${String(point.y)})`,
      ) ?? [];
      const omitted = Math.max(0, (value.data?.length ?? 0) - points.length);
      return boundedText(`Recognized graph: ${prepareCivilText(value.description).rawText}${points.length ? `; data: ${points.join(", ")}` : ""}${omitted ? `; omitted data points=${omitted}` : ""}`);
    }
    case "relationship": return `Recognized relationship: ${boundedText(prepareCivilText(value.relation).normalizedText, 200)}`;
    case "unknown": return `Unclassified recognition: ${boundedText(value.description ?? "No description supplied.")}`;
  }
}

function recognitionEntityIds(hypothesis: RecognitionHypothesis): string[] {
  return [...new Set(hypothesis.evidence.map(reference => {
    switch (reference.kind) {
      case "canvas-item":
      case "stroke-range":
      case "text-range": return reference.itemId;
      case "asset": return reference.assetId;
      case "asset-region": return reference.sourceRegionId ?? reference.assetId;
    }
  }))];
}

function modelEntities(model: EngineeringModelDocument) {
  const entities = [
    ...model.points.map(item => ({ id: item.id, kind: "point" })),
    ...model.geometries.map(item => ({ id: item.id, kind: item.kind })),
    ...model.materials.map(item => ({ id: item.id, kind: "material" })),
    ...model.loads.map(item => ({ id: item.id, kind: `load:${item.kind}` })),
    ...model.constraints.map(item => ({ id: item.id, kind: `constraint:${item.kind}` })),
  ];
  return entities.slice(0, MAX_MODEL_ENTITIES);
}

function summarizeValidationIssues(issues: readonly EngineeringValidationIssue[]) {
  return issues.slice(0, MAX_VALIDATION_ISSUES).map(issue => ({
    code: boundedText(issue.code, 120),
    path: boundedText(issue.path, 300),
    message: boundedText(issue.message, 800),
  }));
}

function summarizeClassification(
  classification: ClassificationResult,
  evidenceIds: ReadonlySet<string>,
): NonNullable<CivilAIContext["classification"]> {
  const candidates = classification.candidates.slice(0, MAX_CAPABILITIES).map(candidate => ({
    capabilityId: candidate.capabilityId,
    label: boundedText(candidate.label, 200),
    confidence: candidate.confidence,
    evidenceIds: candidate.evidenceIds.map(id => evidenceIds.has(id) ? id : `recognition:${id}`),
    reasons: candidate.reasons.slice(0, 20).map(reason => boundedText(reason, 300)),
  }));
  return {
    status: classification.status,
    candidates,
    missingInformation: classification.missingInformation.slice(0, 30).map(value => boundedText(value, 500)),
    clarificationRequirements: classification.clarificationRequirements.slice(0, 30).map(value => boundedText(value, 500)),
  };
}

function summarizeSolverResult(
  envelope: SolverResultEnvelope,
  modelRevisionId: string,
): NonNullable<CivilAIContext["analysisResult"]> {
  const result = envelope.results as SolverResultData | undefined;
  const diagnostic = result?.solverDiagnostics;
  const details = [
    `status=${envelope.status}`,
    `engine=${envelope.engine.engineId}@${envelope.engine.engineVersion}`,
    `displacements=${result?.displacements?.length ?? 0}`,
    `reactions=${result?.reactions?.length ?? 0}`,
    `stress-values=${result?.stresses?.length ?? 0}`,
    `strain-values=${result?.strains?.length ?? 0}`,
    `diagnostics=${envelope.diagnostics.length}`,
    `result-payload=${result ? "present" : "absent"}`, 
  ];
  if (diagnostic) {
    details.push(
      `method=${boundedText(diagnostic.method, 120)}`,
      `converged=${diagnostic.converged}`,
      `relative-residual=${diagnostic.relativeResidual}`,
    );
  }
  if (result?.solverDetails) {
    details.push(`iterations=${result.solverDetails.iterations}`);
  }
  return {
    id: envelope.requestId,
    modelRevisionId,
    status: envelope.status,
    summary: details.join("; "),
  };
}

export type BuildCivilAIContextOptions = {
  readonly workspace: InputWorkspaceDocumentAny;
  readonly capabilityRegistry: EngineeringCapabilityRegistry;
  readonly projectId?: string;
  readonly recognitionResult?: unknown;
  readonly engineeringModel?: EngineeringModelDocument;
  readonly codecRegistry?: EngineeringCodecRegistry;
  readonly classification?: ClassificationResult;
  readonly solverResult?: {
    readonly envelope: SolverResultEnvelope;
    /** Solver requests do not carry the engineering revision; caller must bind it explicitly. */
    readonly modelRevisionId: string;
  };
  readonly maxEvidenceItems?: number;
};

export function buildCivilAIContext(options: BuildCivilAIContextOptions): CivilAIContext {
  const {
    workspace,
    capabilityRegistry,
    engineeringModel,
    recognitionResult,
  } = options;
  const maxEvidenceItems = options.maxEvidenceItems ?? MAX_EVIDENCE_ITEMS;
  if (!Number.isSafeInteger(maxEvidenceItems) || maxEvidenceItems < 1 || maxEvidenceItems > MAX_EVIDENCE_ITEMS) {
    throw new Error(`Civil AI evidence limit must be an integer from 1 to ${MAX_EVIDENCE_ITEMS}.`);
  }

  const snapshot = createWorkspaceEvidenceSnapshot(workspace);
  const registeredCapabilities = capabilityRegistry.list();
  if (registeredCapabilities.length > MAX_CAPABILITIES) {
    throw new Error(`Civil AI capability limit exceeded: ${registeredCapabilities.length} registered, maximum ${MAX_CAPABILITIES}.`);
  }
  const capabilities = registeredCapabilities.map(capability => ({
    id: capability.id,
    version: capability.version,
    label: boundedText(capability.label, 200),
    formulations: [...capability.formulations],
    idealization: capability.idealization,
    requiredModelFields: [...capability.requiredModelFields],
    limitations: capability.limitations.slice(0, 30).map(value => boundedText(value, 500)),
    solverAdapters: capability.solverAdapters.map(adapter => ({
      id: adapter.id,
      maturity: adapter.maturity,
      formulations: [...adapter.formulations],
      numericalSolvers: [...adapter.numericalSolvers],
    })),
  }));

  const evidence: CivilAIEvidenceSummary[] = [];
  for (const item of snapshot.items) {
    if (item.kind === "text") {
      const text = item.sourceItem.text.trim();
      if (text) evidence.push({
        id: `input:${item.sourceItem.id}`,
        kind: "source-text",
        summary: (() => {
          const prepared = prepareCivilText(text);
          return `User-entered canvas text (original): ${boundedText(prepared.rawText)}${prepared.normalizedText !== prepared.rawText ? `; analysis-normalized: ${boundedText(prepared.normalizedText)}` : ""}`;
        })(),
        entityIds: [],
      });
    } else {
      evidence.push({
        id: `input-stroke:${item.sourceItem.id}`,
        kind: "uninterpreted-drawing-stroke",
        summary: `${item.sourceItem.erased ? "Erased " : ""}pen stroke with ${item.sourceItem.points.length} points; geometry and engineering meaning have not been inferred.`,
        entityIds: [],
      });
    }
  }

  let derivedClassification: ClassificationResult | undefined = options.classification;
  let recognition: NonNullable<CivilAIContext["recognition"]> = {
    status: recognitionResult === undefined ? "not-provided" : "invalid",
    confirmedCount: 0,
    needsReviewCount: 0,
    proposedCount: 0,
    rejectedCount: 0,
  };

  if (recognitionResult !== undefined) {
    const inspection = inspectRecognitionResultSetForSource(recognitionResult, workspace);
    recognition = {
      status: inspection.status === "current" ? "current"
        : inspection.status === "stale-revision" ? "stale-revision"
          : inspection.status === "foreign-workspace" ? "foreign-workspace" : "invalid",
      ...(inspection.status === "current" && isRecognitionResultSetCurrent(recognitionResult, workspace)
        ? {
            resultSetId: recognitionResult.id,
            engine: boundedText(`${recognitionResult.engine.provider}/${recognitionResult.engine.model}@${recognitionResult.engine.version} (${recognitionResult.engine.method})`, 300),
          }
        : {}),
      confirmedCount: 0,
      needsReviewCount: 0,
      proposedCount: 0,
      rejectedCount: 0,
    };

    if (inspection.status === "current" && isRecognitionResultSetCurrent(recognitionResult, workspace)) {
      const currentResult = recognitionResult as RecognitionResultSet;
      let confirmedCount = 0;
      let needsReviewCount = 0;
      let proposedCount = 0;
      let rejectedCount = 0;
      for (const hypothesis of currentResult.hypotheses) {
        if (hypothesis.reviewState === "confirmed") confirmedCount += 1;
        else if (hypothesis.reviewState === "needs_review") needsReviewCount += 1;
        else if (hypothesis.reviewState === "proposed") proposedCount += 1;
        else rejectedCount += 1;

        if (hypothesis.reviewState === "rejected") continue;
        const isConfirmed = hypothesis.reviewState === "confirmed";
        evidence.push({
          id: `recognition:${hypothesis.id}`,
          kind: isConfirmed ? `confirmed-recognition:${hypothesis.kind}` : `unconfirmed-recognition:${hypothesis.kind}`,
          summary: `${isConfirmed ? "USER-CONFIRMED recognition" : "NOT CONFIRMED; do not treat as an engineering fact"}: ${summarizeRecognitionValue(hypothesis.value)} Confidence=${hypothesis.confidence} (${hypothesis.confidenceCalibration}).`,
          entityIds: recognitionEntityIds(hypothesis),
        });
      }
      recognition = { ...recognition, confirmedCount, needsReviewCount, proposedCount, rejectedCount };
      if (!derivedClassification) {
        const facts: EngineeringEvidenceFact[] = deriveEngineeringFactsFromRecognition(currentResult.hypotheses);
        if (facts.length) derivedClassification = classifyEngineeringProblem(facts, capabilityRegistry);
      }
    }
  }

  const omittedEvidenceCount = Math.max(0, evidence.length - maxEvidenceItems);
  const boundedEvidence = evidence.slice(0, maxEvidenceItems);
  const model = engineeringModel;
  let engineeringModelContext: CivilAIContext["engineeringModel"];
  if (model) {
    const codecs = options.codecRegistry ?? new EngineeringCodecRegistry();
    const validationIssues = codecs.validate(model, createSemanticValidatorRegistry());
    engineeringModelContext = {
      id: model.id,
      revisionId: model.revision.id,
      status: model.status,
      entities: modelEntities(model),
      omittedEntityCount: Math.max(0, model.points.length + model.geometries.length + model.materials.length
        + model.loads.length + model.constraints.length - MAX_MODEL_ENTITIES),
      validation: {
        status: validationIssues.length === 0 ? "valid" : "invalid",
        issueCount: validationIssues.length,
        issues: summarizeValidationIssues(validationIssues),
      },
    };
  }

  if (options.solverResult) {
    if (!model) throw new Error("A solver result cannot be attached without its engineering model.");
    if (options.solverResult.envelope.modelId !== model.id
      || options.solverResult.modelRevisionId !== model.revision.id) {
      throw new Error("Solver result does not match the exact engineering model revision supplied to Civil AI.");
    }
  }

  const context: CivilAIContext = {
    ...(options.projectId ? { projectId: options.projectId } : {}),
    workspace: {
      id: snapshot.workspaceId,
      inputRevisionId: snapshot.inputRevisionId,
      schemaVersion: snapshot.workspaceSchemaVersion,
      canvasTargets: [
        ...workspace.items.map(item => ({ kind: "item" as const, id: item.id })),
        ...(workspace.schemaVersion === 2 ? workspace.groups.map(group => ({ kind: "group" as const, id: group.id })) : []),
      ].slice(0, MAX_CANVAS_TARGETS),
      canvasTargetOmittedCount: Math.max(0,
        workspace.items.length + (workspace.schemaVersion === 2 ? workspace.groups.length : 0) - MAX_CANVAS_TARGETS),
      evidenceCoverage: {
        textItemCount: snapshot.items.filter(item => item.kind === "text").length,
        strokeItemCount: snapshot.items.filter(item => item.kind === "stroke").length,
        omittedSymbolCount: snapshot.omittedItems.filter(item => item.kind === "symbol").length,
        omittedAssetPlacementCount: snapshot.omittedItems.filter(item => item.kind === "asset-placement").length,
        sourceAssetCount: snapshot.sourceAssets.length,
        omittedEvidenceCount,
        sourceImageBytesIncluded: false,
        rawStrokeCoordinatesIncluded: false,
      },
      ...(snapshot.v2Context ? { v2Context: summarizeV2Context(snapshot.v2Context) } : {}),
    },
    recognition,
    ...(engineeringModelContext ? { engineeringModel: engineeringModelContext } : {}),
    ...(derivedClassification
      ? { classification: summarizeClassification(derivedClassification, new Set(boundedEvidence.map(item => item.id))) }
      : {}),
    evidence: boundedEvidence,
    capabilities,
    ...(options.solverResult
      ? { analysisResult: summarizeSolverResult(options.solverResult.envelope, options.solverResult.modelRevisionId) }
      : {}),
  };

  return context;
}
