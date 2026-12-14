import { describe, expect, it } from "vitest";
import {
  inputWorkspaceToJson,
  nextInputCanvasItemSequence,
  parseInputWorkspaceJson,
  validateInputWorkspaceDocument,
  type InputWorkspaceDocument,
} from "./schema";

const workspace = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "problem-1",
    title: "Mixed engineering problem",
    createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:01:00.000Z",
  },
  revision: { id: "problem-rev-1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  assets: [
    {
      id: "photo-1",
      fileName: "problem-photo.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 240_000,
      acquisition: "camera",
      createdAt: "2026-12-11T00:00:30.000Z",
      pixelSize: { width: 1600, height: 1200 },
    },
    {
      id: "pdf-1",
      fileName: "statement.pdf",
      mimeType: "application/pdf",
      sizeBytes: 800_000,
      acquisition: "file-picker",
      createdAt: "2026-12-11T00:00:40.000Z",
      pageCount: 3,
    },
  ],
  items: [
    {
      id: "stroke-1",
      kind: "stroke",
      sequence: 0,
      createdAt: "2026-12-11T00:00:01.000Z",
      pointer: "touch",
      color: "#111111",
      width: 2,
      points: [{ x: 10, y: 20, t: 0 }, { x: 30, y: 40, t: 12, pressure: 0.6 }],
    },
    {
      id: "typed-1",
      kind: "text",
      sequence: 1,
      createdAt: "2026-12-11T00:00:10.000Z",
      position: { x: 40, y: 50 },
      text: "P = 20 kN",
    },
    {
      id: "photo-placement",
      kind: "asset-placement",
      sequence: 2,
      createdAt: "2026-12-11T00:00:30.000Z",
      assetId: "photo-1",
      position: { x: 100, y: 100 },
      size: { width: 400, height: 300 },
      rotationDeg: 0,
    },
    {
      id: "pdf-placement",
      kind: "asset-placement",
      sequence: 3,
      createdAt: "2026-12-11T00:00:40.000Z",
      assetId: "pdf-1",
      position: { x: 520, y: 100 },
      size: { width: 300, height: 420 },
      rotationDeg: 0,
    },
  ],
});

describe("freeform input workspace contract", () => {
  it("accepts mixed handwriting, typed data, a camera photo and an uploaded PDF in one canvas", () => {
    expect(validateInputWorkspaceDocument(workspace())).toEqual([]);
  });

  it("round-trips the versioned document without embedding binary asset bytes", () => {
    const source = workspace();
    const json = inputWorkspaceToJson(source);
    const parsed = parseInputWorkspaceJson(json);
    expect(parsed).toEqual(source);
    expect(json).not.toContain("data:image/");
    expect(parsed.assets.map(asset => asset.acquisition)).toEqual(["camera", "file-picker"]);
  });

  it("keeps camera capture, photo-library selection and file upload as asset provenance, not separate workflows", () => {
    const candidate = workspace();
    candidate.assets[0].acquisition = "photo-library";
    candidate.assets[1].acquisition = "file-picker";
    expect(validateInputWorkspaceDocument(candidate)).toEqual([]);
    candidate.assets[0].acquisition = "camera";
    expect(validateInputWorkspaceDocument(candidate)).toEqual([]);
  });

  it("rejects a canvas-to-asset reference that does not exist", () => {
    const candidate = workspace();
    const placement = candidate.items[2];
    if (placement.kind !== "asset-placement") throw new Error("Expected asset placement.");
    placement.assetId = "missing";
    expect(validateInputWorkspaceDocument(candidate).map(issue => issue.code)).toContain("MISSING_ASSET_REFERENCE");
  });

  it("allocates a unique sequence after deletion leaves gaps", () => {
    expect(nextInputCanvasItemSequence([])).toBe(0);
    expect(nextInputCanvasItemSequence([{ sequence: 0 }, { sequence: 2 }, { sequence: 3 }])).toBe(4);
  });

  it("rejects duplicate IDs and item ordering values", () => {
    const candidate = workspace();
    candidate.items[1].id = candidate.items[0].id;
    candidate.items[2].sequence = candidate.items[0].sequence;
    const codes = validateInputWorkspaceDocument(candidate).map(issue => issue.code);
    expect(codes).toContain("DUPLICATE_ITEM_ID");
    expect(codes).toContain("INVALID_ITEM_SEQUENCE");
  });

  it("rejects non-finite canvas geometry and non-monotonic stroke times", () => {
    const candidate = workspace();
    const stroke = candidate.items[0];
    if (stroke.kind !== "stroke") throw new Error("Expected stroke.");
    stroke.points[1].t = -1;
    stroke.points[1].x = Number.NaN;
    const codes = validateInputWorkspaceDocument(candidate).map(issue => issue.code);
    expect(codes).toContain("INVALID_STROKE_POINT");
  });

  it("rejects invalid asset metadata and malformed revisions", () => {
    const candidate = workspace();
    candidate.assets[0].sizeBytes = -1;
    candidate.revision.number = 0;
    const codes = validateInputWorkspaceDocument(candidate).map(issue => issue.code);
    expect(codes).toContain("INVALID_ASSET_METADATA");
    expect(codes).toContain("INVALID_REVISION");
  });

  it("rejects unsupported item kinds rather than silently dropping content", () => {
    const candidate = workspace();
    (candidate.items[0] as unknown as { kind: string }).kind = "unknown";
    expect(validateInputWorkspaceDocument(candidate).map(issue => issue.code)).toContain("UNKNOWN_ITEM_KIND");
  });

  it("rejects invalid JSON and documents with validation errors", () => {
    expect(() => parseInputWorkspaceJson("{")).toThrow(/valid JSON/);
    const candidate = workspace();
    candidate.items[2] = {
      ...candidate.items[2],
      kind: "asset-placement",
      assetId: "absent",
    } as typeof candidate.items[number];
    expect(() => parseInputWorkspaceJson(JSON.stringify(candidate))).toThrow(/MISSING_ASSET_REFERENCE/);
  });

  it("returns a validation issue for non-object input instead of throwing", () => {
    expect(validateInputWorkspaceDocument(null).map(issue => issue.code)).toContain("INVALID_DOCUMENT");
  });
});
