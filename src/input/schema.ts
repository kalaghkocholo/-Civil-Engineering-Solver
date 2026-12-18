/**
 * Versioned, solver-neutral input workspace contract.
 *
 * The document preserves what the user places on one freeform canvas.
 * Canvas coordinates are logical units, never screen pixels or SI geometry.
 * Binary assets are stored separately and referenced by stable IDs.
 */

export const INPUT_WORKSPACE_FORMAT = "CIVIL_INPUT_WORKSPACE" as const;
export const INPUT_WORKSPACE_SCHEMA_VERSION = 1 as const;
export const MAX_INPUT_WORKSPACE_JSON_BYTES = 40 * 1024 * 1024;

export type CanvasPoint = { x: number; y: number };

export type InputWorkspaceRevision = {
  id: string;
  number: number;
  parentRevisionId?: string;
};

export type InputWorkspaceMetadata = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type InputCanvasCoordinateSpace = {
  kind: "logical-canvas";
  unit: "logical-unit";
  origin: "top-left";
};

export type InputStrokePoint = CanvasPoint & {
  /** Optional elapsed time, stored only for time-dependent stroke analysis. */
  t?: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
};

type InputCanvasItemBase = {
  id: string;
  sequence: number;
  createdAt: string;
};

/** Raw freehand content. Its meaning (text, number, graph, diagram, etc.) is not preselected. */
export type InputStrokeItem = InputCanvasItemBase & {
  kind: "stroke";
  points: InputStrokePoint[];
  pointer: "touch" | "pen" | "mouse" | "unknown";
  color: string;
  width: number;
  erased?: boolean;
};

/** Text explicitly typed by the user; handwriting remains preserved as strokes. */
export type InputTextMathMode = "plain" | "latex";

export type InputTextItem = InputCanvasItemBase & {
  kind: "text";
  position: CanvasPoint;
  text: string;
  /** Optional renderer; omitted legacy values remain ordinary Unicode text. */
  mathMode?: InputTextMathMode;
  fontSize?: number;
  color?: string;
  rotationDeg?: number;
};

/** Places an imported or captured asset on the same canvas as freehand content. */
export type InputAssetPlacementItem = InputCanvasItemBase & {
  kind: "asset-placement";
  assetId: string;
  position: CanvasPoint;
  size: { width: number; height: number };
  rotationDeg: number;
};

/** A selectable engineering annotation symbol; it has no solver semantics by itself. */
export type InputSymbolItem = InputCanvasItemBase & {
  kind: "symbol";
  symbolType: "support-pinned" | "support-fixed" | "support-roller" | "load-force" | "load-moment";
  position: CanvasPoint;
  size: { width: number; height: number };
  rotationDeg: number;
  color?: string;
};

export type InputCanvasItem =
  | InputStrokeItem
  | InputTextItem
  | InputAssetPlacementItem
  | InputSymbolItem;

/** Allocates a stable unique ordering value even when earlier items were deleted. */
export function nextInputCanvasItemSequence(items: readonly Pick<InputCanvasItem, "sequence">[]): number {
  return items.reduce((highest, item) => Math.max(highest, item.sequence), -1) + 1;
}

export type InputAssetAcquisition =
  | "file-picker"
  | "photo-library"
  | "camera"
  | "clipboard"
  | "import";

export type InputAssetReference = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  acquisition: InputAssetAcquisition;
  createdAt: string;
  sha256?: string;
  pixelSize?: { width: number; height: number };
  pageCount?: number;
};

/**
 * The serialized document contains metadata and placements only.
 * File bytes (Blob/File) belong in a separate asset store keyed by asset ID.
 */
export type InputWorkspaceDocument = {
  format: typeof INPUT_WORKSPACE_FORMAT;
  schemaVersion: typeof INPUT_WORKSPACE_SCHEMA_VERSION;
  metadata: InputWorkspaceMetadata;
  revision: InputWorkspaceRevision;
  coordinateSpace: InputCanvasCoordinateSpace;
  items: InputCanvasItem[];
  assets: InputAssetReference[];
};

