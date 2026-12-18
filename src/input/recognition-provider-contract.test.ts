import { describe, expect, it } from "vitest";
import type { RecognitionProviderRequestV1 } from "./workspace-evidence-recognition-adapter";
import {
  createRecognitionProviderRunRequest,
  inspectRecognitionProviderCompatibility,
  RECOGNITION_PROVIDER_CONTRACT_FORMAT,
  RECOGNITION_PROVIDER_CONTRACT_VERSION,
  validateRecognitionProviderCapabilities,
  type RecognitionProviderCapabilitiesV1,
} from "./recognition-provider-contract";

const capabilities = (): RecognitionProviderCapabilitiesV1 => ({
  format: RECOGNITION_PROVIDER_CONTRACT_FORMAT,
  contractVersion: RECOGNITION_PROVIDER_CONTRACT_VERSION,
  providerId: "test-provider",
  displayName: "Test provider",
  providerVersion: "1",
  adapterVersion: "1",
  execution: "remote",
  inputKinds: ["raster-image", "pdf-page", "typed-text", "freehand-strokes"],
  tasks: ["printed-text-ocr", "handwriting-ocr", "semantic-interpretation"],
  languages: [{
    languageTag: "fa",
    script: "Arab",
    printedText: "supported",
    handwriting: "unverified",
  }],
  outputFeatures: ["text-spans", "polygons", "confidence"],
  dataPolicy: {
    processing: "remote",
    sourceTransmission: "selected-source-only",
    retention: "documented-retention",
    processingRegion: "EU",
    disclosureUrl: "https://provider.example/privacy",
  },
});

const request = (
  itemKinds: Array<"text" | "stroke"> = [],
): RecognitionProviderRequestV1 => ({
  format: "CIVIL_RECOGNITION_PROVIDER_REQUEST",
  requestVersion: 1,
  source: {
    workspaceId: "workspace-provider-contract",
    inputRevisionId: "revision-provider-contract",
    workspaceSchemaVersion: 2,
  },
  coordinateSpace: {
    kind: "logical-canvas",
    unit: "logical-unit",
    origin: "top-left",
  },
  items: itemKinds.map((kind, index) => ({
    kind,
    sourceRef: { kind: "canvas-item", itemId: `item-${index}` },
    sourceOrder: index,
    paintOrder: index,
    sourceItem: kind === "text"
      ? {
          id: `item-${index}`,
          kind: "text",
          sequence: index,
          createdAt: "2026-12-19T10:00:00.000Z",
          position: { x: 0, y: 0 },
          text: "بار 20 kN",
        }
      : {
          id: `item-${index}`,
          kind: "stroke",
          sequence: index,
          createdAt: "2026-12-19T10:00:00.000Z",
          pointer: "pen",
          color: "#111111",
          width: 2,
          points: [{ x: 0, y: 0 }, { x: 10, y: 10 }],
        },
  })) as RecognitionProviderRequestV1["items"],
  excludedItems: [],
  omittedItems: [],
  sourceAssets: [],
  assetPayloadsIncluded: false,
});

describe("recognition provider contract", () => {
  it("creates a run envelope bound to the exact source request", () => {
    const sourceRequest = request(["text"]);
    const run = createRecognitionProviderRunRequest(sourceRequest, {
      runId: "run-1",
      createdAt: "2026-12-19T10:00:00.000Z",
      requestedTasks: ["semantic-interpretation"],
      languageHints: ["fa"],
    });
    expect(run.format).toBe("CIVIL_RECOGNITION_PROVIDER_RUN");
    expect(run.request).toBe(sourceRequest);
    expect(run.request.source.inputRevisionId).toBe("revision-provider-contract");
  });

  it("rejects empty or duplicate provider run tasks", () => {
    expect(() => createRecognitionProviderRunRequest(request(["text"]), {
      runId: "run-invalid",
      createdAt: "2026-12-19T10:00:00.000Z",
      requestedTasks: [],
    })).toThrow(/unique, supported task/);
    expect(() => createRecognitionProviderRunRequest(request(["text"]), {
      runId: "run-duplicate",
      createdAt: "2026-12-19T10:00:00.000Z",
      requestedTasks: ["semantic-interpretation", "semantic-interpretation"],
    })).toThrow(/unique, supported task/);
  });

  it("accepts a complete version-1 capability manifest", () => {
    expect(validateRecognitionProviderCapabilities(capabilities())).toEqual([]);
  });

  it("rejects an unsupported contract version and duplicate capability values", () => {
    const candidate = {
      ...capabilities(),
      contractVersion: 2,
      tasks: ["printed-text-ocr", "printed-text-ocr"],
    };
    const issues = validateRecognitionProviderCapabilities(candidate);
    expect(issues.map(issue => issue.code)).toEqual([
      "INVALID_CAPABILITY_MANIFEST",
      "INVALID_CAPABILITY_MANIFEST",
    ]);
  });

  it("blocks image OCR when the request contains only canvas text/strokes and asset metadata", () => {
    const issues = inspectRecognitionProviderCompatibility(
      capabilities(),
      request(["text", "stroke"]),
      ["printed-text-ocr"],
      ["fa"],
    );
    expect(issues.some(issue =>
      issue.code === "INPUT_NOT_AVAILABLE" && issue.task === "printed-text-ocr",
    )).toBe(true);
  });

  it("allows semantic interpretation of text already present in the request", () => {
    const issues = inspectRecognitionProviderCompatibility(
      capabilities(),
      request(["text"]),
      ["semantic-interpretation"],
      ["fa"],
    );
    expect(issues).toEqual([]);
  });

  it("requires the provider and request to share the same input modality", () => {
    const manifest = {
      ...capabilities(),
      inputKinds: ["typed-text"] as const,
    };
    const issues = inspectRecognitionProviderCompatibility(
      manifest,
      request(["stroke"]),
      ["semantic-interpretation"],
    );
    expect(issues.some(issue =>
      issue.code === "INPUT_NOT_AVAILABLE" && issue.task === "semantic-interpretation",
    )).toBe(true);
  });

  it("warns when handwriting support for a requested language is unverified", () => {
    const issues = inspectRecognitionProviderCompatibility(
      capabilities(),
      request(["stroke"]),
      ["handwriting-ocr"],
      ["fa"],
    );
    expect(issues.some(issue =>
      issue.code === "LANGUAGE_SUPPORT_UNVERIFIED" && issue.languageTag === "fa",
    )).toBe(true);
  });

  it("rejects a language explicitly declared unsupported", () => {
    const manifest = capabilities();
    const unsupported = {
      ...manifest,
      languages: [{
        ...manifest.languages[0],
        printedText: "unsupported" as const,
      }],
    };
    const issues = inspectRecognitionProviderCompatibility(
      unsupported,
      request(["text"]),
      ["printed-text-ocr"],
      ["fa"],
    );
    expect(issues.some(issue => issue.code === "LANGUAGE_UNSUPPORTED")).toBe(true);
  });

  it("warns when remote processing has unknown transmission or retention policy", () => {
    const manifest = {
      ...capabilities(),
      dataPolicy: {
        processing: "remote" as const,
        sourceTransmission: "unknown" as const,
        retention: "unknown" as const,
      },
    };
    const issues = inspectRecognitionProviderCompatibility(
      manifest,
      request(["text"]),
      ["semantic-interpretation"],
    );
    expect(issues.some(issue => issue.code === "SOURCE_DATA_TRANSMISSION_UNKNOWN")).toBe(true);
    expect(issues.some(issue => issue.code === "REMOTE_PROCESSING_REQUIRES_DISCLOSURE")).toBe(true);
  });
});
