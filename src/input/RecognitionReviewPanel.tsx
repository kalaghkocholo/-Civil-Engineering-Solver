import { useEffect, useRef, useState } from "react";
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import {
  parseRecognitionResultSetJson,
  type RecognitionResultSet,
  type RecognitionReviewState,
} from "./recognition-schema";
import { assertRecognitionJobStillCurrent, assertRecognitionResultSetCurrent, getRecognitionSourceIdentity } from "./recognition-session";
import {
  loadRecognitionResultSetForSource,
  saveRecognitionResultSetForSource,
} from "./recognition-storage";
import { loadInputWorkspaceAssetById } from "./storage";
import { resolveRecognitionAssetPayload } from "./recognition-asset-payload";
import { createRecognitionMediaPackage } from "./recognition-media-package";
import { createRecognitionResultSetFromOcrLines } from "./ocr-result-adapter";
import { recognizeWithParisaOcr } from "./ocr/parisa-ocr-client";
import { OCR_ROUTES } from "./ocr/ocr-route-registry";
import RecognitionSourcePreview from "./RecognitionSourcePreview";
import { getParisaOcrOfflineStatus, prepareParisaOcrOffline } from "./ocr/parisa-ocr-offline";

import { createEvidenceDocumentFromRecognition } from "../engineering/evidence-document";
import { persistRecognitionEvidenceLocally } from "../engineering/engineering-workflow";
import { loadAnalysisDossierLocally } from "../engineering/analysis-dossier-storage";
type Props = { source: InputWorkspaceDocumentAny };

const reviewLabels: Record<RecognitionReviewState, string> = {
  proposed: "پیشنهادی",
  needs_review: "نیازمند بازبینی",
  confirmed: "تأییدشده توسط کاربر",
  rejected: "ردشده توسط کاربر",
};

function evidenceLabel(reference: RecognitionResultSet["hypotheses"][number]["evidence"][number]): string {
  switch (reference.kind) {
    case "canvas-item": return `جزء بوم: ${reference.itemId}`;
    case "stroke-range": return `بازه دست‌خط: ${reference.itemId} · نقاط ${reference.startPointIndex} تا ${reference.endPointIndex}`;
    case "text-range": return `بازه متن: ${reference.itemId} · نویسه‌های ${reference.startChar} تا ${reference.endChar}`;
    case "asset": return `فایل پیوست: ${reference.assetId}`;
    case "asset-region": return `ناحیه فایل: ${reference.assetId}${reference.pageIndex === undefined ? "" : ` · صفحه ${reference.pageIndex + 1}`}`;
  }
}

