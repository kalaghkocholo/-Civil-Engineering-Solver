import { useEffect, useState } from "react";
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import type { RecognitionResultSet } from "./recognition-schema";
import { loadInputWorkspaceAssetById } from "./storage";
import { createImagePreview } from "./image-preview";
import {
  destroyPdfDocument,
  openPdfBlob,
  preparePdfPage,
  startPdfPageRender,
  type PdfJsDocument,
  type PdfJsRenderTask,
} from "./pdfjs-loader";
import {
  getRecognitionAssetRegionEvidence,
  getRecognitionPolygonSvgPoints,
} from "./recognition-preview";

type Props = {
  source: InputWorkspaceDocumentAny;
  result: RecognitionResultSet;
  selectedHypothesisId: string;
  onSelectHypothesis: (id: string) => void;
};

type PreviewState = {
  url: string;
  width: number;
  height: number;
  assetId: string;
  pageIndex?: number;
};

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob
      ? resolve(blob)
      : reject(new Error("ساخت پیش‌نمایش صفحه PDF ناموفق بود.")), "image/png");
  });
}

export default function RecognitionSourcePreview({
  source, result, selectedHypothesisId, onSelectHypothesis,
}: Props) {
  const selected = result.hypotheses.find(item => item.id === selectedHypothesisId)
    ?? result.hypotheses[0];
  const selectedEvidence = selected
    ? getRecognitionAssetRegionEvidence(selected.evidence)[0]
    : undefined;
  const assetId = selectedEvidence?.assetId ?? "";
  const pageIndex = selectedEvidence?.pageIndex;
  const asset = source.assets.find(item => item.id === assetId);
  const isPdf = asset?.mimeType.toLowerCase() === "application/pdf";
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    let pdf: PdfJsDocument | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let renderTask: PdfJsRenderTask | null = null;
    setPreview(null);

    if (!assetId || !asset || (isPdf && pageIndex === undefined)) {
      setStatus("برای این فرضیه، مختصات ناحیه‌ای از تصویر یا صفحه PDF ثبت نشده است.");
      return () => { active = false; };
    }

    setStatus("در حال آماده‌سازی تصویر اصلی و مختصات شواهد…");
    void (async () => {
      try {
        const original = await loadInputWorkspaceAssetById(source.metadata.id, assetId);
        if (!original) throw new Error("فایل اصلی این شاهد در فضای ورودی پیدا نشد.");
        if (!active) return;

        let displayBlob: Blob;
        let width: number;
        let height: number;
        if (isPdf) {
          pdf = await openPdfBlob(original);
          if (!active) return;
          const prepared = await preparePdfPage(pdf, pageIndex as number, {
            requestedScale: 1.5,
            maxCanvasPixels: 4_000_000,
          });
          canvas = document.createElement("canvas");
          renderTask = startPdfPageRender(prepared, canvas);
          await renderTask.promise;
          if (!active) return;
          width = canvas.width;
          height = canvas.height;
          displayBlob = await canvasToPng(canvas);
        } else {
          const imagePreview = await createImagePreview(original, 1600);
          displayBlob = imagePreview.blob;
          width = imagePreview.width;
          height = imagePreview.height;
        }

        if (!active) return;
        objectUrl = URL.createObjectURL(displayBlob);
        setPreview({ url: objectUrl, width, height, assetId, ...(pageIndex !== undefined ? { pageIndex } : {}) });
        setStatus("");
      } catch (cause) {
        if (active) {
          setStatus(cause instanceof Error ? cause.message : "پیش‌نمایش منبع در دسترس نیست.");
        }
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
        }
        if (pdf) {
          const currentPdf = pdf;
          pdf = null;
          await destroyPdfDocument(currentPdf).catch(() => undefined);
        }
      }
    })();

    return () => {
      active = false;
      renderTask?.cancel();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
        canvas = null;
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source, assetId, pageIndex, isPdf, asset]);

  const visibleEvidence = result.hypotheses.flatMap(hypothesis =>
    getRecognitionAssetRegionEvidence(hypothesis.evidence)
      .filter(reference => reference.assetId === assetId && reference.pageIndex === pageIndex)
      .map((reference, index) => ({
        hypothesisId: hypothesis.id,
        polygon: reference.polygon,
        key: hypothesis.id + "-" + index,
      })),
  );

  return (
    <section className="input-recognition-source-preview" aria-label="پیش‌نمایش تصویری شواهد OCR">
      <div className="input-recognition-preview-heading">
        <strong>محل تشخیص روی منبع اصلی</strong>
        <span>{asset?.fileName ?? "منبع انتخاب‌نشده"}{pageIndex === undefined ? "" : " · صفحه " + (pageIndex + 1)}</span>
      </div>
      {preview && (
        <div className="input-recognition-preview-frame">
          <img src={preview.url} alt={"پیش‌نمایش " + (asset?.fileName ?? "فایل منبع")} />
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="group"
            aria-label="کادرهای خطوط تشخیص‌داده‌شده">
            {visibleEvidence.map(item => (
              <polygon
                key={item.key}
                points={getRecognitionPolygonSvgPoints(item.polygon)}
                className={item.hypothesisId === selectedHypothesisId
                  ? "input-recognition-polygon selected"
                  : "input-recognition-polygon"}
                role="button"
                tabIndex={0}
                aria-label={"انتخاب فرضیه " + item.hypothesisId}
                onClick={() => onSelectHypothesis(item.hypothesisId)}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectHypothesis(item.hypothesisId);
                  }
                }}
              />
            ))}
          </svg>
        </div>
      )}
      {status && <p className="input-recognition-preview-status" role="status">{status}</p>}
      <p className="input-recognition-preview-note">
        کادرها با مختصات نرمال‌شدهٔ فایل اصلی ترسیم می‌شوند؛ بزرگ‌نمایی پیش‌نمایش مختصات شواهد را تغییر نمی‌دهد.
        انتخاب کادر، فرضیهٔ متناظر را در فهرست مشخص می‌کند.
      </p>
    </section>
  );
}
