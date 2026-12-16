import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import rendererWorkerUrl from "pdfjs-dist/legacy/build/pdf.renderer.mjs?url";

export type PdfJsPageViewport = {
  width: number;
  height: number;
  transform: number[];
};

export type PdfJsRenderTask = {
  promise: Promise<void>;
  cancel: () => void;
};

export type PdfJsPage = {
  pageNumber: number;
  view: number[];
  rotate: number;
  userUnit: number;
  getViewport: (options: { scale: number; rotation?: number }) => PdfJsPageViewport;
  render: (options: { canvas: HTMLCanvasElement; viewport: PdfJsPageViewport }) => PdfJsRenderTask;
  cleanup: () => void;
};

export type PdfJsDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPage>;
  destroy: () => Promise<void>;
};

type PdfJsRuntime = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let runtimePromise: Promise<PdfJsRuntime> | null = null;

/**
 * Load the pinned, locally bundled PDF.js runtime only when a PDF is opened.
 * Both workers are emitted by Vite from the exact same pdfjs-dist version;
 * no CDN or remote worker URL is used.
 */
export function loadPdfJsRuntime(): Promise<PdfJsRuntime> {
  if (!runtimePromise) {
    runtimePromise = import("pdfjs-dist/legacy/build/pdf.mjs").then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      pdfjs.GlobalWorkerOptions.rendererSrc = rendererWorkerUrl;
      return pdfjs;
    }).catch(error => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

/**
 * Open from a fresh byte copy. PDF.js may transfer/detach its input buffer to
 * the parser worker; the original IndexedDB Blob remains immutable and intact.
 */
export async function openPdfBlob(blob: Blob): Promise<PdfJsDocument> {
  if (blob.type !== "application/pdf") {
    throw new Error("فایل انتخاب‌شده از نوع PDF نیست.");
  }
  if (blob.size === 0) {
    throw new Error("فایل PDF خالی است.");
  }
  const pdfjs = await loadPdfJsRuntime();
  const data = new Uint8Array(await blob.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false });
  try {
    return await loadingTask.promise as unknown as PdfJsDocument;
  } catch (error) {
    await loadingTask.destroy();
    throw error;
  }
}
