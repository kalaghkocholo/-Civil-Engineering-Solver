import { useEffect, useRef, useState } from "react";
import type { InputWorkspaceCanvasAIController } from "../input/InputWorkspace";
import {
  createAnalysisDossier,
  deriveConfirmedProjectMemory,
  type AnalysisDossier,
  type DossierEvent,
} from "./analysis-dossier";
import {
  appendAnalysisDossierEventLocally,
  createAnalysisDossierLocally,
  loadAnalysisDossierLocally,
} from "./analysis-dossier-storage";
import "./analysis-dossier-panel.css";

function makeId(prefix: string): string {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${value}`;
}

const eventLabels: Record<DossierEvent["kind"], string> = {
  "source-attached": "ثبت نسخهٔ ورودی",
  "evidence-recorded": "ثبت شواهد",
  "fact-proposed": "پیشنهاد واقعیت مهندسی",
  "fact-confirmed": "تأیید واقعیت",
  "fact-rejected": "رد واقعیت",
  "model-revision-created": "ثبت نسخهٔ مدل مهندسی",
  "validation-completed": "اعتبارسنجی مدل",
  "expert-decision-recorded": "تصمیم سیستم خبره",
  "solver-run-recorded": "اجرای حل‌گر",
  "result-validation-completed": "اعتبارسنجی نتایج",
  "report-created": "ایجاد گزارش",
  "scenario-created": "ایجاد سناریو",
  "scenario-event": "تغییر سناریو",
};

export default function AnalysisDossierPanel({ controller }: {
  controller: InputWorkspaceCanvasAIController | null;
}) {
  const snapshot = controller?.getSnapshot() ?? null;
  const workspaceId = snapshot?.document.metadata.id ?? null;
  const revisionId = snapshot?.document.revision.id ?? null;
  const [dossier, setDossier] = useState<AnalysisDossier | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scenarioLabel, setScenarioLabel] = useState("");
  const activeLoad = useRef(0);

  useEffect(() => {
    const loadId = ++activeLoad.current;
    let active = true;
    async function synchronize() {
      if (!workspaceId || !revisionId) {
        setDossier(null);
        setError("");
        return;
      }
      setBusy(true);
      setError("");
      const dossierId = `input-workspace:${workspaceId}`;
      try {
        let current = await loadAnalysisDossierLocally(dossierId);
        if (!current) {
          const fresh = createAnalysisDossier({
            dossierId,
            projectId: workspaceId,
            createdAt: new Date().toISOString(),
          });
          try {
            await createAnalysisDossierLocally(fresh);
          } catch {
            // Another tab may have created the same dossier between load and add.
          }
          current = await loadAnalysisDossierLocally(dossierId);
        }
        if (!current) throw new Error("پروندهٔ تحلیل محلی ایجاد یا بازیابی نشد.");
        const revisionRecorded = current.events.some(event =>
          event.kind === "source-attached" && event.sourceRevisionId === revisionId);
        if (!revisionRecorded) {
          try {
            current = await appendAnalysisDossierEventLocally(dossierId, current.headSequence, {
              eventId: makeId("source"),
              kind: "source-attached",
              occurredAt: new Date().toISOString(),
              sourceRevisionId: revisionId,
              scenarioId: null,
              payload: {
                workspaceId,
                sourceRevisionId: revisionId,
                source: "input-workspace",
              },
            });
          } catch {
            // A concurrent tab may have appended first; always reload the canonical head.
            const latest = await loadAnalysisDossierLocally(dossierId);
            if (!latest) throw new Error("پرونده پس از هم‌زمانی قابل بازیابی نیست.");
            current = latest;
          }
        }
        if (active && activeLoad.current === loadId) setDossier(current);
      } catch (cause) {
        if (active && activeLoad.current === loadId) {
          setDossier(null);
          setError(cause instanceof Error ? cause.message : "بازیابی پروندهٔ تحلیل ناموفق بود.");
        }
      } finally {
        if (active && activeLoad.current === loadId) setBusy(false);
      }
    }
    void synchronize();
    return () => { active = false; };
  }, [workspaceId, revisionId]);

  async function createScenario() {
    const label = scenarioLabel.trim();
    if (!dossier || !revisionId || !label || !dossier.headEventId || busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await appendAnalysisDossierEventLocally(dossier.dossierId, dossier.headSequence, {
        eventId: makeId("scenario-event"),
        kind: "scenario-created",
        occurredAt: new Date().toISOString(),
        sourceRevisionId: revisionId,
        scenarioId: null,
        payload: {
          scenarioId: makeId("scenario"),
          label,
          baseRevisionId: revisionId,
          forkedFromEventId: dossier.headEventId,
        },
      });
      setDossier(updated);
      setScenarioLabel("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ایجاد سناریو انجام نشد.");
      try {
        const latest = await loadAnalysisDossierLocally(dossier.dossierId);
        if (latest) setDossier(latest);
      } catch { /* Keep the original operation error visible. */ }
    } finally {
      setBusy(false);
    }
  }

  const memory = dossier ? deriveConfirmedProjectMemory(dossier) : [];
  const recentEvents = dossier ? [...dossier.events].reverse().slice(0, 6) : [];

  return (
    <section className="analysis-dossier-panel" dir="rtl" lang="fa" aria-labelledby="analysis-dossier-title">
      <div className="analysis-dossier-heading">
        <div>
          <span className="analysis-dossier-eyebrow">ENGINEERING HISTORY · LOCAL FIRST</span>
          <h2 id="analysis-dossier-title">پروندهٔ تحلیل مهندسی</h2>
          <p>تاریخچهٔ تغییرناپذیر نسخه‌ها و تصمیم‌ها، روی همین دستگاه نگهداری می‌شود.</p>
        </div>
        <span className={`analysis-dossier-state ${error ? "has-error" : ""}`} role="status">
          {busy ? "در حال همگام‌سازی…" : error ? "ذخیره‌سازی نیازمند بررسی" : dossier ? "ذخیره‌شده روی دستگاه" : "در انتظار ورودی"}
        </span>
      </div>
      {error && <p className="analysis-dossier-error" role="alert">{error}</p>}
      {dossier && (
        <>
          <div className="analysis-dossier-stats">
            <div><strong>{dossier.events.length}</strong><span>رویداد ثبت‌شده</span></div>
            <div><strong>{dossier.scenarios.length}</strong><span>سناریو</span></div>
            <div><strong>{memory.length}</strong><span>واقعیت تأییدشده</span></div>
          </div>
          <div className="analysis-dossier-scenario-create">
            <label htmlFor="analysis-scenario-label">سناریوی جدید از نسخهٔ فعلی</label>
            <div>
              <input id="analysis-scenario-label" value={scenarioLabel} maxLength={100}
                onChange={event => setScenarioLabel(event.target.value)}
                placeholder="مثلاً تغییر شرایط تکیه‌گاهی" disabled={busy} />
              <button type="button" onClick={() => void createScenario()}
                disabled={busy || !scenarioLabel.trim() || !dossier.headEventId}>ایجاد سناریو</button>
            </div>
          </div>
          {dossier.scenarios.length > 0 && (
            <div className="analysis-dossier-scenarios">
              <strong>سناریوهای مستقل</strong>
              <ul>{dossier.scenarios.map(scenario => (
                <li key={scenario.scenarioId}>
                  <span>{scenario.label}</span>
                  <small>مبنای نسخه: {scenario.baseRevisionId.slice(0, 12)}</small>
                </li>
              ))}</ul>
            </div>
          )}
          <div className="analysis-dossier-events">
            <strong>آخرین رویدادها</strong>
            {recentEvents.length ? <ol>{recentEvents.map(event => (
              <li key={event.eventId}>
                <span>{eventLabels[event.kind]}</span>
                <small>{new Date(event.occurredAt).toLocaleString("fa-IR")}</small>
              </li>
            ))}</ol> : <p>هنوز رویدادی ثبت نشده است.</p>}
          </div>
          <p className="analysis-dossier-footnote">
            فقط واقعیت‌هایی که صریحاً تأیید شوند وارد حافظهٔ مهندسی می‌شوند. اجرای حل‌گر و گزارش نهایی تا زمان ثبت و اعتبارسنجی واقعی، تکمیل‌شده محسوب نمی‌شوند.
          </p>
        </>
      )}
      {!dossier && !busy && !error && <p className="analysis-dossier-empty">برای این فضای ورودی هنوز پرونده‌ای وجود ندارد.</p>}
    </section>
  );
}
