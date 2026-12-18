import { useEffect, useRef, useState } from "react";
import {
  destroyPdfDocument,
  openPdfBlob,
  preparePdfPage,
  startPdfPageRender,
  type PdfJsDocument,
  type PdfJsRenderTask,
} from "./pdfjs-loader";

export default function PdfAttachmentPreview({ blob, fileName }: { blob: Blob | undefined; fileName: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let document: PdfJsDocument | null = null;
    let renderTask: PdfJsRenderTask | null = null;
    setLoading(true);
    setError("");
    if (!blob) {
      setLoading(false);
      setError("داده فایل PDF در حافظه محلی پیدا نشد.");
      return;
    }
    void (async () => {
      try {
        const opened = await openPdfBlob(blob);
        document = opened;
        if (!active) {
          await destroyPdfDocument(opened);
          return;
        }
        const prepared = await preparePdfPage(opened, 0, {
          requestedScale: 1.1,
          maxCanvasPixels: 1_500_000,
        });
        if (!active) return;
        const canvas = canvasRef.current;
        if (!canvas) throw new Error("سطح نمایش PDF آماده نیست.");
        renderTask = startPdfPageRender(prepared, canvas);
        await renderTask.promise;
        if (active) setLoading(false);
      } catch (cause) {
        if (!active) return;
        setLoading(false);
        setError(cause instanceof Error ? cause.message : "پیش‌نمایش PDF انجام نشد.");
      }
    })();
    return () => {
      active = false;
      try { renderTask?.cancel(); } catch { /* Render may already be complete. */ }
      if (document) void destroyPdfDocument(document);
    };
  }, [blob]);

  return (
    <div className="input-pdf-attachment-preview" aria-label={`پیش‌نمایش فایل ${fileName}`}>
      {loading && <span>در حال آماده‌سازی صفحه اول PDF…</span>}
      {error && <span role="status">{error}</span>}
      <canvas ref={canvasRef} aria-label={`صفحه اول ${fileName}`} />
    </div>
  );
}
