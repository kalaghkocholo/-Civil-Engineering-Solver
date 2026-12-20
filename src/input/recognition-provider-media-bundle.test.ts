import { describe, expect, it } from "vitest";
import type { RecognitionProviderRequestV1 } from "./workspace-evidence-recognition-adapter";
import type { RecognitionMediaPackageV1 } from "./recognition-media-package";
import {
  createRecognitionProviderMediaBundle,
  inspectRecognitionProviderMediaBundleCompatibility,
  RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT,
} from "./recognition-provider-media-bundle";

const request = (): RecognitionProviderRequestV1 => ({
  format: "CIVIL_RECOGNITION_PROVIDER_REQUEST",
  requestVersion: 1,
  source: {
    workspaceId: "workspace-1",
    inputRevisionId: "revision-1",
    workspaceSchemaVersion: 2,
  },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [],
  excludedItems: [],
  omittedItems: [],
  sourceAssets: [{
    id: "asset-1",
    fileName: "drawing.png",
    mimeType: "image/png",
    sizeBytes: 1200,
    acquisition: "file-picker",
    createdAt: "2026-12-19T00:00:00.000Z",
  }],
  assetPayloadsIncluded: false,
  v2Context: {
    zOrder: [],
    groups: [],
    groupMemberships: [],
    sourceRegions: [{
      id: "region-1",
      assetId: "asset-1",
      sourceFrame: { kind: "image-pixels", widthPx: 1000, heightPx: 500, origin: "top-left" },
      polygon: [{ u: 0.1, v: 0.2 }, { u: 0.6, v: 0.2 }, { u: 0.6, v: 0.7 }],
      createdAt: "2026-12-19T00:00:00.000Z",
    }],
    spatialRelationships: [],
    provenance: [],
  },
});

const mediaPackage = (): RecognitionMediaPackageV1 => ({
  format: "CIVIL_RECOGNITION_MEDIA_PACKAGE",
  version: 1,
  source: {
    workspaceId: "workspace-1",
    inputRevisionId: "revision-1",
    assetId: "asset-1",
    originalMimeType: "image/png",
    mediaType: "image",
    sourceRegionId: "region-1",
    sourceFrame: { kind: "image-pixels", widthPx: 1000, heightPx: 500, origin: "top-left" },
  },
  payload: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/webp" }),
  mimeType: "image/webp",
  transform: {
    sourcePixelBounds: { x: 100, y: 100, width: 500, height: 250 },
    sourceDimensions: { width: 1000, height: 500 },
    outputDimensions: { width: 500, height: 250 },
    outputToSourceNormalized: { uOffset: 0.1, vOffset: 0.2, uScale: 0.001, vScale: 0.002 },
    sourcePolygon: [{ u: 0.1, v: 0.2 }, { u: 0.6, v: 0.2 }, { u: 0.6, v: 0.7 }],
    packagePolygon: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }],
  },
});

const limits = { maxPayloadBytesPerItem: 1024, maxTotalPayloadBytes: 2048 };

const localImageOcrProvider = () => ({
  format: "CIVIL_RECOGNITION_PROVIDER_CONTRACT",
  contractVersion: 1,
  providerId: "local-image-ocr",
  displayName: "Local image OCR",
  providerVersion: "1",
  adapterVersion: "1",
  execution: "local",
  inputKinds: ["raster-image"],
  tasks: ["printed-text-ocr"],
  languages: [],
  outputFeatures: ["text-spans"],
  dataPolicy: {
    processing: "local",
    sourceTransmission: "none",
    retention: "not-retained",
  },
} as const);

