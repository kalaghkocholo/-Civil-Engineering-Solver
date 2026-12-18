import pdfRendererWorkerUrl from "pdfjs-dist/legacy/build/pdf.renderer.mjs?url";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import {
  createPdfVisiblePageSourceFrame,
  type PdfVisiblePageSourceFrame,
} from "./pdf-source-frame";

export type PdfJsViewport = {
  width: number;
  height: number;
};

export type PdfJsRenderTask = {
  promise: Promise<void>;
  cancel: () => void;
};

export type PdfJsPage = {
  pageNumber: number;
  view: readonly number[];
  rotate: number;
  userUnit: number;
  getViewport: (options: { scale: number }) => PdfJsViewport;
  render: (parameters: { canvas: HTMLCanvasElement; viewport: PdfJsViewport }) => PdfJsRenderTask;
  cleanup?: () => boolean;
};

export type PdfJsDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPage>;
  destroy: () => Promise<void>;
};

type PdfJsModule = {
  GlobalWorkerOptions: {
    workerSrc: string;
    rendererSrc: string;
  };
  getDocument: (source: {
    data: Uint8Array;
    isEvalSupported: false;
  }) => { promise: Promise<PdfJsDocument> };
};

export type PreparedPdfPage = {
  pageIndex: number;
  page: PdfJsPage;
  viewport: PdfJsViewport;
  sourceFrame: PdfVisiblePageSourceFrame;
  scale: number;
};

let pdfJsModulePromise: Promise<PdfJsModule> | null = null;

async function getPdfJs(): Promise<PdfJsModule> {
  if (!pdfJsModulePromise) {
    pdfJsModulePromise = import("pdfjs-dist/legacy/build/pdf.mjs").then(module => {
      const pdfjs = module as unknown as PdfJsModule;
      // Keep both workers local and version-matched with the lazily loaded API.
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      pdfjs.GlobalWorkerOptions.rendererSrc = pdfRendererWorkerUrl;
      return pdfjs;
    }).catch(error => {
      pdfJsModulePromise = null;
      throw error;
    });
  }
  return pdfJsModulePromise;
}

/** Loads a PDF from a copy of the original Blob bytes; the stored Blob is never mutated. */
export async function openPdfBlob(blob: Blob): Promise<PdfJsDocument> {
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error("فایل PDF خالی یا نامعتبر است.");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
  });
  return loadingTask.promise;
}

/** Resolves a zero-based workspace page index to PDF.js's one-based page API. */
export async function preparePdfPage(
  document: PdfJsDocument,
  pageIndex: number,
  options: { requestedScale?: number; maxCanvasPixels?: number } = {},
): Promise<PreparedPdfPage> {
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= document.numPages) {
    throw new Error("شماره صفحه PDF خارج از محدوده است.");
  }
  const requestedScale = options.requestedScale ?? 1.5;
  const maxCanvasPixels = options.maxCanvasPixels ?? 8_000_000;
  if (!Number.isFinite(requestedScale) || requestedScale <= 0
    || !Number.isFinite(maxCanvasPixels) || maxCanvasPixels <= 0) {
    throw new Error("تنظیمات نمایش صفحه PDF نامعتبر است.");
  }

  const page = await document.getPage(pageIndex + 1);
  if (page.pageNumber !== pageIndex + 1) {
    throw new Error("شماره صفحه بازگشتی PDF.js با شناسه صفحه پروژه سازگار نیست.");
  }
  const baseViewport = page.getViewport({ scale: 1 });
  if (!Number.isFinite(baseViewport.width) || baseViewport.width <= 0
    || !Number.isFinite(baseViewport.height) || baseViewport.height <= 0) {
    throw new Error("ابعاد صفحه PDF معتبر نیست.");
  }
  const pixelLimitedScale = Math.sqrt(maxCanvasPixels / (baseViewport.width * baseViewport.height));
  const scale = Math.min(requestedScale, pixelLimitedScale);
  const viewport = page.getViewport({ scale });
  const sourceFrame = createPdfVisiblePageSourceFrame(pageIndex, page);

  return { pageIndex, page, viewport, sourceFrame, scale };
}

/** Starts one selected-page render. Call RenderTask.cancel() when the page is superseded. */
export function startPdfPageRender(
  prepared: PreparedPdfPage,
  canvas: HTMLCanvasElement,
): PdfJsRenderTask {
  canvas.width = Math.max(1, Math.ceil(prepared.viewport.width));
  canvas.height = Math.max(1, Math.ceil(prepared.viewport.height));
  const task = prepared.page.render({ canvas, viewport: prepared.viewport });
  return task;
}

export async function destroyPdfDocument(document: PdfJsDocument | null): Promise<void> {
  if (!document) return;
  await document.destroy();
}
/** Creates a bounded first-page thumbnail for the canvas attachment card. */
export async function createPdfThumbnail(
  blob: Blob,
  maxEdge = 1200,
): Promise<{ blob: Blob; width: number; height: number }> {
  const document = await openPdfBlob(blob);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const prepared = await preparePdfPage(document, 0, {
      requestedScale: 1.2,
      maxCanvasPixels: maxEdge * maxEdge,
    });
    const renderCanvas = window.document.createElement("canvas");
    canvas = renderCanvas;
    const renderTask = startPdfPageRender(prepared, renderCanvas);
    await renderTask.promise;
    const preview = await new Promise<Blob>((resolve, reject) => {
      renderCanvas.toBlob(
        result => result ? resolve(result) : reject(new Error("Could not encode the PDF preview.")),
        "image/webp",
        0.88,
      );
    });
    return { blob: preview, width: renderCanvas.width, height: renderCanvas.height };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    await destroyPdfDocument(document);
  }
}

