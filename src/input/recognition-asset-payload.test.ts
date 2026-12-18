import { describe, expect, it } from "vitest";
import type { InputWorkspaceDocument } from "./schema";
import {
  migrateInputWorkspaceV1ToV2,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";
import { resolveRecognitionAssetPayload } from "./recognition-asset-payload";

const workspace = (
  mimeType = "image/png",
  sizeBytes = 4,
): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-asset-resolution",
    title: "Asset resolver",
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:01:00.000Z",
  },
  revision: { id: "revision-asset-resolution", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [],
  assets: [{
    id: "asset-source",
    fileName: mimeType === "application/pdf" ? "source.pdf" : "source.bin",
    mimeType,
    sizeBytes,
    acquisition: "file-picker",
    createdAt: "2026-12-19T10:00:10.000Z",
    ...(mimeType.startsWith("image/") ? { pixelSize: { width: 640, height: 480 } } : {}),
    ...(mimeType === "application/pdf" ? { pageCount: 3 } : {}),
  }],
});

function workspaceV2WithImageRegion(): InputWorkspaceDocumentV2 {
  const document = migrateInputWorkspaceV1ToV2(workspace(), {
    revisionId: "revision-asset-resolution-v2",
    updatedAt: "2026-12-19T10:02:00.000Z",
  });
  document.sourceRegions = [{
    id: "region-image",
    assetId: "asset-source",
    sourceFrame: { kind: "image-pixels", widthPx: 640, heightPx: 480, origin: "top-left" },
    polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.8 }],
    createdAt: "2026-12-19T10:03:00.000Z",
  }];
  return document;
}

function workspaceV2WithPdfRegion(): InputWorkspaceDocumentV2 {
  const document = migrateInputWorkspaceV1ToV2(workspace("application/pdf", 8), {
    revisionId: "revision-asset-pdf-v2",
    updatedAt: "2026-12-19T10:02:00.000Z",
  });
  document.sourceRegions = [{
    id: "region-pdf",
    assetId: "asset-source",
    sourceFrame: {
      kind: "pdf-visible-page",
      pageIndex: 1,
      visibleBox: { x: 0, y: 0, width: 612, height: 792 },
      rotationDeg: 0,
      userUnit: 1,
      normalizedAgainst: "visible-box-after-rotation",
      origin: "top-left",
    },
    polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.8 }],
    createdAt: "2026-12-19T10:03:00.000Z",
  }];
  return document;
}

describe("recognition asset payload resolver", () => {
  it("resolves one image by asset identity and preserves the original Blob", () => {
    const document = workspaceV2WithImageRegion();
    const blob = new Blob(["1234"], { type: "image/png" });
    const result = resolveRecognitionAssetPayload(document, new Map([["asset-source", blob]]), {
      assetId: "asset-source",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.blob).toBe(blob);
    expect(result.value.mediaType).toBe("image");
    expect(result.value.workspaceId).toBe(document.metadata.id);
    expect(result.value.inputRevisionId).toBe(document.revision.id);
  });

  it("preserves image source-region polygon and pixel coordinate frame", () => {
    const document = workspaceV2WithImageRegion();
    const result = resolveRecognitionAssetPayload(
      document,
      new Map([["asset-source", new Blob(["1234"], { type: "image/png" })]]),
      { assetId: "asset-source", sourceRegionId: "region-image" },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.sourceRegion?.sourceFrame.kind).toBe("image-pixels");
    expect(result.value.sourceRegion?.polygon[0]).toEqual({ u: 0.1, v: 0.1 });
  });

  it("uses the PDF source region page index as the authoritative page", () => {
    const document = workspaceV2WithPdfRegion();
    const result = resolveRecognitionAssetPayload(
      document,
      new Map([["asset-source", new Blob(["12345678"], { type: "application/pdf" })]]),
      { assetId: "asset-source", sourceRegionId: "region-pdf" },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.mediaType).toBe("pdf");
    expect(result.value.pageIndex).toBe(1);
  });

  it("rejects a page index that conflicts with the PDF source region", () => {
    const document = workspaceV2WithPdfRegion();
    const result = resolveRecognitionAssetPayload(
      document,
      new Map([["asset-source", new Blob(["12345678"], { type: "application/pdf" })]]),
      { assetId: "asset-source", pageIndex: 2, sourceRegionId: "region-pdf" },
    );

    expect(result).toMatchObject({ ok: false, code: "SOURCE_REGION_FRAME_MISMATCH" });
  });

  it("rejects assets not referenced by the workspace", () => {
    const result = resolveRecognitionAssetPayload(
      workspace(),
      new Map([["foreign-asset", new Blob(["1234"])]]),
      { assetId: "foreign-asset" },
    );
    expect(result).toMatchObject({ ok: false, code: "ASSET_NOT_IN_WORKSPACE" });
  });

  it("rejects missing bytes and byte-size mismatches", () => {
    const document = workspace();
    expect(resolveRecognitionAssetPayload(document, new Map(), { assetId: "asset-source" }))
      .toMatchObject({ ok: false, code: "ASSET_BYTES_UNAVAILABLE" });
    expect(resolveRecognitionAssetPayload(
      document,
      new Map([["asset-source", new Blob(["12"], { type: "image/png" })]]),
      { assetId: "asset-source" },
    )).toMatchObject({ ok: false, code: "ASSET_SIZE_MISMATCH" });
  });

  it("rejects unsupported file types and invalid page indices", () => {
    expect(resolveRecognitionAssetPayload(
      workspace("application/msword", 4),
      new Map([["asset-source", new Blob(["1234"])]]),
      { assetId: "asset-source" },
    )).toMatchObject({ ok: false, code: "UNSUPPORTED_ASSET_MIME_TYPE" });

    expect(resolveRecognitionAssetPayload(
      workspace("application/pdf", 8),
      new Map([["asset-source", new Blob(["12345678"], { type: "application/pdf" })]]),
      { assetId: "asset-source", pageIndex: 3 },
    )).toMatchObject({ ok: false, code: "PAGE_INDEX_OUT_OF_RANGE" });
  });
});
