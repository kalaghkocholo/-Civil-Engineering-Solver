import { useState } from "react";
import { createTextEngineeringDraft, type TextDraftResult } from "./text-to-draft";
import EngineeringReport, { type EngineeringRunProvenance } from "../EngineeringReport";
import { sha256CanonicalJson } from "./canonical-json";
import { persistTrussRunProvenanceLocally } from "./engineering-workflow";
import { validateTrussRequestResult } from "../fem/truss-result-validator";
import { TRUSS_CONDITION_FAIL, TRUSS_CONDITION_RAW_WARN, TRUSS_CONDITION_WARN, TRUSS_DISPLACEMENT_RATIO_FAIL, TRUSS_DISPLACEMENT_RATIO_WARN } from "../solver";
import { createBuiltInCapabilityRegistry } from "./capabilities";
import { approveAndPrepareSolverRequest } from "./engineering-workflow";
import type { EngineeringModelDocument } from "./model";
import { createCivilSolverRegistry, executeSolverRequest } from "../fem/solver-orchestrator";
import type { SolverResultEnvelope } from "../fem/solver-contract";
import "./text-engineering-draft.css";

const STORAGE_KEY = "civil.text-engineering-draft.v1";
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
type AnalysisOutcome =
  | { status: "blocked"; reasons: readonly string[]; provenance?: EngineeringRunProvenance }
  | { status: "completed"; requestId: string; modelRevisionId: string; engineId: string; engineVersion: string; result: SolverResultEnvelope; provenance: EngineeringRunProvenance }
  | { status: "failed"; requestId: string; modelRevisionId: string; result: SolverResultEnvelope; validationError?: string };