export type InputWorkspaceValidationIssue = {
  code: string;
  severity: "error" | "warning";
  message: string;
  itemId?: string;
  assetId?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isValidDate = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value));
const isPoint = (value: unknown): value is CanvasPoint =>
  isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
const isPointer = (value: unknown): value is InputStrokeItem["pointer"] =>
  value === "touch" || value === "pen" || value === "mouse" || value === "unknown";
const isSymbolType = (value: unknown): value is InputSymbolItem["symbolType"] =>
  value === "support-pinned" || value === "support-fixed" || value === "support-roller"
  || value === "load-force" || value === "load-moment";
const isAcquisition = (value: unknown): value is InputAssetAcquisition =>
  value === "file-picker" || value === "photo-library" || value === "camera"
  || value === "clipboard" || value === "import";

function addIssue(
  issues: InputWorkspaceValidationIssue[],
  code: string,
  message: string,
  extra: Pick<InputWorkspaceValidationIssue, "itemId" | "assetId"> = {},
): void {
  issues.push({ code, severity: "error", message, ...extra });
}

/** Deterministic validation only; this function performs no OCR or AI recognition. */
export function validateInputWorkspaceDocument(value: unknown): InputWorkspaceValidationIssue[] {
  const issues: InputWorkspaceValidationIssue[] = [];
  if (!isRecord(value)) {
    addIssue(issues, "INVALID_DOCUMENT", "Input workspace must be an object.");
    return issues;
  }

  if (value.format !== INPUT_WORKSPACE_FORMAT) {
    addIssue(issues, "INVALID_FORMAT", "Unsupported input workspace format.");
  }
  if (value.schemaVersion !== INPUT_WORKSPACE_SCHEMA_VERSION) {
    addIssue(issues, "UNSUPPORTED_SCHEMA_VERSION", "Unsupported input workspace schema version.");
  }

  const metadata = value.metadata;
  if (!isRecord(metadata) || !isNonEmptyString(metadata.id) || !isNonEmptyString(metadata.title)
    || !isValidDate(metadata.createdAt) || !isValidDate(metadata.updatedAt)) {
    addIssue(issues, "INVALID_METADATA", "Workspace ID, title and valid creation/update timestamps are required.");
  }

  const revision = value.revision;
  if (!isRecord(revision) || !isNonEmptyString(revision.id)
    || !Number.isInteger(revision.number) || (revision.number as number) < 1
    || (revision.parentRevisionId !== undefined && !isNonEmptyString(revision.parentRevisionId))
    || (isNonEmptyString(revision.id) && revision.parentRevisionId === revision.id)) {
    addIssue(issues, "INVALID_REVISION", "Workspace revision requires an ID, a positive integer number and a valid optional parent revision.");
  }

  const coordinateSpace = value.coordinateSpace;
  if (!isRecord(coordinateSpace) || coordinateSpace.kind !== "logical-canvas"
    || coordinateSpace.unit !== "logical-unit" || coordinateSpace.origin !== "top-left") {
    addIssue(issues, "INVALID_COORDINATE_SPACE", "Canvas coordinates must use the logical-canvas coordinate space.");
  }

  if (!Array.isArray(value.items)) {
    addIssue(issues, "INVALID_ITEMS", "Workspace items must be an array.");
  }
  if (!Array.isArray(value.assets)) {
    addIssue(issues, "INVALID_ASSETS", "Workspace assets must be an array.");
  }
  if (!Array.isArray(value.items) || !Array.isArray(value.assets)) return issues;

  const itemIds = new Set<string>();
  const sequences = new Set<number>();
  const assetIds = new Set<string>();

  for (const raw of value.assets) {
    if (!isRecord(raw)) {
      addIssue(issues, "INVALID_ASSET", "Asset metadata must be an object.");
      continue;
    }
    const id = raw.id;
    if (!isNonEmptyString(id)) addIssue(issues, "EMPTY_ASSET_ID", "Asset ID is required.");
    else if (assetIds.has(id)) addIssue(issues, "DUPLICATE_ASSET_ID", `Duplicate asset ID: ${id}.`, { assetId: id });
    if (isNonEmptyString(id)) assetIds.add(id);

    if (!isNonEmptyString(raw.fileName) || !isNonEmptyString(raw.mimeType)
      || !Number.isInteger(raw.sizeBytes) || (raw.sizeBytes as number) < 0
      || !isAcquisition(raw.acquisition) || !isValidDate(raw.createdAt)) {
      addIssue(issues, "INVALID_ASSET_METADATA", "Asset filename, MIME type, non-negative size, acquisition source and timestamp are required.", {
        assetId: isNonEmptyString(id) ? id : undefined,
      });
    }
    if (raw.sha256 !== undefined && (typeof raw.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(raw.sha256))) {
      addIssue(issues, "INVALID_ASSET_CHECKSUM", "Asset SHA-256 checksum must contain 64 hexadecimal characters.", {
        assetId: isNonEmptyString(id) ? id : undefined,
      });
    }
    if (raw.pixelSize !== undefined && (!isRecord(raw.pixelSize)
      || !Number.isInteger(raw.pixelSize.width) || (raw.pixelSize.width as number) <= 0
      || !Number.isInteger(raw.pixelSize.height) || (raw.pixelSize.height as number) <= 0)) {
      addIssue(issues, "INVALID_ASSET_DIMENSIONS", "Asset pixel dimensions must be positive integers.", {
        assetId: isNonEmptyString(id) ? id : undefined,
      });
    }
    if (raw.pageCount !== undefined && (!Number.isInteger(raw.pageCount) || (raw.pageCount as number) <= 0)) {
      addIssue(issues, "INVALID_ASSET_PAGE_COUNT", "Asset page count must be a positive integer.", {
        assetId: isNonEmptyString(id) ? id : undefined,
      });
    }
  }

  for (const raw of value.items) {
    if (!isRecord(raw)) {
      addIssue(issues, "INVALID_ITEM", "Canvas item must be an object.");
      continue;
    }
    const id = raw.id;
    if (!isNonEmptyString(id)) addIssue(issues, "EMPTY_ITEM_ID", "Canvas item ID is required.");
    else if (itemIds.has(id)) addIssue(issues, "DUPLICATE_ITEM_ID", `Duplicate canvas item ID: ${id}.`, { itemId: id });
    if (isNonEmptyString(id)) itemIds.add(id);

    if (!Number.isInteger(raw.sequence) || (raw.sequence as number) < 0 || sequences.has(raw.sequence as number)) {
      addIssue(issues, "INVALID_ITEM_SEQUENCE", "Canvas item sequence must be a unique non-negative integer.", {
        itemId: isNonEmptyString(id) ? id : undefined,
      });
    }
    if (Number.isInteger(raw.sequence)) sequences.add(raw.sequence as number);
    if (!isValidDate(raw.createdAt)) {
      addIssue(issues, "INVALID_ITEM_TIMESTAMP", "Canvas item creation timestamp must be valid.", {
        itemId: isNonEmptyString(id) ? id : undefined,
      });
    }

    if (raw.kind === "stroke") {
      if (!Array.isArray(raw.points) || raw.points.length < 2 || !isPointer(raw.pointer)
        || !isNonEmptyString(raw.color) || !isFiniteNumber(raw.width) || raw.width <= 0) {
        addIssue(issues, "INVALID_STROKE", "A stroke requires at least two points, a pointer type, color and positive width.", {
          itemId: isNonEmptyString(id) ? id : undefined,
        });
        continue;
      }
      let previousTime = -Infinity;
      for (const point of raw.points) {
        if (!isRecord(point) || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)
          || (point.t !== undefined && (!isFiniteNumber(point.t) || point.t < previousTime))
          || (point.pressure !== undefined && (!isFiniteNumber(point.pressure) || point.pressure < 0 || point.pressure > 1))
          || (point.tiltX !== undefined && !isFiniteNumber(point.tiltX))
          || (point.tiltY !== undefined && !isFiniteNumber(point.tiltY))) {
          addIssue(issues, "INVALID_STROKE_POINT", "Stroke points require finite coordinates, monotonic time and valid optional pen data.", {
            itemId: isNonEmptyString(id) ? id : undefined,
          });
          break;
        }
        if (point.t !== undefined) previousTime = point.t;
      }
    } else if (raw.kind === "text") {
      if (!isPoint(raw.position) || !isNonEmptyString(raw.text)
        || (raw.fontSize !== undefined && (!isFiniteNumber(raw.fontSize) || raw.fontSize <= 0))
        || (raw.mathMode !== undefined && raw.mathMode !== "plain" && raw.mathMode !== "latex")
        || (raw.color !== undefined && !isNonEmptyString(raw.color))
        || (raw.rotationDeg !== undefined && !isFiniteNumber(raw.rotationDeg))) {
        addIssue(issues, "INVALID_TEXT_ITEM", "Typed text requires a position and non-empty text; optional font size must be positive.", {
          itemId: isNonEmptyString(id) ? id : undefined,
        });
      }
    } else if (raw.kind === "asset-placement") {
      if (!isNonEmptyString(raw.assetId) || !isPoint(raw.position)
        || !isRecord(raw.size) || !isFiniteNumber(raw.size.width) || raw.size.width <= 0
        || !isFiniteNumber(raw.size.height) || raw.size.height <= 0
        || !isFiniteNumber(raw.rotationDeg)) {
        addIssue(issues, "INVALID_ASSET_PLACEMENT", "Asset placement requires a valid asset ID, position, positive size and finite rotation.", {
          itemId: isNonEmptyString(id) ? id : undefined,
        });
      } else if (!assetIds.has(raw.assetId)) {
        addIssue(issues, "MISSING_ASSET_REFERENCE", `Canvas item ${id} references missing asset ${raw.assetId}.`, {
          itemId: isNonEmptyString(id) ? id : undefined,
          assetId: raw.assetId,
        });
      }
    } else if (raw.kind === "symbol") {
      if (!isSymbolType(raw.symbolType) || !isPoint(raw.position)
        || !isRecord(raw.size) || !isFiniteNumber(raw.size.width) || raw.size.width <= 0
        || !isFiniteNumber(raw.size.height) || raw.size.height <= 0
        || !isFiniteNumber(raw.rotationDeg)
        || (raw.color !== undefined && !isNonEmptyString(raw.color))) {
        addIssue(issues, "INVALID_SYMBOL_ITEM", "Engineering symbols require a supported symbol type, position, positive size and finite rotation.", {
          itemId: isNonEmptyString(id) ? id : undefined,
        });
      }
    } else {
      addIssue(issues, "UNKNOWN_ITEM_KIND", `Unsupported canvas item kind: ${String(raw.kind)}.`, {
        itemId: isNonEmptyString(id) ? id : undefined,
      });
    }
  }

  return issues;
}

