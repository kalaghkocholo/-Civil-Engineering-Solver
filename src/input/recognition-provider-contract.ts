/**
 * Versioned, provider-neutral capability and execution-boundary contract.
 *
 * This module describes what a recognition provider claims to support and
 * checks whether the current detached request contains the required inputs.
 * It does not call a provider, transmit data, read asset bytes, or create
 * RecognitionResultSets.
 */
import type { RecognitionResultSet } from "./recognition-schema";
import type { RecognitionProviderRequestV1 } from "./workspace-evidence-recognition-adapter";

export const RECOGNITION_PROVIDER_CONTRACT_FORMAT =
  "CIVIL_RECOGNITION_PROVIDER_CONTRACT" as const;
export const RECOGNITION_PROVIDER_CONTRACT_VERSION = 1 as const;

export type RecognitionProviderTaskV1 =
  | "printed-text-ocr"
  | "handwriting-ocr"
  | "math-recognition"
  | "table-extraction"
  | "diagram-symbol-detection"
  | "geometry-extraction"
  | "connectivity-inference"
  | "semantic-interpretation";

export type RecognitionProviderInputKindV1 =
  | "typed-text"
  | "freehand-strokes"
  | "raster-image"
  | "pdf-page";

export type RecognitionProviderOutputFeatureV1 =
  | "text-spans"
  | "reading-order"
  | "bounding-boxes"
  | "polygons"
  | "confidence"
  | "alternatives"
  | "table-cells"
  | "geometric-primitives"
  | "symbol-classes"
  | "connectivity-graph";

export type RecognitionProviderSupportLevelV1 =
  | "supported"
  | "experimental"
  | "unverified"
  | "unsupported";

export type RecognitionProviderLanguageSupportV1 = {
  /** BCP-47 language tag, e.g. fa, en, or fa-IR. */
  readonly languageTag: string;
  readonly script?: string;
  readonly printedText: RecognitionProviderSupportLevelV1;
  readonly handwriting: RecognitionProviderSupportLevelV1;
};

export type RecognitionProviderDataPolicyV1 = {
  readonly processing: "local" | "remote" | "hybrid";
  /** What source material may leave the user's device. */
  readonly sourceTransmission:
    | "none"
    | "selected-source-only"
    | "whole-document"
    | "unknown";
  readonly retention:
    | "not-retained"
    | "documented-retention"
    | "unknown";
  readonly processingRegion?: string;
  readonly disclosureUrl?: string;
};

export type RecognitionProviderCapabilitiesV1 = {
  readonly format: typeof RECOGNITION_PROVIDER_CONTRACT_FORMAT;
  readonly contractVersion: typeof RECOGNITION_PROVIDER_CONTRACT_VERSION;
  /** Stable adapter identifier, not a display label. */
  readonly providerId: string;
  readonly displayName: string;
  readonly providerVersion: string;
  readonly adapterVersion: string;
  readonly execution: "local" | "remote" | "hybrid";
  readonly inputKinds: readonly RecognitionProviderInputKindV1[];
  readonly tasks: readonly RecognitionProviderTaskV1[];
  readonly languages: readonly RecognitionProviderLanguageSupportV1[];
  readonly outputFeatures: readonly RecognitionProviderOutputFeatureV1[];
  readonly dataPolicy: RecognitionProviderDataPolicyV1;
};

export const RECOGNITION_PROVIDER_RUN_FORMAT =
  "CIVIL_RECOGNITION_PROVIDER_RUN" as const;
export const RECOGNITION_PROVIDER_RUN_VERSION = 1 as const;

export type RecognitionProviderRunRequestV1 = {
  readonly format: typeof RECOGNITION_PROVIDER_RUN_FORMAT;
  readonly runVersion: typeof RECOGNITION_PROVIDER_RUN_VERSION;
  readonly runId: string;
  readonly createdAt: string;
  readonly requestedTasks: readonly RecognitionProviderTaskV1[];
  readonly languageHints: readonly string[];
  readonly request: RecognitionProviderRequestV1;
};

export type RecognitionProviderExecutionErrorCodeV1 =
  | "CANCELLED"
  | "NETWORK_UNAVAILABLE"
  | "TIMEOUT"
  | "QUOTA_EXCEEDED"
  | "UNSUPPORTED_LANGUAGE"
  | "INVALID_PAYLOAD"
  | "PROVIDER_FAILURE";