export default function TextEngineeringDraftPanel() {
  const [text, setText] = useState(() => { try { return localStorage.getItem(`${STORAGE_KEY}:source`) ?? ""; } catch { return ""; } });
  const [result, setResult] = useState<TextDraftResult | null>(() => { try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) as TextDraftResult : null; } catch { return null; } });
  const [approvedModel, setApprovedModel] = useState<EngineeringModelDocument | null>(() => { try { const raw = localStorage.getItem(`${STORAGE_KEY}:approved`); return raw ? JSON.parse(raw) as EngineeringModelDocument : null; } catch { return null; } });
  const [analysisOutcome, setAnalysisOutcome] = useState<AnalysisOutcome | null>(() => { try { const raw = localStorage.getItem(`${STORAGE_KEY}:analysis`); return raw ? JSON.parse(raw) as AnalysisOutcome : null; } catch { return null; } });
  const [error, setError] = useState("");
  function build() {
    try {
      const draft = createTextEngineeringDraft({ text, workspaceId: "civil-text-workspace", sourceRevisionId: id("source"), draftId: id("draft"), createdAt: new Date().toISOString() });
      setResult(draft); setApprovedModel(null); setAnalysisOutcome(null); setError(""); localStorage.removeItem(`${STORAGE_KEY}:approved`); localStorage.removeItem(`${STORAGE_KEY}:analysis`);
      localStorage.setItem(`${STORAGE_KEY}:source`, text);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not build an engineering draft."); }
  }
  async function approve() {
    if (!result || result.draft.status !== "ready_for_review") return;
    try {
      const outcome = approveAndPrepareSolverRequest({
        preparation: result.preparation,
        currentSourceRevisionId: result.source.revision.id,
        currentBaseModelRevisionId: null,
        approvedChangeIds: result.draft.changes.map(change => change.changeId),
        reviewedAt: new Date().toISOString(), reviewedBy: "user",
        capabilities: createBuiltInCapabilityRegistry(), qualifications: [],
        requestId: id("solver-request"),
        execution: { quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"], tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 }, resourceLimits: { maxDof: 300 } },
      });
      if (outcome.status === "approval-required") { setError("همه تغییرات مدل باید صریحاً تأیید شوند."); return; }
      if (outcome.status === "blocked") {
        let provenance: EngineeringRunProvenance | undefined;
        if (outcome.approvalResult.status === "approved") {
          const approved = outcome.approvalResult.approvedModel;
          setApprovedModel(approved);
          try { localStorage.setItem(STORAGE_KEY + ":approved", JSON.stringify(approved)); } catch { /* Local storage may be unavailable. */ }
          const timestamp = new Date().toISOString();
          provenance = {
            runId: null,
            requestHash: null,
            modelHash: await sha256CanonicalJson(approved),
            modelRevisionId: approved.revision.id,
            engineId: null,
            engineVersion: null,
            formulation: "axial-only-2d-truss (requested; not dispatched)",
            algorithm: null,
            qualificationStatus: "Experimental — NOT production-qualified",
            resultValidationOutcome: "not run — expert gate blocked solver dispatch",
            condRaw: null,
            condScaled: null,
            rawConditioningStatus: "not assessed — no solver execution",
            conditioningStatus: "not assessed — no solver execution",
            rMemberMax: null,
            rU: null,
            worstMemberId: null,
            physicalValidityStatus: "not assessed — no solver execution",
            timestamp,
            unitsLabel: "not applied — solver contract request was not created",
            analysisScope: "2D linear-static truss requested; blocked before dispatch",
          };
        }
        const blocked: AnalysisOutcome = {
          status: "blocked", reasons: outcome.reasons,
          ...(provenance ? { provenance } : {}),
        };
        setAnalysisOutcome(blocked);
        try { localStorage.setItem(STORAGE_KEY + ":analysis", JSON.stringify(blocked)); } catch { /* Local storage may be unavailable. */ }
        return;
      }
      setApprovedModel(outcome.approvalResult.approvedModel);
      try { localStorage.setItem(STORAGE_KEY + ":approved", JSON.stringify(outcome.approvalResult.approvedModel)); } catch { /* Local storage may be unavailable. */ }

      const request = outcome.bridgeResult.request;
      const execution = await executeSolverRequest(createCivilSolverRegistry(), request);
      const envelope = execution.result;
      let validationOutcome: "passed" | "failed" | "not-run" = "not-run";
      let validationError: string | undefined;
      try {
        validateTrussRequestResult(request, envelope);
        if (envelope.status === "completed" && envelope.results) validationOutcome = "passed";
        else if (envelope.results) validationOutcome = "failed";
      } catch (cause) {
        validationOutcome = "failed";
        validationError = cause instanceof Error ? cause.message : "Truss result validation failed.";
      }

      const timestamp = new Date().toISOString();
      try {
        await persistTrussRunProvenanceLocally({
          projectId: "civil-text-workspace",
          dossierId: "engineering-text-workspace:civil-text-workspace",
          request,
          envelope,
          occurredAt: timestamp,
          resultValidationOutcome: validationOutcome,
        });
      } catch (cause) {
        setError("تحلیل اجرا شد، اما ثبت منشأ اجرا در پرونده محلی موفق نشد: "
          + (cause instanceof Error ? cause.message : "خطای ذخیره‌سازی"));
        return;
      }

      const completed = envelope.status === "completed" && validationOutcome === "passed" && !!envelope.results;
      if (completed) {
        const diagnostics = envelope.results!.solverDiagnostics;
        const condRaw = typeof diagnostics.conditionEstimate1Raw === "number" && Number.isFinite(diagnostics.conditionEstimate1Raw)
          ? diagnostics.conditionEstimate1Raw : null;
        const condScaled = typeof diagnostics.conditionEstimate1Scaled === "number" && Number.isFinite(diagnostics.conditionEstimate1Scaled)
          ? diagnostics.conditionEstimate1Scaled
          : typeof diagnostics.conditionEstimate1 === "number" && Number.isFinite(diagnostics.conditionEstimate1)
            ? diagnostics.conditionEstimate1 : null;
        const rMemberMax = typeof diagnostics.maximumMemberDisplacementRatio === "number"
          && Number.isFinite(diagnostics.maximumMemberDisplacementRatio) ? diagnostics.maximumMemberDisplacementRatio : null;
        const rU = typeof diagnostics.maximumDisplacementOverShortestMember === "number"
          && Number.isFinite(diagnostics.maximumDisplacementOverShortestMember) ? diagnostics.maximumDisplacementOverShortestMember : null;
        const provenance: EngineeringRunProvenance = {
          runId: request.requestId,
          requestHash: await sha256CanonicalJson(request),
          modelHash: await sha256CanonicalJson(request.model.model),
          modelRevisionId: request.model.modelRevisionId!,
          engineId: envelope.engine.engineId,
          engineVersion: envelope.engine.engineVersion,
          formulation: "axial-only-2d-truss",
          algorithm: diagnostics.method,
          qualificationStatus: "Experimental — NOT production-qualified",
          resultValidationOutcome: "passed by validateTrussRequestResult",
          condRaw,
          condScaled,
          rawConditioningStatus: condRaw === null ? "unavailable"
            : condRaw >= TRUSS_CONDITION_RAW_WARN ? "warning — extreme stiffness contrast (non-failing)" : "below warning threshold",
          conditioningStatus: condScaled === null ? "unavailable"
            : condScaled >= TRUSS_CONDITION_FAIL ? "failure threshold"
            : condScaled >= TRUSS_CONDITION_WARN ? "warning threshold" : "below warning threshold",
          rMemberMax,
          rU,
          worstMemberId: diagnostics.criticalMemberId ?? null,
          physicalValidityStatus: rMemberMax === null ? "unavailable"
            : rMemberMax >= TRUSS_DISPLACEMENT_RATIO_FAIL ? "failure screen"
            : rMemberMax >= TRUSS_DISPLACEMENT_RATIO_WARN ? "warning screen" : "below warning screen",
          timestamp,
        };
        const settled: AnalysisOutcome = {
          status: "completed",
          requestId: envelope.requestId,
          modelRevisionId: request.model.modelRevisionId!,
          engineId: envelope.engine.engineId,
          engineVersion: envelope.engine.engineVersion,
          result: envelope,
          provenance,
        };
        setAnalysisOutcome(settled);
        setError("");
        try { localStorage.setItem(STORAGE_KEY + ":analysis", JSON.stringify(settled)); } catch { /* Local storage may be unavailable. */ }
      } else {
        const settled: AnalysisOutcome = {
          status: "failed",
          requestId: envelope.requestId,
          modelRevisionId: request.model.modelRevisionId!,
          result: envelope,
          ...(validationError ? { validationError } : {}),
        };
        setAnalysisOutcome(settled);
        setError(validationError ?? "حل‌گر نتیجهٔ کامل و معتبر تولید نکرد.");
        try { localStorage.setItem(STORAGE_KEY + ":analysis", JSON.stringify(settled)); } catch { /* Local storage may be unavailable. */ }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "اجرای تحلیل مهندسی ناموفق بود.");
    }
  }
  return <section className="text-draft-panel" aria-labelledby="text-draft-title">
    <header><div><p>متن ← مدل مهندسی</p><h2 id="text-draft-title">ساخت و بازبینی Draft مهندسی</h2><span>ورودی فارسی یا انگلیسی؛ اعداد فارسی، عربی و لاتین پشتیبانی می‌شوند.</span></div></header>
    <label htmlFor="engineering-problem-text">شرح مسئله</label>
    <textarea id="engineering-problem-text" dir="auto" value={text} onChange={event => {
      setText(event.target.value);
      // Approval is bound to the exact parsed source revision. Any source
      // edit clears the visible draft and approval before a new draft is built.
      setResult(null);
      setApprovedModel(null);
      setAnalysisOutcome(null);
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(`${STORAGE_KEY}:approved`);
        localStorage.removeItem(`${STORAGE_KEY}:analysis`);
      } catch { /* Storage may be unavailable. */ }
    }} placeholder={'node A: (0 m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -10 kN)'} />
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
      {approvedModel && <p role="status">نسخه {approvedModel.revision.number} با تأیید صریح شما در مرورگر ذخیره شد.</p>}
      {analysisOutcome?.status === "blocked" && <>
        <div role="alert"><h4>تحلیل اجرا نشد</h4><p>سیستم خبره هیچ Solver واجد Qualification تولیدی برای این مدل انتخاب نکرد؛ هیچ Solver dispatch نشد.</p><ul>{analysisOutcome.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
        {analysisOutcome.provenance && approvedModel && <>
          <button type="button" onClick={() => window.print()}>چاپ گزارش تصمیم مهندسی / ذخیره PDF</button>
          <EngineeringReport
            title="گزارش تصمیم مهندسی — اجرای حل‌گر مسدود شد"
            subtitle="مدل متنی تأییدشده؛ بدون اجرای تحلیل عددی"
            generatedAt={analysisOutcome.provenance.timestamp}
            unitsLabel="Engineering document units; no solver contract request was dispatched"
            provenance={analysisOutcome.provenance}
            summary={[
              approvedModel.points.length + " گره · " + approvedModel.geometries.length + " عضو",
              "نسخه مدل: " + approvedModel.revision.id,
              "تصمیم سیستم خبره: مسدود؛ هیچ Solver اجرا نشد",
              "وضعیت صلاحیت: Experimental — NOT production-qualified",
              "هیچ نتیجه عددی یا تأیید طراحی تولید نشده است"
            ]}
            tables={[{
              title: "موجودیت‌های مدل تأییدشده",
              columns: ["نوع", "شناسه", "اطلاعات"],
              rows: [
                ...approvedModel.points.map(point => ["گره", point.id, "(" + point.coordinates.join(", ") + ") " + (approvedModel.coordinateFrames.find(frame => frame.id === point.frameId)?.lengthUnit ?? "")]),
                ...approvedModel.geometries.map(member => ["عضو", member.id, member.pointIds.join("–") + " · A=" + (member.attributes?.A?.value ?? "—") + " " + (member.attributes?.A?.unit ?? "")]),
                ...approvedModel.loads.map(load => ["بار", load.id, load.kind + " · " + load.targetId]),
                ...approvedModel.constraints.map(constraint => ["قید", constraint.id, constraint.kind + " · " + constraint.targetId + " · " + (constraint.dofs ?? []).join(", ")])
              ]
            }]}
            notes={<ul>
              <li>هیچ Solver dispatch نشد؛ بنابراین Run ID، هش درخواست حل‌گر، نسخه موتور و الگوریتم اجراشده وجود ندارد.</li>
              <li>هش SHA-256 این گزارش مربوط به سند مدل مهندسی تأییدشده است، نه یک درخواست Solver اجراشده.</li>
              <li>اعتبارسنجی نتیجه، cond_raw، cond_scaled و نسبت‌های جابه‌جایی اجرا نشده‌اند و در این گزارش «ارزیابی‌نشده» هستند.</li>
              <li>دامنه مورد درخواست: خرپای دوبعدی، استاتیکی خطی، تغییرمکان کوچک، الاستیسیته خطی و اعضای صرفاً محوری.</li>
              <li>این تصمیم و گزارش، گواهی یا Qualification تولیدی نیست.</li>
            </ul>}
          />
        </>}
      </>}
      {analysisOutcome?.status === "failed" && <div role="alert"><h4>تحلیل ناموفق بود</h4><p>درخواست {analysisOutcome.requestId} · مدل {analysisOutcome.modelRevisionId}</p><ul>{analysisOutcome.result.diagnostics.map((diagnostic, index) => <li key={`${diagnostic.code}-${index}`}>{diagnostic.message}</li>)}</ul></div>}
      {analysisOutcome?.status === "completed" && analysisOutcome.provenance && approvedModel?.revision.id === analysisOutcome.modelRevisionId && <>
        <div role="status"><h4>نتیجه تحلیل</h4><p>درخواست {analysisOutcome.requestId} · مدل {analysisOutcome.modelRevisionId} · {analysisOutcome.engineId} {analysisOutcome.engineVersion}</p><p>همگرایی: {analysisOutcome.result.results?.solverDiagnostics?.converged ? "بله" : "خیر"} · باقیمانده نسبی: {analysisOutcome.result.results?.solverDiagnostics?.relativeResidual}</p><h5>جابه‌جایی گره‌ها (m)</h5><ul>{analysisOutcome.result.results?.displacements?.map(value => <li key={value.entityId}>{value.entityId}: ux={value.ux}, uy={value.uy}</li>)}</ul><h5>واکنش‌ها (N)</h5><ul>{analysisOutcome.result.results?.reactions?.map(value => <li key={value.entityId}>{value.entityId}: Rx={value.rx}, Ry={value.ry}</li>)}</ul></div>
        <button type="button" onClick={() => window.print()}>چاپ / ذخیره گزارش PDF</button>
        <EngineeringReport
          title="تحلیل خرپای دوبعدی — تحلیل استاتیکی خطی"
          subtitle="مدل مهندسی تأییدشده از گردش‌کار ورود متن"
          generatedAt={analysisOutcome.provenance.timestamp}
          provenance={analysisOutcome.provenance}
          summary={[
            approvedModel.points.length + " گره · " + approvedModel.geometries.length + " عضو",
            "شناسه اجرا: " + analysisOutcome.requestId,
            "موتور: " + analysisOutcome.engineId + " · نسخه " + analysisOutcome.engineVersion,
            "اعتبارسنجی نتیجه: موفق",
            "وضعیت صلاحیت: Experimental — NOT production-qualified"
          ]}
          tables={[
            {
              title: "جابجایی گره‌ها و واکنش تکیه‌گاهی",
              columns: ["گره", "ux (m)", "uy (m)", "Rx (N)", "Ry (N)"],
              rows: approvedModel.points.map(point => {
                const displacement = analysisOutcome.result.results?.displacements?.find(value => value.entityId === point.id);
                const reaction = analysisOutcome.result.results?.reactions?.find(value => value.entityId === point.id);
                return [point.id, displacement?.ux.toExponential(6) ?? "—", displacement?.uy.toExponential(6) ?? "—",
                  reaction?.rx.toExponential(6) ?? "—", reaction?.ry.toExponential(6) ?? "—"];
              })
            },
            {
              title: "نیروی محوری و تنش اعضا",
              columns: ["عضو", "نیروی محوری (N)", "تنش محوری (Pa)"],
              rows: approvedModel.geometries.map(member => {
                const force = analysisOutcome.result.results?.memberForces?.find(value => value.entityId === member.id);
                const stress = analysisOutcome.result.results?.stresses?.find(value => value.entityId === member.id);
                const axialStress = stress ? stress.components.xx + stress.components.yy : undefined;
                return [member.id, force?.axialForceN.toExponential(6) ?? "—", axialStress?.toExponential(6) ?? "—"];
              })
            }
          ]}
          notes={<ul>
            <li>دامنه: خرپای دوبعدی، استاتیکی خطی، تغییرمکان کوچک، الاستیسیته خطی و اعضای صرفاً محوری.</li>
            <li>بارها فقط نیروهای گره‌ای هستند؛ قیود فقط درجات آزادی Boolean با جابه‌جایی صفر هستند.</li>
            <li>واحدهای قرارداد حل‌گر SI است. بار گسترده عضوی، حرارتی، وزن خودکار، رفتار قاب/تیر، غیرخطی، دینامیکی و سه‌بعدی پشتیبانی نمی‌شوند.</li>
            <li>این گزارش گواهی، تأیید طراحی یا صلاحیت تولیدی نیست.</li>
          </ul>}
        />
      </>}
      <small>ذخیره محلی این مرورگر · شناسه Draft: {result.draft.draftId}</small>
    </div>}
  </section>;
}
