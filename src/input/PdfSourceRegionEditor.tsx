import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { InputAssetReference } from "./schema";
import type { InputSourceRegionV2 } from "./schema-v2";
import {
  destroyPdfDocument,
  openPdfBlob,
  preparePdfPage,
  startPdfPageRender,
  type PdfJsDocument,
  type PreparedPdfPage,
} from "./pdfjs-loader";
import { normalizePdfViewportPoint } from "./pdf-source-frame";

type Props = {
  asset: InputAssetReference;
  blob: Blob | undefined;
  regions: InputSourceRegionV2[];
  selectedRegionId: string | null;
  disabled: boolean;
  onSelectRegion: (regionId: string | null, polygon?: Array<{ u: number; v: number }>) => void;
  onSave: (region: InputSourceRegionV2) => Promise<void>;
  onDelete: (regionId: string) => Promise<void>;
};

function makeId(prefix: string): string {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${value}`;
}

export default function PdfSourceRegionEditor({
  asset, blob, regions, selectedRegionId, disabled, onSelectRegion, onSave, onDelete,
}: Props) {
  const [pdfDocument, setPdfDocument] = useState<PdfJsDocument | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [prepared, setPrepared] = useState<PreparedPdfPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Array<{ u: number; v: number }>>([]);
  const [pointerDownCount, setPointerDownCount] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ pointerId: number; index: number } | null>(null);

  useEffect(() => {
    let active = true;
    let opened: PdfJsDocument | null = null;
    setLoading(true);
    setError("");
    setPdfDocument(null);
    setPrepared(null);
    setPageIndex(0);
    setDraft([]);
    onSelectRegion(null);
    if (!blob) {
      setLoading(false);
      setError("بایت‌های فایل PDF در فضای ذخیره‌سازی محلی پیدا نشد.");
      return;
    }
    void openPdfBlob(blob).then(document => {
      opened = document;
      if (!active) {
        void destroyPdfDocument(document);
        return;
      }
      setPdfDocument(document);
      setLoading(false);
    }).catch(reason => {
      if (!active) return;
      setLoading(false);
      setError(reason instanceof Error ? reason.message : "بازکردن فایل PDF ناموفق بود.");
    });
    return () => {
      active = false;
      if (opened) void destroyPdfDocument(opened);
    };
  }, [asset.id, blob]);

  useEffect(() => {
    if (!pdfDocument) return;
    let active = true;
    setLoading(true);
    setError("");
    setPrepared(null);
    void preparePdfPage(pdfDocument, pageIndex).then(result => {
      if (active) setPrepared(result);
    }).catch(reason => {
      if (!active) return;
      setLoading(false);
      setError(reason instanceof Error ? reason.message : "آماده‌سازی صفحه PDF ناموفق بود.");
    });
    return () => { active = false; };
  }, [pdfDocument, pageIndex]);

  useEffect(() => {
    if (!prepared) return;
    let active = true;
    let renderTask: ReturnType<typeof startPdfPageRender> | null = null;
    const canvas = canvasRef.current;
    if (!canvas) {
      setLoading(false);
      setError("سطح نمایش PDF آماده نیست.");
      return;
    }
    try {
      renderTask = startPdfPageRender(prepared, canvas);
      void renderTask.promise.then(() => {
        if (active) setLoading(false);
      }).catch(reason => {
        if (!active || (reason instanceof Error && reason.name === "RenderingCancelledException")) return;
        setLoading(false);
        setError(reason instanceof Error ? reason.message : "رندر صفحه PDF ناموفق بود.");
      });
    } catch (reason) {
      setLoading(false);
      setError(reason instanceof Error ? reason.message : "شروع رندر صفحه PDF ناموفق بود.");
    }
    return () => {
      active = false;
      try { renderTask?.cancel(); } catch { /* render task may already be settled */ }
    };
  }, [prepared]);

  const pageRegions = regions.filter(region =>
    region.sourceFrame.kind === "pdf-visible-page" && region.sourceFrame.pageIndex === pageIndex);
  const selectedRegion = pageRegions.find(region => region.id === selectedRegionId) ?? null;

  useEffect(() => {
    if (selectedRegionId && !regions.some(region => region.id === selectedRegionId)) {
      setDraft([]);
      onSelectRegion(null);
    }
  }, [regions, selectedRegionId]);

  function pointFromEvent(event: ReactPointerEvent<SVGSVGElement>) {
    const svg = overlayRef.current;
    if (!svg || !prepared) return null;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    const x = ((event.clientX - bounds.left) / bounds.width) * prepared.viewport.width;
    const y = ((event.clientY - bounds.top) / bounds.height) * prepared.viewport.height;
    return normalizePdfViewportPoint({ x, y }, prepared.viewport);
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    setPointerDownCount(count => count + 1);
    if (disabled || loading || !prepared) return;
    const vertex = event.target instanceof Element ? event.target.closest("[data-pdf-region-vertex]") : null;
    if (vertex) {
      const index = Number(vertex.getAttribute("data-pdf-region-vertex"));
      if (!Number.isInteger(index) || index < 0 || index >= draft.length) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { pointerId: event.pointerId, index };
      return;
    }
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    setDraft(current => [...current, point]);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    setDraft(current => current.map((item, index) => index === drag.index ? point : item));
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  async function saveRegion() {
    if (!prepared || draft.length < 3) return;
    const existing = selectedRegion;
    if (existing && existing.assetId !== asset.id) return;
    const now = new Date().toISOString();
    await onSave({
      id: existing?.id ?? makeId("source-region"),
      assetId: asset.id,
      sourceFrame: prepared.sourceFrame,
      polygon: draft.map(point => ({ ...point })),
      createdAt: existing?.createdAt ?? now,
    });
  }

  function changePage(nextIndex: number) {
    if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= (pdfDocument?.numPages ?? 0)) return;
    setPageIndex(nextIndex);
    setDraft([]);
    dragRef.current = null;
    onSelectRegion(null);
  }

  return (
    <section className="input-v2-source-regions" aria-label="ناحیه‌های منبع PDF">
      <h3 className="input-v2-section-title">ناحیه‌های منبع PDF</h3>
      <p className="input-v2-help">صفحهٔ PDF پس از اعمال چرخش واقعی فایل نمایش داده می‌شود. مختصات ناحیه در همان صفحه و مستقل از بزرگ‌نمایی ذخیره می‌شود؛ فایل اصلی تغییر نمی‌کند.</p>
      {loading && <p className="input-v2-help" role="status">در حال بارگذاری و نمایش صفحهٔ PDF…</p>}
      {error && <p className="input-v2-warning" role="alert">{error}</p>}
      {pdfDocument && (
        <>
          <label className="input-v2-source-label" htmlFor={`pdf-page-${asset.id}`}>صفحهٔ مرجع</label>
          <div className="input-v2-pdf-page-control">
            <button type="button" onClick={() => changePage(pageIndex - 1)}
              disabled={disabled || pageIndex === 0}>صفحهٔ قبل</button>
            <select id={`pdf-page-${asset.id}`} aria-label="صفحهٔ PDF"
              value={pageIndex} disabled={disabled}
              onChange={event => changePage(Number(event.target.value))}>
              {Array.from({ length: pdfDocument.numPages }, (_, index) =>
                <option key={index} value={index}>صفحهٔ {index + 1}</option>)}
            </select>
            <button type="button" onClick={() => changePage(pageIndex + 1)}
              disabled={disabled || pageIndex >= pdfDocument.numPages - 1}>صفحهٔ بعد</button>
            <span>{pageIndex + 1} از {pdfDocument.numPages}</span>
          </div>
        </>
      )}
      {prepared && (
        <>
          <div className="input-v2-pdf-frame" style={{ aspectRatio: `${prepared.viewport.width} / ${prepared.viewport.height}` }}>
            <canvas ref={canvasRef} data-testid="v2-pdf-page-canvas" aria-label={`نمای صفحهٔ PDF شمارهٔ ${pageIndex + 1}`} />
            <svg ref={overlayRef} data-testid="v2-pdf-region-overlay"
              viewBox={`0 0 ${prepared.viewport.width} ${prepared.viewport.height}`}
              data-pdf-region-draft-count={draft.length} data-pdf-region-pointer-count={pointerDownCount} role="img" aria-label="صفحه PDF و محدوده‌های منبع"
              onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}>
              {pageRegions.filter(region => region.id !== selectedRegionId).map(region => (
                <polygon key={region.id} data-testid={`v2-pdf-source-region-${region.id}`}
                  points={region.polygon.map(point => `${point.u * prepared.viewport.width},${point.v * prepared.viewport.height}`).join(" ")}
                  fill="#66d6b5" fillOpacity="0.16" stroke="#55c8a8" vectorEffect="non-scaling-stroke" />
              ))}
              {draft.length >= 2 && <polyline data-testid="v2-pdf-source-region-draft"
                points={draft.map(point => `${point.u * prepared.viewport.width},${point.v * prepared.viewport.height}`).join(" ")}
                fill={draft.length >= 3 ? "#f2c879" : "none"} fillOpacity="0.16"
                stroke="#f2c879" vectorEffect="non-scaling-stroke" />}
              {draft.map((point, index) => <circle key={index} data-pdf-region-vertex={index}
                cx={point.u * prepared.viewport.width} cy={point.v * prepared.viewport.height}
                r={Math.max(prepared.viewport.width, prepared.viewport.height) * 0.012}
                fill="#ffe1a0" stroke="#172832" vectorEffect="non-scaling-stroke" />)}
            </svg>
          </div>
          <p className="input-v2-help">{prepared.viewport.width.toFixed(0)} × {prepared.viewport.height.toFixed(0)} واحد نمایشی · چرخش {prepared.sourceFrame.rotationDeg}° · {pageRegions.length} ناحیه در این صفحه</p>
          <div className="input-v2-source-region-list" aria-label="فهرست ناحیه‌های صفحه PDF">
            {pageRegions.map((region, index) => (
              <button type="button" key={region.id}
                className={selectedRegionId === region.id ? "selected" : ""}
                aria-pressed={selectedRegionId === region.id}
                onClick={() => {
                  onSelectRegion(region.id, region.polygon.map(point => ({ ...point })));
                  setDraft(region.polygon.map(point => ({ ...point })));
                }} disabled={disabled}>
                ناحیه {index + 1} · ویرایش
              </button>
            ))}
          </div>
          <div className="input-v2-source-actions">
            <button type="button" onClick={() => { onSelectRegion(null); setDraft([]); setError(""); }}
              disabled={disabled}>ناحیهٔ جدید</button>
            <button type="button" onClick={() => setDraft([])} disabled={disabled || draft.length === 0}>پاک‌کردن رسم</button>
            <button type="button" onClick={() => setDraft(current => current.slice(0, -1))}
              disabled={disabled || draft.length === 0}>حذف آخرین رأس</button>
            <button type="button" onClick={() => void saveRegion()}
              disabled={disabled || draft.length < 3 || loading}>
              {selectedRegion ? "ذخیره تغییرات ناحیه" : "ذخیره ناحیه جدید"}
            </button>
            {selectedRegion && <button type="button" className="input-v2-source-delete"
              onClick={() => void onDelete(selectedRegion.id)} disabled={disabled}>حذف ناحیه</button>}
          </div>
          <p className="input-v2-help">برای رسم، روی صفحه رأس‌ها را به‌ترتیب لمس کنید. برای ویرایش، ناحیه را انتخاب و رأس‌های آن را جابه‌جا کنید؛ سپس تغییرات را ذخیره کنید.</p>
        </>
      )}
    </section>
  );
}