export type RecognitionProviderExecutionErrorV1 = {
  readonly code: RecognitionProviderExecutionErrorCodeV1;
  readonly message: string;
  readonly retryable: boolean;
};

export type RecognitionProviderRunOutcomeV1 =
  | {
      readonly status: "succeeded";
      readonly resultSet: RecognitionResultSet;
    }
  | {
      readonly status: "failed";
      readonly error: RecognitionProviderExecutionErrorV1;
    };

/**
 * Type-level adapter boundary only. No concrete provider is implemented here.
 * Callers must preflight capabilities and then validate returned result sets
 * against the exact workspace revision using recognition-session.ts.
 */
export type RecognitionProviderAdapterV1 = {
  readonly capabilities: RecognitionProviderCapabilitiesV1;
  recognize(
    request: RecognitionProviderRunRequestV1,
    signal?: AbortSignal,
  ): Promise<RecognitionProviderRunOutcomeV1>;
};

export function createRecognitionProviderRunRequest(
  request: RecognitionProviderRequestV1,
  options: {
    readonly runId: string;
    readonly createdAt: string;
    readonly requestedTasks: readonly RecognitionProviderTaskV1[];
    readonly languageHints?: readonly string[];
  },
): RecognitionProviderRunRequestV1 {
  if (!nonEmpty(options.runId) || !Number.isFinite(Date.parse(options.createdAt))) {
    throw new Error("Recognition provider run requires a non-empty ID and valid timestamp.");
  }
  if (options.requestedTasks.length === 0
    || options.requestedTasks.some(task => !tasks.has(task))
    || new Set(options.requestedTasks).size !== options.requestedTasks.length) {
    throw new Error("Recognition provider run requires unique, supported task identifiers.");
  }
  const languageHints = options.languageHints ?? [];
  if (languageHints.some(language => !nonEmpty(language))
    || new Set(languageHints.map(language => language.toLowerCase())).size !== languageHints.length) {
    throw new Error("Recognition provider language hints must be non-empty and unique.");
  }
  return {
    format: RECOGNITION_PROVIDER_RUN_FORMAT,
    runVersion: RECOGNITION_PROVIDER_RUN_VERSION,
    runId: options.runId,
    createdAt: options.createdAt,
    requestedTasks: [...options.requestedTasks],
    languageHints: [...languageHints],
    request,
  };
}

export type RecognitionProviderCompatibilityIssueV1 = {
  readonly code:
    | "INVALID_CAPABILITY_MANIFEST"
    | "TASK_NOT_SUPPORTED"
    | "INPUT_NOT_AVAILABLE"
    | "LANGUAGE_UNSUPPORTED"
    | "LANGUAGE_SUPPORT_UNVERIFIED"
    | "SOURCE_DATA_TRANSMISSION_UNKNOWN"
    | "REMOTE_PROCESSING_REQUIRES_DISCLOSURE";
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly task?: RecognitionProviderTaskV1;
  readonly languageTag?: string;
};

const tasks = new Set<RecognitionProviderTaskV1>([
  "printed-text-ocr",
  "handwriting-ocr",
  "math-recognition",
  "table-extraction",
  "diagram-symbol-detection",
  "geometry-extraction",
  "connectivity-inference",
  "semantic-interpretation",
]);

const inputKinds = new Set<RecognitionProviderInputKindV1>([
  "typed-text",
  "freehand-strokes",
  "raster-image",
  "pdf-page",
]);

const outputFeatures = new Set<RecognitionProviderOutputFeatureV1>([
  "text-spans",
  "reading-order",
  "bounding-boxes",
  "polygons",
  "confidence",
  "alternatives",
  "table-cells",
  "geometric-primitives",
  "symbol-classes",
  "connectivity-graph",
]);

const supportLevels = new Set<RecognitionProviderSupportLevelV1>([
  "supported",
  "experimental",
  "unverified",
  "unsupported",
]);

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isUniqueKnownArray<T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
): value is readonly T[] {
  return Array.isArray(value)
    && value.every(item => typeof item === "string" && allowed.has(item as T))
    && new Set(value).size === value.length;
}