describe("recognition provider media bundle", () => {
  it("binds media to the exact workspace revision without sending it", () => {
    const bundle = createRecognitionProviderMediaBundle(request(), [mediaPackage()], limits);
    expect(bundle.format).toBe(RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT);
    expect(bundle.workspaceId).toBe("workspace-1");
    expect(bundle.inputRevisionId).toBe("revision-1");
    expect(bundle.items).toHaveLength(1);
    expect(bundle.items[0].payload.size).toBe(4);
    expect(bundle.totalByteSize).toBe(4);
    expect(bundle.transport).toBe("not-sent");
  });

  it("rejects a package from a different workspace revision", () => {
    const candidate = mediaPackage();
    const wrongRevision = {
      ...candidate,
      source: { ...candidate.source, inputRevisionId: "revision-stale" },
    };
    expect(() => createRecognitionProviderMediaBundle(
      request(), [wrongRevision], limits,
    )).toThrow(/different workspace or input revision/);
  });

  it("rejects unknown asset identity and source-region mismatches", () => {
    const candidate = mediaPackage();
    expect(() => createRecognitionProviderMediaBundle(request(), [{
      ...candidate,
      source: { ...candidate.source, assetId: "other-asset" },
    }], limits)).toThrow(/asset identity/);

    expect(() => createRecognitionProviderMediaBundle(request(), [{
      ...candidate,
      source: { ...candidate.source, sourceRegionId: "missing-region" },
    }], limits)).toThrow(/source region\/frame/);
  });

  it("requires explicit caller byte limits and enforces item and total sizes", () => {
    expect(() => createRecognitionProviderMediaBundle(
      request(), [mediaPackage()], { maxPayloadBytesPerItem: 0, maxTotalPayloadBytes: 10 },
    )).toThrow(/positive safe-integer/);
    expect(() => createRecognitionProviderMediaBundle(
      request(), [mediaPackage()], { maxPayloadBytesPerItem: 3, maxTotalPayloadBytes: 10 },
    )).toThrow(/per-item byte limit/);

    const withoutRegion = mediaPackage();
    const { sourceRegionId: _regionId, sourceFrame: _frame, ...sourceWithoutRegion } = withoutRegion.source;
    expect(() => createRecognitionProviderMediaBundle(
      request(), [withoutRegion, { ...mediaPackage(), source: sourceWithoutRegion }],
      { maxPayloadBytesPerItem: 10, maxTotalPayloadBytes: 7 },
    )).toThrow(/total byte limit/);
  });

  it("rejects duplicate source identities and empty bundles", () => {
    const candidate = mediaPackage();
    expect(() => createRecognitionProviderMediaBundle(
      request(), [candidate, candidate], limits,
    )).toThrow(/duplicate/);
    expect(() => createRecognitionProviderMediaBundle(request(), [], limits)).toThrow(/at least one/);
  });

  it("rejects a PDF payload without a valid page index", () => {
    const candidate = mediaPackage();
    const { pageIndex: _pageIndex, ...pdfSourceWithoutPage } = candidate.source;
    // The original asset must itself be a PDF, otherwise the MIME consistency
    // check (correctly) fires before the page-index check is reached.
    const baseRequest = request();
    const pdfRequest: RecognitionProviderRequestV1 = {
      ...baseRequest,
      sourceAssets: [{
        ...baseRequest.sourceAssets[0],
        fileName: "drawing.pdf",
        mimeType: "application/pdf",
      }],
    };
    const pdfPackage = {
      ...candidate,
      source: {
        ...pdfSourceWithoutPage,
        originalMimeType: "application/pdf",
        mediaType: "pdf" as const,
      },
    };
    expect(() => createRecognitionProviderMediaBundle(
      pdfRequest, [pdfPackage], limits,
    )).toThrow(/page index/);
  });

  it("rejects a PDF package whose original asset is not a PDF", () => {
    const candidate = mediaPackage();
    const { pageIndex: _pageIndex, ...sourceWithoutPage } = candidate.source;
    expect(() => createRecognitionProviderMediaBundle(request(), [{
      ...candidate,
      source: { ...sourceWithoutPage, mediaType: "pdf" as const },
    }], limits)).toThrow(/PDF media package MIME type/);
  });

  it("rejects a fabricated transform that does not map to the source polygon", () => {
    const candidate = mediaPackage();
    expect(() => createRecognitionProviderMediaBundle(request(), [{
      ...candidate,
      transform: {
        ...candidate.transform,
        outputToSourceNormalized: {
          ...candidate.transform.outputToSourceNormalized,
          uOffset: 0.9,
        },
      },
    }], limits)).toThrow(/format, MIME type or Blob payload is invalid/);
  });

  it("preflights only the media modality actually present in the bundle", () => {
    const sourceRequest = request();
    const bundle = createRecognitionProviderMediaBundle(sourceRequest, [mediaPackage()], limits);
    expect(inspectRecognitionProviderMediaBundleCompatibility(
      localImageOcrProvider(), sourceRequest, bundle, ["printed-text-ocr"],
    )).toEqual([]);

    const pdfOnlyProvider = {
      ...localImageOcrProvider(),
      providerId: "local-pdf-ocr",
      inputKinds: ["pdf-page"],
    } as const;
    const issues = inspectRecognitionProviderMediaBundleCompatibility(
      pdfOnlyProvider, sourceRequest, bundle, ["printed-text-ocr"],
    );
    expect(issues.some(issue => issue.code === "INPUT_NOT_AVAILABLE")).toBe(true);
  });

  it("rejects a bundle from another request revision during provider preflight", () => {
    const sourceRequest = request();
    const bundle = createRecognitionProviderMediaBundle(sourceRequest, [mediaPackage()], limits);
    const staleRequest = {
      ...sourceRequest,
      source: { ...sourceRequest.source, inputRevisionId: "revision-newer" },
    };
    const issues = inspectRecognitionProviderMediaBundleCompatibility(
      localImageOcrProvider(), staleRequest, bundle, ["printed-text-ocr"],
    );
    expect(issues.some(issue => issue.code === "INPUT_NOT_AVAILABLE")).toBe(true);
  });
});
