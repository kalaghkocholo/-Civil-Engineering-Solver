import { useState } from "react";
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import {
  parseRecognitionResultSetJson,
  type RecognitionResultSet,
  type RecognitionReviewState,
} from "./recognition-schema";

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

  function importResults() {
    try {
      const parsed = parseRecognitionResultSetJson(json, source);
      setResult(parsed);
      setError("");
      setMessage(`${parsed.hypotheses.length} فرضیه به نسخه فعلی بوم متصل شد. هیچ مدل مهندسی یا داده Solver ساخته نشده است.`);
    } catch (cause) {
      setResult(null);
      setMessage("");
      setError(cause instanceof Error ? cause.message : "ورود نتایج تشخیص ناموفق بود.");
    }
  }

  function updateReview(hypothesisId: string, reviewState: RecognitionReviewState) {
    setResult(current => current ? {
      ...current,
      hypotheses: current.hypotheses.map(hypothesis =>
        hypothesis.id === hypothesisId ? { ...hypothesis, reviewState } : hypothesis),
    } : current);
  }

  return (
    <details className="input-recognition-panel">
      <summary>بازبینی فرضیه‌های تشخیص · آزمایشی و مستقل از Solver</summary>
      <p>خروجی JSON یک موتور OCR یا بینایی ماشین را وارد کنید. نتیجه فقط برای همین شناسه و نسخه بوم پذیرفته می‌شود؛ با تغییر نسخه، این پنل از نو آغاز خواهد شد.</p>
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
      <button type="button" onClick={importResults} disabled={!json.trim()}>اعتبارسنجی و بارگذاری فرضیه‌ها</button>
      {error && <p role="alert" className="input-recognition-error">{error}</p>}
      {message && <p role="status" className="input-recognition-status">{message}</p>}
      {result && (
        <div className="input-recognition-results">
          <div className="input-recognition-meta">
            <strong>موتور: {result.engine.provider} / {result.engine.model}</strong>
            <span>نسخه بوم: {result.inputRevisionId}</span>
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
              <div className="input-recognition-review-actions" aria-label="وضعیت بازبینی فرضیه">
                <button type="button" onClick={() => updateReview(hypothesis.id, "needs_review")}>نیازمند بررسی</button>
                <button type="button" onClick={() => updateReview(hypothesis.id, "confirmed")}>تأیید فرضیه</button>
                <button type="button" onClick={() => updateReview(hypothesis.id, "rejected")}>رد فرضیه</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </details>
  );
}