/** Deterministic validation of a provider capability manifest. */
export function validateRecognitionProviderCapabilities(
  value: unknown,
): RecognitionProviderCompatibilityIssueV1[] {
  const issues: RecognitionProviderCompatibilityIssueV1[] = [];
  const add = (message: string) => issues.push({
    code: "INVALID_CAPABILITY_MANIFEST",
    severity: "error",
    message,
  });

  if (!isRecord(value)) {
    add("Provider capability manifest must be an object.");
    return issues;
  }

  if (value.format !== RECOGNITION_PROVIDER_CONTRACT_FORMAT
    || value.contractVersion !== RECOGNITION_PROVIDER_CONTRACT_VERSION) {
    add("Provider capability manifest format or version is unsupported.");
  }
  for (const key of ["providerId", "displayName", "providerVersion", "adapterVersion"] as const) {
    if (!nonEmpty(value[key])) add(`Provider manifest ${key} must be a non-empty string.`);
  }
  if (!["local", "remote", "hybrid"].includes(String(value.execution))) {
    add("Provider execution must be local, remote, or hybrid.");
  }
  if (!isUniqueKnownArray(value.inputKinds, inputKinds)) {
    add("Provider inputKinds contains an unknown or duplicate value.");
  }
  if (!isUniqueKnownArray(value.tasks, tasks)) {
    add("Provider tasks contains an unknown or duplicate value.");
  }
  if (!isUniqueKnownArray(value.outputFeatures, outputFeatures)) {
    add("Provider outputFeatures contains an unknown or duplicate value.");
  }

  if (!Array.isArray(value.languages)) {
    add("Provider languages must be an array.");
  } else {
    const seen = new Set<string>();
    value.languages.forEach((language, index) => {
      if (!isRecord(language)
        || !nonEmpty(language.languageTag)
        || !supportLevels.has(language.printedText as RecognitionProviderSupportLevelV1)
        || !supportLevels.has(language.handwriting as RecognitionProviderSupportLevelV1)) {
        add(`Provider language entry ${index} is invalid.`);
        return;
      }
      const tag = (language.languageTag as string).toLowerCase();
      if (seen.has(tag)) add(`Provider language tag ${tag} is duplicated.`);
      seen.add(tag);
    });
  }

  if (!isRecord(value.dataPolicy)
    || !["local", "remote", "hybrid"].includes(String(value.dataPolicy.processing))
    || !["none", "selected-source-only", "whole-document", "unknown"].includes(String(value.dataPolicy.sourceTransmission))
    || !["not-retained", "documented-retention", "unknown"].includes(String(value.dataPolicy.retention))
    || (value.dataPolicy.processingRegion !== undefined && !nonEmpty(value.dataPolicy.processingRegion))
    || (value.dataPolicy.disclosureUrl !== undefined && !nonEmpty(value.dataPolicy.disclosureUrl))) {
    add("Provider dataPolicy is missing or invalid.");
  }

  return issues;
}

const requiredInputsByTask: Record<RecognitionProviderTaskV1, readonly RecognitionProviderInputKindV1[]> = {
  "printed-text-ocr": ["raster-image", "pdf-page"],
  "handwriting-ocr": ["raster-image", "pdf-page", "freehand-strokes"],
  "math-recognition": ["raster-image", "pdf-page", "typed-text"],
  "table-extraction": ["raster-image", "pdf-page"],
  "diagram-symbol-detection": ["raster-image", "pdf-page", "freehand-strokes"],
  "geometry-extraction": ["raster-image", "pdf-page", "freehand-strokes"],
  "connectivity-inference": ["raster-image", "pdf-page", "freehand-strokes"],
  "semantic-interpretation": ["typed-text", "freehand-strokes"],
};

/**
 * Check declared support against the actual request contents.
 * This is a preflight only; it does not establish accuracy or execute a model.
 */
