import { useState } from "react";
import { createTextEngineeringDraft, type TextDraftResult } from "./text-to-draft";
import { approveEngineeringModelDraft } from "./engineering-model-draft";
import type { EngineeringModelDocument } from "./model";
import "./text-engineering-draft.css";

const STORAGE_KEY = "civil.text-engineering-draft.v1";
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
export default function TextEngineeringDraftPanel() {
  const [text, setText] = useState(() => { try { return localStorage.getItem(`${STORAGE_KEY}:source`) ?? ""; } catch { return ""; } });
  const [result, setResult] = useState<TextDraftResult | null>(() => { try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) as TextDraftResult : null; } catch { return null; } });
  const [approvedModel, setApprovedModel] = useState<EngineeringModelDocument | null>(() => { try { const raw = localStorage.getItem(`${STORAGE_KEY}:approved`); return raw ? JSON.parse(raw) as EngineeringModelDocument : null; } catch { return null; } });
  const [error, setError] = useState("");
  function build() {
    try {
      const draft = createTextEngineeringDraft({ text, workspaceId: "civil-text-workspace", sourceRevisionId: id("source"), draftId: id("draft"), createdAt: new Date().toISOString() });
      setResult(draft); setApprovedModel(null); setError(""); localStorage.removeItem(`${STORAGE_KEY}:approved`);
      localStorage.setItem(`${STORAGE_KEY}:source`, text);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not build an engineering draft."); }
  }
  function approve() {
    if (!result || result.draft.status !== "ready_for_review") return;
    const outcome = approveEngineeringModelDraft({ draft: result.draft, currentSourceRevisionId: result.draft.sourceRevisionId, currentBaseModelRevisionId: null, approvedChangeIds: result.draft.changes.map(change => change.changeId), reviewedAt: new Date().toISOString(), reviewedBy: "user" });
    if (outcome.status !== "approved") { setError(outcome.status === "blocked" || outcome.status === "stale" ? outcome.reason : "همه تغییرات باید صریحاً تأیید شوند."); return; }
    setApprovedModel(outcome.approvedModel); localStorage.setItem(`${STORAGE_KEY}:approved`, JSON.stringify(outcome.approvedModel));
  }
  return <section className="text-draft-panel" aria-labelledby="text-draft-title">
    <header><div><p>متن ← مدل مهندسی</p><h2 id="text-draft-title">ساخت و بازبینی Draft مهندسی</h2><span>ورودی فارسی یا انگلیسی؛ اعداد فارسی، عربی و لاتین پشتیبانی می‌شوند.</span></div></header>
    <label htmlFor="engineering-problem-text">شرح مسئله</label>
    <textarea id="engineering-problem-text" dir="auto" value={text} onChange={event => setText(event.target.value)} placeholder={'node A: (0 m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -10 kN)'} />
    <button type="button" onClick={build} disabled={!text.trim()}>استخراج و ساخت Draft</button>
    {error && <p role="alert">{error}</p>}
    {result && <div className="text-draft-review" aria-live="polite">
      <h3>نسخه {result.draft.candidateModel.revision.number} · {result.draft.status === "ready_for_review" ? "آماده بازبینی" : result.draft.status === "needs_clarification" ? "نیازمند تکمیل" : "مسدود تا رفع موارد"}</h3>
      <p>گره‌ها: {result.parsed.nodes} · اعضا: {result.parsed.members} · بارها: {result.parsed.loads} · تکیه‌گاه‌ها: {result.parsed.supports}</p>
      <h4>موجودیت‌های مدل</h4>
      <ul>{result.draft.candidateModel.points.map(point => <li key={point.id}>گره {point.id}: ({point.coordinates.join(", ")}) m · منشأ: متن ورودی · تأیید نشده</li>)}{result.draft.candidateModel.geometries.map(member => <li key={member.id}>عضو {member.id}: {member.pointIds.join("–")} · منشأ: متن ورودی · تأیید نشده</li>)}{result.draft.candidateModel.loads.map(load => <li key={load.id}>بار {load.targetId}: {load.values.magnitude?.value} {load.values.magnitude?.unit} · منشأ: متن ورودی · تأیید نشده</li>)}{result.draft.candidateModel.constraints.map(support => <li key={support.id}>تکیه‌گاه {support.targetId}: {support.dofs?.join(", ")} · منشأ: متن ورودی · تأیید نشده</li>)}</ul>
      {(result.draft.questions.length > 0 || result.draft.validationErrors.length > 0 || result.unsupported.length > 0) && <div className="text-draft-issues"><h4>موارد لازم برای تکمیل</h4>{result.draft.questions.map(question => <p key={question.questionId}>{question.prompt}</p>)}{result.draft.validationErrors.map(issue => <p key={issue}>{issue}</p>)}{result.unsupported.map(issue => <p key={issue}>{issue}</p>)}</div>}
      <p className="text-draft-lock">هیچ مقدار بحرانی خودکار تأیید نمی‌شود. Solver تا بازبینی و تأیید صریح کاربر اجرا نمی‌شود.</p>
      {result.draft.status === "ready_for_review" && !approvedModel && <button type="button" onClick={approve}>تأیید صریح همه تغییرات Draft</button>}
      {approvedModel && <p role="status">نسخه {approvedModel.revision.number} با تأیید صریح شما در مرورگر ذخیره شد. اجرای Solver در این مسیر هنوز فعال نیست.</p>}
      <small>ذخیره محلی این مرورگر · شناسه Draft: {result.draft.draftId}</small>
    </div>}
  </section>;
}
