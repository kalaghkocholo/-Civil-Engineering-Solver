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
import { createRecognitionResultSetFromOcrLines } from "./ocr-result-adapter";
import { recognizeWithParisaOcr } from "./ocr/parisa-ocr-client";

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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [persistenceStatus, setPersistenceStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dossierStatus, setDossierStatus] = useState("");
  const [dossierBusy, setDossierBusy] = useState(false);
  const [selectedOcrAssetId, setSelectedOcrAssetId] = useState("");
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState("");
  const ocrAbortRef = useRef<AbortController | null>(null);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const [semanticDrafts, setSemanticDrafts] = useState<Record<string, { meaning: string; factKind: string; factValue: string }>>({});
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrBusy(false);
    setOcrStatus("");
    setSelectedOcrAssetId(source.assets.find(asset => asset.mimeType.toLowerCase().startsWith("image/"))?.id ?? "");
    let active = true;
    setHydrated(false);
    setResult(null);
    setMessage("");
    setError("");
    setPersistenceStatus("idle");

    void loadRecognitionResultSetForSource(source).then(saved => {
      if (!active) return;
      if (saved) {
        setResult(saved);
        setMessage(`${saved.hypotheses.length} فرضیه و وضعیت بازبینی قبلی برای همین نسخهٔ بوم بازیابی شد.`);
      }
    }).catch(cause => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : "بازیابی نتایج تشخیص ناموفق بود.");
    }).finally(() => {
      if (active) setHydrated(true);
    });

    return () => { active = false; };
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
      setError("");
      setMessage(`${parsed.hypotheses.length} فرضیه به نسخهٔ فعلی بوم متصل شد. هیچ مدل مهندسی یا دادهٔ Solver ساخته نشده است.`);
    } catch (cause) {
      setResult(null);
      setMessage("");
      setError(cause instanceof Error ? cause.message : "ورود نتایج تشخیص ناموفق بود.");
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
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        throw new Error("برای فعال‌شدن حافظهٔ آفلاین مدل OCR، یک‌بار صفحه را تازه‌سازی کنید.");
      }
      const blob = await loadInputWorkspaceAssetById(source.metadata.id, selectedOcrAssetId);
      if (!blob) throw new Error("فایل تصویر انتخاب‌شده در فضای ورودی پیدا نشد.");
      if (controller.signal.aborted) throw new DOMException("OCR cancelled.", "AbortError");

      const objectUrl = URL.createObjectURL(blob);
      let raster: { width: number; height: number; data: Uint8ClampedArray };
      try {
        const image = new Image();
        image.src = objectUrl;
        await image.decode();
        const originalWidth = image.naturalWidth;
        const originalHeight = image.naturalHeight;
        if (!originalWidth || !originalHeight) throw new Error("ابعاد تصویر قابل خواندن نیست.");
        const scale = Math.min(
          1,
          2600 / Math.max(originalWidth, originalHeight),
          Math.sqrt(8_000_000 / (originalWidth * originalHeight)),
        );
        const width = Math.max(1, Math.round(originalWidth * scale));
        const height = Math.max(1, Math.round(originalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("بوم موقت برای آماده‌سازی تصویر در دسترس نیست.");
        context.drawImage(image, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        raster = { width, height, data: pixels.data };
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
            download: "دریافت یک‌بارهٔ مدل و ذخیرهٔ آفلاین",
            initialize: "راه‌اندازی مدل OCR",
            detect: "تشخیص محل خطوط متن",
            read: "خواندن متن و بازسازی ترتیب فارسی و انگلیسی",
          };
          setOcrStatus((labels[progress.stage] ?? "پردازش تصویر") + percent);
        },
      });
      assertRecognitionJobStillCurrent(sourceIdentity, sourceRef.current);
      const currentSource = sourceRef.current;
      const resultSet = createRecognitionResultSetFromOcrLines({
        id: `parisa-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        source: currentSource,
        sourceFrame: {
          assetId: selectedOcrAssetId,
          outputWidth: output.image.width,
          outputHeight: output.image.height,
          outputToSourceNormalized: {
            uOffset: 0,
            vOffset: 0,
            uScale: 1 / output.image.width,
            vScale: 1 / output.image.height,
          },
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
      setMessage(`${resultSet.hypotheses.length} خط متن از تصویر استخراج شد. همهٔ خطوط فقط پیشنهاد OCR هستند و هنوز معنای مهندسی یا شرایط مرزی تأیید نشده است.`);
      setOcrStatus(output.smallText
        ? "هشدار: متن تصویر بسیار ریز است؛ نتیجه باید با دقت بیشتری بازبینی شود."
        : `پردازش محلی کامل شد؛ ${output.elapsedSeconds.detect.toFixed(1)} ثانیه تشخیص و ${output.elapsedSeconds.read.toFixed(1)} ثانیه خواندن.`);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setOcrStatus("پردازش OCR لغو شد.");
      } else {
        setOcrStatus("");
        setError(cause instanceof Error ? cause.message : "اجرای OCR محلی ناموفق بود.");
      }
    } finally {
      if (ocrAbortRef.current === controller) ocrAbortRef.current = null;
      setOcrBusy(false);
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
        <p>مدل چاپی فارسی و متن ترکیبی فارسی-انگلیسی به‌صورت محلی اجرا می‌شود. در اولین اجرا حدود ۳۱ مگابایت فایل مدل و موتور دریافت می‌شود و در صورت وجود فضای کافی در حافظهٔ آفلاین مرورگر ذخیره خواهد شد؛ تصویر شما به سرور ارسال نمی‌شود. دست‌خط، فرمول و نمادهای سازه‌ای هنوز توسط این موتور تفسیر نمی‌شوند.</p>
        <label>
          تصویر ورودی
          <select value={selectedOcrAssetId} onChange={event => setSelectedOcrAssetId(event.target.value)} disabled={ocrBusy || !hydrated}>
            <option value="">انتخاب تصویر…</option>
            {source.assets.filter(asset => asset.mimeType.toLowerCase().startsWith("image/")).map(asset => (
              <option key={asset.id} value={asset.id}>{asset.fileName}</option>
            ))}
          </select>
        </label>
        <div className="input-recognition-local-ocr-actions">
          <button type="button" onClick={() => void runLocalOcr()} disabled={!hydrated || !selectedOcrAssetId || ocrBusy}>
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
          <div className="input-recognition-meta">
            <strong>موتور: {result.engine.provider} / {result.engine.model}</strong>
            <span>نسخهٔ بوم: {result.inputRevisionId}</span>
            <span>امتیاز اطمینان کالیبره‌نشده است و به‌معنای صحت مهندسی نیست.</span>
          </div>
          {result.hypotheses.length === 0 && <p>این مجموعه فرضیه‌ای ندارد.</p>}
          {result.hypotheses.map(hypothesis => (
            <article className="input-recognition-hypothesis" key={hypothesis.id}>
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
              <div className="input-recognition-review-actions" aria-label="وضعیت بازبینی فرضیه">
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