export function inspectRecognitionProviderCompatibility(
  capabilities: RecognitionProviderCapabilitiesV1,
  request: RecognitionProviderRequestV1,
  requestedTasks: readonly RecognitionProviderTaskV1[],
  languageHints: readonly string[] = [],
  availableMediaInputs: readonly RecognitionProviderInputKindV1[] = [],
): RecognitionProviderCompatibilityIssueV1[] {
  const issues = validateRecognitionProviderCapabilities(capabilities);
  if (issues.some(issue => issue.severity === "error")) return issues;

  const availableInputs = new Set<RecognitionProviderInputKindV1>();
  if (request.items.some(item => item.kind === "text")) availableInputs.add("typed-text");
  if (request.items.some(item => item.kind === "stroke")) availableInputs.add("freehand-strokes");
  // The current request adapter intentionally carries asset metadata only.
  // It does not contain raster or PDF bytes.
  for (const input of availableMediaInputs) availableInputs.add(input);
  if (request.assetPayloadsIncluded) {
    // Backward-compatible legacy signal. New media bundles should pass their
    // exact modalities through availableMediaInputs instead.
    availableInputs.add("raster-image");
    availableInputs.add("pdf-page");
  }

  for (const task of requestedTasks) {
    if (!capabilities.tasks.includes(task)) {
      issues.push({
        code: "TASK_NOT_SUPPORTED",
        severity: "error",
        task,
        message: `Provider does not declare support for task: ${task}.`,
      });
      continue;
    }

    const requiredInputs = requiredInputsByTask[task];
    const providerInputs = requiredInputs.filter(input => capabilities.inputKinds.includes(input));
    if (providerInputs.length === 0) {
      issues.push({
        code: "TASK_NOT_SUPPORTED",
        severity: "error",
        task,
        message: `Provider does not declare an input modality required for task: ${task}.`,
      });
      continue;
    }
    if (!providerInputs.some(input => availableInputs.has(input))) {
      const needsAssetBytes = providerInputs.includes("raster-image") || providerInputs.includes("pdf-page");
      issues.push({
        code: "INPUT_NOT_AVAILABLE",
        severity: "error",
        task,
        message: needsAssetBytes
          ? `Task ${task} requires a compatible image/PDF payload or another declared source; this request currently contains asset metadata only.`
          : `The request does not contain a source modality accepted by the provider for task: ${task}.`,
      });
    }
  }

  const requestedLanguageModes: Array<"printedText" | "handwriting"> = [];
  if (requestedTasks.includes("printed-text-ocr")) requestedLanguageModes.push("printedText");
  if (requestedTasks.includes("handwriting-ocr")) requestedLanguageModes.push("handwriting");

  for (const languageHint of languageHints) {
    if (requestedLanguageModes.length === 0) continue;
    const match = capabilities.languages.find(
      language => language.languageTag.toLowerCase() === languageHint.toLowerCase(),
    );
    if (!match) {
      issues.push({
        code: "LANGUAGE_SUPPORT_UNVERIFIED",
        severity: "warning",
        languageTag: languageHint,
        message: `Provider has no explicit language declaration for ${languageHint}.`,
      });
      continue;
    }
    for (const mode of requestedLanguageModes) {
      const level = match[mode];
      if (level === "unsupported") {
        issues.push({
          code: "LANGUAGE_UNSUPPORTED",
          severity: "error",
          languageTag: languageHint,
          message: `Provider declares ${languageHint} unsupported for ${mode} recognition.`,
        });
      } else if (level === "unverified" || level === "experimental") {
        issues.push({
          code: "LANGUAGE_SUPPORT_UNVERIFIED",
          severity: "warning",
          languageTag: languageHint,
          message: `Provider language support for ${languageHint} in ${mode} mode is ${level}; user review and evaluation are required.`,
        });
      }
    }
  }

  if (capabilities.execution !== "local"
    && capabilities.dataPolicy.sourceTransmission === "unknown") {
    issues.push({
      code: "SOURCE_DATA_TRANSMISSION_UNKNOWN",
      severity: "warning",
      message: "Remote/hybrid processing is declared but source-data transmission is unknown.",
    });
  }
  if (capabilities.execution !== "local"
    && (!capabilities.dataPolicy.disclosureUrl
      || capabilities.dataPolicy.retention === "unknown")) {
    issues.push({
      code: "REMOTE_PROCESSING_REQUIRES_DISCLOSURE",
      severity: "warning",
      message: "Remote/hybrid processing requires a clear provider data-handling disclosure before activation.",
    });
  }

  return issues;
}