export default function RecognitionReviewPanel({ source }: Props) {
  const [json, setJson] = useState("");
  const [result, setResult] = useState<RecognitionResultSet | null>(null);
  const [selectedHypothesisId, setSelectedHypothesisId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [persistenceStatus, setPersistenceStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dossierStatus, setDossierStatus] = useState("");
  const [dossierBusy, setDossierBusy] = useState(false);
  const [selectedOcrAssetId, setSelectedOcrAssetId] = useState("");
  const [selectedOcrPageNumber, setSelectedOcrPageNumber] = useState("1");
  const [selectedOcrRegionId, setSelectedOcrRegionId] = useState("");
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState("");
  const [ocrOfflineState, setOcrOfflineState] = useState<"checking" | "missing" | "downloading" | "ready" | "error">("checking");
  const [ocrOfflineMessage, setOcrOfflineMessage] = useState("در حال بررسی فایل‌های محلی OCR…");
  const ocrAbortRef = useRef<AbortController | null>(null);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const [semanticDrafts, setSemanticDrafts] = useState<Record<string, { meaning: string; factKind: string; factValue: string }>>({});
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    void getParisaOcrOfflineStatus().then(status => {
      if (!active) return;
      setOcrOfflineState(status.ready ? "ready" : "missing");
      setOcrOfflineMessage(status.ready
        ? `همهٔ فایل‌های مدل و موتور OCR روی دستگاه ذخیره شده‌اند؛ آمادهٔ اجرای آفلاین است. نسخه: ${status.packageVersion ?? "نامشخص"}`
        : `${status.missing.length} فایل از ${status.missing.length + status.cached.length} فایل OCR هنوز ذخیره نشده است.`);
    }).catch(cause => {
      if (!active) return;
      setOcrOfflineState("error");
      setOcrOfflineMessage(cause instanceof Error ? cause.message : "وضعیت حافظهٔ آفلاین OCR قابل بررسی نیست.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrBusy(false);
    setOcrStatus("");
    setSelectedOcrAssetId(source.assets.find(asset => asset.mimeType.toLowerCase().startsWith("image/") || asset.mimeType.toLowerCase() === "application/pdf")?.id ?? "");
    setSelectedOcrPageNumber("1");
    setSelectedOcrRegionId("");
    let active = true;
    setHydrated(false);
    setResult(null);
    setSelectedHypothesisId("");
    setMessage("");
    setError("");
    setPersistenceStatus("idle");

    void loadRecognitionResultSetForSource(source).then(saved => {
      if (!active) return;
      if (saved) {
        setResult(saved);
        setSelectedHypothesisId(saved.hypotheses[0]?.id ?? "");
        setMessage(`${saved.hypotheses.length} فرضیه و وضعیت بازبینی قبلی برای همین نسخهٔ بوم بازیابی شد.`);
      }
    }).catch(cause => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : "بازیابی نتایج تشخیص ناموفق بود.");
    }).finally(() => {
      if (active) setHydrated(true);
    });

    return () => {
      active = false;
      ocrAbortRef.current?.abort();
    };
  }, [source]);

  useEffect(() => {
    if (!hydrated || !result) return;
    let active = true;
    setPersistenceStatus("saving");
    const snapshot = result;
    const queuedSave = saveQueueRef.current.catch(() => undefined).then(() =>
      saveRecognitionResultSetForSource(snapshot, source));
    saveQueueRef.current = queuedSave;
    void queuedSave.then(() => {
      if (active) setPersistenceStatus("saved");
    }).catch(cause => {
      if (active) {
        setPersistenceStatus("error");
        setError(cause instanceof Error ? cause.message : "ذخیرهٔ وضعیت بازبینی ناموفق بود.");
      }
    });
    return () => { active = false; };
  }, [hydrated, result, source]);

  function importResults() {
    try {
      const parsed = parseRecognitionResultSetJson(json, source);
      assertRecognitionResultSetCurrent(parsed, source);
      setResult(parsed);
      setSelectedHypothesisId(parsed.hypotheses[0]?.id ?? "");
      setError("");
      setMessage(`${parsed.hypotheses.length} فرضیه به نسخهٔ فعلی بوم متصل شد. هیچ مدل مهندسی یا دادهٔ Solver ساخته نشده است.`);
    } catch (cause) {
      setResult(null);
      setMessage("");
      setError(cause instanceof Error ? cause.message : "ورود نتایج تشخیص ناموفق بود.");
    }
  }

  async function prepareLocalOcrOffline() {
    if (ocrOfflineState === "downloading" || ocrBusy) return;
    setOcrOfflineState("downloading");
    setOcrOfflineMessage("در حال بررسی فضای دستگاه و آماده‌سازی ذخیره‌سازی محلی OCR…");
    try {
      let persistenceNote = "";
      if (navigator.storage?.persist) {
        const persisted = await navigator.storage.persist();
        if (!persisted) {
          persistenceNote = " مرورگر تضمین ماندگاری دائمی Cache را نداد؛ ممکن است iOS در فشار کمبود فضا داده‌های وب را پاک کند.";
        }
      } else {
        persistenceNote = " این مرورگر API تضمین ماندگاری را ارائه نمی‌کند؛ ممکن است iOS در فشار کمبود فضا داده‌های وب را پاک کند.";
      }
      if (navigator.storage?.estimate) {
        const estimate = await navigator.storage.estimate();
        if (typeof estimate.quota === "number" && typeof estimate.usage === "number"
          && estimate.quota - estimate.usage < 36_000_000) {
          throw new Error("فضای آزاد ذخیره‌سازی مرورگر برای بستهٔ OCR کافی به نظر نمی‌رسد؛ دست‌کم حدود ۳۶ مگابایت فضای آزاد لازم است.");
        }
      }
      setOcrOfflineMessage("در حال دریافت و ذخیرهٔ فایل‌های مدل، ONNX Runtime و WASM…");
      const status = await prepareParisaOcrOffline(progress => {
        setOcrOfflineMessage(
          `ذخیرهٔ فایل ${progress.completed} از ${progress.total}: ${progress.asset.split("/").pop()}`,
        );
      });
      if (!status.ready) throw new Error("همهٔ فایل‌های لازم OCR ذخیره نشدند؛ دوباره تلاش کنید.");
      setOcrOfflineState("ready");
      setOcrOfflineMessage(`بستهٔ ${status.packageVersion ?? "OCR"} کامل، اعتبارسنجی و فعال شد؛ نسخهٔ قبلی تا پایان این فرایند حفظ شد. اجرای OCR بدون اینترنت ممکن است.` + persistenceNote);
    } catch (cause) {
      setOcrOfflineState("error");
      setOcrOfflineMessage(cause instanceof Error ? cause.message : "ذخیرهٔ آفلاین OCR ناموفق بود.");
    }
  }

  async function runLocalOcr() {
    if (!selectedOcrAssetId || ocrBusy) return;
    const sourceIdentity = getRecognitionSourceIdentity(source);
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setOcrBusy(true);
    setOcrStatus("در حال آماده‌سازی پردازش محلی…");
    setError("");
    try {
      if (!("serviceWorker" in navigator)) {
        throw new Error("این مرورگر برای ذخیرهٔ آفلاین مدل OCR از Service Worker پشتیبانی نمی‌کند.");
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        throw new Error("حافظهٔ آفلاین OCR در نسخهٔ توسعه فعال نیست؛ از نسخهٔ نصب‌شده یا نسخهٔ منتشرشده استفاده کنید.");
      }
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        throw new Error("برای فعال‌شدن حافظهٔ آفلاین مدل OCR، یک‌بار صفحه را تازه‌سازی کنید.");
      }

      let offlineStatus = await getParisaOcrOfflineStatus();
      if (!offlineStatus.ready) {
        // A user-requested OCR run also authorizes recovery after browser storage eviction.
        setOcrOfflineState("downloading");
        setOcrOfflineMessage("بخشی از بستهٔ OCR در حافظهٔ مرورگر موجود نیست؛ در حال بازیابی و اعتبارسنجی فایل‌های حذف‌شده…");
        offlineStatus = await prepareParisaOcrOffline(progress => {
          setOcrOfflineMessage(
            `بازیابی فایل ${progress.completed} از ${progress.total}: ${progress.asset.split("/").pop()}`,
          );
        });
        if (!offlineStatus.ready) {
          setOcrOfflineState("error");
          throw new Error("بازیابی خودکار بستهٔ OCR کامل نشد؛ اتصال اینترنت و فضای ذخیره‌سازی دستگاه را بررسی کنید.");
        }
        setOcrOfflineState("ready");
        setOcrOfflineMessage(`بستهٔ OCR نسخهٔ ${offlineStatus.packageVersion ?? "محلی"} بازیابی و اعتبارسنجی شد.`);
      }
      const currentSource = sourceRef.current;
      const asset = currentSource.assets.find(item => item.id === selectedOcrAssetId);
      if (!asset) throw new Error("فایل انتخاب‌شده دیگر در نسخهٔ فعلی بوم وجود ندارد.");
      const isPdf = asset.mimeType.toLowerCase() === "application/pdf";
      const pageIndex = isPdf ? Number(selectedOcrPageNumber) - 1 : undefined;
      if (isPdf && (!Number.isSafeInteger(pageIndex) || (pageIndex as number) < 0)) {
        throw new Error("شماره صفحه PDF باید یک عدد صحیح بزرگ‌تر از صفر باشد.");
      }

      const blob = await loadInputWorkspaceAssetById(currentSource.metadata.id, asset.id);
      if (!blob) throw new Error("فایل انتخاب‌شده در فضای ورودی پیدا نشد.");
      if (controller.signal.aborted) throw new DOMException("OCR cancelled.", "AbortError");

      const resolved = resolveRecognitionAssetPayload(
        currentSource,
        new Map([[asset.id, blob]]),
        {
          assetId: asset.id,
          ...(pageIndex !== undefined ? { pageIndex } : {}),
          ...(selectedOcrRegionId ? { sourceRegionId: selectedOcrRegionId } : {}),
        },
      );
      if (!resolved.ok) throw new Error(resolved.message);

      setOcrStatus(isPdf
        ? `در حال آماده‌سازی صفحه ${selectedOcrPageNumber} از PDF…`
        : "در حال آماده‌سازی تصویر و حفظ مختصات منبع…");
      const media = await createRecognitionMediaPackage(resolved.value, {
        maxImageEdge: 2600,
        maxPdfCanvasPixels: 8_000_000,
        requestedPdfScale: 4,
        outputMimeType: "image/png",
      });
      if (controller.signal.aborted) throw new DOMException("OCR cancelled.", "AbortError");

      const objectUrl = URL.createObjectURL(media.payload);
      let raster: { width: number; height: number; data: Uint8ClampedArray };
      try {
        const image = new Image();
        image.src = objectUrl;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) {
          throw new Error("تصویر آماده‌شده برای OCR ابعاد معتبری ندارد.");
        }
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("بوم موقت برای آماده‌سازی تصویر در دسترس نیست.");
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        raster = { width: canvas.width, height: canvas.height, data: pixels.data };
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }

      const output = await recognizeWithParisaOcr({
        width: raster.width,
        height: raster.height,
        rgba: raster.data,
      }, {
        signal: controller.signal,
        onProgress: progress => {
          const percent = progress.progress === undefined ? "" : ` ${Math.round(progress.progress * 100)}٪`;
          const labels: Record<string, string> = {
            metadata: "خواندن مشخصات مدل",
            runtime: "آماده‌سازی موتور محاسباتی محلی",
            download: "بارگذاری مدل‌های ذخیره‌شده روی دستگاه",
            initialize: "راه‌اندازی مدل OCR",
            detect: "تشخیص محل خطوط متن",
            read: "خواندن متن و بازسازی ترتیب فارسی و انگلیسی",
            "tile-start": "آماده‌سازی قطعه تصویر",
            "tile-detect": "تشخیص خطوط در قطعه",
            "tile-read": "خواندن متن قطعه",
            "tile-complete": "تکمیل قطعه",
            complete: "تکمیل پردازش تصویر",
          };
          const tileProgress = progress.currentTile && progress.totalTiles
            ? ` · قطعه ${progress.currentTile} از ${progress.totalTiles}`
            : "";
          setOcrStatus((labels[progress.stage] ?? "پردازش تصویر") + tileProgress + percent);
        },
      });
      assertRecognitionJobStillCurrent(sourceIdentity, sourceRef.current);
      const resultSet = createRecognitionResultSetFromOcrLines({
        id: `parisa-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        source: sourceRef.current,
        sourceFrame: {
          assetId: media.source.assetId,
          ...(media.source.pageIndex !== undefined ? { pageIndex: media.source.pageIndex } : {}),
          ...(media.source.sourceRegionId ? { sourceRegionId: media.source.sourceRegionId } : {}),
          outputWidth: raster.width,
          outputHeight: raster.height,
          outputToSourceNormalized: media.transform.outputToSourceNormalized,
        },
        engine: {
          provider: output.engine.provider,
          model: output.engine.model,
          version: output.engine.version,
          method: "ocr",
        },
        lines: output.lines,
      });
      setResult(resultSet);
      setSelectedHypothesisId(resultSet.hypotheses[0]?.id ?? "");
      const recognizedLineCount = resultSet.hypotheses.filter(hypothesis => hypothesis.kind === "text" && !hypothesis.semanticAssessment).length;
      const quantityCandidateCount = resultSet.hypotheses.filter(hypothesis => hypothesis.kind === "number").length;
      const engineeringTermCandidateCount = resultSet.hypotheses.filter(hypothesis => hypothesis.semanticAssessment?.engineeringFactKind === "engineering-term-mention").length;
      setMessage(`${recognizedLineCount} خط متن از ${isPdf ? "صفحه PDF" : "تصویر"} استخراج شد؛ ${quantityCandidateCount} جفت عدد و واحد و ${engineeringTermCandidateCount} اشارهٔ واژگانی مهندسی به‌صورت پیشنهاد جداگانه شناسایی شد. مختصات همهٔ موارد به فایل اصلی متصل است؛ این پیشنهادها هنوز معنای فیزیکی یا نقش بارگذاری ندارند و تأیید نشده‌اند.`);
      setOcrStatus(output.smallText
        ? "هشدار: متن تصویر بسیار ریز است؛ نتیجه باید با دقت بیشتری بازبینی شود."
        : `پردازش محلی کامل شد؛ ${output.elapsedSeconds.detect.toFixed(1)} ثانیه تشخیص و ${output.elapsedSeconds.read.toFixed(1)} ثانیه خواندن.`);
    } catch (cause) {
      const jobStillCurrent = sourceIdentity.workspaceId === sourceRef.current.metadata.id
        && sourceIdentity.inputRevisionId === sourceRef.current.revision.id;
      if (!jobStillCurrent) return;
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setOcrStatus("پردازش OCR لغو شد.");
      } else {
        setOcrStatus("");
        const failureMessage = cause instanceof Error ? cause.message : "اجرای OCR محلی ناموفق بود.";
        if (ocrOfflineState === "downloading") {
          setOcrOfflineState("error");
          setOcrOfflineMessage(failureMessage);
        }
        setError(failureMessage);
      }
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
        setOcrBusy(false);
      }
    }
  }

  function cancelLocalOcr() {
    ocrAbortRef.current?.abort();
  }

  async function recordEvidenceInDossier() {
    if (!result || dossierBusy) return;
    setDossierBusy(true);
    setDossierStatus("");
    try {
      assertRecognitionResultSetCurrent(result, source);
      const dossierId = `input-workspace:${source.metadata.id}`;
      const dossier = await loadAnalysisDossierLocally(dossierId);
      if (!dossier) throw new Error("پروندهٔ تحلیل هنوز آماده نیست؛ چند لحظه بعد دوباره تلاش کنید.");
      const evidenceDocument = createEvidenceDocumentFromRecognition({
        id: `evidence-${result.id}`,
        resultSet: result,
        source,
      });
      const updated = await persistRecognitionEvidenceLocally({
        projectId: source.metadata.id,
        dossierId,
        expectedHeadSequence: dossier.headSequence,
        eventIdPrefix: `recognition-${result.id}`,
        occurredAt: new Date().toISOString(),
        evidenceDocument,
      });
      setDossierStatus(`شواهد ثبت شد؛ ${updated.events.filter(event => event.kind === "fact-proposed").length} پیشنهاد در پرونده موجود است. موارد تأییدنشده هنوز واقعیت قطعی نیستند.`);
    } catch (cause) {
      setDossierStatus(cause instanceof Error ? cause.message : "ثبت شواهد در پرونده انجام نشد.");
    } finally {
      setDossierBusy(false);
    }
  }

  function confirmSemanticMeaning(hypothesisId: string) {
    if (!result) return;
    const hypothesis = result.hypotheses.find(item => item.id === hypothesisId);
    const draft = semanticDrafts[hypothesisId];
    if (!hypothesis || hypothesis.reviewState !== "confirmed" || !draft
      || !draft.meaning.trim() || !draft.factKind.trim() || !draft.factValue.trim()) return;
    const rawValue = draft.factValue.trim();
    const factValue: string | number | boolean = rawValue === "true"
      ? true
      : rawValue === "false"
        ? false
        : rawValue !== "" && Number.isFinite(Number(rawValue))
          ? Number(rawValue)
          : rawValue;
    setResult({
      ...result,
      hypotheses: result.hypotheses.map(item => item.id !== hypothesisId ? item : {
        ...item,
        semanticAssessment: {
          state: "confirmed",
          meaning: draft.meaning.trim(),
          engineeringFactKind: draft.factKind.trim(),
          engineeringFactValue: factValue,
          relatedEntityIds: item.semanticAssessment?.relatedEntityIds ?? [],
          reviewedAt: new Date().toISOString(),
          reviewedBy: "user",
          rationale: "معنای مهندسی و مقدار واقعیت به‌صورت صریح توسط کاربر تأیید شد.",
        },
      }),
    });
    setError("");
    setMessage("معنای مهندسی جدا از تشخیص متن تأیید شد؛ اکنون می‌توانید شواهد را در پرونده ثبت کنید.");
  }

  function updateReview(hypothesisId: string, reviewState: RecognitionReviewState) {
    if (!result) return;
    try {
      assertRecognitionResultSetCurrent(result, source);
      setResult({
        ...result,
        hypotheses: result.hypotheses.map(hypothesis =>
          hypothesis.id === hypothesisId ? { ...hypothesis, reviewState } : hypothesis),
      });
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "نسخهٔ نتایج تشخیص دیگر معتبر نیست.");
    }
  }

  const persistenceLabel = persistenceStatus === "saving"
    ? "در حال ذخیرهٔ بازبینی‌ها"
    : persistenceStatus === "saved"
      ? "بازبینی‌ها روی دستگاه ذخیره شد"
      : persistenceStatus === "error"
        ? "ذخیرهٔ بازبینی ناموفق بود"
        : "";

  return (
    <details className="input-recognition-panel">
      <summary>بازبینی فرضیه‌های تشخیص · آزمایشی و مستقل از Solver</summary>
      <section className="input-recognition-local-ocr" aria-label="تشخیص متن محلی">
        <h3>موتور OCR فارسی روی دستگاه · آزمایشی</h3>
        <div className="input-recognition-route-list" aria-label="مسیرهای تشخیص متن، دست‌خط و فرمول">
          {OCR_ROUTES.map(route => (
            <article key={route.id} className="input-recognition-route">
              <strong>{route.label}</strong>
              <span>
                {route.status === "available" ? "قابل اجرا" : route.status === "research" ? "در مرحلهٔ پژوهش؛ غیرفعال" : "در برنامهٔ توسعه؛ غیرفعال"}
                {" · "}{route.provider} / {route.model}
              </span>
              <p>{route.description}</p>
              {route.blockers.length > 0 && (
                <details>
                  <summary>موارد لازم پیش از فعال‌سازی</summary>
                  <ul>{route.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
                </details>
              )}
            </article>
          ))}
        </div>
        <p>برای متن چاپی فارسی و ترکیبی فارسی-انگلیسی از ParisaOCR استفاده می‌شود. برخی جفت‌های صریح عدد و واحد و اشاره‌های واژگانی مهندسی نیز جداگانه به‌صورت پیشنهاد استخراج می‌شوند؛ این کار نوع کمیت، وجود عضو فیزیکی یا نقش سازه‌ای را تشخیص نمی‌دهد. فایل‌های مدل، موتور ONNX و WASM با آماده‌سازی دستی یا نخستین اجرای درخواستی شما روی دستگاه ذخیره و سپس از همان حافظه بارگذاری می‌شوند. پس از آماده‌سازی کامل، اجرای OCR به اینترنت نیاز ندارد؛ مرورگر iOS ممکن است در شرایط کمبود فضا داده‌های وب را پاک کند، بنابراین وضعیت فایل‌ها پیش از اجرا دوباره بررسی می‌شود. تصویر یا PDF شما به سرور ارسال نمی‌شود. دست‌خط و فرمول مسیرهای جداگانه دارند و تا تکمیل ارزیابی، غیرفعال‌اند؛ ParisaOCR فقط برای متن چاپی استفاده می‌شود.</p>
        <label>
          فایل ورودی
          <select value={selectedOcrAssetId} onChange={event => {
            setSelectedOcrAssetId(event.target.value);
            setSelectedOcrPageNumber("1");
            setSelectedOcrRegionId("");
          }} disabled={ocrBusy || !hydrated}>
            <option value="">انتخاب تصویر یا PDF…</option>
            {source.assets.filter(asset => asset.mimeType.toLowerCase().startsWith("image/") || asset.mimeType.toLowerCase() === "application/pdf").map(asset => (
              <option key={asset.id} value={asset.id}>{asset.fileName}</option>
            ))}
          </select>
        </label>
        {source.assets.find(asset => asset.id === selectedOcrAssetId)?.mimeType.toLowerCase() === "application/pdf" && (
          <label>
            شماره صفحه PDF
            <input type="number" min="1" step="1" max={source.assets.find(asset => asset.id === selectedOcrAssetId)?.pageCount}
              value={selectedOcrPageNumber} onChange={event => setSelectedOcrPageNumber(event.target.value)}
              disabled={ocrBusy || !hydrated} />
          </label>
        )}
        {source.schemaVersion === 2 && source.sourceRegions.some(region => region.assetId === selectedOcrAssetId) && (
          <label>
            محدودهٔ از پیش مشخص‌شده (اختیاری)
            <select value={selectedOcrRegionId} onChange={event => setSelectedOcrRegionId(event.target.value)} disabled={ocrBusy || !hydrated}>
              <option value="">کل صفحه یا تصویر</option>
              {source.sourceRegions.filter(region => region.assetId === selectedOcrAssetId).map(region => (
                <option key={region.id} value={region.id}>{region.id}</option>
              ))}
            </select>
          </label>
        )}
        <p role="status" className="input-recognition-status">{ocrOfflineMessage}</p>
        <div className="input-recognition-local-ocr-actions">
          <button type="button" onClick={() => void prepareLocalOcrOffline()} disabled={ocrBusy || ocrOfflineState === "downloading" || ocrOfflineState === "ready"}>
            {ocrOfflineState === "downloading" ? "در حال ذخیرهٔ فایل‌ها…" : ocrOfflineState === "ready" ? "مدل برای آفلاین آماده است" : "دانلود و آماده‌سازی برای آفلاین"}
          </button>
          <button type="button" onClick={() => void runLocalOcr()} disabled={!hydrated || !selectedOcrAssetId || ocrBusy || ocrOfflineState !== "ready"}>
            {ocrBusy ? "در حال اجرای OCR…" : "اجرای OCR فارسی به‌صورت محلی"}
          </button>
          {ocrBusy && <button type="button" onClick={cancelLocalOcr}>لغو</button>}
        </div>
        {ocrStatus && <p role="status" className="input-recognition-status">{ocrStatus}</p>}
      </section>
      <p>خروجی JSON یک موتور OCR یا بینایی ماشین را وارد کنید. نتیجه فقط برای همین شناسه و نسخهٔ بوم پذیرفته می‌شود. نتیجه و تصمیم‌های بازبینی کاربر جدا از سند بوم، روی همین دستگاه ذخیره می‌شوند؛ با تغییر نسخه، نتیجهٔ نسخهٔ قبلی فعال نخواهد بود.</p>
      <label className="input-recognition-json-label" htmlFor="input-recognition-json">نتایج تشخیص (JSON)</label>
      <textarea
        id="input-recognition-json"
        dir="ltr"
        spellCheck={false}
        rows={5}
        value={json}
        onChange={event => setJson(event.target.value)}
        placeholder='{"format":"CIVIL_RECOGNITION_RESULTS", ...}'
      />
      <button type="button" onClick={importResults} disabled={!json.trim() || !hydrated}>اعتبارسنجی و بارگذاری فرضیه‌ها</button>
      {!hydrated && <p role="status" className="input-recognition-status">در حال بازیابی بازبینی‌های همین نسخه…</p>}
      {error && <p role="alert" className="input-recognition-error">{error}</p>}
      {message && <p role="status" className="input-recognition-status">{message}</p>}
      {persistenceLabel && <p role="status" className="input-recognition-status">{persistenceLabel}</p>}
      {result && (
        <div className="input-recognition-results">
          <div className="input-recognition-dossier-action">
            <button type="button" onClick={() => void recordEvidenceInDossier()} disabled={!hydrated || dossierBusy}>
              {dossierBusy ? "در حال ثبت شواهد…" : "ثبت شواهد در پروندهٔ تحلیل"}
            </button>
            {dossierStatus && <p role="status">{dossierStatus}</p>}
          </div>
          <RecognitionSourcePreview source={source} result={result} selectedHypothesisId={selectedHypothesisId} onSelectHypothesis={setSelectedHypothesisId} />
          <div className="input-recognition-meta">
            <strong>موتور: {result.engine.provider} / {result.engine.model}</strong>
            <span>نسخهٔ بوم: {result.inputRevisionId}</span>
            <span>امتیاز اطمینان کالیبره‌نشده است و به‌معنای صحت مهندسی نیست.</span>
          </div>
          {result.hypotheses.length === 0 && <p>این مجموعه فرضیه‌ای ندارد.</p>}
          {result.hypotheses.map(hypothesis => (
            <article className={`input-recognition-hypothesis${selectedHypothesisId === hypothesis.id ? " selected" : ""}`} key={hypothesis.id}>
              <div>
                <strong>{hypothesis.kind} · {hypothesis.id}</strong>
                <span>{reviewLabels[hypothesis.reviewState]} · اطمینان {Math.round(hypothesis.confidence * 100)}٪</span>
              </div>
              <pre dir="auto">{JSON.stringify(hypothesis.value, null, 2)}</pre>
              <ul>{hypothesis.evidence.map((reference, index) => <li key={index}>{evidenceLabel(reference)}</li>)}</ul>
              <div className="input-recognition-semantic-review">
                <label>
                  معنای مهندسی
                  <input
                    value={semanticDrafts[hypothesis.id]?.meaning ?? hypothesis.semanticAssessment?.meaning ?? ""}
                    onChange={event => setSemanticDrafts(current => ({ ...current, [hypothesis.id]: {
                      meaning: event.target.value,
                      factKind: current[hypothesis.id]?.factKind ?? hypothesis.semanticAssessment?.engineeringFactKind ?? "",
                      factValue: current[hypothesis.id]?.factValue ?? String(hypothesis.semanticAssessment?.engineeringFactValue ?? ""),
                    } }))}
                    placeholder="مثلاً تکیه‌گاه مفصلی در گره A"
                  />
                </label>
                <label>
                  نوع واقعیت مهندسی
                  <input
                    value={semanticDrafts[hypothesis.id]?.factKind ?? hypothesis.semanticAssessment?.engineeringFactKind ?? ""}
                    onChange={event => setSemanticDrafts(current => ({ ...current, [hypothesis.id]: {
                      meaning: current[hypothesis.id]?.meaning ?? hypothesis.semanticAssessment?.meaning ?? "",
                      factKind: event.target.value,
                      factValue: current[hypothesis.id]?.factValue ?? String(hypothesis.semanticAssessment?.engineeringFactValue ?? ""),
                    } }))}
                    placeholder="مثلاً support-type"
                  />
                </label>
                <label>
                  مقدار صریح واقعیت
                  <input
                    value={semanticDrafts[hypothesis.id]?.factValue ?? String(hypothesis.semanticAssessment?.engineeringFactValue ?? "")}
                    onChange={event => setSemanticDrafts(current => ({ ...current, [hypothesis.id]: {
                      meaning: current[hypothesis.id]?.meaning ?? hypothesis.semanticAssessment?.meaning ?? "",
                      factKind: current[hypothesis.id]?.factKind ?? hypothesis.semanticAssessment?.engineeringFactKind ?? "",
                      factValue: event.target.value,
                    } }))}
                    placeholder="مثلاً pinned"
                  />
                </label>
                <button type="button" disabled={!hydrated || hypothesis.reviewState !== "confirmed"
                  || !(semanticDrafts[hypothesis.id]?.meaning ?? hypothesis.semanticAssessment?.meaning ?? "").trim()
                  || !(semanticDrafts[hypothesis.id]?.factKind ?? hypothesis.semanticAssessment?.engineeringFactKind ?? "").trim()
                  || !(semanticDrafts[hypothesis.id]?.factValue ?? String(hypothesis.semanticAssessment?.engineeringFactValue ?? "")).trim()}
                  onClick={() => confirmSemanticMeaning(hypothesis.id)}>
                  تأیید جداگانهٔ معنای مهندسی
                </button>
                {hypothesis.semanticAssessment?.state === "confirmed" && <small>معنای مهندسی با تأیید کاربر ثبت شده است.</small>}
              </div>
              <div className="input-recognition-review-actions" aria-label="کنترل پیش‌نمایش و وضعیت بازبینی">
                <button type="button" className="input-recognition-focus-button" onClick={() => setSelectedHypothesisId(hypothesis.id)}>نمایش ناحیه در تصویر</button>
                <button type="button" disabled={!hydrated} onClick={() => updateReview(hypothesis.id, "needs_review")}>نیازمند بررسی</button>
                <button type="button" disabled={!hydrated} onClick={() => updateReview(hypothesis.id, "confirmed")}>تأیید فرضیه</button>
                <button type="button" disabled={!hydrated} onClick={() => updateReview(hypothesis.id, "rejected")}>رد فرضیه</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </details>
  );
}