/** Rejects an oversized serialized workspace before any persistence write. Binary assets are stored separately. */
export function assertInputWorkspaceJsonWithinLimit(document: unknown): void {
  const source = JSON.stringify(document);
  if (typeof source !== "string" || new TextEncoder().encode(source).byteLength > MAX_INPUT_WORKSPACE_JSON_BYTES) {
    throw new Error("Input workspace JSON exceeds the 40 MB limit; store binary assets separately.");
  }
}

export function parseInputWorkspaceJson(source: string): InputWorkspaceDocument {
  if (new TextEncoder().encode(source).byteLength > MAX_INPUT_WORKSPACE_JSON_BYTES) {
    throw new Error("Input workspace JSON exceeds the 40 MB limit; store binary assets separately.");
  }
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("Input workspace is not valid JSON.");
  }
  const issues = validateInputWorkspaceDocument(value);
  const errors = issues.filter(issue => issue.severity === "error");
  if (errors.length > 0) {
    throw new Error(`Invalid input workspace: ${errors.map(issue => issue.code).join(", ")}.`);
  }
  return value as InputWorkspaceDocument;
}

export function inputWorkspaceToJson(document: InputWorkspaceDocument): string {
  parseInputWorkspaceJson(JSON.stringify(document));
  return JSON.stringify(document, null, 2);
}
