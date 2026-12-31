import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeft, ArrowUpRight, Camera, Check, Circle, ClipboardPaste, Copy, Download, Eraser, FilePlus2, Grid3X3, ImagePlus, Minus, MousePointer2, Move, PenLine, Ruler, RotateCcw, RotateCw, Triangle, Upload,
  Redo2, Save, Trash2, Type, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import {
  INPUT_WORKSPACE_FORMAT,
  INPUT_WORKSPACE_SCHEMA_VERSION,
  MAX_INPUT_WORKSPACE_JSON_BYTES,
  nextInputCanvasItemSequence,
  validateInputWorkspaceDocument,
  type CanvasPoint,
  type InputAssetReference,
  type InputCanvasItem,
  type InputStrokeItem,
  type InputSymbolItem,
  type InputTextMathMode,
  type InputWorkspaceDocument,
} from "./schema";
import { inspectInputStorage, saveInputWorkspaceAny } from "./storage";
import { createInputWorkspacePendingSaveFlusher, createInputWorkspacePersistence } from "./editor-persistence";
import { canAcquireInputWorkspaceTransition, createInputWorkspaceTransitionLock } from "./editor-transition-lock";
import { runInputWorkspaceFirstV2Action, type RunFirstV2ActionOptions } from "./first-v2-action";
import { runInputWorkspaceV2EditorAction, type InputWorkspaceV2EditorAction } from "./v2-editor-actions";
import {
  getInputWorkspaceEditorDocument,
  getInputWorkspaceEditorDocumentForCanvasAI,
  reduceInputWorkspaceEditorState,
  type InputWorkspaceEditorState,
} from "./editor-state";
import {
  validateInputWorkspaceDocumentV2,
  type InputWorkspaceDocumentAny,
  type InputWorkspaceDocumentV1,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";
import { findNextAssetPlacement } from "./placement";
import PdfSourceRegionEditor from "./PdfSourceRegionEditor";
import PdfAttachmentPreview from "./PdfAttachmentPreview";
import type { InputSourceRegionV2 } from "./schema-v2";
import "./input-workspace.css";
import StorageStatusPanel from "./StorageStatusPanel";
import CivilChatPanel from "../ai/CivilChatPanel";
import AnalysisDossierPanel from "../engineering/AnalysisDossierPanel";
import TextEngineeringDraftPanel from "../engineering/TextEngineeringDraftPanel";
import { getTextDirection } from "./text-direction";
import { estimateInputLatexBounds, InputLatexPreview, InputLatexSvgText } from "./latex-render";
import { getRenderedStrokePoints, simplifyStrokeForRendering } from "./stroke-render";
import { createSafeStrokePoint, isValidCoalescedStrokeSamples } from "./stroke-points";
import { eraseStrokeSegments } from "./stroke-eraser";
import { decodeImageDimensionsWithHeicFallback, createImagePreview } from "./image-preview";
import { createPdfThumbnail } from "./pdfjs-loader";
import RecognitionReviewPanel from "./RecognitionReviewPanel";
import { canvasContentCssWidth, canvasCssPixelsToLogical, canvasLogicalPixelsToCss, readableCanvasFontSize, readableCanvasStrokeWidth } from "./canvas-sizing";
import { beginPinch, canvasToViewportPoint, centerViewportOnCanvasPoint, clampCanvasZoom, updatePinch, zoomAtPoint, type PinchStart, type ViewportPoint, type ViewportTransform } from "./viewport";
import { resolveCivilCanvasTarget, type CivilCanvasTarget, type CivilSpatialTargetResolution } from "../ai/spatial-interaction";

type Tool = "draw" | "line" | "ellipse" | "arrow" | "support" | "text" | "select" | "pan" | "erase";
type ActiveEraser = { pointerId: number; points: Array<{ x: number; y: number }> };
type ActiveStroke = {
  pointerId: number;
  symbolType?: InputSymbolItem["symbolType"];
  id: string;
  startedAt: number;
  pointer: InputStrokeItem["pointer"];
  width: number;
  color: string;
  shape?: "line" | "ellipse" | "arrow" | "support";
  constrainAspect?: boolean;
  startPoint?: InputStrokeItem["points"][number];
  points: InputStrokeItem["points"];
};
type LiveStroke = InputStrokeItem & { shape?: ActiveStroke["shape"]; symbolType?: InputSymbolItem["symbolType"] };

const CANVAS_WIDTH = 1600;
const MIN_CANVAS_HEIGHT = 1000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;

const INPUT_AUTOSAVE_TRACE_PREFIX = "[civil-input-autosave-trace]";
let inputAutosaveTraceSequence = 0;
function isInputAutosaveTraceEnabled(): boolean {
  try {
    return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("inputStorageTrace") === "1";
  } catch { return false; }
}
function traceInputAutosave(stage: string, phase: "start" | "complete" | "error" | "info", details: Record<string, unknown> = {}): void {
  if (!isInputAutosaveTraceEnabled()) return;
  console.info(INPUT_AUTOSAVE_TRACE_PREFIX, JSON.stringify({
    sequence: ++inputAutosaveTraceSequence, timestamp: new Date().toISOString(), stage, phase, ...details,
  }));
}

function makeId(prefix: string): string {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${value}`;
}


const MAX_BACKUP_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_BACKUP_HEADER_BYTES = 40 * 1024 * 1024;
const BACKUP_MAGIC = "CIVINP01";

async function sha256Hex(blob: Blob): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("این مرورگر امکان بررسی SHA-256 فایل پشتیبان را فراهم نمی‌کند.");
  }
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function createBlankWorkspace(): InputWorkspaceDocument {
  const now = new Date().toISOString();
  const id = makeId("problem");
  const revisionId = makeId("revision");
  return {
    format: INPUT_WORKSPACE_FORMAT,
    schemaVersion: INPUT_WORKSPACE_SCHEMA_VERSION,
    metadata: { id, title: "مسئله جدید", createdAt: now, updatedAt: now },
    revision: { id: revisionId, number: 1 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    items: [],
    assets: [],
  };
}

const strokePathCache = new WeakMap<readonly InputStrokeItem["points"][number][], string>();

function strokePath(points: InputStrokeItem["points"]): string {
  const cached = strokePathCache.get(points);
  if (cached !== undefined) return cached;
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  strokePathCache.set(points, path);
  return path;
}

function engineeringSymbolGeometry(type: InputSymbolItem["symbolType"], width: number, height: number) {
  const paths: string[] = [];
  const circles: Array<{ cx: number; cy: number; r: number }> = [];
  const mid = width / 2;
  const base = height * 0.72;
  if (type === "support-pinned" || type === "support-roller") {
    paths.push(`M ${mid} 0 L 0 ${base} L ${width} ${base} Z`, `M 0 ${base} H ${width}`);
    if (type === "support-roller") {
      circles.push({ cx: width * 0.32, cy: base + height * 0.12, r: height * 0.09 },
        { cx: width * 0.68, cy: base + height * 0.12, r: height * 0.09 });
    }
    const hatchY = type === "support-roller" ? base + height * 0.24 : base + height * 0.16;
    const hatchStart = type === "support-roller" ? base + height * 0.2 : base;
    paths.push(`M 0 ${hatchStart} L ${width * 0.14} ${hatchY}`,
      `M ${width * 0.2} ${hatchStart} L ${width * 0.34} ${hatchY}`,
      `M ${width * 0.4} ${hatchStart} L ${width * 0.54} ${hatchY}`,
      `M ${width * 0.6} ${hatchStart} L ${width * 0.74} ${hatchY}`,
      `M ${width * 0.8} ${hatchStart} L ${width} ${hatchY}`);
  } else if (type === "support-fixed") {
    paths.push(`M ${width * 0.28} 0 V ${height}`);
    for (let index = 0; index < 6; index += 1) {
      const y = index * height / 5;
      paths.push(`M ${width * 0.28} ${y} L 0 ${y + height * 0.12}`);
    }
  } else if (type === "load-force") {
    paths.push(`M ${mid} 0 V ${height * 0.72}`,
      `M ${mid - width * 0.18} ${height * 0.5} L ${mid} ${height * 0.72} L ${mid + width * 0.18} ${height * 0.5}`);
  } else {
    paths.push(`M ${width * 0.22} ${height * 0.68} A ${width * 0.3} ${height * 0.3} 0 1 1 ${width * 0.72} ${height * 0.3}`,
      `M ${width * 0.56} ${height * 0.18} L ${width * 0.76} ${height * 0.28} L ${width * 0.58} ${height * 0.4}`);
  }
  return { paths, circles };
}

const symbolGeometryCache = new WeakMap<InputSymbolItem, ReturnType<typeof engineeringSymbolGeometry>>();

function getCachedEngineeringSymbolGeometry(item: InputSymbolItem) {
  const cached = symbolGeometryCache.get(item);
  if (cached) return cached;
  const geometry = engineeringSymbolGeometry(item.symbolType, item.size.width, item.size.height);
  symbolGeometryCache.set(item, geometry);
  return geometry;
}

let inputTextMeasureContext: CanvasRenderingContext2D | null | undefined;
const measuredTextBounds = new WeakMap<object, { fontSize: number; width: number; height: number }>();
const strokeSelectionBoundsCache = new WeakMap<InputStrokeItem, { x: number; y: number; width: number; height: number }>();

function measureInputTextBounds(item: Extract<InputCanvasItem, { kind: "text" }>, fontSize: number) {
  const cached = measuredTextBounds.get(item);
  if (cached && cached.fontSize === fontSize) return cached;
  const lines = item.text.split(/\r?\n/);
  const direction = getTextDirection(item.text);
  let width: number;
  if (typeof window !== "undefined") {
    if (inputTextMeasureContext === undefined) {
      inputTextMeasureContext = window.document.createElement("canvas").getContext("2d");
    }
    const context = inputTextMeasureContext;
    if (context) {
      context.font = `${fontSize}px system-ui, sans-serif`;
      context.direction = direction;
      width = Math.max(fontSize * 0.8, ...lines.map(line => context.measureText(line || " ").width));
    } else {
      width = Math.max(fontSize * 0.8, ...lines.map(line => fontSize * 0.62 * Array.from(line).length));
    }
  } else {
    width = Math.max(fontSize * 0.8, ...lines.map(line => fontSize * 0.62 * Array.from(line).length));
  }
  const result = { fontSize, width, height: fontSize * 1.55 * lines.length };
  measuredTextBounds.set(item, result);
  return result;
}

function moveCanvasItem(item: InputCanvasItem, dx: number, dy: number): InputCanvasItem {
  if (item.kind === "stroke") {
    return { ...item, points: item.points.map(point => ({ ...point, x: point.x + dx, y: point.y + dy })) };
  }
  return { ...item, position: { x: item.position.x + dx, y: item.position.y + dy } };
}

function getSelectionBounds(item: InputCanvasItem): { x: number; y: number; width: number; height: number } {
  if (item.kind === "stroke") {
    const cached = strokeSelectionBoundsCache.get(item);
    if (cached) return cached;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const point of item.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const padding = Math.max(7, item.width / 2 + 4);
    const bounds = { x: minX - padding, y: minY - padding, width: Math.max(1, maxX - minX) + padding * 2, height: Math.max(1, maxY - minY) + padding * 2 };
    strokeSelectionBoundsCache.set(item, bounds);
    return bounds;
  }
  if (item.kind === "text") {
    const fontSize = item.fontSize ?? 28;
    const measured = item.mathMode === "latex" ? estimateInputLatexBounds(item.text, fontSize) : measureInputTextBounds(item, fontSize);
    const rtl = item.mathMode !== "latex" && getTextDirection(item.text) === "rtl";
    const base = {
      x: item.position.x + (rtl ? -measured.width - 7 : -7),
      y: item.position.y - fontSize * (item.mathMode === "latex" ? 1.2 : 1.18),
      width: measured.width + 14,
      height: measured.height,
    };
    const angle = (item.rotationDeg ?? 0) * Math.PI / 180;
    if (angle === 0) return base;
    const corners = [
      { x: base.x, y: base.y }, { x: base.x + base.width, y: base.y },
      { x: base.x + base.width, y: base.y + base.height }, { x: base.x, y: base.y + base.height },
    ].map(point => {
      const dx = point.x - item.position.x;
      const dy = point.y - item.position.y;
      return {
        x: item.position.x + dx * Math.cos(angle) - dy * Math.sin(angle),
        y: item.position.y + dx * Math.sin(angle) + dy * Math.cos(angle),
      };
    });
    const xs = corners.map(point => point.x);
    const ys = corners.map(point => point.y);
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  }
  const angle = item.rotationDeg * Math.PI / 180;
  const centerX = item.position.x + item.size.width / 2;
  const centerY = item.position.y + item.size.height / 2;
  const rotatedWidth = Math.abs(item.size.width * Math.cos(angle)) + Math.abs(item.size.height * Math.sin(angle));
  const rotatedHeight = Math.abs(item.size.width * Math.sin(angle)) + Math.abs(item.size.height * Math.cos(angle));
  return { x: centerX - rotatedWidth / 2, y: centerY - rotatedHeight / 2, width: rotatedWidth, height: rotatedHeight };
}

function eraserPathTouchesBounds(
  path: readonly CanvasPoint[],
  bounds: { x: number; y: number; width: number; height: number },
  radius: number,
): boolean {
  if (path.length === 0) return false;
  const left = bounds.x;
  const top = bounds.y;
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  const touchesAt = (point: CanvasPoint) => {
    const nearestX = Math.max(left, Math.min(right, point.x));
    const nearestY = Math.max(top, Math.min(bottom, point.y));
    return Math.hypot(point.x - nearestX, point.y - nearestY) <= radius;
  };
  if (path.length === 1) return touchesAt(path[0]);
  for (let index = 1; index < path.length; index += 1) {
    const start = path[index - 1];
    const end = path[index];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const steps = Math.max(1, Math.ceil(length / Math.max(1, radius * 0.5)));
    for (let sample = 0; sample <= steps; sample += 1) {
      const ratio = sample / steps;
      if (touchesAt({ x: start.x + (end.x - start.x) * ratio, y: start.y + (end.y - start.y) * ratio })) return true;
    }
  }
  return false;
}

function pointerKind(pointerType: string): InputStrokeItem["pointer"] {
  if (pointerType === "touch" || pointerType === "pen" || pointerType === "mouse") return pointerType;
  return "unknown";
}

export type InputWorkspaceFirstV2ActionRunner = (options: RunFirstV2ActionOptions) => Promise<InputWorkspaceDocumentV2>;

export type InputWorkspaceCanvasAIResolution = CivilSpatialTargetResolution | { readonly status: "canvas-unavailable" };
export type InputWorkspaceCanvasAISnapshot = {
  readonly document: InputWorkspaceDocumentAny;
  readonly viewport: ViewportTransform;
  readonly viewportSize: ViewportPoint;
};
export type InputWorkspaceCanvasAIController = {
  getSnapshot: () => InputWorkspaceCanvasAISnapshot | null;
  resolve: (target: CivilCanvasTarget) => InputWorkspaceCanvasAIResolution;
  focus: (target: CivilCanvasTarget) => InputWorkspaceCanvasAIResolution;
  select: (target: CivilCanvasTarget) => InputWorkspaceCanvasAIResolution;
  highlight: (target: CivilCanvasTarget) => InputWorkspaceCanvasAIResolution;
  clearHighlight: () => void;
};

export type InputWorkspaceProps = {
  onBack: () => void;
  /** Programmatic integration seam for a future V2 control; no V2 UI is exposed here. */
  onFirstV2ActionReady?: (runner: InputWorkspaceFirstV2ActionRunner | null) => void;
  /** Read-only spatial control surface for Civil AI; drawing data is never mutated by these actions. */
  onCanvasAIReady?: (controller: InputWorkspaceCanvasAIController | null) => void;
};

export default function InputWorkspace({ onBack, onFirstV2ActionReady, onCanvasAIReady }: InputWorkspaceProps) {
  const [editorState, setEditorState] = useState<InputWorkspaceEditorState | null>(null);
  const editorStateRef = useRef<InputWorkspaceEditorState | null>(null);
  const document = editorState ? getInputWorkspaceEditorDocument(editorState) : null;
  const past = editorState?.mode === "v1" ? editorState.past : [];
  const future = editorState?.mode === "v1" ? editorState.future : [];
  const [blobs, setBlobs] = useState<Map<string, Blob>>(new Map());
  const [assetUrls, setAssetUrls] = useState<Map<string, string>>(new Map());
  const [assetPreviewUrls, setAssetPreviewUrls] = useState<Map<string, { url: string; width: number; height: number }>>(new Map());
  const assetUrlCacheRef = useRef<Map<string, { blob: Blob; url: string }>>(new Map());
  const assetPreviewCacheRef = useRef<Map<string, { blob: Blob; url: string; width: number; height: number }>>(new Map());
  const assetPreviewTasksRef = useRef<Map<string, { blob: Blob; promise: Promise<void> }>>(new Map());
  const assetPreviewQueueRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const [pdfPreviewAssetId, setPdfPreviewAssetId] = useState<string | null>(null);
  const [failedImagePreviewIds, setFailedImagePreviewIds] = useState<Set<string>>(new Set());
  const [tool, setTool] = useState<Tool>("draw");
  const [symbolType, setSymbolType] = useState<InputSymbolItem["symbolType"]>("support-pinned");
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [copiedItemCount, setCopiedItemCount] = useState(0);
  const [marqueePreview, setMarqueePreview] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [groupDragPreview, setGroupDragPreview] = useState<{ itemIds: string[]; dx: number; dy: number } | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showRulers, setShowRulers] = useState(true);
  const [textEditDraft, setTextEditDraft] = useState("");
  const [textEditMathMode, setTextEditMathMode] = useState<InputTextMathMode>("plain");
  const [strokeEditColor, setStrokeEditColor] = useState("#e5f1f3");
  const [drawColor, setDrawColor] = useState("#e5f1f3");
  const [textColor, setTextColor] = useState("#f3d9a5");
  const [textEditColor, setTextEditColor] = useState("#f3d9a5");
  const [strokeEditWidth, setStrokeEditWidth] = useState(3.2);
  const [textEditFontSize, setTextEditFontSize] = useState(28);
  const [textFontSizePx, setTextFontSizePx] = useState(18);
  const [drawWidthPx, setDrawWidthPx] = useState(2.4);
  const [canvasWidthPx, setCanvasWidthPx] = useState(0);
  const [canvasLogicalHeight, setCanvasLogicalHeight] = useState(MIN_CANVAS_HEIGHT);
  const [dragPreview, setDragPreview] = useState<{ itemId: string; dx: number; dy: number } | null>(null);
  const [resizePreview, setResizePreview] = useState<{ itemId: string; width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [aiHighlightTarget, setAiHighlightTarget] = useState<CivilCanvasTarget | null>(null);
  const [liveStroke, setLiveStroke] = useState<LiveStroke | null>(null);
  const [liveEraserPath, setLiveEraserPath] = useState<Array<{ x: number; y: number }>>([]);
  const [textAnchor, setTextAnchor] = useState<{ x: number; y: number } | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [textMathMode, setTextMathMode] = useState<InputTextMathMode>("plain");
  const [v2SelectedItemIds, setV2SelectedItemIds] = useState<string[]>([]);
  const [v2NewGroupLabel, setV2NewGroupLabel] = useState("");
  const [v2SelectedGroupId, setV2SelectedGroupId] = useState<string | null>(null);
  const [v2GroupLabelDraft, setV2GroupLabelDraft] = useState("");
  const [v2SelectedSourceAssetId, setV2SelectedSourceAssetId] = useState("");
  const [v2SelectedPdfAssetId, setV2SelectedPdfAssetId] = useState("");
  const [v2SelectedSourceRegionId, setV2SelectedSourceRegionId] = useState<string | null>(null);
  const [v2SelectedPdfSourceRegionId, setV2SelectedPdfSourceRegionId] = useState<string | null>(null);
  const [v2SourceRegionDraft, setV2SourceRegionDraft] = useState<Array<{ u: number; v: number }>>([]);

  const [saveState, setSaveState] = useState<"loading" | "saved" | "saving" | "error">("loading");
  const [documentJsonBytes, setDocumentJsonBytes] = useState<number | null>(null);
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const latestRevisionIdRef = useRef<string | null>(null);
  const latestDocumentRef = useRef<InputWorkspaceDocumentAny | null>(document);
  const latestBlobsRef = useRef(blobs);
  const commitEditorState = useCallback((next: InputWorkspaceEditorState | null) => {
    editorStateRef.current = next;
    latestDocumentRef.current = next ? getInputWorkspaceEditorDocument(next) : null;
    if (next) {
      const nextDocument = getInputWorkspaceEditorDocument(next);
      latestRevisionIdRef.current = nextDocument.revision.id;
      traceInputAutosave("editor.document-committed", "info", {
        revisionId: nextDocument.revision.id, schemaVersion: nextDocument.schemaVersion,
        itemCount: nextDocument.items.length, assetCount: nextDocument.assets.length,
      });
    } else traceInputAutosave("editor.document-cleared", "info");
    setEditorState(next);
  }, []);
  const commitBlobs = useCallback((next: Map<string, Blob>) => {
    latestBlobsRef.current = next;
    const entries = Array.from(next.values());
    traceInputAutosave("editor.blobs-committed", "info", {
      blobCount: entries.length, totalBytes: entries.reduce((n, blob) => n + blob.size, 0),
      mimeTypes: Array.from(new Set(entries.map(blob => blob.type || "unknown"))),
    });
    setBlobs(next);
  }, []);
  const persistenceRef = useRef<ReturnType<typeof createInputWorkspacePersistence> | null>(null);
  if (!persistenceRef.current) persistenceRef.current = createInputWorkspacePersistence();
  const pendingSaveTimerRef = useRef<number | null>(null);
  const pendingSavePromiseRef = useRef<Promise<void> | null>(null);
  const skipUnmountFlushRef = useRef(false);
  const flushPendingSave = useMemo(() => createInputWorkspacePendingSaveFlusher({
    cancelDebounce: () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
    },
    getPendingSave: () => pendingSavePromiseRef.current,
    getLatestSnapshot: () => {
      const latestDocument = latestDocumentRef.current;
      if (!latestDocument) throw new Error("فضای ورودی هنوز آمادهٔ ذخیره نیست.");
      return { document: latestDocument, blobs: latestBlobsRef.current };
    },
    getExpectedStoredRevisionId: () => persistenceRef.current!.getExpectedStoredRevisionId(),
    save: (latestDocument, latestBlobs) => persistenceRef.current!.save(latestDocument, latestBlobs),
  }), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const contentRef = useRef<SVGGElement>(null);
  const viewportRef = useRef<ViewportTransform>({ zoom, pan });
  const canvasLogicalHeightRef = useRef(canvasLogicalHeight);
  viewportRef.current = { zoom, pan };
  canvasLogicalHeightRef.current = canvasLogicalHeight;

  function getActiveCanvasAIWorkspaceDocument(): InputWorkspaceDocumentAny | null {
    return getInputWorkspaceEditorDocumentForCanvasAI(editorStateRef.current, latestDocumentRef.current);
  }

  // V1 and V2 share the same persisted item geometry contract. The spatial
  // resolver handles V2 groups through stable membership IDs and re-resolves
  // every target against the live revision before any viewport/selection action.
  function getActiveCanvasAIDocument(): InputWorkspaceDocumentAny | null {
    return getActiveCanvasAIWorkspaceDocument();
  }

  function resolveCanvasAITarget(target: CivilCanvasTarget): InputWorkspaceCanvasAIResolution {
    const current = getActiveCanvasAIDocument();
    if (!current || !svgRef.current) return { status: "canvas-unavailable" };
    const viewport = viewportRef.current;
    const base = resolveCivilCanvasTarget(current, target, viewport);
    if (base.status !== "resolved") return base;

    // Use the same rendered-selection geometry as the visible canvas. This is
    // especially important for RTL, multiline and LaTeX text, whose visual
    // bounds are not reliably represented by a character-count estimate.
    const itemById = new Map(current.items.map(item => [item.id, item]));
    const bounds = base.itemIds.map(id => {
      const item = itemById.get(id);
      if (!item) return null;
      const measured = getSelectionBounds(item);
      if (![measured.x, measured.y, measured.width, measured.height].every(Number.isFinite)
        || measured.width <= 0 || measured.height <= 0) return null;
      return {
        minX: measured.x, minY: measured.y,
        maxX: measured.x + measured.width, maxY: measured.y + measured.height,
      };
    });
    if (bounds.some(value => value === null)) return { status: "invalid-geometry" };
    const validBounds = bounds as Array<{ minX: number; minY: number; maxX: number; maxY: number }>;
    const union = validBounds.reduce((result, value) => ({
      minX: Math.min(result.minX, value.minX), minY: Math.min(result.minY, value.minY),
      maxX: Math.max(result.maxX, value.maxX), maxY: Math.max(result.maxY, value.maxY),
    }), validBounds[0]);
    const canvasPoint = {
      x: union.minX + (union.maxX - union.minX) * target.anchor.u,
      y: union.minY + (union.maxY - union.minY) * target.anchor.v,
    };
    return {
      ...base,
      bounds: union,
      canvasPoint,
      screenPoint: canvasToViewportPoint(canvasPoint, viewport),
    };
  }

  const canvasAIController = useMemo<InputWorkspaceCanvasAIController>(() => ({
    getSnapshot: () => {
      const current = getActiveCanvasAIWorkspaceDocument();
      if (!current || !svgRef.current) return null;
      return {
        document: current,
        viewport: viewportRef.current,
        viewportSize: { x: CANVAS_WIDTH, y: canvasLogicalHeightRef.current },
      };
    },
    resolve: target => resolveCanvasAITarget(target),
    focus: target => {
      const resolution = resolveCanvasAITarget(target);
      if (resolution.status !== "resolved") return resolution;
      const currentViewport = viewportRef.current;
      const next = centerViewportOnCanvasPoint(
        currentViewport,
        resolution.canvasPoint,
        { x: CANVAS_WIDTH, y: canvasLogicalHeightRef.current },
      );
      viewportRef.current = next;
      setPan(next.pan);
      return resolution;
    },
    select: target => {
      const resolution = resolveCanvasAITarget(target);
      if (resolution.status !== "resolved") return resolution;
      setSelectedItemIds([...resolution.itemIds]);
      setSelectedItemId(resolution.itemIds.length === 1 ? resolution.itemIds[0] : null);
      return resolution;
    },
    highlight: target => {
      const resolution = resolveCanvasAITarget(target);
      if (resolution.status !== "resolved") return resolution;
      setAiHighlightTarget(target);
      return resolution;
    },
    clearHighlight: () => setAiHighlightTarget(null),
  }), []);
  useEffect(() => {
    if (loadStatus !== "ready") return;
    const svg = svgRef.current;
    if (!svg) return;
    const updateWidth = () => {
      const rect = svg.getBoundingClientRect();
      setCanvasWidthPx(canvasContentCssWidth(rect.width, rect.height));
      const nextLogicalHeight = rect.width > 0
        ? Math.max(MIN_CANVAS_HEIGHT, Math.ceil(rect.height * CANVAS_WIDTH / rect.width))
        : MIN_CANVAS_HEIGHT;
      setCanvasLogicalHeight(current => current === nextLogicalHeight ? current : nextLogicalHeight);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [loadStatus]);
  const activeStrokeRef = useRef<ActiveStroke | null>(null);
  const activeEraserRef = useRef<ActiveEraser | null>(null);
  const liveStrokeFrameRef = useRef<number | null>(null);
  const liveEraserFrameRef = useRef<number | null>(null);
  const panRef = useRef<{ pointerId: number; start: { x: number; y: number }; origin: { x: number; y: number } } | null>(null);
  const dragRef = useRef<{ pointerId: number; itemId: string; itemIds: string[]; start: { x: number; y: number }; dx: number; dy: number } | null>(null);
  const marqueeRef = useRef<{ pointerId: number; start: CanvasPoint; current: CanvasPoint; additive: boolean; baseSelection: string[] } | null>(null);
  const copiedItemsRef = useRef<InputCanvasItem[]>([]);
  const pointerPositionsRef = useRef<Map<number, ViewportPoint>>(new Map());
  const pinchRef = useRef<{ pointerIds: [number, number]; start: PinchStart } | null>(null);
  const resizeRef = useRef<{
    pointerId: number;
    itemId: string;
    start: { x: number; y: number };
    width: number;
    height: number;
    rotationDeg: number;
    aspectRatio: number;
    preserveAspect: boolean;
    preview: { width: number; height: number };
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const sourceRegionSvgRef = useRef<SVGSVGElement>(null);
  const sourceRegionVertexDragRef = useRef<{ pointerId: number; index: number; originalPoint: { u: number; v: number } } | null>(null);
  const transitionLockRef = useRef(createInputWorkspaceTransitionLock());
  const activeFileImportsRef = useRef(0);
  const [transitionLocked, setTransitionLocked] = useState(false);
  const transitionDraftRef = useRef({
    textAnchor,
    textEditDraft,
    textEditMathMode,
    strokeEditColor,
    strokeEditWidth,
    textEditFontSize,
    selectedItemId,
  });
  transitionDraftRef.current = {
    textAnchor,
    textEditDraft,
    textEditMathMode,
    strokeEditColor,
    strokeEditWidth,
    textEditFontSize,
    selectedItemId,
  };

  const acquireTransitionLock = useCallback((): (() => void) | null => {
    // Do not begin migration while a pointer gesture, asynchronous file import,
    // or uncommitted inspector/text-entry draft can still change V1 content.
    const draft = transitionDraftRef.current;
    const selected = latestDocumentRef.current?.items.find(item => item.id === draft.selectedItemId);
    const hasPendingEditorDraft = draft.textAnchor !== null
      || (selected?.kind === "text" && (draft.textEditDraft !== selected.text
        || draft.textEditMathMode !== (selected.mathMode ?? "plain")))
      || (selected?.kind === "stroke"
        && (draft.strokeEditColor !== selected.color || Math.abs(draft.strokeEditWidth - selected.width) >= 0.01))
      || (selected?.kind === "text" && selected.fontSize !== undefined
        && Math.abs(draft.textEditFontSize - selected.fontSize) >= 0.01);
    if (!canAcquireInputWorkspaceTransition({
      activeFileImports: activeFileImportsRef.current,
      activeStroke: Boolean(activeStrokeRef.current),
      activePan: Boolean(panRef.current),
      activeDrag: Boolean(dragRef.current),
      activeResize: Boolean(resizeRef.current),
      activePinch: Boolean(pinchRef.current),
      activePointers: pointerPositionsRef.current.size,
      hasPendingEditorDraft,
    })) {
      return null;
    }
    const release = transitionLockRef.current.acquire();
    if (!release) return null;
    setTransitionLocked(true);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      release();
      setTransitionLocked(false);
    };
  }, []);

  const runFirstV2Action = useCallback(async (options: RunFirstV2ActionOptions): Promise<InputWorkspaceDocumentV2> => {
    if (loadStatus !== "ready") throw new Error("فضای ورودی هنوز آمادهٔ عملیات نیست.");
    try {
      const persisted = await runInputWorkspaceFirstV2Action(options, {
        acquireTransitionLock,
        flushPendingSave,
        getEditorState: () => editorStateRef.current,
        getLatestSnapshot: () => {
          const latestDocument = latestDocumentRef.current;
          if (!latestDocument || latestDocument.schemaVersion !== 1) {
            throw new Error("اولین عملیات نسخهٔ ۲ فقط روی سند نسخهٔ ۱ قابل اجراست.");
          }
          return { document: latestDocument as InputWorkspaceDocumentV1, blobs: latestBlobsRef.current };
        },
        persistence: persistenceRef.current!,
        commitEditorState,
        commitBlobs,
      });
      setSaveState("saved");
      setError("");
      return persisted;
    } catch (cause) {
      setSaveState("error");
      setError(cause instanceof Error ? cause.message : "عملیات نخست نسخهٔ ۲ انجام نشد.");
      throw cause;
    }
  }, [acquireTransitionLock, flushPendingSave, loadStatus, commitEditorState, commitBlobs]);

  const runV2EditorAction = useCallback(async (action: InputWorkspaceV2EditorAction): Promise<boolean> => {
    if (loadStatus !== "ready") return false;
    try {
      await runInputWorkspaceV2EditorAction(action, {
        acquireTransitionLock,
        flushPendingSave,
        getEditorState: () => editorStateRef.current,
        persistence: persistenceRef.current!,
        commitEditorState,
      });
      setSaveState("saved");
      setError("");
      return true;
    } catch (cause) {
      setSaveState("error");
      setError(cause instanceof Error ? cause.message : "عملیات ویرایش نسخهٔ ۲ انجام نشد.");
      return false;
    }
  }, [acquireTransitionLock, flushPendingSave, loadStatus, commitEditorState]);



  async function selectStoredWorkspace(workspaceId: string) {
    if (workspaceId === latestDocumentRef.current?.metadata.id || loadStatus !== "ready") return;
    const release = acquireTransitionLock();
    if (!release) {
      setError("برای جابه‌جایی فضای ورودی ابتدا رسم، ویرایش یا ورود فایل جاری را کامل کنید.");
      return;
    }
    try {
      await flushPendingSave();
      const saved = await persistenceRef.current!.loadById(workspaceId);
      if (!saved) throw new Error("فضای انتخاب‌شده دیگر در حافظهٔ دستگاه وجود ندارد.");
      latestRevisionIdRef.current = saved.document.revision.id;
      commitEditorState(reduceInputWorkspaceEditorState(null, saved.document.schemaVersion === 1
        ? { type: "load-v1", document: saved.document as InputWorkspaceDocumentV1 }
        : { type: "load-v2", document: saved.document as InputWorkspaceDocumentV2 }));
      commitBlobs(saved.blobs);
      setSelectedItemId(null);
      setSelectedItemIds([]);
      setMarqueePreview(null);
      setGroupDragPreview(null);
      setTextEditDraft("");
      setV2SelectedItemIds([]);
      setV2SelectedGroupId(null);
      setV2GroupLabelDraft("");
      setV2SelectedSourceAssetId("");
      setV2SelectedPdfAssetId("");
      setV2SelectedSourceRegionId(null);
      setV2SelectedPdfSourceRegionId(null);
      setV2SourceRegionDraft([]);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setSaveState("saved");
      setLoadStatus("ready");
      setError("");
      setBackupMessage("فضای ذخیره‌شده باز شد؛ فضای قبلی نیز در دستگاه محفوظ است.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "بازکردن فضای انتخاب‌شده انجام نشد.");
    } finally {
      release();
    }
  }

  async function exportInputWorkspaceBackup() {
    if (!document || loadStatus !== "ready" || transitionLocked) return;
    const release = acquireTransitionLock();
    if (!release) {
      setError("برای پشتیبان‌گیری ابتدا رسم، ویرایش یا ورود فایل جاری را کامل کنید.");
      return;
    }
    setBackupMessage("");
    let backupDocument = latestDocumentRef.current ?? document;
    let backupBlobs = latestBlobsRef.current;
    let usedInMemoryFallback = false;
    try {
      try {
        await flushPendingSave();
      } catch (saveCause) {
        // A failed IndexedDB save must not prevent the user from exporting the
        // latest in-memory document and its already-acquired binary assets.
        const latestDocument = latestDocumentRef.current;
        if (!latestDocument) throw saveCause;
        backupDocument = latestDocument;
        backupBlobs = latestBlobsRef.current;
        usedInMemoryFallback = true;
      }
      // Refresh the snapshot after the flush in case it committed a newer revision.
      backupDocument = latestDocumentRef.current ?? backupDocument;
      backupBlobs = latestBlobsRef.current;
      const blobParts: Blob[] = [];
      let offset = 0;
      const assets: Array<{ id: string; offset: number; size: number; sha256: string }> = [];
      for (const asset of backupDocument.assets) {
        const blob = backupBlobs.get(asset.id);
        if (!blob) throw new Error(`فایل «${asset.fileName}» برای تهیهٔ نسخهٔ پشتیبان در دسترس نیست.`);
        const sha256 = await sha256Hex(blob);
        assets.push({ id: asset.id, offset, size: blob.size, sha256 });
        offset += blob.size;
        blobParts.push(blob);
      }
      const payload = {
        format: "CIVIL_INPUT_WORKSPACE_BACKUP",
        version: 2,
        exportedAt: new Date().toISOString(),
        document: backupDocument,
        assets,
      };
      const headerBytes = new TextEncoder().encode(JSON.stringify(payload));
      if (headerBytes.byteLength > MAX_BACKUP_HEADER_BYTES) {
        throw new Error("اطلاعات ساختاری پروژه برای قالب نسخهٔ پشتیبان بیش از حد مجاز است.");
      }
      const prefix = new Uint8Array(12);
      prefix.set(new TextEncoder().encode(BACKUP_MAGIC));
      new DataView(prefix.buffer).setUint32(8, headerBytes.byteLength);
      const backupBlob = new Blob([
        prefix.buffer as ArrayBuffer,
        headerBytes.buffer.slice(headerBytes.byteOffset, headerBytes.byteOffset + headerBytes.byteLength) as ArrayBuffer,
        ...blobParts,
      ], { type: "application/octet-stream" });
      if (backupBlob.size > MAX_BACKUP_FILE_BYTES) {
        throw new Error("حجم نسخهٔ پشتیبان از سقف یک گیگابایت بیشتر است.");
      }
      const url = URL.createObjectURL(backupBlob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      const safeTitle = backupDocument.metadata.title.trim()
        .replace(/[\\/:*?"<>|]+/g, "-")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .slice(0, 64) || "civil-problem";
      const exportStamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      anchor.download = `${safeTitle}-${exportStamp}.civinput`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setError("");
      setBackupMessage(usedInMemoryFallback
        ? "نسخهٔ پشتیبان از آخرین داده‌های حافظهٔ جاری ساخته شد؛ ذخیرهٔ پایدار دستگاه ناموفق بود، بنابراین این فایل را در Files یا فضای امن دیگری نگهداری کنید."
        : "نسخهٔ پشتیبان کامل آماده شد؛ فایل civinput را در Files یا فضای امن دیگری نگهداری کنید.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تهیهٔ نسخهٔ پشتیبان انجام نشد.");
    } finally {
      release();
    }
  }

  async function importInputWorkspaceBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const release = acquireTransitionLock();
    if (!release) {
      setError("برای بازیابی پشتیبان ابتدا رسم، ویرایش یا ورود فایل جاری را کامل کنید.");
      return;
    }
    setBackupMessage("");
    try {
      await flushPendingSave();
      if (file.size < 12 || file.size > MAX_BACKUP_FILE_BYTES) {
        throw new Error("اندازهٔ فایل نسخهٔ پشتیبان معتبر نیست یا از سقف یک گیگابایت بیشتر است.");
      }
      const prefixBuffer = await file.slice(0, 12).arrayBuffer();
      const prefix = new Uint8Array(prefixBuffer);
      if (new TextDecoder().decode(prefix.subarray(0, 8)) !== BACKUP_MAGIC) {
        throw new Error("این فایل، نسخهٔ پشتیبان معتبر فضای ورودی Civil نیست.");
      }
      const headerLength = new DataView(prefixBuffer).getUint32(8);
      if (headerLength === 0 || headerLength > MAX_BACKUP_HEADER_BYTES || 12 + headerLength > file.size) {
        throw new Error("بخش اطلاعات ساختاری نسخهٔ پشتیبان معتبر نیست.");
      }
      const raw = JSON.parse(await file.slice(12, 12 + headerLength).text()) as {
        format?: unknown;
        version?: unknown;
        document?: InputWorkspaceDocumentAny;
        assets?: Array<{ id?: unknown; offset?: unknown; size?: unknown; sha256?: unknown }>;
      };
      if (raw.format !== "CIVIL_INPUT_WORKSPACE_BACKUP" || (raw.version !== 1 && raw.version !== 2)
        || !raw.document || !Array.isArray(raw.assets)) {
        throw new Error("ساختار فایل نسخهٔ پشتیبان معتبر نیست.");
      }

      const sourceDocument = raw.document;
      const issues = sourceDocument.schemaVersion === 1
        ? validateInputWorkspaceDocument(sourceDocument)
        : sourceDocument.schemaVersion === 2
          ? validateInputWorkspaceDocumentV2(sourceDocument)
          : [{ severity: "error" as const, message: "نسخهٔ ساختار پشتیبان پشتیبانی نمی‌شود." }];
      if (issues.some(issue => issue.severity === "error")) {
        throw new Error("ساختار اطلاعات داخل نسخهٔ پشتیبان معتبر نیست.");
      }

      const assetRefs = new Map(sourceDocument.assets.map(asset => [asset.id, asset]));
      const sourceBlobs = new Map<string, Blob>();
      const dataStart = 12 + headerLength;
      let expectedOffset = 0;
      for (const entry of raw.assets) {
        if (typeof entry.id !== "string" || typeof entry.offset !== "number" || !Number.isSafeInteger(entry.offset)
          || typeof entry.size !== "number" || !Number.isSafeInteger(entry.size) || sourceBlobs.has(entry.id)) {
          throw new Error("فهرست فایل‌های نسخهٔ پشتیبان تکراری یا ناقص است.");
        }
        const reference = assetRefs.get(entry.id);
        if (!reference || reference.sizeBytes > MAX_FILE_BYTES
          || entry.offset !== expectedOffset || entry.size !== reference.sizeBytes) {
          throw new Error("مشخصات یا ترتیب یکی از فایل‌های نسخهٔ پشتیبان با سند مطابقت ندارد.");
        }
        const blob = file.slice(dataStart + entry.offset, dataStart + entry.offset + entry.size, reference.mimeType);
        if (blob.size !== reference.sizeBytes) {
          throw new Error(`دادهٔ فایل «${reference.fileName}» در نسخهٔ پشتیبان ناقص است.`);
        }
        if (raw.version === 2) {
          if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
            throw new Error("اثر انگشت SHA-256 یکی از فایل‌های پشتیبان معتبر نیست.");
          }
          const actualDigest = await sha256Hex(blob);
          if (actualDigest !== entry.sha256) {
            throw new Error(`محتوای فایل «${reference.fileName}» با اثر انگشت نسخهٔ پشتیبان مطابقت ندارد؛ بازیابی متوقف شد.`);
          }
        }
        sourceBlobs.set(entry.id, blob);
        expectedOffset += entry.size;
      }
      if (sourceBlobs.size !== assetRefs.size || expectedOffset !== file.size - dataStart) {
        throw new Error("نسخهٔ پشتیبان همهٔ فایل‌های اصلی را در بر ندارد یا بخش دادهٔ آن ناقص است.");
      }
      const incomingBytes = sourceDocument.assets.reduce((total, asset) => total + asset.sizeBytes, 0);
      const storageStatus = await inspectInputStorage();
      if (storageStatus.usageBytes !== null && storageStatus.quotaBytes !== null) {
        const estimatedAvailable = Math.max(0, storageStatus.quotaBytes - storageStatus.usageBytes);
        if (incomingBytes > estimatedAvailable) {
          throw new Error("فضای آزاد تخمینی دستگاه برای بازیابی این نسخهٔ پشتیبان کافی نیست. فضای دستگاه را آزاد کنید یا از دستگاه دیگری استفاده کنید؛ اطلاعات فعلی دست‌نخورده باقی ماند.");
        }
      }

      // Restore into a new workspace and remap asset IDs to prevent collisions
      // when the same backup is imported more than once on this device.
      const assetIdMap = new Map<string, string>();
      for (const oldId of assetRefs.keys()) assetIdMap.set(oldId, makeId("asset"));
      const remappedBlobs = new Map<string, Blob>();
      for (const [oldId, blob] of sourceBlobs) remappedBlobs.set(assetIdMap.get(oldId)!, blob);
      const remappedAssets = sourceDocument.assets.map(asset => ({ ...asset, id: assetIdMap.get(asset.id)! }));
      const remappedItems = sourceDocument.items.map(item => item.kind === "asset-placement"
        ? { ...item, assetId: assetIdMap.get(item.assetId) ?? item.assetId }
        : item);
      const now = new Date(Math.max(Date.now(), Date.parse(sourceDocument.metadata.updatedAt) + 1)).toISOString();
      const base = {
        ...sourceDocument,
        metadata: { ...sourceDocument.metadata, id: makeId("problem"), updatedAt: now },
        revision: { id: makeId("revision"), number: 1 },
        items: remappedItems,
        assets: remappedAssets,
      };

      let importedDocument: InputWorkspaceDocumentAny;
      if (sourceDocument.schemaVersion === 1) {
        importedDocument = { ...base, schemaVersion: 1 } as InputWorkspaceDocumentV1;
      } else {
        const sourceV2 = sourceDocument as InputWorkspaceDocumentV2;
        const remapEndpoint = <T extends { kind: string; id: string },>(endpoint: T): T =>
          endpoint.kind === "asset"
            ? { ...endpoint, id: assetIdMap.get(endpoint.id) ?? endpoint.id } as T
            : endpoint;
        importedDocument = {
          ...base,
          schemaVersion: 2,
          sourceRegions: sourceV2.sourceRegions.map(region => ({
            ...region,
            assetId: assetIdMap.get(region.assetId) ?? region.assetId,
          })),
          provenance: sourceV2.provenance.map(record => ({
            ...record,
            entity: remapEndpoint(record.entity),
            source: remapEndpoint(record.source),
          })),
        } as InputWorkspaceDocumentV2;
      }

      const finalIssues = importedDocument.schemaVersion === 1
        ? validateInputWorkspaceDocument(importedDocument)
        : validateInputWorkspaceDocumentV2(importedDocument);
      if (finalIssues.some(issue => issue.severity === "error")) {
        throw new Error("نسخهٔ پشتیبان پس از آماده‌سازی برای بازیابی، اعتبارسنجی نشد.");
      }

      await saveInputWorkspaceAny(importedDocument, remappedBlobs, null);
      const saved = await persistenceRef.current!.load();
      if (!saved || saved.document.metadata.id !== importedDocument.metadata.id) {
        throw new Error("نسخهٔ پشتیبان ذخیره شد، اما بارگذاری فضای بازیابی‌شده تأیید نشد. صفحه را دوباره بارگذاری کنید.");
      }
      latestRevisionIdRef.current = saved.document.revision.id;
      commitEditorState(reduceInputWorkspaceEditorState(null, saved.document.schemaVersion === 1
        ? { type: "load-v1", document: saved.document as InputWorkspaceDocumentV1 }
        : { type: "load-v2", document: saved.document as InputWorkspaceDocumentV2 }));
      commitBlobs(saved.blobs);
      setSelectedItemId(null);
      setSelectedItemIds([]);
      setMarqueePreview(null);
      setGroupDragPreview(null);
      setTextEditDraft("");
      setV2SelectedItemIds([]);
      setV2SelectedGroupId(null);
      setV2GroupLabelDraft("");
      setV2SelectedSourceAssetId("");
      setV2SelectedPdfAssetId("");
      setV2SelectedSourceRegionId(null);
      setV2SelectedPdfSourceRegionId(null);
      setV2SourceRegionDraft([]);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setSaveState("saved");
      setLoadStatus("ready");
      setError("");
      setBackupMessage("نسخهٔ پشتیبان به‌عنوان یک فضای مستقل بازیابی شد؛ فضای قبلی نیز محفوظ ماند.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "بازیابی نسخهٔ پشتیبان انجام نشد.");
    } finally {
      release();
    }
  }

  useEffect(() => {
    onFirstV2ActionReady?.(runFirstV2Action);
    return () => onFirstV2ActionReady?.(null);
  }, [onFirstV2ActionReady, runFirstV2Action]);

  useEffect(() => {
    const available = loadStatus === "ready" && editorState !== null && svgRef.current !== null;
    onCanvasAIReady?.(available ? canvasAIController : null);
    return () => onCanvasAIReady?.(null);
  }, [onCanvasAIReady, canvasAIController, loadStatus, editorState?.mode]);

  useEffect(() => () => {
    if (liveStrokeFrameRef.current !== null) cancelAnimationFrame(liveStrokeFrameRef.current);
    if (liveEraserFrameRef.current !== null) cancelAnimationFrame(liveEraserFrameRef.current);
    // The storage lifecycle effect below performs a final best-effort flush.
    // Do not discard the debounce timer here before that flush can inspect refs.
  }, []);

  useEffect(() => {
    let mounted = true;
    const flush = (updateUi: boolean) => {
      if (skipUnmountFlushRef.current || !latestDocumentRef.current) return;
      void flushPendingSave().then(() => {
        if (mounted && updateUi) {
          setSaveState("saved");
          setError("");
        }
      }).catch(cause => {
        if (mounted && updateUi) {
          setSaveState("error");
          setError(cause instanceof Error ? cause.message : "ذخیرهٔ نهایی فضای ورودی انجام نشد.");
        }
      });
    };
    const handleVisibilityChange = () => {
      if (window.document.visibilityState === "hidden") flush(true);
    };
    const handlePageHide = () => flush(false);

    window.document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      mounted = false;
      // Navigation/unmount flush is opportunistic only. Autosave while active
      // remains the primary guarantee; browsers may terminate pagehide work.
      if (!skipUnmountFlushRef.current && latestDocumentRef.current) {
        void flushPendingSave().catch(() => undefined);
      }
    };
  }, [flushPendingSave]);

  useEffect(() => {
    let cancelled = false;
    setLoadStatus("loading");
    void persistenceRef.current!.load().then(saved => {
      if (cancelled) return;
      if (saved) {
        latestRevisionIdRef.current = saved.document.revision.id;
        commitEditorState(reduceInputWorkspaceEditorState(null, saved.document.schemaVersion === 1
          ? { type: "load-v1", document: saved.document as InputWorkspaceDocumentV1 }
          : { type: "load-v2", document: saved.document as Extract<InputWorkspaceDocumentAny, { schemaVersion: 2 }> }));
        commitBlobs(saved.blobs);
      } else {
        const blank = createBlankWorkspace();
        latestRevisionIdRef.current = blank.revision.id;
        commitEditorState(reduceInputWorkspaceEditorState(null, { type: "load-v1", document: blank }));
        commitBlobs(new Map());
      }
      setError("");
      setSaveState("saved");
      setLoadStatus("ready");
    }).catch(cause => {
      if (cancelled) return;
      // Never replace an unreadable saved workspace with a blank document.
      // Keep the editor closed until the user retries a successful read.
      commitEditorState(null);
      setSaveState("error");
      setLoadStatus("error");
      setError(cause instanceof Error ? cause.message : "بازیابی فضای ورودی انجام نشد.");
    });
    return () => { cancelled = true; };
  }, [loadAttempt]);

  useEffect(() => {
    if (editorState?.mode !== "v2") return;
    const groups = editorState.history.present.groups;
    const selected = groups.find(group => group.id === v2SelectedGroupId) ?? groups[0] ?? null;
    if ((selected?.id ?? null) !== v2SelectedGroupId) {
      setV2SelectedGroupId(selected?.id ?? null);
      setV2GroupLabelDraft(selected?.label ?? "");
    }
  }, [editorState, v2SelectedGroupId]);

  useEffect(() => {
    if (!editorState) return;
    const retainedAssetIds = new Set<string>();
    const retainDocumentAssets = (snapshot: InputWorkspaceDocumentAny) => {
      for (const asset of snapshot.assets) retainedAssetIds.add(asset.id);
    };
    if (editorState.mode === "v1") {
      retainDocumentAssets(editorState.document);
      editorState.past.forEach(retainDocumentAssets);
      editorState.future.forEach(retainDocumentAssets);
    } else {
      retainDocumentAssets(editorState.history.present);
      editorState.history.past.forEach(retainDocumentAssets);
      editorState.history.future.forEach(retainDocumentAssets);
    }
    const currentBlobs = latestBlobsRef.current;
    if (Array.from(currentBlobs.keys()).some(id => !retainedAssetIds.has(id))) {
      const retainedBlobs = new Map(Array.from(currentBlobs).filter(([id]) => retainedAssetIds.has(id)));
      commitBlobs(retainedBlobs);
    }
  }, [editorState, commitBlobs]);

  useEffect(() => {
    const cache = assetUrlCacheRef.current;
    const next = new Map<string, string>();
    for (const [id, blob] of blobs) {
      const cached = cache.get(id);
      if (cached?.blob === blob) {
        next.set(id, cached.url);
      } else {
        if (cached) URL.revokeObjectURL(cached.url);
        const url = URL.createObjectURL(blob);
        cache.set(id, { blob, url });
        next.set(id, url);
      }
    }
    for (const [id, cached] of cache) {
      if (blobs.get(id) !== cached.blob) {
        URL.revokeObjectURL(cached.url);
        cache.delete(id);
      }
    }
    setAssetUrls(next);
  }, [blobs]);

  useEffect(() => {
    const cache = assetPreviewCacheRef.current;
    for (const [id, cached] of cache) {
      if (blobs.get(id) !== cached.blob) {
        URL.revokeObjectURL(cached.url);
        cache.delete(id);
      }
    }
    setAssetPreviewUrls(new Map(Array.from(cache, ([id, value]) => [id, {
      url: value.url, width: value.width, height: value.height,
    }])));
    void (async () => {
      // Decode only new/changed image or PDF Blobs, one at a time on mobile.
      for (const [id, blob] of blobs) {
        const isPdf = blob.type === "application/pdf";
        if (!blob.type.startsWith("image/") && !isPdf) continue;
        if (cache.get(id)?.blob === blob) continue;
        const pending = assetPreviewTasksRef.current.get(id);
        if (pending?.blob === blob) {
          await pending.promise;
          continue;
        }
        const promise = assetPreviewQueueRef.current.then(async () => {
          // Effects can overlap when the asset list changes. Serialize all preview
          // work across effects, and skip queued assets that are no longer current.
          if (!mountedRef.current || latestBlobsRef.current.get(id) !== blob || cache.get(id)?.blob === blob) return;
          try {
            const preview = isPdf ? await createPdfThumbnail(blob) : await createImagePreview(blob);
            if (!mountedRef.current || latestBlobsRef.current.get(id) !== blob) return;
            const url = URL.createObjectURL(preview.blob);
            cache.set(id, { blob, url, width: preview.width, height: preview.height });
            setAssetPreviewUrls(new Map(Array.from(cache, ([key, value]) => [key, {
              url: value.url, width: value.width, height: value.height,
            }])));
          } catch {
            // Keep the original asset usable when preview decoding/encoding is unavailable.
          }
        });
        assetPreviewQueueRef.current = promise.catch(() => undefined);
        assetPreviewTasksRef.current.set(id, { blob, promise });
        try { await promise; }
        finally {
          if (assetPreviewTasksRef.current.get(id)?.promise === promise) assetPreviewTasksRef.current.delete(id);
        }
      }
    })();
  }, [blobs]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const cached of assetUrlCacheRef.current.values()) URL.revokeObjectURL(cached.url);
      for (const cached of assetPreviewCacheRef.current.values()) URL.revokeObjectURL(cached.url);
      assetUrlCacheRef.current.clear();
      assetPreviewCacheRef.current.clear();
      assetPreviewTasksRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!document || loadStatus !== "ready") return;
    latestRevisionIdRef.current = document.revision.id;
    const serializedDocumentBytes = new TextEncoder().encode(JSON.stringify(document)).byteLength;
    setDocumentJsonBytes(serializedDocumentBytes);
    // Loading an already-committed revision is not an edit: avoid rewriting
    // either workspace metadata or original asset Blobs merely by opening it.
    if (persistenceRef.current!.getExpectedStoredRevisionId() === document.revision.id) {
      setSaveState("saved");
      return;
    }
    const issues = document.schemaVersion === 1
      ? validateInputWorkspaceDocument(document)
      : validateInputWorkspaceDocumentV2(document);
    const invalid = issues.some(issue => issue.severity === "error");
    if (invalid) {
      setSaveState("error");
      setError("ساختار فضای ورودی معتبر نیست؛ ذخیره خودکار متوقف شد.");
      return;
    }
    setSaveState("saving");
    traceInputAutosave("ui.save-state", "info", { state: "saving", revisionId: document.revision.id });
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      traceInputAutosave("debounce.cancel-replaced", "info", { revisionId: document.revision.id });
    }
    traceInputAutosave("debounce.schedule", "start", {
      revisionId: document.revision.id, schemaVersion: document.schemaVersion,
      itemCount: document.items.length, assetCount: document.assets.length, blobCount: blobs.size,
      totalBlobBytes: Array.from(blobs.values()).reduce((n, blob) => n + blob.size, 0), delayMs: 650,
    });
    pendingSaveTimerRef.current = window.setTimeout(() => {
      pendingSaveTimerRef.current = null;
      traceInputAutosave("debounce.fire", "complete", { revisionId: document.revision.id });
      traceInputAutosave("component.save-request", "start", {
        revisionId: document.revision.id, blobCount: blobs.size,
        itemCount: document.items.length, assetCount: document.assets.length,
      });
      const savePromise = persistenceRef.current!.save(document, blobs);
      pendingSavePromiseRef.current = savePromise;
      void savePromise.then(() => {
        traceInputAutosave("component.save-request", "complete", { revisionId: document.revision.id });
        if (latestRevisionIdRef.current === document.revision.id) {
          setSaveState("saved"); setError("");
          traceInputAutosave("ui.save-state", "info", { state: "saved", revisionId: document.revision.id });
        } else traceInputAutosave("component.save-result-stale", "info", {
          revisionId: document.revision.id, latestRevisionId: latestRevisionIdRef.current,
        });
        if (pendingSavePromiseRef.current === savePromise) pendingSavePromiseRef.current = null;
      }, cause => {
        traceInputAutosave("component.save-request", "error", {
          revisionId: document.revision.id,
          errorName: cause instanceof Error ? cause.name : "UnknownError",
          errorMessage: cause instanceof Error ? cause.message : String(cause),
        });
        if (latestRevisionIdRef.current === document.revision.id) {
          setSaveState("error");
          setError(cause instanceof Error ? cause.message : "ذخیره محلی انجام نشد.");
          traceInputAutosave("ui.save-state", "info", { state: "error", revisionId: document.revision.id });
        }
        if (pendingSavePromiseRef.current === savePromise) pendingSavePromiseRef.current = null;
      });
    }, 650);
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        traceInputAutosave("debounce.cleanup-cancel", "info", { revisionId: document.revision.id });
      }
    };
  }, [document, blobs, loadStatus]);

  const items = document?.items ?? [];
  const selectedItem = items.find(item => item.id === selectedItemId) ?? null;
  const assetById = useMemo(() => new Map((document?.assets ?? []).map(asset => [asset.id, asset])), [document]);
  const renderedStrokePoints = useMemo(() => {
    const paths = new Map<string, InputStrokeItem["points"]>();
    for (const item of items) {
      if (item.kind === "stroke") paths.set(item.id, getRenderedStrokePoints(item));
    }
    return paths;
  }, [items]);

  function revise(nextItems: InputCanvasItem[], nextAssets?: InputAssetReference[]) {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v1") return;
    const currentDocument = currentState.document;
    const now = new Date().toISOString();
    const nextDocument: InputWorkspaceDocumentV1 = {
      ...currentDocument,
      metadata: { ...currentDocument.metadata, updatedAt: now },
      revision: { id: makeId("revision"), number: currentDocument.revision.number + 1, parentRevisionId: currentDocument.revision.id },
      items: nextItems,
      assets: nextAssets ?? currentDocument.assets,
    };
    commitEditorState(reduceInputWorkspaceEditorState(currentState, { type: "commit-v1", document: nextDocument }));
  }
  async function createNewWorkspace() {
    const releaseTransition = acquireTransitionLock();
    if (!releaseTransition) {
      setError("یک عملیات ویرایش یا ورود فایل هنوز در حال انجام است؛ پس از پایان آن دوباره تلاش کنید.");
      return;
    }
    try {
      await flushPendingSave();
      const blank = createBlankWorkspace();
      await persistenceRef.current!.loadById(blank.metadata.id);
      await persistenceRef.current!.save(blank, new Map());
      latestRevisionIdRef.current = blank.revision.id;
      commitEditorState(reduceInputWorkspaceEditorState(null, { type: "load-v1", document: blank }));
      commitBlobs(new Map());
      setSelectedItemId(null);
      setSelectedItemIds([]);
      setMarqueePreview(null);
      setGroupDragPreview(null);
      setTextEditDraft("");
      setV2SelectedItemIds([]);
      setV2SelectedGroupId(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setError("");
      setSaveState("saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ایجاد مسئله جدید انجام نشد.");
      setSaveState("error");
    } finally {
      releaseTransition();
    }
  }

  function renameWorkspace() {
    const currentState = editorStateRef.current;
    if (!currentState || transitionLockRef.current.isLocked()) return;
    const currentDocument = getInputWorkspaceEditorDocument(currentState);
    const title = window.prompt("نام جدید مسئله را وارد کنید:", currentDocument.metadata.title);
    if (title === null) return;
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      setError("عنوان مسئله نمی‌تواند خالی باشد.");
      return;
    }
    if (normalizedTitle === currentDocument.metadata.title) return;
    const now = new Date().toISOString();
    if (currentState.mode === "v1") {
      const nextDocument: InputWorkspaceDocumentV1 = {
        ...currentState.document,
        metadata: { ...currentState.document.metadata, title: normalizedTitle, updatedAt: now },
        revision: { id: makeId("revision"), number: currentState.document.revision.number + 1, parentRevisionId: currentState.document.revision.id },
      };
      commitEditorState(reduceInputWorkspaceEditorState(currentState, { type: "commit-v1", document: nextDocument }));
    } else {
      const present = currentState.history.present;
      const nextDocument: InputWorkspaceDocumentV2 = {
        ...present,
        metadata: { ...present.metadata, title: normalizedTitle, updatedAt: now },
        revision: { id: makeId("revision"), number: present.revision.number + 1, parentRevisionId: present.revision.id },
      };
      commitEditorState(reduceInputWorkspaceEditorState(currentState, { type: "commit-v2", document: nextDocument }));
    }
    setError("");
  }

  function clearCanvas() {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState) return;
    if (!window.confirm("همه نوشته‌ها، ترسیم‌ها، نمادها و جای‌گذاری فایل‌ها از بوم حذف شوند؟ فایل‌های پیوست و ناحیه‌های منبع باقی می‌مانند.")) return;
    if (currentState.mode === "v1") {
      revise([], currentState.document.assets);
    } else {
      const present = currentState.history.present;
      const sourceRegionIds = new Set(present.sourceRegions.map(region => region.id));
      const assetIds = new Set(present.assets.map(asset => asset.id));
      const endpointRemains = (endpoint: { kind: string; id: string }) =>
        endpoint.kind === "asset" ? assetIds.has(endpoint.id)
          : endpoint.kind === "source-region" ? sourceRegionIds.has(endpoint.id)
          : false;
      const nextDocument: InputWorkspaceDocumentV2 = {
        ...present,
        metadata: { ...present.metadata, updatedAt: new Date().toISOString() },
        revision: { id: makeId("revision"), number: present.revision.number + 1, parentRevisionId: present.revision.id },
        items: [],
        zOrder: [],
        groups: [],
        groupMemberships: [],
        spatialRelationships: present.spatialRelationships.filter(relationship =>
          endpointRemains(relationship.from) && endpointRemains(relationship.to)),
        provenance: present.provenance.filter(record =>
          endpointRemains(record.entity) && endpointRemains(record.source)),
      };
      commitEditorState(reduceInputWorkspaceEditorState(currentState, { type: "commit-v2", document: nextDocument }));
    }
    setSelectedItemId(null);
    setSelectedItemIds([]);
    setTextEditDraft("");
    setV2SelectedItemIds([]);
    setV2SelectedGroupId(null);
  }


  function undo() {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v1" || currentState.past.length === 0) return;
    commitEditorState(reduceInputWorkspaceEditorState(currentState, {
      type: "undo-v1",
      revisionId: makeId("revision"),
      updatedAt: new Date().toISOString(),
    }));
  }

  function redo() {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v1" || currentState.future.length === 0) return;
    commitEditorState(reduceInputWorkspaceEditorState(currentState, {
      type: "redo-v1",
      revisionId: makeId("revision"),
      updatedAt: new Date().toISOString(),
    }));
  }


  function moveV2Layer(itemId: string, delta: -1 | 1) {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v2") return;
    const currentOrder = [...currentState.history.present.zOrder];
    const currentIndex = currentOrder.indexOf(itemId);
    const targetIndex = currentIndex + delta;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= currentOrder.length) return;
    [currentOrder[currentIndex], currentOrder[targetIndex]] = [currentOrder[targetIndex], currentOrder[currentIndex]];
    void runV2EditorAction({
      type: "operation",
      operation: { type: "set-z-order", itemIds: currentOrder },
      operationOptions: { revisionId: makeId("revision"), updatedAt: new Date().toISOString() },
    });
  }

  function toggleV2ItemSelection(itemId: string, checked: boolean) {
    setV2SelectedItemIds(current => checked
      ? current.includes(itemId) ? current : [...current, itemId]
      : current.filter(id => id !== itemId));
  }

  async function createV2Group() {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const label = v2NewGroupLabel.trim();
    const itemIds = [...new Set(v2SelectedItemIds)].filter(id => current.history.present.items.some(item => item.id === id));
    if (!label || label.length > 80) {
      setError("نام گروه باید بین ۱ تا ۸۰ نویسهٔ معتبر باشد.");
      return;
    }
    if (itemIds.length < 2) {
      setError("برای ساخت گروه، دست‌کم دو جزء را انتخاب کنید.");
      return;
    }
    const now = new Date().toISOString();
    const groupId = makeId("group");
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: {
        type: "create-group",
        group: { id: groupId, label, createdAt: now },
        memberships: itemIds.map(itemId => ({ id: makeId("membership"), groupId, itemId, createdAt: now })),
      },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded) {
      setV2SelectedGroupId(groupId);
      setV2GroupLabelDraft(label);
      setV2NewGroupLabel("");
      setV2SelectedItemIds([]);
    }
  }

  async function renameV2Group() {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const group = current.history.present.groups.find(item => item.id === v2SelectedGroupId);
    if (!group) return;
    const now = new Date().toISOString();
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: { type: "rename-group", groupId: group.id, label: v2GroupLabelDraft },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded) setV2GroupLabelDraft(v2GroupLabelDraft.trim());
  }

  async function addSelectedV2ItemsToGroup() {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2" || !v2SelectedGroupId) return;
    const present = current.history.present;
    const alreadyMember = new Set(present.groupMemberships
      .filter(membership => membership.groupId === v2SelectedGroupId)
      .map(membership => membership.itemId));
    const itemIds = [...new Set(v2SelectedItemIds)].filter(id =>
      present.items.some(item => item.id === id) && !alreadyMember.has(id));
    if (itemIds.length === 0) {
      setError("از میان اجزای انتخاب‌شده، عضو جدیدی برای افزودن به این گروه وجود ندارد.");
      return;
    }
    const now = new Date().toISOString();
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: {
        type: "add-group-memberships",
        groupId: v2SelectedGroupId,
        memberships: itemIds.map(itemId => ({ id: makeId("membership"), groupId: v2SelectedGroupId!, itemId, createdAt: now })),
      },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded) setV2SelectedItemIds([]);
  }

  async function removeV2GroupMember(membershipId: string) {
    const now = new Date().toISOString();
    await runV2EditorAction({
      type: "operation",
      operation: { type: "remove-group-membership", membershipId },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
  }

  async function deleteV2Group(groupId: string) {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const document = current.history.present;
    const referenced = document.spatialRelationships.some(relationship =>
      (relationship.from.kind === "group" && relationship.from.id === groupId)
      || (relationship.to.kind === "group" && relationship.to.id === groupId))
      || document.provenance.some(record =>
        (record.entity.kind === "group" && record.entity.id === groupId)
        || (record.source.kind === "group" && record.source.id === groupId));
    if (referenced) {
      setError("این گروه به رابطهٔ مکانی یا سابقهٔ منشأ داده متصل است؛ تا تعیین تکلیف وابستگی‌ها حذف نمی‌شود.");
      return;
    }
    if (!window.confirm("گروه حذف شود؟ اجزای اصلی صفحه حذف نمی‌شوند؛ فقط گروه و عضویت‌های آن حذف خواهند شد.")) return;
    const now = new Date().toISOString();
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: { type: "delete-group", groupId },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded && v2SelectedGroupId === groupId) {
      setV2SelectedGroupId(null);
      setV2GroupLabelDraft("");
    }
  }

  function sourceRegionPointFromClient(
    clientX: number,
    clientY: number,
    widthPx: number,
    heightPx: number,
  ): { u: number; v: number } | null {
    const svg = sourceRegionSvgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const local = point.matrixTransform(matrix.inverse());
    return {
      u: Math.min(1, Math.max(0, local.x / widthPx)),
      v: Math.min(1, Math.max(0, local.y / heightPx)),
    };
  }

  function handleSourceRegionPointerDown(event: ReactPointerEvent<SVGSVGElement>, widthPx: number, heightPx: number) {
    if (transitionLockRef.current.isLocked()) return;
    const vertex = event.target instanceof Element ? event.target.closest("[data-source-region-vertex]") : null;
    if (vertex) {
      const index = Number(vertex.getAttribute("data-source-region-vertex"));
      if (!Number.isInteger(index) || index < 0 || index >= v2SourceRegionDraft.length) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      sourceRegionVertexDragRef.current = { pointerId: event.pointerId, index, originalPoint: { ...v2SourceRegionDraft[index] } };
      return;
    }
    const point = sourceRegionPointFromClient(event.clientX, event.clientY, widthPx, heightPx);
    if (!point) return;
    event.preventDefault();
    setV2SourceRegionDraft(current => [...current, point]);
  }

  function handleSourceRegionPointerMove(event: ReactPointerEvent<SVGSVGElement>, widthPx: number, heightPx: number) {
    const drag = sourceRegionVertexDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = sourceRegionPointFromClient(event.clientX, event.clientY, widthPx, heightPx);
    if (!point) return;
    event.preventDefault();
    setV2SourceRegionDraft(current => current.map((vertex, index) => index === drag.index ? point : vertex));
  }

  function handleSourceRegionPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (sourceRegionVertexDragRef.current?.pointerId === event.pointerId) {
      sourceRegionVertexDragRef.current = null;
    }
  }

  function cancelSourceRegionVertexDrag(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = sourceRegionVertexDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    sourceRegionVertexDragRef.current = null;
    setV2SourceRegionDraft(current => current.map((point, index) =>
      index === drag.index ? drag.originalPoint : point));
  }

  async function saveV2SourceRegion() {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const present = current.history.present;
    const asset = present.assets.find(item => item.id === v2SelectedSourceAssetId)
      ?? present.assets.find(item => item.mimeType.startsWith("image/"));
    if (!asset || !asset.mimeType.startsWith("image/") || !asset.pixelSize) {
      setError("برای ثبت ناحیه، تصویر مرجعی با ابعاد اصلی معتبر انتخاب کنید.");
      return;
    }
    if (v2SourceRegionDraft.length < 3) {
      setError("برای ثبت ناحیه، دست‌کم سه رأس انتخاب کنید.");
      return;
    }
    const existing = present.sourceRegions.find(region => region.id === v2SelectedSourceRegionId);
    if (existing && existing.assetId !== asset.id) {
      setError("ناحیهٔ انتخاب‌شده متعلق به تصویر دیگری است.");
      return;
    }
    const now = new Date().toISOString();
    const region = {
      id: existing?.id ?? makeId("source-region"),
      assetId: asset.id,
      sourceFrame: {
        kind: "image-pixels" as const,
        widthPx: asset.pixelSize.width,
        heightPx: asset.pixelSize.height,
        origin: "top-left" as const,
      },
      polygon: v2SourceRegionDraft.map(point => ({ ...point })),
      createdAt: existing?.createdAt ?? now,
    };
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: existing
        ? { type: "update-source-region", region }
        : { type: "add-source-region", region },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded) {
      setV2SelectedSourceRegionId(region.id);
      setError("");
    }
  }

  async function saveV2PdfSourceRegion(region: InputSourceRegionV2) {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const asset = current.history.present.assets.find(item => item.id === region.assetId);
    if (!asset || asset.mimeType !== "application/pdf" || region.sourceFrame.kind !== "pdf-visible-page") {
      setError("ناحیهٔ PDF باید به فایل PDF معتبر و صفحهٔ مشخص همان فایل متصل باشد.");
      return;
    }
    const existing = current.history.present.sourceRegions.find(item => item.id === region.id);
    if (existing && existing.assetId !== region.assetId) {
      setError("ناحیهٔ انتخاب‌شده متعلق به فایل دیگری است.");
      return;
    }
    const now = new Date().toISOString();
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: existing
        ? { type: "update-source-region", region }
        : { type: "add-source-region", region },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded) {
      setV2SelectedPdfSourceRegionId(region.id);
      setError("");
    }
  }

  async function deleteV2SourceRegion(regionId: string) {
    const current = editorStateRef.current;
    if (!current || current.mode !== "v2") return;
    const present = current.history.present;
    const referenced = present.spatialRelationships.some(relationship =>
      (relationship.from.kind === "source-region" && relationship.from.id === regionId)
      || (relationship.to.kind === "source-region" && relationship.to.id === regionId))
      || present.provenance.some(record =>
        (record.entity.kind === "source-region" && record.entity.id === regionId)
        || (record.source.kind === "source-region" && record.source.id === regionId));
    if (referenced) {
      setError("این ناحیه به رابطهٔ مکانی یا سابقهٔ منشأ داده متصل است؛ ابتدا وابستگی‌ها را تعیین تکلیف کنید.");
      return;
    }
    if (!window.confirm("ناحیهٔ انتخاب‌شده حذف شود؟ فایل اصلی تصویر بدون تغییر باقی می‌ماند.")) return;
    const now = new Date().toISOString();
    const succeeded = await runV2EditorAction({
      type: "operation",
      operation: { type: "remove-source-region", regionId },
      operationOptions: { revisionId: makeId("revision"), updatedAt: now },
    });
    if (succeeded && v2SelectedSourceRegionId === regionId) {
      setV2SelectedSourceRegionId(null);
      setV2SourceRegionDraft([]);
    }
    if (succeeded && v2SelectedPdfSourceRegionId === regionId) {
      setV2SelectedPdfSourceRegionId(null);
    }
  }

  function undoV2() {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v2" || currentState.history.past.length === 0) return;
    void runV2EditorAction({
      type: "undo",
      revisionId: makeId("revision"),
      updatedAt: new Date().toISOString(),
    });
  }

  function redoV2() {
    const currentState = editorStateRef.current;
    if (transitionLockRef.current.isLocked() || !currentState || currentState.mode !== "v2" || currentState.history.future.length === 0) return;
    void runV2EditorAction({
      type: "redo",
      revisionId: makeId("revision"),
      updatedAt: new Date().toISOString(),
    });
  }

  function viewportPoint(clientX: number, clientY: number): ViewportPoint {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const matrix = svg.getScreenCTM();
    return matrix ? point.matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
  }

  function rootPoint(event: ReactPointerEvent<SVGSVGElement>) {
    return viewportPoint(event.clientX, event.clientY);
  }

  function changeZoomAt(point: ViewportPoint, requestedZoom: number) {
    const next = zoomAtPoint({ zoom, pan }, point, requestedZoom);
    setZoom(next.zoom);
    setPan(next.pan);
  }

  function cancelLiveStrokeFrame() {
    if (liveStrokeFrameRef.current !== null) {
      cancelAnimationFrame(liveStrokeFrameRef.current);
      liveStrokeFrameRef.current = null;
    }
  }

  function scheduleLiveStrokeRender() {
    if (liveStrokeFrameRef.current !== null) return;
    const strokeId = activeStrokeRef.current?.id;
    if (!strokeId) return;
    liveStrokeFrameRef.current = requestAnimationFrame(() => {
      liveStrokeFrameRef.current = null;
      const active = activeStrokeRef.current;
      if (!active || active.id !== strokeId) return;
      setLiveStroke(current => current?.id === strokeId
        ? { ...current, points: [...active.points] }
        : current);
    });
  }

  function scheduleLiveEraserRender() {
    if (liveEraserFrameRef.current !== null) return;
    const pointerId = activeEraserRef.current?.pointerId;
    if (pointerId === undefined) return;
    liveEraserFrameRef.current = requestAnimationFrame(() => {
      liveEraserFrameRef.current = null;
      const active = activeEraserRef.current;
      if (!active || active.pointerId !== pointerId) return;
      setLiveEraserPath([...active.points]);
    });
  }

  function handleCanvasWheel(event: WheelEvent) {
    if (event.cancelable) event.preventDefault();
    const delta = event.deltaMode === 1
      ? event.deltaY * 16
      : event.deltaMode === 2 ? event.deltaY * window.innerHeight : event.deltaY;
    const boundedDelta = Math.max(-300, Math.min(300, delta));
    const factor = Math.exp(-boundedDelta * 0.0008);
    changeZoomAt(viewportPoint(event.clientX, event.clientY), zoom * factor);
  }

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => handleCanvasWheel(event);
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoom, pan, loadStatus]);

  function tryCanvasPointFromClient(clientX: number, clientY: number): { x: number; y: number } | null {
    const svg = svgRef.current;
    const group = contentRef.current;
    if (!svg || !group || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    try {
      const point = svg.createSVGPoint();
      point.x = clientX;
      point.y = clientY;
      const matrix = group.getScreenCTM();
      if (!matrix) return null;
      const transformed = point.matrixTransform(matrix.inverse());
      return Number.isFinite(transformed.x) && Number.isFinite(transformed.y)
        ? { x: transformed.x, y: transformed.y }
        : null;
    } catch {
      return null;
    }
  }

  function canvasPointFromClient(clientX: number, clientY: number) {
    return tryCanvasPointFromClient(clientX, clientY) ?? { x: 0, y: 0 };
  }

  function canvasPoint(event: ReactPointerEvent<SVGSVGElement>) {
    return canvasPointFromClient(event.clientX, event.clientY);
  }

  function snapCanvasPoint(point: CanvasPoint): CanvasPoint {
    if (!snapToGrid) return point;
    const gridSize = 32;
    return {
      x: Math.round(point.x / gridSize) * gridSize,
      y: Math.round(point.y / gridSize) * gridSize,
    };
  }

  function eraserRadiusForStroke(stroke: InputStrokeItem): number {
    const strokeWidthCss = canvasLogicalPixelsToCss(stroke.width, canvasWidthPx, zoom);
    const radiusCss = Math.max(12, strokeWidthCss / 2 + 4);
    return canvasCssPixelsToLogical(radiusCss, canvasWidthPx, zoom);
  }

  function getVisibleCanvasBounds() {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const rect = svg.getBoundingClientRect();
    const topLeft = tryCanvasPointFromClient(rect.left, rect.top);
    const bottomRight = tryCanvasPointFromClient(rect.right, rect.bottom);
    if (!topLeft || !bottomRight) return undefined;
    const left = Math.max(0, Math.min(topLeft.x, bottomRight.x));
    const top = Math.max(0, Math.min(topLeft.y, bottomRight.y));
    const right = Math.min(CANVAS_WIDTH, Math.max(topLeft.x, bottomRight.x));
    const bottom = Math.min(canvasLogicalHeight, Math.max(topLeft.y, bottomRight.y));
    return right > left && bottom > top ? { left, top, right, bottom } : undefined;
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (transitionLockRef.current.isLocked() || !document) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // A second pointer normally must not replace an active stroke. Preserve the
    // two-finger touch gesture and allow a pen to take over an active touch stroke.
    const activeStroke = activeStrokeRef.current;
    if (activeStroke && activeStroke.pointerId !== event.pointerId) {
      const isTouchPinch = activeStroke.pointer === "touch" && event.pointerType === "touch";
      const isPenOverTouch = activeStroke.pointer === "touch" && event.pointerType === "pen";
      if (isPenOverTouch) {
        // Palm/finger started a stroke first: discard it so the pen can take over.
        pointerPositionsRef.current.delete(activeStroke.pointerId);
        activeStrokeRef.current = null;
        cancelLiveStrokeFrame();
        setLiveStroke(null);
      } else if (!isTouchPinch) {
        return;
      }
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.pointerType === "touch") {
      pointerPositionsRef.current.set(event.pointerId, rootPoint(event));
      if (pointerPositionsRef.current.size >= 2) {
        const activePointers = Array.from(pointerPositionsRef.current.entries()).slice(-2);
        const first = activePointers[0];
        const second = activePointers[1];
        pinchRef.current = {
          pointerIds: [first[0], second[0]],
          start: beginPinch({ zoom, pan }, first[1], second[1]),
        };
        activeStrokeRef.current = null;
        activeEraserRef.current = null;
        if (liveEraserFrameRef.current !== null) cancelAnimationFrame(liveEraserFrameRef.current);
        liveEraserFrameRef.current = null;
        setLiveEraserPath([]);
        cancelLiveStrokeFrame();
        setLiveStroke(null);
        panRef.current = null;
        dragRef.current = null;
        marqueeRef.current = null;
        resizeRef.current = null;
        setDragPreview(null);
        setGroupDragPreview(null);
        setMarqueePreview(null);
        setResizePreview(null);
        return;
      }
    }
    if (tool === "erase") {
      const point = tryCanvasPointFromClient(event.clientX, event.clientY);
      if (!point) return;
      activeEraserRef.current = { pointerId: event.pointerId, points: [point] };
      setLiveEraserPath([point]);
      return;
    }
    if (tool === "select") {
      const resizeTarget = event.target instanceof Element ? event.target.closest("[data-resize-handle]") : null;
      const resizeItemId = resizeTarget?.getAttribute("data-item-id") ?? null;
      const resizeItem = items.find(item => item.id === resizeItemId);
      if (resizeItem?.kind === "asset-placement") {
        const point = canvasPoint(event);
        const asset = assetById.get(resizeItem.assetId);
        const preserveAspect = Boolean(asset?.mimeType.startsWith("image/"));
        resizeRef.current = {
          pointerId: event.pointerId,
          itemId: resizeItem.id,
          start: point,
          width: resizeItem.size.width,
          height: resizeItem.size.height,
          rotationDeg: resizeItem.rotationDeg,
          aspectRatio: resizeItem.size.width / resizeItem.size.height,
          preserveAspect,
          preview: { width: resizeItem.size.width, height: resizeItem.size.height },
        };
        setSelectedItemId(resizeItem.id);
        setSelectedItemIds([resizeItem.id]);
        setResizePreview({ itemId: resizeItem.id, width: resizeItem.size.width, height: resizeItem.size.height });
        return;
      }
      const currentSelection = [...new Set([...selectedItemIds, ...(selectedItemId ? [selectedItemId] : [])])];
      const target = event.target instanceof Element ? event.target.closest("[data-item-id]") : null;
      const itemId = target?.getAttribute("data-item-id") ?? null;
      if (!itemId) {
        const point = canvasPoint(event);
        marqueeRef.current = { pointerId: event.pointerId, start: point, current: point, additive: event.shiftKey, baseSelection: currentSelection };
        setMarqueePreview({ x: point.x, y: point.y, width: 0, height: 0 });
        if (!event.shiftKey) { setSelectedItemId(null); setSelectedItemIds([]); }
        return;
      }
      const alreadySelected = currentSelection.includes(itemId);
      if (event.shiftKey) {
        const nextSelection = alreadySelected ? currentSelection.filter(id => id !== itemId) : [...currentSelection, itemId];
        setSelectedItemIds(nextSelection);
        setSelectedItemId(nextSelection[nextSelection.length - 1] ?? null);
        if (alreadySelected) return;
      } else if (!alreadySelected) {
        setSelectedItemIds([itemId]);
        setSelectedItemId(itemId);
      } else {
        setSelectedItemIds(currentSelection);
        setSelectedItemId(itemId);
      }
      const selected = items.find(item => item.id === itemId);
      setTextEditDraft(selected?.kind === "text" ? selected.text : "");
      setTextEditMathMode(selected?.kind === "text" ? selected.mathMode ?? "plain" : "plain");
      if (selected?.kind === "stroke") {
        setStrokeEditColor(selected.color);
        setStrokeEditWidth(selected.width);
      }
      if (selected?.kind === "text") {
        setTextEditFontSize(selected.fontSize ?? canvasCssPixelsToLogical(18, canvasWidthPx, zoom));
        setTextEditColor(selected.color ?? "#f3d9a5");
      }
      if (itemId && items.some(item => item.id === itemId)) {
        const itemIds = event.shiftKey || alreadySelected
          ? currentSelection.includes(itemId) ? currentSelection : [...currentSelection, itemId]
          : [itemId];
        dragRef.current = { pointerId: event.pointerId, itemId, itemIds, start: canvasPoint(event), dx: 0, dy: 0 };
        setDragPreview({ itemId, dx: 0, dy: 0 });
        setGroupDragPreview(itemIds.length > 1 ? { itemIds, dx: 0, dy: 0 } : null);
      }
      return;
    }
    if (tool === "pan") {
      panRef.current = { pointerId: event.pointerId, start: rootPoint(event), origin: pan };
      return;
    }
    const rawPoint = tryCanvasPointFromClient(event.clientX, event.clientY);
    if (!rawPoint) return;
    const point = snapCanvasPoint(rawPoint);
    if (tool === "text") {
      setTextAnchor({ x: point.x, y: point.y });
      return;
    }
    // Use PointerEvent.timeStamp for both the start and subsequent samples.
    // Mixing it with performance.now() can create invalid elapsed times in some browsers.
    const startedAt = Number.isFinite(event.nativeEvent.timeStamp)
      ? event.nativeEvent.timeStamp
      : performance.now();
    const firstPoint = createSafeStrokePoint({
      x: point.x, y: point.y, timeStamp: startedAt, pressure: event.pointerType === "mouse" ? undefined : event.pressure,
    }, startedAt, 0);
    if (!firstPoint) return;
    const active: ActiveStroke = {
      pointerId: event.pointerId,
      id: makeId("stroke"),
      startedAt,
      pointer: pointerKind(event.pointerType),
      width: canvasCssPixelsToLogical(drawWidthPx, canvasWidthPx, zoom),
      color: drawColor,
      ...(tool === "line" ? { shape: "line" as const, startPoint: firstPoint } : {}),
      ...(tool === "ellipse" ? { shape: "ellipse" as const, constrainAspect: event.shiftKey, startPoint: firstPoint } : {}),
      ...(tool === "arrow" ? { shape: "arrow" as const, startPoint: firstPoint } : {}),
      ...(tool === "support" ? { shape: "support" as const, symbolType, startPoint: firstPoint } : {}),
      points: [firstPoint],
    };
    activeStrokeRef.current = active;
    setLiveStroke({
      id: active.id, kind: "stroke", sequence: nextInputCanvasItemSequence(items), createdAt: new Date().toISOString(),
      pointer: active.pointer, color: active.color, width: active.width, points: active.points,
      ...(active.shape ? { shape: active.shape } : {}),
      ...(active.symbolType ? { symbolType: active.symbolType } : {}),
    });
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (pointerPositionsRef.current.has(event.pointerId)) {
      pointerPositionsRef.current.set(event.pointerId, rootPoint(event));
    }
    const pinch = pinchRef.current;
    if (pinch) {
      const first = pointerPositionsRef.current.get(pinch.pointerIds[0]);
      const second = pointerPositionsRef.current.get(pinch.pointerIds[1]);
      if (first && second) {
        const next = updatePinch(pinch.start, first, second);
        setZoom(next.zoom);
        setPan(next.pan);
      }
      return;
    }
    const panning = panRef.current;
    if (panning?.pointerId === event.pointerId) {
      const current = rootPoint(event);
      setPan({ x: panning.origin.x + current.x - panning.start.x, y: panning.origin.y + current.y - panning.start.y });
      return;
    }
    const resizing = resizeRef.current;
    if (resizing?.pointerId === event.pointerId) {
      const point = canvasPoint(event);
      const dx = point.x - resizing.start.x;
      const dy = point.y - resizing.start.y;
      const radians = resizing.rotationDeg * Math.PI / 180;
      const localDx = dx * Math.cos(radians) + dy * Math.sin(radians);
      const localDy = -dx * Math.sin(radians) + dy * Math.cos(radians);
      let width = resizing.width + localDx;
      let height = resizing.height + localDy;
      if (resizing.preserveAspect) {
        const scale = 1 + (localDx + localDy) / (resizing.width + resizing.height);
        const minScale = Math.max(100 / resizing.width, 80 / resizing.height);
        const maxScale = Math.min(1400 / resizing.width, 1000 / resizing.height);
        const boundedScale = Math.max(minScale, Math.min(maxScale, scale));
        width = resizing.width * boundedScale;
        height = resizing.height * boundedScale;
      } else {
        width = Math.max(100, Math.min(1400, width));
        height = Math.max(80, Math.min(1000, height));
      }
      resizing.preview = { width, height };
      setResizePreview({ itemId: resizing.itemId, width, height });
      return;
    }
    const marquee = marqueeRef.current;
    if (marquee?.pointerId === event.pointerId) {
      const point = canvasPoint(event);
      marquee.current = point;
      setMarqueePreview({ x: Math.min(marquee.start.x, point.x), y: Math.min(marquee.start.y, point.y), width: Math.abs(point.x - marquee.start.x), height: Math.abs(point.y - marquee.start.y) });
      return;
    }
    const dragging = dragRef.current;
    if (dragging?.pointerId === event.pointerId) {
      const point = canvasPoint(event);
      dragging.dx = point.x - dragging.start.x;
      dragging.dy = point.y - dragging.start.y;
      setDragPreview({ itemId: dragging.itemId, dx: dragging.dx, dy: dragging.dy });
      if (dragging.itemIds.length > 1) setGroupDragPreview({ itemIds: dragging.itemIds, dx: dragging.dx, dy: dragging.dy });
      return;
    }
    const eraser = activeEraserRef.current;
    if (eraser?.pointerId === event.pointerId) {
      const point = tryCanvasPointFromClient(event.clientX, event.clientY);
      if (!point) return;
      const previous = eraser.points[eraser.points.length - 1];
      if (Math.hypot(point.x - previous.x, point.y - previous.y) >= 1) {
        eraser.points.push(point);
        scheduleLiveEraserRender();
      }
      return;
    }
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if ((active.shape === "line" || active.shape === "ellipse" || active.shape === "arrow" || active.shape === "support") && active.startPoint) {
      const rawPoint = tryCanvasPointFromClient(event.clientX, event.clientY);
      if (!rawPoint) return;
      const point = snapCanvasPoint(rawPoint);
      const previous = active.points[active.points.length - 1];
      const endPoint = createSafeStrokePoint({
        x: point.x, y: point.y, timeStamp: event.nativeEvent.timeStamp,
        pressure: event.pointerType === "mouse" ? undefined : event.pressure,
      }, active.startedAt, previous?.t ?? active.startPoint.t ?? 0);
      if (!endPoint) return;
      if (active.shape === "line") {
        active.points = [active.startPoint, endPoint];
      } else if (active.shape === "ellipse") {
        let endX = endPoint.x;
        let endY = endPoint.y;
        if (active.constrainAspect) {
          const dx = endX - active.startPoint.x;
          const dy = endY - active.startPoint.y;
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          endX = active.startPoint.x + (dx < 0 ? -side : side);
          endY = active.startPoint.y + (dy < 0 ? -side : side);
        }
        const centerX = (active.startPoint.x + endX) / 2;
        const centerY = (active.startPoint.y + endY) / 2;
        const radiusX = Math.abs(endX - active.startPoint.x) / 2;
        const radiusY = Math.abs(endY - active.startPoint.y) / 2;
        active.points = Array.from({ length: 49 }, (_, index) => {
          const angle = (index / 48) * Math.PI * 2;
          return { x: centerX + radiusX * Math.cos(angle), y: centerY + radiusY * Math.sin(angle), t: index };
        });
      } else if (active.shape === "support") {
        const halfWidth = Math.max(12, Math.abs(endPoint.x - active.startPoint.x));
        const baseY = Math.max(active.startPoint.y + 12, endPoint.y);
        active.points = [
          active.startPoint,
          { x: active.startPoint.x - halfWidth, y: baseY, t: 1 },
          { x: active.startPoint.x + halfWidth, y: baseY, t: 2 },
          { ...active.startPoint, t: 3 },
        ];
      } else {
        const dx = endPoint.x - active.startPoint.x;
        const dy = endPoint.y - active.startPoint.y;
        const length = Math.hypot(dx, dy);
        const headLength = Math.min(34, length * 0.35);
        const ux = length > 0 ? dx / length : 1;
        const uy = length > 0 ? dy / length : 0;
        const baseX = endPoint.x - ux * headLength * Math.cos(Math.PI / 6);
        const baseY = endPoint.y - uy * headLength * Math.cos(Math.PI / 6);
        const spread = headLength * 0.5;
        const perpendicularX = -uy;
        const perpendicularY = ux;
        const arrowPoints = [
          active.startPoint,
          endPoint,
          { x: baseX + perpendicularX * spread, y: baseY + perpendicularY * spread },
          endPoint,
          { x: baseX - perpendicularX * spread, y: baseY - perpendicularY * spread },
        ];
        active.points = arrowPoints.map((sample, index) => ({ x: sample.x, y: sample.y, t: index }));
      }
      scheduleLiveStrokeRender();
      return;
    }
    // Some WebKit builds expose getCoalescedEvents but throw when it is called
    // for synthetic/automation pointer streams. A failed optional optimization
    // must never discard the primary pointer sample or stop a freehand stroke.
    let coalescedSamples: PointerEvent[] = [];
    try {
      if (typeof event.nativeEvent.getCoalescedEvents === "function") {
        coalescedSamples = event.nativeEvent.getCoalescedEvents();
      }
    } catch {
      coalescedSamples = [];
    }
    const lastPoint = active.points[active.points.length - 1];
    // WebKit may expose coalesced samples with unusable timestamps. In that case,
    // use the parent pointer event rather than persisting a non-monotonic sequence.
    const samples = isValidCoalescedStrokeSamples(coalescedSamples, active.startedAt, lastPoint.t ?? 0)
      ? coalescedSamples
      : [event.nativeEvent];
    let appended = false;
    for (const sample of samples) {
      const rawPoint = tryCanvasPointFromClient(sample.clientX, sample.clientY);
      if (!rawPoint) continue;
      const point = snapCanvasPoint(rawPoint);
      const previous = active.points[active.points.length - 1];
      const nextPoint = createSafeStrokePoint({
        x: point.x, y: point.y, timeStamp: sample.timeStamp,
        pressure: sample.pointerType === "mouse" ? undefined : sample.pressure,
      }, active.startedAt, previous.t ?? 0);
      if (!nextPoint) continue;
      if (Math.hypot(nextPoint.x - previous.x, nextPoint.y - previous.y) < 0.8) continue;
      active.points.push(nextPoint);
      appended = true;
    }
    if (appended) scheduleLiveStrokeRender();
  }

  function clearPinchPointerTracking(pointerId: number) {
    const pinch = pinchRef.current;
    if (!pinch || !pinch.pointerIds.includes(pointerId)) return false;
    for (const id of pinch.pointerIds) pointerPositionsRef.current.delete(id);
    pinchRef.current = null;
    return true;
  }

  function discardPointerGesture(event: ReactPointerEvent<SVGSVGElement>) {
    clearPinchPointerTracking(event.pointerId);
    pointerPositionsRef.current.delete(event.pointerId);

    if (activeStrokeRef.current?.pointerId === event.pointerId) {
      activeStrokeRef.current = null;
      cancelLiveStrokeFrame();
      setLiveStroke(null);
    }
    if (activeEraserRef.current?.pointerId === event.pointerId) {
      activeEraserRef.current = null;
      if (liveEraserFrameRef.current !== null) cancelAnimationFrame(liveEraserFrameRef.current);
      liveEraserFrameRef.current = null;
      setLiveEraserPath([]);
    }
    if (panRef.current?.pointerId === event.pointerId) panRef.current = null;
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragPreview(null);
      setGroupDragPreview(null);
    }
    if (marqueeRef.current?.pointerId === event.pointerId) {
      marqueeRef.current = null;
      setMarqueePreview(null);
    }
    if (resizeRef.current?.pointerId === event.pointerId) {
      resizeRef.current = null;
      setResizePreview(null);
    }
  }

  function cancelPointer(event: ReactPointerEvent<SVGSVGElement>) {
    const active = activeStrokeRef.current;
    if (!transitionLockRef.current.isLocked()
      && active?.pointerId === event.pointerId
      && active.points.length >= 2) {
      // Preserve a meaningful partial stroke, but never synthesize an endpoint
      // for a cancelled one-point gesture.
      finishPointer(event);
      return;
    }
    discardPointerGesture(event);
  }

  function handleLostPointerCapture(event: ReactPointerEvent<SVGSVGElement>) {
    // Capture loss is not a successful pointer-up. Discard previews and stale
    // pointer tracking instead of committing an in-progress gesture.
    discardPointerGesture(event);
  }

  function finishPointer(event: ReactPointerEvent<SVGSVGElement>) {
    const wasTouchPointer = pointerPositionsRef.current.has(event.pointerId);
    pointerPositionsRef.current.delete(event.pointerId);
    const endedPinch = clearPinchPointerTracking(event.pointerId);
    if (transitionLockRef.current.isLocked()) {
      if (activeStrokeRef.current?.pointerId === event.pointerId) {
        activeStrokeRef.current = null;
        cancelLiveStrokeFrame();
        setLiveStroke(null);
      }
      if (activeEraserRef.current?.pointerId === event.pointerId) {
        activeEraserRef.current = null;
        if (liveEraserFrameRef.current !== null) cancelAnimationFrame(liveEraserFrameRef.current);
        liveEraserFrameRef.current = null;
        setLiveEraserPath([]);
      }
      if (panRef.current?.pointerId === event.pointerId) panRef.current = null;
      if (dragRef.current?.pointerId === event.pointerId) {
        dragRef.current = null;
        setDragPreview(null);
        setGroupDragPreview(null);
        marqueeRef.current = null;
        setMarqueePreview(null);
      }
      if (resizeRef.current?.pointerId === event.pointerId) {
        resizeRef.current = null;
        setResizePreview(null);
      }
      return;
    }
    if (endedPinch) return;
    if (wasTouchPointer && activeStrokeRef.current === null && !activeEraserRef.current && !panRef.current && !dragRef.current && !marqueeRef.current && !resizeRef.current) {
      return;
    }
    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null;
      return;
    }
    const resizing = resizeRef.current;
    if (resizing?.pointerId === event.pointerId) {
      const point = canvasPoint(event);
      const dx = point.x - resizing.start.x;
      const dy = point.y - resizing.start.y;
      const radians = resizing.rotationDeg * Math.PI / 180;
      const localDx = dx * Math.cos(radians) + dy * Math.sin(radians);
      const localDy = -dx * Math.sin(radians) + dy * Math.cos(radians);
      let width = resizing.width + localDx;
      let height = resizing.height + localDy;
      if (resizing.preserveAspect) {
        const scale = 1 + (localDx + localDy) / (resizing.width + resizing.height);
        const minScale = Math.max(100 / resizing.width, 80 / resizing.height);
        const maxScale = Math.min(1400 / resizing.width, 1000 / resizing.height);
        const boundedScale = Math.max(minScale, Math.min(maxScale, scale));
        width = resizing.width * boundedScale;
        height = resizing.height * boundedScale;
      } else {
        width = Math.max(100, Math.min(1400, width));
        height = Math.max(80, Math.min(1000, height));
      }
      const preview = { width, height };
      resizeRef.current = null;
      setResizePreview(null);
      if (Math.abs(preview.width - resizing.width) > 0.5 || Math.abs(preview.height - resizing.height) > 0.5) {
        revise(items.map(item => item.id === resizing.itemId && item.kind === "asset-placement"
          ? { ...item, size: preview }
          : item));
      }
      return;
    }
    const marquee = marqueeRef.current;
    if (marquee?.pointerId === event.pointerId) {
      const finalPoint = canvasPoint(event);
      marquee.current = finalPoint;
      marqueeRef.current = null;
      setMarqueePreview(null);
      const left = Math.min(marquee.start.x, marquee.current.x);
      const top = Math.min(marquee.start.y, marquee.current.y);
      const right = Math.max(marquee.start.x, marquee.current.x);
      const bottom = Math.max(marquee.start.y, marquee.current.y);
      const hitIds = items.filter(item => {
        const bounds = getSelectionBounds(item);
        return bounds.x <= right && bounds.x + bounds.width >= left && bounds.y <= bottom && bounds.y + bounds.height >= top;
      }).map(item => item.id);
      const nextSelection = marquee.additive ? [...new Set([...marquee.baseSelection, ...hitIds])] : hitIds;
      setSelectedItemIds(nextSelection);
      setSelectedItemId(nextSelection[nextSelection.length - 1] ?? null);
      return;
    }
    const dragging = dragRef.current;
    if (dragging?.pointerId === event.pointerId) {
      const finalPoint = canvasPoint(event);
      dragging.dx = finalPoint.x - dragging.start.x;
      dragging.dy = finalPoint.y - dragging.start.y;
      dragRef.current = null;
      setDragPreview(null);
      setGroupDragPreview(null);
      if (Math.hypot(dragging.dx, dragging.dy) > 0.8) {
        const movingIds = new Set(dragging.itemIds);
        revise(items.map(item => movingIds.has(item.id)
          ? moveCanvasItem(item, dragging.dx, dragging.dy)
          : item));
      }
      return;
    }
    const eraser = activeEraserRef.current;
    if (eraser?.pointerId === event.pointerId) {
      const finalPoint = tryCanvasPointFromClient(event.clientX, event.clientY);
      const previousPoint = eraser.points[eraser.points.length - 1];
      if (finalPoint && Math.hypot(finalPoint.x - previousPoint.x, finalPoint.y - previousPoint.y) >= 1) {
        eraser.points.push(finalPoint);
      }
      activeEraserRef.current = null;
      if (liveEraserFrameRef.current !== null) cancelAnimationFrame(liveEraserFrameRef.current);
      liveEraserFrameRef.current = null;
      setLiveEraserPath([]);
      let changed = false;
      const nextItems: InputCanvasItem[] = [];
      const removedAssetIds = new Set<string>();
      for (const item of items) {
        if (item.kind !== "stroke") {
          const radius = canvasCssPixelsToLogical(12, canvasWidthPx, zoom);
          if (eraserPathTouchesBounds(eraser.points, getSelectionBounds(item), radius)) {
            changed = true;
            if (item.kind === "asset-placement") removedAssetIds.add(item.assetId);
          } else nextItems.push(item);
          continue;
        }
        const radius = eraserRadiusForStroke(item);
        const segments = eraseStrokeSegments(item.points, eraser.points, radius);
        if (segments.length === 1 && segments[0].length === item.points.length
          && segments[0].every((point, index) => point.x === item.points[index].x && point.y === item.points[index].y)) {
          nextItems.push(item);
          continue;
        }
        changed = true;
        segments.forEach((points, index) => {
          if (points.length < 2) return;
          nextItems.push({ ...item, id: index === 0 ? item.id : makeId("stroke"),
            sequence: item.sequence, points });
        });
      }
      if (changed) {
        // Re-sequence every surviving item after erasing. New fragments can otherwise
        // collide with sequence values belonging to items processed later in the loop.
        let nextSequence = nextInputCanvasItemSequence(items);
        nextItems.forEach((item, index) => {
          nextItems[index] = { ...item, sequence: nextSequence++ };
        });
        const nextAssets = (document?.assets ?? []).filter(asset =>
          !removedAssetIds.has(asset.id) || nextItems.some(item => item.kind === "asset-placement" && item.assetId === asset.id));
        revise(nextItems, nextAssets);
        const remainingIds = new Set(nextItems.map(item => item.id));
        setSelectedItemIds(current => current.filter(id => remainingIds.has(id)));
        setSelectedItemId(current => current && remainingIds.has(current) ? current : null);
      }
      return;
    }
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    cancelLiveStrokeFrame();
    activeStrokeRef.current = null;
    setLiveStroke(null);
    if ((active.shape === "line" || active.shape === "ellipse" || active.shape === "arrow" || active.shape === "support") && active.points.length < 2) return;
    if (active.shape === "support") {
      const xs = active.points.map(point => point.x);
      const ys = active.points.map(point => point.y);
      const symbol: InputSymbolItem = {
        id: makeId("symbol"),
        kind: "symbol",
        sequence: nextInputCanvasItemSequence(items),
        createdAt: new Date().toISOString(),
        symbolType: active.symbolType ?? "support-pinned",
        position: { x: Math.min(...xs), y: Math.min(...ys) },
        size: { width: Math.max(24, Math.max(...xs) - Math.min(...xs)), height: Math.max(24, Math.max(...ys) - Math.min(...ys)) },
        rotationDeg: 0,
        color: active.color,
      };
      revise([...items, symbol]);
      return;
    }
    if (active.points.length < 2) {
      const point = active.points[0];
      active.points.push({ ...point, x: point.x + 0.5, t: (point.t ?? 0) + 1 });
    }
    const stroke: InputStrokeItem = {
      id: active.id, kind: "stroke", sequence: nextInputCanvasItemSequence(items), createdAt: new Date().toISOString(),
      pointer: active.pointer, color: active.color, width: active.width,
      // Elapsed time is used transiently to validate pointer samples; static canvas
      // geometry does not need it persisted in every point.
      points: active.points.map(point => {
        const storedPoint = { ...point };
        delete storedPoint.t;
        return storedPoint;
      }),
    };
    revise([...items, stroke]);
  }

  function addText() {
    if (transitionLockRef.current.isLocked() || !textAnchor || !textDraft.trim()) return;
    const textItem: InputCanvasItem = {
      id: makeId("text"), kind: "text", sequence: nextInputCanvasItemSequence(items), createdAt: new Date().toISOString(),
      position: textAnchor, text: textDraft.trim(),
      ...(textMathMode === "latex" ? { mathMode: "latex" as const } : {}),
      fontSize: canvasCssPixelsToLogical(textFontSizePx, canvasWidthPx, zoom), color: textColor,
    };
    revise([...items, textItem]);
    setTextDraft("");
    setTextAnchor(null);
    setTool("draw");
  }

  function editSelectedText() {
    if (transitionLockRef.current.isLocked() || !document || !selectedItem || selectedItem.kind !== "text" || !textEditDraft.trim()) return;
    revise(items.map(item => item.id === selectedItem.id && item.kind === "text"
      ? { ...item, text: textEditDraft.trim(), mathMode: textEditMathMode === "latex" ? "latex" as const : undefined,
        fontSize: textEditFontSize, color: /^#[0-9a-f]{6}$/i.test(textEditColor) ? textEditColor : item.color }
      : item));
  }

  function editSelectedStroke() {
    if (transitionLockRef.current.isLocked() || !document || !selectedItem || selectedItem.kind !== "stroke") return;
    const color = /^#[0-9a-f]{6}$/i.test(strokeEditColor) ? strokeEditColor : selectedItem.color;
    const width = Number.isFinite(strokeEditWidth) ? Math.max(0.8, Math.min(80, strokeEditWidth)) : selectedItem.width;
    if (color === selectedItem.color && Math.abs(width - selectedItem.width) < 0.01) return;
    revise(items.map(item => item.id === selectedItem.id && item.kind === "stroke"
      ? { ...item, color, width }
      : item));
  }

  function rotateSelectedItems(degrees: 90 | -90) {
    if (transitionLockRef.current.isLocked() || !document) return;
    const ids = new Set([...selectedItemIds, ...(selectedItemId ? [selectedItemId] : [])]);
    const chosen = items.filter(item => ids.has(item.id));
    if (chosen.length === 0) return;
    const bounds = chosen.map(getSelectionBounds);
    const center = {
      x: (Math.min(...bounds.map(box => box.x)) + Math.max(...bounds.map(box => box.x + box.width))) / 2,
      y: (Math.min(...bounds.map(box => box.y)) + Math.max(...bounds.map(box => box.y + box.height))) / 2,
    };
    const radians = degrees * Math.PI / 180;
    const rotatePoint = (point: CanvasPoint): CanvasPoint => {
      const dx = point.x - center.x; const dy = point.y - center.y;
      return { x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians), y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians) };
    };
    const selected = new Set(ids);
    revise(items.map(item => {
      if (!selected.has(item.id)) return item;
      if (item.kind === "stroke") return { ...item, points: item.points.map(point => ({ ...point, ...rotatePoint(point) })) };
      if (item.kind === "text") return { ...item, position: rotatePoint(item.position), rotationDeg: ((item.rotationDeg ?? 0) + degrees + 360) % 360 };
      const itemCenter = { x: item.position.x + item.size.width / 2, y: item.position.y + item.size.height / 2 };
      const rotatedCenter = rotatePoint(itemCenter);
      return { ...item, position: { x: rotatedCenter.x - item.size.width / 2, y: rotatedCenter.y - item.size.height / 2 }, rotationDeg: (item.rotationDeg + degrees + 360) % 360 };
    }));
  }
  function deleteSelectedItem() {
    if (transitionLockRef.current.isLocked() || !document) return;
    // Include the primary selection even if it is temporarily absent from the
    // multi-selection array.
    const selectedIds = new Set([
      ...selectedItemIds,
      ...(selectedItemId ? [selectedItemId] : []),
    ]);
    if (selectedIds.size === 0) return;

    const removedItems = items.filter(item => selectedIds.has(item.id));
    if (removedItems.length === 0) return;
    const nextItems = items.filter(item => !selectedIds.has(item.id));
    const removedAssetIds = new Set(
      removedItems.flatMap(item => item.kind === "asset-placement" ? [item.assetId] : []),
    );
    const nextAssets = document.assets.filter(asset =>
      !removedAssetIds.has(asset.id)
      || nextItems.some(item => item.kind === "asset-placement" && item.assetId === asset.id),
    );

    // Keep binary Blobs in memory so Undo can restore deleted attachments.
    revise(nextItems, nextAssets);
    setSelectedItemId(null);
    setSelectedItemIds([]);
    setTextEditDraft("");
  }
  function copySelectedItems() {
    const ids = new Set([...selectedItemIds, ...(selectedItemId ? [selectedItemId] : [])]);
    copiedItemsRef.current = items.filter(item => ids.has(item.id));
    setCopiedItemCount(copiedItemsRef.current.length);
  }

  function pasteCopiedItems() {
    if (transitionLockRef.current.isLocked() || copiedItemsRef.current.length === 0) return;
    const nextItems: InputCanvasItem[] = [];
    let sequence = nextInputCanvasItemSequence(items);
    const createdAt = new Date().toISOString();
    for (const source of copiedItemsRef.current) {
      if (source.kind === "asset-placement" && !document?.assets.some(asset => asset.id === source.assetId)) continue;
      const moved = moveCanvasItem(source, 24, 24);
      nextItems.push({ ...moved, id: makeId("item"), sequence: sequence++, createdAt } as InputCanvasItem);
    }
    if (nextItems.length === 0) return;
    revise([...items, ...nextItems]);
    const ids = nextItems.map(item => item.id);
    setSelectedItemIds(ids);
    setSelectedItemId(ids[ids.length - 1]);
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>, acquisition: InputAssetReference["acquisition"]) {
    if (transitionLockRef.current.isLocked()) return;
    const importWorkspaceId = latestDocumentRef.current?.metadata.id ?? null;
    activeFileImportsRef.current += 1;
    const importStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
    const input = event.currentTarget;
    const selectedFiles = Array.from(input.files ?? []);
    traceInputAutosave("file-import.begin", "start", {
      fileCount: selectedFiles.length, totalBytes: selectedFiles.reduce((n, file) => n + file.size, 0),
      activeImports: activeFileImportsRef.current, acquisition,
    });
    // Snapshot browser File bytes before clearing the input. Some browsers keep
    // file-picker-backed Blob handles tied to the input's temporary file entry;
    // retaining that File object can later make arrayBuffer() fail with NotFoundError
    // during IndexedDB persistence or after a reload.
    const fileErrors: string[] = [];
    const acceptedFiles = selectedFiles.filter(file => {
      if (file.size > MAX_FILE_BYTES) {
        fileErrors.push(`فایل «${file.name}» بزرگ‌تر از سقف ۳۰ مگابایت است و اضافه نشد.`);
        return false;
      }
      return true;
    });
    if (acceptedFiles.length === 0) {
      input.value = "";
      setError(fileErrors.join(" "));
      return;
    }
    const incomingBytes = acceptedFiles.reduce((total, file) => total + file.size, 0);
    traceInputAutosave("file-import.storage-preflight", "start", { incomingBytes, fileCount: acceptedFiles.length });
    const storageStatus = await inspectInputStorage();
    traceInputAutosave("file-import.storage-preflight", "complete", {
      incomingBytes, usageBytes: storageStatus.usageBytes, quotaBytes: storageStatus.quotaBytes, fileCount: acceptedFiles.length,
    });
    if (storageStatus.usageBytes !== null && storageStatus.quotaBytes !== null) {
      const estimatedAvailable = Math.max(0, storageStatus.quotaBytes - storageStatus.usageBytes);
      if (incomingBytes > estimatedAvailable) {
        input.value = "";
        setError(`حجم فایل‌های انتخاب‌شده از فضای باقی‌مانده تخمینی بیشتر است. فایل‌ها اضافه نشدند؛ ابتدا نسخه پشتیبان تهیه کنید یا فضای دستگاه را آزاد کنید. هیچ داده‌ای حذف نشده است.`);
        return;
      }
    }
    let files: Array<{ file: File; blob: Blob }> = [];
    try {
      traceInputAutosave("file-import.snapshot-blob", "start", { fileCount: acceptedFiles.length, totalBytes: incomingBytes });
      // File is already an immutable Blob snapshot. Wrap it only to normalize
      // MIME metadata (not to materialize another full-size ArrayBuffer on mobile).
      for (const file of acceptedFiles) {
        const isHeicFile = /\.(heic|heif)$/i.test(file.name);
        const inferredType = isHeicFile ? "image/heic" : file.type
          || (/\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream");
        // Keep the original File object when its MIME metadata is already
        // correct. This avoids even a lightweight wrapper allocation and
        // preserves name/lastModified for the durable asset record.
        const blob = file.type === inferredType
          ? file
          : new Blob([file], { type: inferredType });
        files.push({ file, blob });
      }
      traceInputAutosave("file-import.snapshot-blob", "complete", {
        fileCount: files.length, blobCount: files.length,
        totalBytes: files.reduce((n, entry) => n + entry.blob.size, 0),
      });
    } catch (cause) {
      traceInputAutosave("file-import.snapshot-blob", "error", {
        errorName: cause instanceof Error ? cause.name : "UnknownError",
        errorMessage: cause instanceof Error ? cause.message : String(cause),
      });
      input.value = "";
      setError([...fileErrors, "آماده‌سازی یکی از فایل‌های انتخاب‌شده ممکن نشد؛ فایل‌ها اضافه نشدند."].join(" "));
      return;
    }
    input.value = "";
    if (!document || files.length === 0) return;
    const preparedAssets: Array<{ asset: InputAssetReference; blob: Blob; size: { width: number; height: number } }> = [];
    for (const { file, blob } of files) {
      const isImage = file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name);
      let size = isImage ? { width: 430, height: 300 } : { width: 310, height: 390 };
      const id = makeId("asset");
      const createdAt = new Date().toISOString();
      const asset: InputAssetReference = {
        id,
        fileName: file.name || "untitled",
        mimeType: /\.(heic|heif)$/i.test(file.name) ? "image/heic" : file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream"),
        sizeBytes: file.size,
        acquisition,
        createdAt,
      };
      if (isImage) {
        try {
          const decoded = await decodeImageDimensionsWithHeicFallback(blob);
          asset.pixelSize = { width: decoded.width, height: decoded.height };
          const scale = Math.min(1, 430 / decoded.width, 300 / decoded.height);
          size = { width: Math.max(1, decoded.width * scale), height: Math.max(1, decoded.height * scale) };
          decoded.close();
        } catch { /* The original image remains attached even when dimensions cannot be read. */ }
      }
      preparedAssets.push({ asset, blob, size });
    }
    // Read the latest editor snapshot after every asynchronous decode. Drawing
    // performed while createImageBitmap is pending must remain in the document.
    const latestEditorState = editorStateRef.current;
    const latestDocument = latestEditorState ? getInputWorkspaceEditorDocument(latestEditorState) : null;
    if (!latestDocument || latestDocument.schemaVersion !== 1) return;
    if (latestDocument.metadata.id !== importWorkspaceId) {
      setError("فضای ورودی هنگام افزودن فایل تغییر کرد؛ فایل‌ها به فضای دیگری منتقل نشدند.");
      return;
    }
    const nextAssets = [...latestDocument.assets];
    const nextItems = [...latestDocument.items];
    const nextBlobs = new Map(latestBlobsRef.current);
    const visibleBounds = getVisibleCanvasBounds();
    for (const { asset, blob, size } of preparedAssets) {
      const occupiedPlacements = nextItems.filter((item): item is Extract<InputCanvasItem, { kind: "asset-placement" }> =>
        item.kind === "asset-placement");
      const position = findNextAssetPlacement(occupiedPlacements, size, visibleBounds);
      if (!position) {
        fileErrors.push(`برای فایل «${asset.fileName}» فضای خالی کافی روی بوم نیست؛ فایل اضافه نشد. جابه‌جا یا حذف‌کردن یک پیوست، فضای لازم را آزاد می‌کند.`);
        continue;
      }
      nextAssets.push(asset);
      nextBlobs.set(asset.id, blob);
      nextItems.push({
        id: makeId("placement"), kind: "asset-placement", sequence: nextInputCanvasItemSequence(nextItems),
        createdAt: asset.createdAt, assetId: asset.id, position, size, rotationDeg: 0,
      });
    }
    commitBlobs(nextBlobs);
    revise(nextItems, nextAssets);
    setError(fileErrors.join(" "));
    } finally {
      activeFileImportsRef.current = Math.max(0, activeFileImportsRef.current - 1);
      traceInputAutosave("file-import.finish", "complete", {
        durationMs: Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - importStartedAt) * 100) / 100,
        activeImports: activeFileImportsRef.current, latestRevisionId: latestRevisionIdRef.current,
        blobCount: latestBlobsRef.current.size,
      });
    }
  }

  function removeAsset(assetId: string) {
    if (transitionLockRef.current.isLocked() || !document) return;
    // Keep the Blob in memory so Undo can restore the asset placement without data loss.
    // The IndexedDB save boundary prunes the stored binary when it is absent from the document.
    revise(items.filter(item => item.kind !== "asset-placement" || item.assetId !== assetId),
      document.assets.filter(asset => asset.id !== assetId));
  }

  async function handleBackAfterFlush() {
    const releaseTransition = acquireTransitionLock();
    if (!releaseTransition) {
      setError("یک عملیات ویرایش یا ورود فایل هنوز در حال انجام است؛ پس از پایان آن دوباره بازگشت را انتخاب کنید.");
      return;
    }
    try {
      await flushPendingSave();
      setSaveState("saved");
      setError("");
      releaseTransition();
      onBack();
    } catch (cause) {
      setSaveState("error");
      setError(cause instanceof Error ? cause.message : "ذخیرهٔ تغییرات پیش از خروج انجام نشد.");
    } finally {
      releaseTransition();
    }
  }

  function handleBackWithoutSave() {
    if (!window.confirm("تغییراتی که هنوز ذخیره نشده‌اند از بین می‌روند. بدون تلاش برای ذخیره از این صفحه خارج شوید؟")) return;
    const releaseTransition = acquireTransitionLock();
    if (!releaseTransition) {
      setError("یک عملیات ویرایش یا ورود فایل هنوز در حال انجام است؛ پس از پایان آن دوباره تلاش کنید.");
      return;
    }
    skipUnmountFlushRef.current = true;
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }
    releaseTransition();
    onBack();
  }

  const statusLabel = saveState === "loading" ? "در حال بارگذاری" : saveState === "saving" ? "در حال ذخیره" : saveState === "error" ? "ذخیره ناموفق" : "ذخیره‌شده روی دستگاه";

  if (loadStatus === "error") {
    return (
      <main className="input-loading input-load-error">
        <section role="alert" className="input-load-error-card">
          <strong>بازیابی اطلاعات قبلی انجام نشد</strong>
          <p>{error || "فضای ذخیره‌سازی دستگاه در دسترس نیست."}</p>
          <p>برای جلوگیری از جایگزین‌شدن اطلاعات قبلی، صفحه ویرایش تا زمان بازیابی موفق متوقف شده است. هیچ فضای خالی به‌جای پروژه ذخیره نمی‌شود.</p>
          <div>
            <button type="button" onClick={() => { setError(""); setLoadAttempt(current => current + 1); }}>تلاش دوباره</button>
            <button type="button" className="input-load-back" onClick={onBack}>بازگشت</button>
          </div>
        </section>
      </main>
    );
  }
  if (!document || loadStatus === "loading") {
    return <main className="input-loading"><span className="input-spinner" /> در حال آماده‌سازی فضای ورودی…</main>;
  }

  if (editorState?.mode === "v2") {
    const v2Document = editorState.history.present;
    const v2ItemById = new Map(v2Document.items.map(item => [item.id, item]));
    const v2AssetById = new Map(v2Document.assets.map(asset => [asset.id, asset]));
    const displayItems = [...v2Document.zOrder].reverse()
      .map(itemId => v2ItemById.get(itemId))
      .filter((item): item is InputCanvasItem => item !== undefined);
    const activeGroup = v2Document.groups.find(group => group.id === v2SelectedGroupId) ?? v2Document.groups[0] ?? null;
    const activeMemberships = activeGroup
      ? v2Document.groupMemberships.filter(membership => membership.groupId === activeGroup.id)
      : [];
    const activeGroupHasSpatialReferences = activeGroup ? v2Document.spatialRelationships.some(relationship =>
      (relationship.from.kind === "group" && relationship.from.id === activeGroup.id)
      || (relationship.to.kind === "group" && relationship.to.id === activeGroup.id)) : false;
    const activeGroupHasProvenanceReferences = activeGroup ? v2Document.provenance.some(record =>
      (record.entity.kind === "group" && record.entity.id === activeGroup.id)
      || (record.source.kind === "group" && record.source.id === activeGroup.id)) : false;
    const activeGroupIsReferenced = activeGroupHasSpatialReferences || activeGroupHasProvenanceReferences;
    const sourceImageAssets = v2Document.assets.filter(asset => asset.mimeType.startsWith("image/"));
    const sourcePdfAssets = v2Document.assets.filter(asset => asset.mimeType === "application/pdf");
    const selectedPdfAsset = sourcePdfAssets.find(asset => asset.id === v2SelectedPdfAssetId) ?? sourcePdfAssets[0] ?? null;
    const selectedSourceAsset = sourceImageAssets.find(asset => asset.id === v2SelectedSourceAssetId)
      ?? sourceImageAssets[0] ?? null;
    const selectedSourceFrame = selectedSourceAsset?.pixelSize ?? null;
    const selectedSourceImageUrl = selectedSourceAsset
      ? assetPreviewUrls.get(selectedSourceAsset.id)?.url ?? assetUrls.get(selectedSourceAsset.id)
      : undefined;
    const sourceRegionsForAsset = selectedSourceAsset
      ? v2Document.sourceRegions.filter(region => region.assetId === selectedSourceAsset.id)
      : [];
    const selectedSourceRegion = sourceRegionsForAsset.find(region => region.id === v2SelectedSourceRegionId) ?? null;
    const selectedSourceRegionIsReferenced = selectedSourceRegion
      ? v2Document.spatialRelationships.some(relationship =>
        (relationship.from.kind === "source-region" && relationship.from.id === selectedSourceRegion.id)
        || (relationship.to.kind === "source-region" && relationship.to.id === selectedSourceRegion.id))
        || v2Document.provenance.some(record =>
          (record.entity.kind === "source-region" && record.entity.id === selectedSourceRegion.id)
          || (record.source.kind === "source-region" && record.source.id === selectedSourceRegion.id))
      : false;
    const itemLabel = (itemId: string) => {
      const item = v2ItemById.get(itemId);
      if (!item) return itemId;
      return item.kind === "text" ? item.text.slice(0, 48)
        : item.kind === "asset-placement" ? v2AssetById.get(item.assetId)?.fileName ?? "فایل پیوست"
        : item.kind === "stroke" ? "دست‌خط یا ترسیم"
        : item.kind === "symbol" ? ({ "support-pinned": "تکیه‌گاه مفصلی", "support-fixed": "تکیه‌گاه گیردار", "support-roller": "تکیه‌گاه غلتکی", "load-force": "نیروی متمرکز", "load-moment": "گشتاور" }[item.symbolType])
        : "جزء ورودی";
    };
    return (
      <main className="input-loading input-v2-shell" aria-busy={transitionLocked}>
        <section className="input-load-error-card input-v2-card" aria-label="فضای ورودی نسخه دوم">
          <strong>پروژه با ساختار نسخهٔ ۲ بازیابی شد</strong>
          <p>{v2Document.metadata.title}</p>
          <p>اطلاعات پروژه بدون مهاجرت یا بازنویسی بارگذاری شده‌اند. ترتیب لایه‌ها، گروه‌بندی اجزا، ناحیه‌های منبع تصویر و واگرد/ازنو فعال‌اند؛ روابط مکانی هنوز غیرفعال‌اند.</p>
          <p>{v2Document.items.length} جزء روی صفحه · {v2Document.assets.length} فایل و تصویر پیوست</p>
          <div className="input-source-actions">
            <button type="button" onClick={() => void createNewWorkspace()} disabled={transitionLocked}><FilePlus2 size={16} /> مسئله جدید</button>
            <button type="button" onClick={renameWorkspace} disabled={transitionLocked}>تغییر نام</button>
            <button type="button" onClick={clearCanvas} disabled={transitionLocked}>پاک‌کردن بوم</button>
            <button type="button" onClick={() => void exportInputWorkspaceBackup()} disabled={loadStatus !== "ready" || transitionLocked}>
              <Download size={16} /> پشتیبان‌گیری
            </button>
            <button type="button" onClick={() => backupInputRef.current?.click()} disabled={loadStatus !== "ready" || transitionLocked}>
              <Upload size={16} /> بازیابی پشتیبان
            </button>
            <input ref={backupInputRef} type="file" accept=".civinput,application/octet-stream" className="input-hidden" onChange={event => void importInputWorkspaceBackup(event)} />
          </div>
          <div className="input-v2-toolbar" aria-label="ابزارهای تاریخچه نسخه دوم">
            <button type="button" onClick={undoV2} disabled={transitionLocked || editorState.history.past.length === 0}>واگرد</button>
            <button type="button" onClick={redoV2} disabled={transitionLocked || editorState.history.future.length === 0}>ازنو</button>
            <span className="input-history-hint" title="تاریخچه واگرد و ازنو حداکثر ۴۰ مرحله است و فقط تا زمان بازبودن همین صفحه در حافظه می‌ماند.">تاریخچه موقت · ۴۰ مرحله</span>
            <span className={`input-save-state ${saveState}`} role="status"
              data-revision-id={document?.revision.id ?? ""}
              data-stored-revision-id={persistenceRef.current?.getExpectedStoredRevisionId() ?? ""}>{statusLabel}</span>
          </div>
          <section className="input-v2-canvas-section" aria-label="نمای بوم نسخه دوم">
            <h2 className="input-v2-section-title">نمای بوم و ترتیب لایه‌ها</h2>
            <p className="input-v2-help">این نمایش از داده‌های ذخیره‌شده V2 و ترتیب z-order استفاده می‌کند. در این مرحله نمایش بوم فقط‌خواندنی است؛ داده‌ها یا مختصات با بازکردن پروژه تغییر نمی‌کنند.</p>
            <svg className="input-v2-canvas" viewBox="0 0 1600 1000" role="img" aria-label="نمایش اجزای بوم نسخه دوم">
              <rect x="0" y="0" width="1600" height="1000" fill="#111d27" />
              <defs>
                <pattern id="input-v2-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#30414d" strokeWidth="1" opacity=".45" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="1600" height="1000" fill="url(#input-v2-grid)" />
              {v2Document.zOrder.map(itemId => v2ItemById.get(itemId)).filter((item): item is InputCanvasItem => item !== undefined).map(item => {
                if (item.kind === "stroke") {
                  return <path key={item.id} data-v2-canvas-item={item.id} d={strokePath(item.points)} fill="none" stroke={item.color}
                    strokeWidth={item.width} strokeLinecap="round" strokeLinejoin="round" />;
                }
                if (item.kind === "text") {
                  const fontSize = item.fontSize ?? 28;
                  if (item.mathMode === "latex") {
                    return <g key={item.id} data-v2-canvas-item={item.id}
                      transform={`rotate(${item.rotationDeg ?? 0} ${item.position.x} ${item.position.y})`}>
                      <InputLatexSvgText source={item.text} x={item.position.x} y={item.position.y - fontSize * 1.2}
                        fontSize={fontSize} color={item.color ?? "#f3d9a5"} />
                    </g>;
                  }
                  return <text key={item.id} data-v2-canvas-item={item.id} x={item.position.x} y={item.position.y}
                    fill={item.color ?? "#f3d9a5"} fontSize={fontSize} direction={getTextDirection(item.text)} unicodeBidi="plaintext"
                    transform={`rotate(${item.rotationDeg ?? 0} ${item.position.x} ${item.position.y})`}>
                    {item.text.split(/\r?\n/).map((line, index) => <tspan key={index} x={item.position.x} dy={index === 0 ? 0 : fontSize * 1.2}>{line || " "}</tspan>)}
                  </text>;
                }
                if (item.kind === "symbol") {
                  const geometry = getCachedEngineeringSymbolGeometry(item);
                  return <g key={item.id} data-v2-canvas-item={item.id}
                    transform={`translate(${item.position.x + item.size.width / 2} ${item.position.y + item.size.height / 2}) rotate(${item.rotationDeg}) translate(${-item.size.width / 2} ${-item.size.height / 2})`}>
                    {geometry.paths.map((path, index) => <path key={index} d={path} fill="none" stroke={item.color ?? "#e5c28a"} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
                    {geometry.circles.map((circle, index) => <circle key={index} {...circle} fill="none" stroke={item.color ?? "#e5c28a"} strokeWidth="3" />)}
                  </g>;
                }
                const asset = v2AssetById.get(item.assetId);
                const imageUrl = asset ? assetPreviewUrls.get(asset.id)?.url ?? assetUrls.get(asset.id) : undefined;
                if (asset && (asset.mimeType.startsWith("image/") || asset.mimeType === "application/pdf") && imageUrl && !failedImagePreviewIds.has(asset.id)) {
                  return <g key={item.id} data-v2-canvas-item={item.id} transform={`translate(${item.position.x + item.size.width / 2} ${item.position.y + item.size.height / 2}) rotate(${item.rotationDeg}) translate(${-item.size.width / 2} ${-item.size.height / 2})`}>
                    <rect width={item.size.width} height={item.size.height} fill="#172832" stroke="#5b7a78" strokeWidth="2" />
                    <image href={imageUrl} x="0" y="0" width={item.size.width} height={item.size.height} preserveAspectRatio="xMidYMid meet" />
                  </g>;
                }
                return <g key={item.id} data-v2-canvas-item={item.id} transform={`translate(${item.position.x + item.size.width / 2} ${item.position.y + item.size.height / 2}) rotate(${item.rotationDeg}) translate(${-item.size.width / 2} ${-item.size.height / 2})`}>
                  <rect width={item.size.width} height={item.size.height} rx="8" fill="#1b2b37" stroke="#55716e" strokeWidth="2" />
                  <text x="12" y="28" fill="#a5d6ca" fontSize="18">{asset?.mimeType === "application/pdf" ? "PDF" : "ATTACHMENT"}</text>
                  <text x="12" y="56" fill="#d5e0e5" fontSize="14">{asset?.fileName ?? "فایل پیوست"}</text>
                </g>;
              })}
            </svg>
          </section>
          <h2 className="input-v2-section-title">اجزای صفحه و انتخاب برای گروه‌بندی</h2>
          <p className="input-v2-help">یک جزء می‌تواند هم‌زمان عضو چند گروه باشد. انتخاب اجزا فقط عضویت سازمانی ایجاد می‌کند و معنای مهندسی یا اتصال به بار و تکیه‌گاه ندارد.</p>
          <ol className="input-v2-layer-list" aria-label="ترتیب لایه‌ها">
            {displayItems.map(item => {
              const index = v2Document.zOrder.indexOf(item.id);
              const label = itemLabel(item.id);
              const selected = v2SelectedItemIds.includes(item.id);
              const membershipCount = v2Document.groupMemberships.filter(membership => membership.itemId === item.id).length;
              return (
                <li key={item.id} data-testid={`v2-layer-row-${item.id}`} data-z-order-index={index}>
                  <label className="input-v2-item-select">
                    <input type="checkbox" aria-label={`انتخاب ${itemLabel(item.id)} برای گروه`}
                      checked={selected} disabled={transitionLocked}
                      onChange={event => toggleV2ItemSelection(item.id, event.target.checked)} />
                    <span>انتخاب</span>
                  </label>
                  <span className="input-v2-layer-index">{index + 1}</span>
                  <span className="input-v2-layer-label">{label}<small>{membershipCount} عضویت گروهی</small></span>
                  <button type="button" onClick={() => moveV2Layer(item.id, 1)}
                    aria-label={`بردن ${itemLabel(item.id)} به جلو`} disabled={transitionLocked || index === v2Document.zOrder.length - 1}>جلوتر</button>
                  <button type="button" onClick={() => moveV2Layer(item.id, -1)}
                    aria-label={`بردن ${itemLabel(item.id)} به عقب`} disabled={transitionLocked || index === 0}>عقب‌تر</button>
                </li>
              );
            })}
          </ol>
          <section className="input-v2-source-regions" aria-label="مدیریت ناحیه‌های منبع">
            <h2 className="input-v2-section-title">ناحیه‌های منبع تصاویر</h2>
            <p className="input-v2-help">محدوده‌ها روی تصویر اصلی تعریف می‌شوند و مختصاتشان مستقل از اندازهٔ نمایش، بزرگ‌نمایی و پیش‌نمایش ذخیره می‌شود. این ناحیه‌ها هنوز معنای مهندسی یا اتصال به بار و تکیه‌گاه ندارند.</p>
            {sourceImageAssets.length > 0 ? (
              <>
                <label className="input-v2-source-label" htmlFor="v2-source-asset">تصویر مرجع</label>
                <select id="v2-source-asset" aria-label="تصویر مرجع"
                  value={selectedSourceAsset?.id ?? ""}
                  disabled={transitionLocked}
                  onChange={event => {
                    setV2SelectedSourceAssetId(event.target.value);
                    setV2SelectedSourceRegionId(null);
                    setV2SourceRegionDraft([]);
                    sourceRegionVertexDragRef.current = null;
                  }}>
                  {sourceImageAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.fileName}</option>)}
                </select>
                {selectedSourceAsset && selectedSourceFrame && selectedSourceImageUrl ? (
                  <>
                    <div className="input-v2-source-frame">
                      <svg ref={sourceRegionSvgRef} data-testid="v2-source-region-canvas"
                        viewBox={`0 0 ${selectedSourceFrame.width} ${selectedSourceFrame.height}`}
                        role="img" aria-label="تصویر مرجع و محدوده‌های منبع"
                        onPointerDown={event => handleSourceRegionPointerDown(event, selectedSourceFrame.width, selectedSourceFrame.height)}
                        onPointerMove={event => handleSourceRegionPointerMove(event, selectedSourceFrame.width, selectedSourceFrame.height)}
                        onPointerUp={handleSourceRegionPointerUp}
                        onPointerCancel={cancelSourceRegionVertexDrag}
                        onLostPointerCapture={cancelSourceRegionVertexDrag}>
                        <image href={selectedSourceImageUrl} x="0" y="0"
                          width={selectedSourceFrame.width} height={selectedSourceFrame.height}
                          preserveAspectRatio="none" />
                        {sourceRegionsForAsset.filter(region => region.id !== v2SelectedSourceRegionId).map(region => (
                          <polygon key={region.id} data-testid={`v2-source-region-${region.id}`}
                            points={region.polygon.map(point => `${point.u * selectedSourceFrame.width},${point.v * selectedSourceFrame.height}`).join(" ")}
                            fill="#66d6b5" fillOpacity="0.16" stroke="#55c8a8"
                            strokeWidth={Math.max(selectedSourceFrame.width, selectedSourceFrame.height) * 0.004}
                            vectorEffect="non-scaling-stroke" />
                        ))}
                        {v2SourceRegionDraft.length >= 2 && (
                          <polyline data-testid="v2-source-region-draft"
                            points={v2SourceRegionDraft.map(point => `${point.u * selectedSourceFrame.width},${point.v * selectedSourceFrame.height}`).join(" ")}
                            fill={v2SourceRegionDraft.length >= 3 ? "#f2c879" : "none"}
                            fillOpacity="0.16" stroke="#f2c879" strokeWidth={Math.max(selectedSourceFrame.width, selectedSourceFrame.height) * 0.005}
                            vectorEffect="non-scaling-stroke" />
                        )}
                        {v2SourceRegionDraft.map((point, index) => (
                          <circle key={index} data-source-region-vertex={index}
                            cx={point.u * selectedSourceFrame.width} cy={point.v * selectedSourceFrame.height}
                            r={Math.max(selectedSourceFrame.width, selectedSourceFrame.height) * 0.012}
                            fill="#ffe1a0" stroke="#172832" strokeWidth={Math.max(selectedSourceFrame.width, selectedSourceFrame.height) * 0.004}
                            vectorEffect="non-scaling-stroke" />
                        ))}
                      </svg>
                    </div>
                    <p className="input-v2-help">{selectedSourceFrame.width} × {selectedSourceFrame.height} پیکسل اصلی · {sourceRegionsForAsset.length} ناحیهٔ ذخیره‌شده</p>
                    <div className="input-v2-source-region-list" aria-label="فهرست ناحیه‌های این تصویر">
                      {sourceRegionsForAsset.map((region, index) => (
                        <button type="button" key={region.id}
                          className={selectedSourceRegion?.id === region.id ? "selected" : ""}
                          aria-pressed={selectedSourceRegion?.id === region.id}
                          onClick={() => {
                            setV2SelectedSourceRegionId(region.id);
                            setV2SourceRegionDraft(region.polygon.map(point => ({ ...point })));
                          }} disabled={transitionLocked}>
                          ناحیه {index + 1} · ویرایش
                        </button>
                      ))}
                    </div>
                    <div className="input-v2-source-actions">
                      <button type="button" onClick={() => {
                        setV2SelectedSourceRegionId(null);
                        setV2SourceRegionDraft([]);
                        setError("");
                      }} disabled={transitionLocked}>ناحیهٔ جدید</button>
                      <button type="button" onClick={() => setV2SourceRegionDraft([])}
                        disabled={transitionLocked || v2SourceRegionDraft.length === 0}>پاک‌کردن رسم</button>
                      <button type="button" onClick={() => setV2SourceRegionDraft(current => current.slice(0, -1))}
                        disabled={transitionLocked || v2SourceRegionDraft.length === 0}>حذف آخرین رأس</button>
                      <button type="button" onClick={() => void saveV2SourceRegion()}
                        disabled={transitionLocked || v2SourceRegionDraft.length < 3}>
                        {selectedSourceRegion ? "ذخیره تغییرات ناحیه" : "ذخیره ناحیه جدید"}
                      </button>
                      {selectedSourceRegion && (
                        <button type="button" className="input-v2-source-delete"
                          onClick={() => void deleteV2SourceRegion(selectedSourceRegion.id)}
                          disabled={transitionLocked || selectedSourceRegionIsReferenced}>حذف ناحیه</button>
                      )}
                    </div>
                    {selectedSourceRegionIsReferenced && <p className="input-v2-warning">این ناحیه به رابطهٔ مکانی یا سابقهٔ منشأ داده متصل است؛ تا تعیین تکلیف وابستگی‌ها حذف نمی‌شود.</p>}
                    <p className="input-v2-help">برای رسم، روی تصویر رأس‌ها را به‌ترتیب لمس کنید. برای ویرایش، ناحیه را انتخاب و رأس‌های آن را جابه‌جا کنید؛ سپس تغییرات را ذخیره کنید.</p>
                  </>
                ) : (
                  <p className="input-v2-empty">ابعاد اصلی تصویر یا پیش‌نمایش آن در دسترس نیست؛ فایل اصلی دست‌نخورده باقی مانده است.</p>
                )}
              </>
            ) : <p className="input-v2-empty">هنوز تصویر مرجعی به این پروژه پیوست نشده است.</p>}
          </section>
          {sourcePdfAssets.length > 0 && (
            <section className="input-v2-source-regions" aria-label="مدیریت ناحیه‌های منبع PDF">
              <h2 className="input-v2-section-title">ناحیه‌های منبع اسناد PDF</h2>
              <label className="input-v2-source-label" htmlFor="v2-pdf-source-asset">سند PDF مرجع</label>
              <select id="v2-pdf-source-asset" aria-label="سند PDF مرجع"
                value={selectedPdfAsset?.id ?? ""} disabled={transitionLocked}
                onChange={event => {
                  setV2SelectedPdfAssetId(event.target.value);
                  setV2SelectedSourceRegionId(null);
                  setV2SelectedPdfSourceRegionId(null);
                  setError("");
                }}>
                {sourcePdfAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.fileName}</option>)}
              </select>
              {selectedPdfAsset && (
                <PdfSourceRegionEditor
                  key={selectedPdfAsset.id}
                  asset={selectedPdfAsset}
                  blob={blobs.get(selectedPdfAsset.id)}
                  regions={v2Document.sourceRegions.filter(region => region.assetId === selectedPdfAsset.id)}
                  selectedRegionId={v2SelectedPdfSourceRegionId}
                  disabled={transitionLocked}
                  onSelectRegion={(regionId) => setV2SelectedPdfSourceRegionId(regionId)}
                  onSave={saveV2PdfSourceRegion}
                  onDelete={deleteV2SourceRegion}
                />
              )}
            </section>
          )}
          <section className="input-v2-groups" aria-label="مدیریت گروه‌ها">
            <h2 className="input-v2-section-title">گروه‌بندی اجزا</h2>
            <p className="input-v2-help">برای ساخت گروه دست‌کم دو جزء را انتخاب کنید. گروه‌ها مستقل از اجزای اصلی و فایل‌های پیوست ذخیره می‌شوند.</p>
            <div className="input-v2-create-group">
              <input aria-label="نام گروه جدید" maxLength={80} value={v2NewGroupLabel} disabled={transitionLocked}
                onChange={event => setV2NewGroupLabel(event.target.value)} placeholder="مثلاً هندسه تیر یا داده‌های آزمایش" />
              <button type="button" onClick={() => void createV2Group()}
                disabled={transitionLocked || v2SelectedItemIds.length < 2 || !v2NewGroupLabel.trim()}>ایجاد گروه از انتخاب‌ها</button>
            </div>
            {v2Document.groups.length > 0 ? (
              <div className="input-v2-group-list" aria-label="فهرست گروه‌ها">
                {v2Document.groups.map(group => {
                  const count = v2Document.groupMemberships.filter(membership => membership.groupId === group.id).length;
                  const isActive = activeGroup?.id === group.id;
                  return (
                    <button type="button" key={group.id} data-testid={`v2-group-${group.id}`}
                      className={isActive ? "selected" : ""} aria-pressed={isActive} disabled={transitionLocked}
                      onClick={() => { setV2SelectedGroupId(group.id); setV2GroupLabelDraft(group.label ?? ""); }}>
                      <span>{group.label ?? "گروه قدیمی بدون نام"}</span><small>{count} عضو</small>
                    </button>
                  );
                })}
              </div>
            ) : <p className="input-v2-empty">هنوز گروهی ساخته نشده است.</p>}
            {activeGroup && (
              <div className="input-v2-group-detail" data-testid={`v2-group-detail-${activeGroup.id}`}>
                <label htmlFor="v2-group-label">نام گروه انتخاب‌شده</label>
                <div className="input-v2-group-edit">
                  <input id="v2-group-label" aria-label="نام گروه انتخاب‌شده" maxLength={80}
                    value={v2GroupLabelDraft} disabled={transitionLocked} onChange={event => setV2GroupLabelDraft(event.target.value)} />
                  <button type="button" onClick={() => void renameV2Group()}
                    disabled={transitionLocked || !v2GroupLabelDraft.trim() || v2GroupLabelDraft.trim() === activeGroup.label}>تغییر نام</button>
                  <button type="button" onClick={() => void addSelectedV2ItemsToGroup()}
                    disabled={transitionLocked || v2SelectedItemIds.length === 0}>افزودن انتخاب‌ها به گروه</button>
                </div>
                <p className="input-v2-help">عضویت‌های این گروه ({activeMemberships.length})</p>
                <ul className="input-v2-members">
                  {activeMemberships.map(membership => (
                    <li key={membership.id}>
                      <span>{itemLabel(membership.itemId)}</span>
                      <button type="button" aria-label={`حذف ${itemLabel(membership.itemId)} از گروه ${activeGroup.label ?? "بدون نام"}`}
                        onClick={() => void removeV2GroupMember(membership.id)}
                        disabled={transitionLocked || activeMemberships.length <= 2}
                        title={activeMemberships.length <= 2 ? "گروه باید دست‌کم دو عضو داشته باشد" : "حذف عضویت"}>حذف عضویت</button>
                    </li>
                  ))}
                </ul>
                {activeMemberships.length <= 2 && <p className="input-v2-warning">گروه باید دست‌کم دو عضو داشته باشد؛ برای حذف عضو آخر، گروه را حذف کنید.</p>}
                {activeGroupIsReferenced && <p className="input-v2-warning">این گروه به رابطهٔ مکانی یا سابقهٔ منشأ داده متصل است و تا تعیین تکلیف وابستگی‌ها قابل حذف نیست.</p>}
                <button type="button" className="input-v2-delete-group" onClick={() => void deleteV2Group(activeGroup.id)}
                  disabled={transitionLocked || activeGroupIsReferenced}>حذف گروه انتخاب‌شده</button>
              </div>
            )}
          </section>
          {documentJsonBytes !== null && documentJsonBytes >= MAX_INPUT_WORKSPACE_JSON_BYTES * 0.8 && (
            <p className="input-document-size-warning" role="status">
              حجم داده‌های این مسئله {(documentJsonBytes / (1024 * 1024)).toFixed(1)} مگابایت است؛ به سقف ۴۰ مگابایت نزدیک شده‌اید. اکنون از مسئله پشتیبان بگیرید.
            </p>
          )}
          <StorageStatusPanel activeWorkspaceId={document?.metadata.id ?? null} onSelectWorkspace={selectStoredWorkspace} />
          {backupMessage && <p className="input-storage-message" role="status">{backupMessage}</p>}
          {error && <p className="input-v2-error" role="alert">{error}</p>}
          {saveState === "error" && (
            <button type="button" className="input-load-back" disabled={transitionLocked}
              onClick={handleBackWithoutSave}>خروج بدون ذخیره</button>
          )}
          <button type="button" className="input-load-back" disabled={transitionLocked}
            onClick={() => void handleBackAfterFlush()}>بازگشت</button>
        </section>
      </main>
    );
  }

  const activeStroke = liveStroke;
  const canUndo = editorState?.mode === "v1" && past.length > 0;
  const canRedo = editorState?.mode === "v1" && future.length > 0;

  return (
    <main className="input-workspace" aria-busy={transitionLocked}>
      <header className="input-header">
        <button className="input-back" disabled={transitionLocked} onClick={() => void handleBackAfterFlush()}><ArrowLeft size={17} /> بازگشت</button>
        <div className="input-heading"><strong>{document?.metadata.title || "مسئله جدید"}</strong><span>ترسیم، دست‌نویس، متن و فایل‌ها در یک صفحه</span></div>
        <div className={`input-save-state ${saveState}`} title={error || undefined}
          data-revision-id={document?.revision.id ?? ""}
          data-stored-revision-id={persistenceRef.current?.getExpectedStoredRevisionId() ?? ""}><span />{statusLabel}</div>
      </header>
      {documentJsonBytes !== null && documentJsonBytes >= MAX_INPUT_WORKSPACE_JSON_BYTES * 0.8 && (
        <p className="input-document-size-warning" role="status">
          حجم داده‌های این مسئله {(documentJsonBytes / (1024 * 1024)).toFixed(1)} مگابایت است؛ به سقف ۴۰ مگابایت نزدیک شده‌اید. اکنون از مسئله پشتیبان بگیرید.
        </p>
      )}

      <section className="input-intro">
        <div><label>UNIFIED PROBLEM CANVAS</label><h1>صورت مسئله را آزادانه وارد کنید</h1><p>با انگشت یا قلم بنویسید و رسم کنید؛ متن، عکس و فایل را هر زمان خواستید به همین صفحه اضافه کنید.</p></div>
        <div className="input-source-actions">
          <button type="button" onClick={() => void exportInputWorkspaceBackup()} disabled={loadStatus !== "ready" || transitionLocked}>
            <Download size={16} /> پشتیبان‌گیری
          </button>
          <button type="button" onClick={() => backupInputRef.current?.click()} disabled={loadStatus !== "ready" || transitionLocked}>
            <Upload size={16} /> بازیابی پشتیبان
          </button>
          <input ref={backupInputRef} type="file" accept=".civinput,application/octet-stream" className="input-hidden" onChange={event => void importInputWorkspaceBackup(event)} />
          <button type="button" onClick={() => void createNewWorkspace()} disabled={transitionLocked}><FilePlus2 size={16} /> مسئله جدید</button>
          <button type="button" onClick={renameWorkspace} disabled={transitionLocked || document?.schemaVersion !== 1}>تغییر نام</button>
          <button type="button" onClick={clearCanvas} disabled={transitionLocked || !document || document.schemaVersion !== 1}>پاک‌کردن بوم</button>
          <button onClick={() => fileInputRef.current?.click()}><FilePlus2 size={16} /> بارگذاری فایل</button>
          <button onClick={() => galleryInputRef.current?.click()}><ImagePlus size={16} /> انتخاب عکس</button>
          <button className="camera-action" onClick={() => cameraInputRef.current?.click()}><Camera size={16} /> گرفتن عکس</button>
          <input ref={fileInputRef} data-testid="input-file-picker" type="file" multiple accept="image/*,application/pdf,.pdf,image/heic,image/heif,.heic,.heif,.txt,text/plain,.csv,text/csv,.rtf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" className="input-hidden" onChange={event => void addFiles(event, "file-picker")} />
          <input ref={galleryInputRef} type="file" accept="image/*" multiple className="input-hidden" onChange={event => void addFiles(event, "photo-library")} />
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="input-hidden" onChange={event => void addFiles(event, "camera")} />
        </div>
      </section>

      {document && loadStatus === "ready" && (
        <RecognitionReviewPanel key={document.metadata.id + ":" + document.revision.id} source={document} />
      )}

      <TextEngineeringDraftPanel />

      <section className="input-toolbar" aria-label="ابزارهای صفحه ترسیم">
        <div className="input-tool-group">
          <button className={tool === "draw" ? "selected" : ""} onClick={() => setTool("draw")} title="قلم آزاد"><PenLine size={17} /><span>قلم</span></button>
          <button className={tool === "line" ? "selected" : ""} onClick={() => setTool("line")} title="رسم خط مستقیم"><Minus size={17} /><span>خط</span></button>
          <button className={tool === "ellipse" ? "selected" : ""} onClick={() => setTool("ellipse")} title="رسم دایره یا بیضی؛ با Shift دایره"><Circle size={17} /><span>بیضی</span></button>
          <button className={tool === "arrow" ? "selected" : ""} onClick={() => setTool("arrow")} title="رسم فلش"><ArrowUpRight size={17} /><span>فلش</span></button>
          <button className={tool === "support" ? "selected" : ""} onClick={() => setTool("support")} title="رسم نماد تکیه‌گاه یا بار"><Triangle size={17} /><span>نماد</span></button>
          <button className={tool === "erase" ? "selected" : ""} onClick={() => setTool("erase")} title="پاک‌کن تکه‌ای"><Eraser size={17} /><span>پاک‌کن</span></button>
          <button className={tool === "text" ? "selected" : ""} onClick={() => setTool("text")} title="افزودن متن"><Type size={17} /><span>متن</span></button>
          <button data-testid="input-tool-select" aria-pressed={tool === "select"} className={tool === "select" ? "selected" : ""} onClick={() => setTool("select")} title="انتخاب، ویرایش و جابه‌جایی جزء"><MousePointer2 size={17} /><span>انتخاب</span></button>
          <button className={tool === "pan" ? "selected" : ""} onClick={() => setTool("pan")} title="جابجایی صفحه"><Move size={17} /><span>صفحه</span></button>
        </div>
        <div className="input-tool-group">
          <button disabled={!canUndo} onClick={undo} title="واگرد"><Undo2 size={17} /></button>
          <button disabled={!canRedo} onClick={redo} title="ازنو"><Redo2 size={17} /></button>
          <span className="input-history-hint" title="تاریخچه واگرد و ازنو حداکثر ۴۰ مرحله است و فقط تا زمان بازبودن همین صفحه در حافظه می‌ماند.">تاریخچه موقت · ۴۰ مرحله</span>
          <button disabled={selectedItemIds.length === 0 && !selectedItemId} onClick={copySelectedItems} title="کپی انتخاب‌ها"><Copy size={17} /></button>
          <button disabled={copiedItemCount === 0} onClick={pasteCopiedItems} title="چسباندن نسخه"><ClipboardPaste size={17} /></button>
          <button disabled={selectedItemIds.length === 0 && !selectedItemId} onClick={() => rotateSelectedItems(90)} title="چرخش ۹۰ درجه"><RotateCw size={17} /></button>
          <span className="input-tool-separator" />
          <button onClick={() => changeZoomAt({ x: CANVAS_WIDTH / 2, y: canvasLogicalHeight / 2 }, clampCanvasZoom(zoom - 0.1))} title="کوچک‌نمایی"><ZoomOut size={17} /></button>
          <span className="input-zoom">{Math.round(zoom * 100)}٪</span>
          <button onClick={() => changeZoomAt({ x: CANVAS_WIDTH / 2, y: canvasLogicalHeight / 2 }, clampCanvasZoom(zoom + 0.1))} title="بزرگ‌نمایی"><ZoomIn size={17} /></button>
          <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="بازنشانی نما">۱:۱</button>
          <button onClick={copySelectedItems} disabled={selectedItemIds.length === 0 && !selectedItemId} title="کپی اجزای انتخاب‌شده"><Copy size={16} /><span>کپی</span></button>
          <button onClick={pasteCopiedItems} disabled={copiedItemCount === 0 || transitionLocked} title="چسباندن نسخه کپی‌شده"><ClipboardPaste size={16} /><span>چسباندن</span></button>
          <button onClick={() => rotateSelectedItems(-90)} disabled={selectedItemIds.length === 0 && !selectedItemId} title="چرخش ۹۰ درجه پادساعت‌گرد"><RotateCcw size={16} /></button>
          <button onClick={() => rotateSelectedItems(90)} disabled={selectedItemIds.length === 0 && !selectedItemId} title="چرخش ۹۰ درجه ساعت‌گرد"><RotateCw size={16} /></button>
          <button aria-pressed={snapToGrid} className={snapToGrid ? "selected" : ""} onClick={() => setSnapToGrid(value => !value)} title="چسباندن نقاط رسم به شبکه ۳۲ واحدی"><Grid3X3 size={16} /><span>شبکه</span></button>
          <button aria-pressed={showRulers} className={showRulers ? "selected" : ""} onClick={() => setShowRulers(value => !value)} title="نمایش خط‌کش با واحد منطقی بوم"><Ruler size={16} /><span>خط‌کش</span></button>
        </div>
        {tool === "support" && <label className="input-size-control toolbar-size-control">نوع نماد
          <select aria-label="نوع نماد مهندسی" value={symbolType} onChange={event => setSymbolType(event.target.value as InputSymbolItem["symbolType"])}>
            <option value="support-pinned">تکیه‌گاه مفصلی</option>
            <option value="support-fixed">تکیه‌گاه گیردار</option>
            <option value="support-roller">تکیه‌گاه غلتکی</option>
            <option value="load-force">نیروی متمرکز</option>
            <option value="load-moment">گشتاور</option>
          </select>
        </label>}
        {(tool === "draw" || tool === "line" || tool === "ellipse" || tool === "arrow" || tool === "support") && <label className="input-size-control toolbar-size-control">رنگ قلم
          <input aria-label="رنگ قلم جدید" type="color" value={drawColor} onChange={event => setDrawColor(event.target.value)} />
        </label>}
        {(tool === "draw" || tool === "line") && <label className="input-size-control toolbar-size-control">ضخامت قلم
          <input aria-label="ضخامت قلم" type="range" min="1" max="6" step="0.2" value={drawWidthPx} onChange={event => setDrawWidthPx(Number(event.target.value))} />
          <output>{drawWidthPx.toFixed(1)} px</output>
        </label>}
        {tool === "text" && <label className="input-size-control toolbar-size-control">رنگ متن
          <input aria-label="رنگ متن جدید" type="color" value={textColor} onChange={event => setTextColor(event.target.value)} />
        </label>}
        {tool === "text" && <label className="input-size-control toolbar-size-control">اندازه متن جدید
          <input aria-label="اندازه متن جدید" type="range" min="12" max="42" step="1" value={textFontSizePx} onChange={event => setTextFontSizePx(Number(event.target.value))} />
          <output>{textFontSizePx} px</output>
        </label>}
      </section>

      {textAnchor && (
        <div className="input-text-entry">
          <label htmlFor="input-canvas-text">متن، مقدار یا فرمول موردنظر</label>
          <label className="input-size-control">نوع ورودی
            <select aria-label="نوع متن جدید" value={textMathMode} onChange={event => setTextMathMode(event.target.value as InputTextMathMode)}>
              <option value="plain">متن عادی و نمادهای یونیکد</option>
              <option value="latex">فرمول LaTeX</option>
            </select>
          </label>
          <label className="input-size-control">رنگ
            <input aria-label="رنگ متن در حال درج" type="color" value={textColor} onChange={event => setTextColor(event.target.value)} />
          </label>
          <label className="input-size-control">اندازه
            <input aria-label="اندازه متن در حال درج" type="range" min="12" max="42" step="1" value={textFontSizePx} onChange={event => setTextFontSizePx(Number(event.target.value))} />
            <output>{textFontSizePx} px</output>
          </label>
          <textarea id="input-canvas-text" dir="auto" rows={3} value={textDraft} onChange={event => setTextDraft(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); addText(); } }}
            placeholder={textMathMode === "latex" ? "\\frac{d}{dx}\\left(\\frac{1}{2}kx^2\\right)=kx" : "مثلاً P = 20 kN\nσ₁ = 120 MPa\nتوضیح مسئله یا رابطه مهندسی"} />
          {textMathMode === "latex" && textDraft.trim() && <InputLatexPreview source={textDraft} />}
          <button onClick={addText} disabled={!textDraft.trim()}><Check size={15} /> درج در صفحه</button>
          <button className="text-cancel" onClick={() => { setTextAnchor(null); setTextDraft(""); }}>لغو</button>
        </div>
      )}

      {tool === "select" && selectedItem && (
        <section className="input-selection-panel" aria-label="ویرایش جزء انتخاب‌شده">
          <span>{selectedItem.kind === "text" ? "متن انتخاب‌شده" : selectedItem.kind === "stroke" ? "دست‌خط یا ترسیم انتخاب‌شده" : selectedItem.kind === "symbol" ? "نماد مهندسی انتخاب‌شده" : "فایل انتخاب‌شده"}</span>
          {selectedItem.kind === "text" && (
            <>
              <label className="input-size-control">نوع ورودی
                <select aria-label="نوع متن انتخاب‌شده" value={textEditMathMode} onChange={event => setTextEditMathMode(event.target.value as InputTextMathMode)}>
                  <option value="plain">متن عادی و نمادهای یونیکد</option>
                  <option value="latex">فرمول LaTeX</option>
                </select>
              </label>
              <textarea aria-label="ویرایش متن انتخاب‌شده" dir="auto" rows={3} value={textEditDraft} onChange={event => setTextEditDraft(event.target.value)} />
              {textEditMathMode === "latex" && textEditDraft.trim() && <InputLatexPreview source={textEditDraft} />}
              <label className="input-size-control">رنگ متن
                <input aria-label="رنگ متن انتخاب‌شده" type="color" value={textEditColor} onChange={event => setTextEditColor(event.target.value)} />
              </label>
              <label className="input-size-control">اندازه متن
                <input aria-label="اندازه متن انتخاب‌شده" type="range" min="12" max="42" step="1"
                  value={Math.round(canvasLogicalPixelsToCss(textEditFontSize, canvasWidthPx, zoom))}
                  onChange={event => setTextEditFontSize(canvasCssPixelsToLogical(Number(event.target.value), canvasWidthPx, zoom))} />
                <output>{Math.round(canvasLogicalPixelsToCss(textEditFontSize, canvasWidthPx, zoom))} px</output>
              </label>
              <button onClick={editSelectedText} disabled={!textEditDraft.trim()}>اعمال متن و اندازه</button>
            </>
          )}
          {selectedItem.kind === "stroke" && (
            <div className="input-stroke-editor">
              <label>رنگ خط <input aria-label="رنگ دست‌خط انتخاب‌شده" type="color" value={strokeEditColor} onChange={event => setStrokeEditColor(event.target.value)} /></label>
              <label>ضخامت <input aria-label="ضخامت دست‌خط انتخاب‌شده" type="range" min="0.8" max="8" step="0.2"
                value={Math.max(0.8, Math.min(8, canvasLogicalPixelsToCss(strokeEditWidth, canvasWidthPx, zoom)))}
                onChange={event => setStrokeEditWidth(canvasCssPixelsToLogical(Number(event.target.value), canvasWidthPx, zoom))} />
                <output>{canvasLogicalPixelsToCss(strokeEditWidth, canvasWidthPx, zoom).toFixed(1)} px</output></label>
              <button onClick={editSelectedStroke}>اعمال تغییرات</button>
            </div>
          )}
          <button className="selection-delete" onClick={deleteSelectedItem} title="حذف جزء انتخاب‌شده"><Trash2 size={15} /> حذف جزء</button>
          <button className="selection-clear" onClick={() => { setSelectedItemId(null); setSelectedItemIds([]); setTextEditDraft(""); }}>لغو انتخاب</button>
        </section>
      )}

      <section className="input-canvas-shell">
        <div className={`input-canvas-hint tool-${tool}`}>{tool === "draw" ? "برای نوشتن و رسم آزاد بکشید؛ با دو انگشت بزرگ‌نمایی کنید" : tool === "line" ? "نقطه شروع و پایان خط مستقیم را مشخص کنید" : tool === "ellipse" ? "از یک گوشه تا گوشه مقابل بکشید؛ با Shift دایره رسم می‌شود" : tool === "arrow" ? "نقطه شروع و نوک فلش را مشخص کنید" : tool === "support" ? "از رأس تا قاعده بکشید؛ نماد انتخاب‌شده با اندازه متناسب درج می‌شود" : tool === "text" ? "محل قرارگیری متن را روی صفحه انتخاب کنید" : tool === "select" ? "برای انتخاب، روی خط، نوشته یا فایل ضربه بزنید؛ برای جابه‌جایی آن را بکشید" : tool === "erase" ? "بخش‌های خط هنگام حرکت پاک‌کن، همان لحظه محو می‌شوند" : "صفحه را بکشید تا جابجا شود"}</div>
        <svg
          ref={svgRef}
          className="input-canvas"
          viewBox={`0 0 ${CANVAS_WIDTH} ${canvasLogicalHeight}`}
          role="img"
          aria-label="بوم آزاد ورود صورت مسئله مهندسی"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={cancelPointer}
          onLostPointerCapture={handleLostPointerCapture}
          onContextMenu={event => event.preventDefault()}
        >
          <defs>
            <pattern id="input-grid-small" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" fill="none" stroke="#30414d" strokeWidth="1" opacity=".45" /></pattern>
            <pattern id="input-grid-large" width="160" height="160" patternUnits="userSpaceOnUse"><rect width="160" height="160" fill="url(#input-grid-small)" /><path d="M 160 0 L 0 0 0 160" fill="none" stroke="#405663" strokeWidth="1.4" opacity=".5" /></pattern>
          </defs>
          <rect x="0" y="0" width={CANVAS_WIDTH} height={canvasLogicalHeight} fill="#111d27" />
          <g ref={contentRef} transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            <rect x="0" y="0" width={CANVAS_WIDTH} height={canvasLogicalHeight} fill="url(#input-grid-large)" />
            {showRulers && (
              <g className="input-canvas-rulers" pointerEvents="none">
                <rect x="0" y="0" width={CANVAS_WIDTH} height={28} fill="#172733" fillOpacity=".94" />
                <rect x="0" y="0" width={28} height={canvasLogicalHeight} fill="#172733" fillOpacity=".94" />
                {Array.from({ length: Math.floor(CANVAS_WIDTH / 160) + 1 }, (_, index) => {
                  const x = index * 160;
                  return <g key={`ruler-x-${x}`}>
                    <line x1={x} y1="0" x2={x} y2="28" stroke="#718a98" strokeWidth={1 / zoom} />
                    <text x={x + 4 / zoom} y={18 / zoom} fill="#b3c5ce" fontSize={13 / zoom}>{x}</text>
                  </g>;
                })}
                {Array.from({ length: Math.floor(canvasLogicalHeight / 160) + 1 }, (_, index) => {
                  const y = index * 160;
                  return <g key={`ruler-y-${y}`}>
                    <line x1="0" y1={y} x2="28" y2={y} stroke="#718a98" strokeWidth={1 / zoom} />
                    <text x={4 / zoom} y={y + 17 / zoom} fill="#b3c5ce" fontSize={13 / zoom}>{y}</text>
                  </g>;
                })}
              </g>
            )}
            {items.map(item => {
              if (item.kind === "stroke") {
                const preview = dragPreview?.itemId === item.id ? dragPreview : groupDragPreview?.itemIds.includes(item.id) ? groupDragPreview : null;
                const renderPoints = renderedStrokePoints.get(item.id) ?? item.points;
                const eraserRadius = eraserRadiusForStroke(item);
                const visibleSegments = liveEraserPath.length > 0
                  ? eraseStrokeSegments(item.points, liveEraserPath, eraserRadius)
                  : [renderPoints];
                const bounds = getSelectionBounds(item);
                return (
                  <g key={item.id} data-item-id={item.id} className={selectedItemIds.includes(item.id) ? "canvas-item-selected" : ""} transform={preview ? `translate(${preview.dx} ${preview.dy})` : undefined}>
                    {visibleSegments.map((segment, segmentIndex) => {
                      const visiblePoints = liveEraserPath.length > 0 ? simplifyStrokeForRendering(segment) : renderPoints;
                      return (
                        <g key={segmentIndex}>
                          <path d={strokePath(visiblePoints)} data-raw-point-count={liveEraserPath.length > 0 ? segment.length : item.points.length} data-render-point-count={visiblePoints.length}
                            fill="none" stroke={item.color} strokeWidth={readableCanvasStrokeWidth(item.width, canvasWidthPx, zoom)}
                            strokeLinecap="round" strokeLinejoin="round" />
                          <path d={strokePath(visiblePoints)} fill="none" stroke="transparent"
                            strokeWidth={Math.max(18, readableCanvasStrokeWidth(item.width, canvasWidthPx, zoom) + 14)}
                            strokeLinecap="round" strokeLinejoin="round" pointerEvents="stroke" aria-label="ناحیه انتخاب خط" />
                        </g>
                      );
                    })}
                    {selectedItemIds.includes(item.id) && <rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height}
                      fill="none" stroke="#8fe0ce" strokeWidth={2 / zoom} strokeDasharray="9 6" pointerEvents="none" />}
                  </g>
                );
              }
              if (item.kind === "text") {
                const preview = dragPreview?.itemId === item.id ? dragPreview : groupDragPreview?.itemIds.includes(item.id) ? groupDragPreview : null;
                const bounds = getSelectionBounds(item);
                return <g key={item.id} data-item-id={item.id} className={selectedItemIds.includes(item.id) ? "canvas-item-selected" : ""} transform={preview ? `translate(${preview.dx} ${preview.dy})` : undefined}>
                  <g transform={`rotate(${item.rotationDeg ?? 0} ${item.position.x} ${item.position.y})`}>
                    {item.mathMode === "latex"
                      ? <InputLatexSvgText source={item.text} x={item.position.x}
                        y={item.position.y - readableCanvasFontSize(item.fontSize ?? canvasCssPixelsToLogical(18, canvasWidthPx), canvasWidthPx, zoom) * 1.2}
                        fontSize={readableCanvasFontSize(item.fontSize ?? canvasCssPixelsToLogical(18, canvasWidthPx), canvasWidthPx, zoom)}
                        color={item.color ?? "#f3d9a5"} interactive />
                      : <text x={item.position.x} y={item.position.y} fill={item.color ?? "#f3d9a5"} fontSize={readableCanvasFontSize(item.fontSize ?? canvasCssPixelsToLogical(18, canvasWidthPx), canvasWidthPx, zoom)} fontFamily="system-ui, sans-serif" direction={getTextDirection(item.text)} unicodeBidi="plaintext" textAnchor="start">
                        {item.text.split(/\r?\n/).map((line, index) => <tspan key={index} x={item.position.x} dy={index === 0 ? 0 : (item.fontSize ?? canvasCssPixelsToLogical(18, canvasWidthPx)) * 1.2}>{line || " "}</tspan>)}
                      </text>}
                    {selectedItemIds.includes(item.id) && <rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height}
                      fill="none" stroke="#8fe0ce" strokeWidth={2 / zoom} strokeDasharray="9 6" pointerEvents="none" />}
                  </g>
                </g>;
              }
              if (item.kind === "symbol") {
                const geometry = getCachedEngineeringSymbolGeometry(item);
                const bounds = getSelectionBounds(item);
                const preview = dragPreview?.itemId === item.id ? dragPreview : groupDragPreview?.itemIds.includes(item.id) ? groupDragPreview : null;
                return <g key={item.id} data-item-id={item.id} className={selectedItemIds.includes(item.id) ? "canvas-item-selected" : ""}
                  transform={preview ? `translate(${preview.dx} ${preview.dy})` : undefined}>
                  <g transform={`translate(${item.position.x + item.size.width / 2} ${item.position.y + item.size.height / 2}) rotate(${item.rotationDeg}) translate(${-item.size.width / 2} ${-item.size.height / 2})`}>
                    {geometry.paths.map((path, index) => <path key={index} d={path} fill="none" stroke={item.color ?? "#e5c28a"}
                      strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />)}
                    {geometry.circles.map((circle, index) => <circle key={index} {...circle} fill="none" stroke={item.color ?? "#e5c28a"} strokeWidth={3} />)}
                  </g>
                  {selectedItemIds.includes(item.id) && <rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height}
                    fill="none" stroke="#8fe0ce" strokeWidth={2 / zoom} strokeDasharray="9 6" pointerEvents="none" />}
                </g>;
              }
              const asset = assetById.get(item.assetId);
              if (!asset) return null;
              const url = assetUrls.get(item.assetId);
              const previewAsset = assetPreviewUrls.get(item.assetId);
              const isPdf = asset.mimeType === "application/pdf" || /\.pdf$/i.test(asset.fileName);
              const useOriginalForDetail = zoom >= 1.5;
              const renderUrl = isPdf ? previewAsset?.url : useOriginalForDetail ? url : previewAsset?.url ?? url;
              const displaySize = resizePreview?.itemId === item.id ? resizePreview : item.size;
              const canRenderImage = asset.mimeType.startsWith("image/") && renderUrl && !failedImagePreviewIds.has(item.assetId);
              if (canRenderImage || (isPdf && renderUrl)) {
                const preview = dragPreview?.itemId === item.id ? dragPreview : groupDragPreview?.itemIds.includes(item.id) ? groupDragPreview : null;
                return <g key={item.id} data-item-id={item.id} className={selectedItemIds.includes(item.id) ? "canvas-item-selected" : ""} transform={preview ? `translate(${preview.dx} ${preview.dy})` : undefined}><g transform={`translate(${item.position.x + displaySize.width / 2} ${item.position.y + displaySize.height / 2}) rotate(${item.rotationDeg}) translate(${-displaySize.width / 2} ${-displaySize.height / 2})`}>
                  <rect width={displaySize.width} height={displaySize.height} rx="8" fill="#192a36" stroke="#56716f" strokeWidth="2" />
                  <image href={renderUrl} onError={() => setFailedImagePreviewIds(current => new Set(current).add(item.assetId))} data-image-render-mode={useOriginalForDetail ? "original" : previewAsset ? "optimized-preview" : "original-fallback"} data-preview-width={previewAsset?.width ?? ""} data-preview-height={previewAsset?.height ?? ""} x="5" y="5" width={displaySize.width - 10} height={displaySize.height - 10} preserveAspectRatio="xMidYMid meet" />
                  {isPdf && <text x={displaySize.width - 12} y="24" fill="#e5c28a" fontSize="15" textAnchor="end">PDF · صفحهٔ اول</text>}
                  <text x="8" y={displaySize.height + 22} fill="#9bb0bd" fontSize="16" direction={getTextDirection(asset.fileName)} unicodeBidi="plaintext" textAnchor="start">{asset.fileName}</text>
                </g></g>;
              }
              const preview = dragPreview?.itemId === item.id ? dragPreview : groupDragPreview?.itemIds.includes(item.id) ? groupDragPreview : null;
              return <g key={item.id} data-item-id={item.id} className={selectedItemIds.includes(item.id) ? "canvas-item-selected" : ""} transform={preview ? `translate(${preview.dx} ${preview.dy})` : undefined}><g transform={`translate(${item.position.x + displaySize.width / 2} ${item.position.y + displaySize.height / 2}) rotate(${item.rotationDeg}) translate(${-displaySize.width / 2} ${-displaySize.height / 2})`}>
                <rect width={displaySize.width} height={displaySize.height} rx="8" fill="#1b2b37" stroke="#55716e" strokeWidth="2" />
                <text x="18" y="38" fill="#a5d6ca" fontSize="22">{isPdf ? "PDF PREVIEW UNAVAILABLE" : "ATTACHED FILE"}</text>
                <text x="18" y="78" fill="#d5e0e5" fontSize="19" direction={getTextDirection(asset.fileName)} unicodeBidi="plaintext" textAnchor="start">{asset.fileName.slice(0, 30)}</text>
                <text x="18" y="112" fill="#8299a7" fontSize="15" direction="rtl" unicodeBidi="plaintext" textAnchor="start">{(asset.sizeBytes / 1024).toFixed(0)} KB · ضمیمه‌شده</text>
              </g></g>;
            })}
            {selectedItem?.kind === "asset-placement" && (() => {
              const size = resizePreview?.itemId === selectedItem.id ? resizePreview : selectedItem.size;
              return <g transform={`translate(${selectedItem.position.x + size.width / 2} ${selectedItem.position.y + size.height / 2}) rotate(${selectedItem.rotationDeg}) translate(${-size.width / 2} ${-size.height / 2})`}>
                <rect data-resize-outline="true" x="0" y="0" width={size.width} height={size.height} rx="8" fill="none" stroke="#8fe0ce" strokeWidth="3" strokeDasharray="10 7" pointerEvents="none" />
                <circle data-resize-handle="true" data-item-id={selectedItem.id} cx={size.width} cy={size.height} r="15" fill="#a8e8d9" stroke="#10232c" strokeWidth="4" />
              </g>;
            })()}
            {activeStroke?.shape === "support" && (() => {
              const xs = activeStroke.points.map(point => point.x);
              const ys = activeStroke.points.map(point => point.y);
              const x = Math.min(...xs);
              const y = Math.min(...ys);
              const width = Math.max(24, Math.max(...xs) - x);
              const height = Math.max(24, Math.max(...ys) - y);
              const geometry = engineeringSymbolGeometry(activeStroke.symbolType ?? "support-pinned", width, height);
              return <g transform={`translate(${x} ${y})`} pointerEvents="none">
                {geometry.paths.map((path, index) => <path key={index} d={path} fill="none" stroke={activeStroke.color}
                  strokeWidth={readableCanvasStrokeWidth(activeStroke.width, canvasWidthPx, zoom)} strokeLinecap="round" strokeLinejoin="round" />)}
                {geometry.circles.map((circle, index) => <circle key={index} {...circle} fill="none" stroke={activeStroke.color}
                  strokeWidth={readableCanvasStrokeWidth(activeStroke.width, canvasWidthPx, zoom)} />)}
              </g>;
            })()}
            {activeStroke && activeStroke.shape !== "support" && <path d={strokePath(simplifyStrokeForRendering(activeStroke.points))} fill="none" stroke={activeStroke.color} strokeWidth={readableCanvasStrokeWidth(activeStroke.width, canvasWidthPx, zoom)} strokeLinecap="round" strokeLinejoin="round" />}
            {liveEraserPath.length > 0 && (() => {
              const radius = canvasCssPixelsToLogical(12, canvasWidthPx, zoom);
              const path = liveEraserPath.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
              return <g pointerEvents="none">
                <path d={path} fill="none" stroke="#e5c28a" strokeOpacity=".24" strokeWidth={radius * 2} strokeLinecap="round" strokeLinejoin="round" />
                <path d={path} fill="none" stroke="#f1d8aa" strokeOpacity=".9" strokeWidth={1.5 / zoom} strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />
              </g>;
            })()}
            {aiHighlightTarget && (() => {
              const resolution = resolveCanvasAITarget(aiHighlightTarget);
              if (resolution.status !== "resolved") return null;
              const { bounds, canvasPoint } = resolution;
              return <g data-civil-ai-highlight="true" data-civil-ai-target={aiHighlightTarget.entity.id}
                aria-label="Civil AI target highlight" pointerEvents="none">
                <rect x={bounds.minX} y={bounds.minY} width={bounds.maxX - bounds.minX} height={bounds.maxY - bounds.minY}
                  rx={7 / zoom} fill="#f3c969" fillOpacity=".12" stroke="#ffd36a"
                  strokeWidth={3 / zoom} strokeDasharray={`${10 / zoom} ${6 / zoom}`} />
                <circle cx={canvasPoint.x} cy={canvasPoint.y} r={10 / zoom} fill="#ffd36a" fillOpacity=".22"
                  stroke="#fff0b8" strokeWidth={2 / zoom} />
                <path d={`M ${canvasPoint.x - 18 / zoom} ${canvasPoint.y} H ${canvasPoint.x + 18 / zoom} M ${canvasPoint.x} ${canvasPoint.y - 18 / zoom} V ${canvasPoint.y + 18 / zoom}`}
                  stroke="#fff0b8" strokeWidth={2 / zoom} />
              </g>;
            })()}
            {textAnchor && <g><circle cx={textAnchor.x} cy={textAnchor.y} r="9" fill="#e5c28a" stroke="#111d27" strokeWidth="3" /><path d={`M ${textAnchor.x} ${textAnchor.y} l 0 -42`} stroke="#e5c28a" strokeDasharray="5 5" strokeWidth="2" /></g>}
            {marqueePreview && <rect x={marqueePreview.x} y={marqueePreview.y} width={marqueePreview.width} height={marqueePreview.height}
              fill="#83d8c5" fillOpacity=".12" stroke="#83d8c5" strokeWidth={2 / zoom} strokeDasharray={`${8 / zoom} ${5 / zoom}`} pointerEvents="none" />}
          </g>
        </svg>
        <div className="input-canvas-footer"><span>{items.length} جزء روی صفحه</span><span>{document.assets.length} فایل و تصویر پیوست</span><span>ارتفاع بوم با فضای نمایش سازگار می‌شود؛ مختصات منطقی حفظ می‌شوند</span></div>
      </section>

      {document.assets.length > 0 && (
        <section className="input-attachments">
          <div className="input-attachments-heading"><div><label>ATTACHED SOURCES</label><h2>فایل‌ها و تصاویر مسئله</h2></div><span>{document.assets.length} مورد</span></div>
          <div className="input-attachment-list">
            {document.assets.map(asset => (
              <article className="input-attachment" key={asset.id}>
                {asset.mimeType.startsWith("image/") && (assetPreviewUrls.get(asset.id)?.url ?? assetUrls.get(asset.id)) && !failedImagePreviewIds.has(asset.id)
                  ? <img src={assetPreviewUrls.get(asset.id)?.url ?? assetUrls.get(asset.id)} alt={asset.fileName} loading="lazy" decoding="async"
                      onError={() => setFailedImagePreviewIds(current => new Set(current).add(asset.id))} />
                  : <div className="input-file-icon"><FilePlus2 size={23} /><span>{asset.mimeType === "application/pdf" ? "PDF" : /image\/(heic|heif)/i.test(asset.mimeType) ? "HEIC" : "FILE"}</span>
                      {failedImagePreviewIds.has(asset.id) && <small>پیش‌نمایش تصویر در این مرورگر در دسترس نیست؛ فایل اصلی حفظ شده است.</small>}</div>}
                <div className="input-attachment-meta"><strong>{asset.fileName}</strong><span>{(asset.sizeBytes / 1024).toFixed(0)} KB · {asset.acquisition === "camera" ? "دوربین" : asset.acquisition === "photo-library" ? "گالری عکس" : "انتخاب فایل"}</span></div>
                {asset.mimeType === "application/pdf" && (
                  <button type="button" className="input-storage-refresh" onClick={() => setPdfPreviewAssetId(current => current === asset.id ? null : asset.id)}>
                    {pdfPreviewAssetId === asset.id ? "بستن پیش‌نمایش" : "پیش‌نمایش PDF"}
                  </button>
                )}
                <button onClick={() => removeAsset(asset.id)} title="حذف فایل"><Trash2 size={15} /></button>
                {pdfPreviewAssetId === asset.id && asset.mimeType === "application/pdf" && (
                  <PdfAttachmentPreview blob={blobs.get(asset.id)} fileName={asset.fileName} />
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      <StorageStatusPanel activeWorkspaceId={document?.metadata.id ?? null} onSelectWorkspace={selectStoredWorkspace} />
      <AnalysisDossierPanel controller={canvasAIController} />
      <CivilChatPanel controller={canvasAIController} />
      {backupMessage && <p className="input-storage-message" role="status">{backupMessage}</p>}

      <div className="input-bottom-note">
        <Save size={16} />
        <p>محتوای این صفحه به‌صورت خودکار و محلی روی دستگاه ذخیره می‌شود. فایل‌های اصلی جدا از اطلاعات ترسیم نگهداری می‌شوند.</p>
      </div>
      {error && <div className="input-error" role="status">{error}</div>}
      {saveState === "error" && (
        <button type="button" className="input-load-back" disabled={transitionLocked}
          onClick={handleBackWithoutSave}>خروج بدون ذخیره</button>
      )}
      <div className="input-next-phase"><strong>مرحله بعد:</strong> تفسیر یکپارچه دست‌نویس، نمودارها، متن و فایل‌ها؛ سپس نمایش مدل مهندسی برای بازبینی و تأیید شما. تا پیش از تأیید مدل، حل عددی اجرا نمی‌شود.</div>
    </main>
  );
}
