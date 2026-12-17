import { useMemo, useState, type ChangeEvent } from "react";
import { ArrowLeft, FileText, Play, Upload } from "lucide-react";
import type { Q8Model2D } from "./domain/model";
import type { CSTFormulation } from "./fem/plane-stress-cst";
import { calibrateS235SpatialHoldoutInWorker, compareS235RawDICInWorker, solveQ8WithContractInWorker, type Q8ContractSolveResult } from "./fem/solver-client";
import type { S235SpatialCalibrationResult } from "./fem/datasets/s235-calibration";
import { createS235PilotBoundary } from "./fem/datasets/s235-pilot";
import { createS235Q8Model, importS235DICDataset, type S235DICImport } from "./fem/datasets/s235-dic";
import EngineeringReport from "./EngineeringReport";
import SolverCapabilityGate from "./SolverCapabilityGate";
import type { S235RawDICMetrics } from "./fem/datasets/s235-raw-validation";
import { s235Run45Reference } from "./fem/datasets/s235-run45-reference";

type CsvFiles = {
  nodes: File | null; elements: File | null; interpolated: File | null; raw: File | null;
};
const MATERIAL = { E: 185.8636149e9, nu: 0.26097727, thickness: 0.00305 };
const fileLabels: Array<{ key: keyof CsvFiles; label: string; filename: string }> = [
  { key: "nodes", label: "مختصات گره‌ها", filename: "20231116_fem_node_coordinate.csv" },
  { key: "elements", label: "اتصال المان‌های Q8", filename: "20231116_fem_element_incidences.csv" },
  { key: "interpolated", label: "جابجایی‌های درون‌یابی‌شده DIC", filename: "20231116_displacements_interpolated.csv" },
  { key: "raw", label: "داده‌های خام DIC", filename: "20231116_displacements_raw.csv" }
];
const fmt = (v: number) => Number.isFinite(v) ? v.toExponential(4) : "—";

export default function S235Workspace({ onBack }: { onBack: () => void }) {
  const [files, setFiles] = useState<CsvFiles>({ nodes: null, elements: null, interpolated: null, raw: null });
  const [formulation, setFormulation] = useState<CSTFormulation>("plane-stress");
  const [data, setData] = useState<S235DICImport | null>(null);
  const [model, setModel] = useState<Q8Model2D | null>(null);
  const [result, setResult] = useState<Q8ContractSolveResult | null>(null);
  const [rawMetrics, setRawMetrics] = useState<S235RawDICMetrics | null>(null);
  const [calibrationResult, setCalibrationResult] = useState<S235SpatialCalibrationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [allowExperimental, setAllowExperimental] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const comparison = useMemo(() => {
    if (!data || !result) return null;
    const ux: number[] = [], uy: number[] = [], ox: number[] = [], oy: number[] = [];
    for (const point of data.interpolated) {
      if (!point.nodeId) continue;
      const predicted = result.displacement[point.nodeId];
      if (!predicted) continue;
      ux.push(predicted.ux - point.ux); uy.push(predicted.uy - point.uy);
      ox.push(point.ux); oy.push(point.uy);
    }
    const metric = (errors: number[], observed: number[]) => {
      if (!errors.length) return { count: 0, mae: NaN, rmse: NaN, normalizedL2: null as number | null };
      const sumSq = errors.reduce((s, v) => s + v * v, 0);
      const refNorm = Math.sqrt(observed.reduce((s, v) => s + v * v, 0));
      return {
        count: errors.length,
        mae: errors.reduce((s, v) => s + Math.abs(v), 0) / errors.length,
        rmse: Math.sqrt(sumSq / errors.length),
        normalizedL2: refNorm > 0 ? Math.sqrt(sumSq) / refNorm : null
      };
    };
    return { ux: metric(ux, ox), uy: metric(uy, oy) };
  }, [data, result]);

  async function chooseFile(key: keyof CsvFiles, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setFiles(current => ({ ...current, [key]: file }));
    setData(null); setModel(null); setResult(null); setRawMetrics(null); setCalibrationResult(null); setAllowExperimental(false); setError(""); setNotice("");
  }

  async function loadDataset() {
    setError(""); setNotice(""); setResult(null); setRawMetrics(null); setCalibrationResult(null); setBusy(true);
    try {
      if (Object.values(files).some(file => !file)) throw new Error("هر چهار فایل CSV مجموعه S235 باید انتخاب شوند.");
      const read = async (file: File | null) => {
        if (!file) throw new Error("فایل داده ناقص است.");
        if (file.size > 100 * 1024 * 1024) throw new Error("حجم هر فایل باید کمتر از 100 MB باشد.");
        return file.text();
      };
      const imported = importS235DICDataset({
        nodeCoordinatesCsv: await read(files.nodes),
        elementIncidencesCsv: await read(files.elements),
        interpolatedDisplacementsCsv: await read(files.interpolated),
        rawDisplacementsCsv: await read(files.raw)
      });
      const boundary = createS235PilotBoundary(imported);
      const built = createS235Q8Model(imported, MATERIAL, {
        supports: boundary.supports, edgeTractions: boundary.edgeTractions
      });
      setData(imported); setModel(built);
      setNotice("داده‌ها وارد و نگاشت مرزها با کنترل توپولوژی تأیید شد. مدل آماده حل است.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ورود داده S235 ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function calibrateTrainingOnly() {
    if (!data) return;
    setBusy(true); setError(""); setNotice(""); setCalibrationResult(null);
    try {
      const calibrated = await calibrateS235SpatialHoldoutInWorker(data);
      setCalibrationResult(calibrated);
      setNotice("کالیبراسیون Training-only تکمیل شد؛ Hold-out فقط پس از قفل پارامترها ارزیابی شده است.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "کالیبراسیون مکانی S235 ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function solve() {
    if (!data || !model) return;
    setBusy(true); setError(""); setNotice(""); setResult(null);
    try {
      const solved = await solveQ8WithContractInWorker(model, formulation, {
        maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3,
        allowExperimental
      });
      const raw = await compareS235RawDICInWorker(
        data, solved.displacement, { id: "s235-dataset-material", ...MATERIAL }, formulation
      );
      setResult(solved); setRawMetrics(raw);
      setNotice("حل Q8 و ارزیابی میدان جابه‌جایی در مختصات نقاط خام DIC تکمیل شد.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "حل S235 ناموفق بود.");
    } finally { setBusy(false); }
  }

  const reportTables = result && model ? [
    { title: "S235 nodal displacement and reactions", columns: ["Node", "X (m)", "Y (m)", "UX (mm)", "UY (mm)", "RX (N)", "RY (N)"], rows: model.nodes.map(node => {
      const u = result.displacement[node.id], r = result.reactions[node.id];
      return [node.id, node.x.toExponential(4), node.y.toExponential(4), (u.ux * 1000).toFixed(6), (u.uy * 1000).toFixed(6), r.rx.toExponential(4), r.ry.toExponential(4)];
    }) },
    ...(rawMetrics ? [
      { title: "Raw DIC component errors · MCMC material", columns: ["Component", "MAE (mm)", "RMSE (mm)", "Normalized L2"], rows: [
        ["Ux", rawMetrics.ux.maeMm.toFixed(6), rawMetrics.ux.rmseMm.toFixed(6), rawMetrics.ux.normalizedL2?.toFixed(6) ?? "—"],
        ["Uy", rawMetrics.uy.maeMm.toFixed(6), rawMetrics.uy.rmseMm.toFixed(6), rawMetrics.uy.normalizedL2?.toFixed(6) ?? "—"]
      ] },
      { title: "Raw DIC spatial error bands · 8 mm", columns: ["X min (mm)", "X max (mm)", "Count", "Ux RMSE (mm)", "Uy RMSE (mm)", "Ux bias (mm)", "Uy bias (mm)"], rows: rawMetrics.spatialBands.map(band => [
        band.xMinMm.toFixed(0), band.xMaxMm.toFixed(0), String(band.count), band.uxRmseMm.toFixed(6), band.uyRmseMm.toFixed(6), band.uxMeanErrorMm.toFixed(6), band.uyMeanErrorMm.toFixed(6)
      ]) }
    ] : [])
  ] : [];
  const calibrationReportTables = calibrationResult ? [
    { title: "Training-only material calibration", columns: ["E (GPa)", "nu", "K (GPa)", "G (GPa)"], rows: [[
      (calibrationResult.calibration.E_Pa / 1e9).toFixed(6), calibrationResult.calibration.nu.toFixed(8),
      (calibrationResult.calibration.K_Pa / 1e9).toFixed(6), (calibrationResult.calibration.G_Pa / 1e9).toFixed(6)
    ]] },
    { title: "Component errors after parameter lock · mm", columns: ["Set / component", "MAE", "RMSE", "Mean error"], rows: [
      ["Training · Ux", calibrationResult.trainingMetrics.ux.maeMm.toFixed(6), calibrationResult.trainingMetrics.ux.rmseMm.toFixed(6), calibrationResult.trainingMetrics.ux.meanErrorMm.toFixed(6)],
      ["Training · Uy", calibrationResult.trainingMetrics.uy.maeMm.toFixed(6), calibrationResult.trainingMetrics.uy.rmseMm.toFixed(6), calibrationResult.trainingMetrics.uy.meanErrorMm.toFixed(6)],
      ["Hold-out · Ux", calibrationResult.holdoutMetrics.ux.maeMm.toFixed(6), calibrationResult.holdoutMetrics.ux.rmseMm.toFixed(6), calibrationResult.holdoutMetrics.ux.meanErrorMm.toFixed(6)],
      ["Hold-out · Uy", calibrationResult.holdoutMetrics.uy.maeMm.toFixed(6), calibrationResult.holdoutMetrics.uy.rmseMm.toFixed(6), calibrationResult.holdoutMetrics.uy.meanErrorMm.toFixed(6)]
    ] },
    { title: "Training and spatial hold-out error bands · 8 mm", columns: ["Set", "X min (mm)", "X max (mm)", "Count", "Ux RMSE", "Uy RMSE", "Ux bias", "Uy bias"], rows: [
      ...calibrationResult.diagnostics.trainingSpatialBands.map(band => ["Training", String(band.xMinMm), String(band.xMaxMm), String(band.count), band.uxRmseMm.toFixed(6), band.uyRmseMm.toFixed(6), band.uxMeanErrorMm.toFixed(6), band.uyMeanErrorMm.toFixed(6)]),
      ...calibrationResult.diagnostics.holdoutSpatialBands.map(band => ["Hold-out", String(band.xMinMm), String(band.xMaxMm), String(band.count), band.uxRmseMm.toFixed(6), band.uyRmseMm.toFixed(6), band.uxMeanErrorMm.toFixed(6), band.uyMeanErrorMm.toFixed(6)])
    ] }
  ] : [];

  return <main className="app continuum-app">
    <header><div className="brand"><span>S235</span><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
      <div className="header-actions"><button className="header-button" onClick={onBack}><ArrowLeft size={14}/> بازگشت</button><span className="online">S235 · EXPERIMENTAL DATASET</span></div>
    </header>
    <div className="continuum-main">
      <div className="heading"><div><label>DATASET / EXPERIMENTAL BENCHMARK</label><h1>تحلیل نمونه فولاد S235</h1><p>مدل دوبعدی Q8، الاستیسیته خطی و مقایسه جابه‌جایی با داده‌های DIC</p></div><span className="tag">Q8 · STATIC</span></div>
      <section className="panel">
        <div className="panel-title"><div><label>00 / VERIFIED CI REFERENCE</label><h2>مرجع نتایج ثبت‌شده S235 · اجرای #45</h2></div><small className="success">CI VERIFIED</small></div>
        <p className="hint">این کارت از فایل JSON واقعی Artifact اجرای موفق GitHub Actions بارگذاری شده است؛ اجرای جدیدی نیست و به‌عنوان مرجع ثابت برای مقایسه‌های بعدی نگهداری می‌شود.</p>
        <div className="benchmark-report">
          <div><label>Ux RMSE · خام DIC</label><strong>{s235Run45Reference.rawDIC.ux.rmseMm.toFixed(6)}<small>mm</small></strong></div>
          <div><label>Uy RMSE · خام DIC</label><strong>{s235Run45Reference.rawDIC.uy.rmseMm.toFixed(6)}<small>mm</small></strong></div>
          <div><label>Combined Normalized L2</label><strong>{s235Run45Reference.rawDIC.combinedNormalizedL2.toFixed(6)}</strong></div>
          <div><label>نقاط ارزیابی‌شده / کل</label><strong>{s235Run45Reference.rawDIC.evaluatedPoints}<small> / {s235Run45Reference.rawDIC.totalMeasuredRegionPoints}</small></strong></div>
          <div><label>نقاط نگاشت‌ناپذیر</label><strong>{s235Run45Reference.rawDIC.skippedPoints}</strong></div>
          <div><label>وضعیت علمی</label><strong>insufficient_evidence</strong></div>
        </div>
        <h3>خطای مکانی ثبت‌شده در نوارهای ۸ میلی‌متری (mm)</h3>
        <div className="result-table continuum-result-table"><div className="result-head"><span>بازه X</span><span>تعداد</span><span>RMSE Ux</span><span>RMSE Uy</span><span>Bias Ux</span><span>Bias Uy</span></div>
          {s235Run45Reference.rawDIC.spatialBands8mm.map(band => <div className="result-row" key={band.xMinMm}><strong>{band.xMinMm}–{band.xMaxMm}</strong><span>{band.count}</span><span>{band.uxRmseMm.toFixed(6)}</span><span>{band.uyRmseMm.toFixed(6)}</span><span>{band.uxMeanErrorMm.toFixed(6)}</span><span>{band.uyMeanErrorMm.toFixed(6)}</span></div>)}
        </div>
        <p className="hint">ماده: E = {s235Run45Reference.model.E_GPa} GPa و ν = {s235Run45Reference.model.nu}؛ Plane stress. این مقادیر میانگین پسین MCMC هستند، نه خواص مستقل تأییدشده.</p>
        {rawMetrics && <div className="hint">
          <strong>مقایسه اجرای فعلی با مرجع #45:</strong>
          اختلاف RMSE Ux = {(rawMetrics.ux.rmseMm - s235Run45Reference.rawDIC.ux.rmseMm).toFixed(6)} mm؛
          اختلاف RMSE Uy = {(rawMetrics.uy.rmseMm - s235Run45Reference.rawDIC.uy.rmseMm).toFixed(6)} mm؛
          اختلاف Combined Normalized L2 = {((rawMetrics.combinedNormalizedL2 ?? 0) - s235Run45Reference.rawDIC.combinedNormalizedL2).toFixed(6)}.
          این اختلاف‌ها فقط وقتی ورودی، ماده، فرمول‌بندی و تنظیمات حل همسان باشند قابل تفسیرند.
        </div>}
        <p className="hint">Run ID: {s235Run45Reference.workflow.runId} · Commit: {s235Run45Reference.workflow.commitSha.slice(0, 12)} · Artifact: {s235Run45Reference.workflow.artifactId}</p>
        <p className="hint"><a href={s235Run45Reference.workflow.runUrl} target="_blank" rel="noreferrer">مشاهده اجرای S235 Run #45</a> · <a href={s235Run45Reference.workflow.ciRunUrl} target="_blank" rel="noreferrer">مشاهده CI #2299</a> · <a href="https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/src/fem/datasets/s235-run45-reference.ts" target="_blank" rel="noreferrer">فایل مرجع نسخه‌بندی‌شده</a></p>
        <p className="hint">این مرجع، بازتولید با داده خام DIC در همان نمونه است؛ نوارهای مکانی hold-out مستقل نیستند و داده تنش تجربی مستقل در دسترس نیست.</p>
      </section>
      <section className="panel setup-panel">
        <div className="panel-title"><div><label>01 / DATA INTAKE</label><h2>ورود مجموعه داده اصلی Zenodo</h2></div><small>4 CSV FILES</small></div>
        <p className="hint">چهار فایل CSV اصلی مجموعه S235 را انتخاب کنید. فایل‌ها فقط در همین نشست مرورگر خوانده می‌شوند و به سرور ارسال نمی‌شوند.</p>
        <div className="mesh-generator-controls">
          {fileLabels.map(item => <label key={item.key}>{item.label}<input type="file" accept=".csv,text/csv" onChange={event => void chooseFile(item.key, event)}/><small>{files[item.key]?.name ?? item.filename}</small></label>)}
        </div>
        <div className="analysis-controls"><button className="header-button" onClick={() => void loadDataset()} disabled={busy}><Upload size={14}/> اعتبارسنجی و ساخت مدل</button>
          <label>فرمول‌بندی<select disabled={busy} value={formulation} onChange={event => { setFormulation(event.target.value as CSTFormulation); setAllowExperimental(false); setResult(null); }}><option value="plane-stress">Plane stress (فرض مدل)</option><option value="plane-strain">Plane strain (تحلیل حساسیت)</option></select></label>
        </div>
        {notice && <p className="notice" role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
      </section>
      {data && model && <section className="panel">
        <div className="panel-title"><div><label>02 / MODEL AUDIT</label><h2>داده و شرایط مرزی</h2></div><small>BOUNDARY GATE PASSED</small></div>
        <div className="benchmark-report">
          <div><label>گره‌ها</label><strong>{data.sourceCounts.meshNodes}</strong></div><div><label>المان Q8</label><strong>{data.sourceCounts.q8Elements}</strong></div>
          <div><label>نقاط درون‌یابی DIC</label><strong>{data.sourceCounts.interpolatedPoints}</strong></div><div><label>نقاط خام DIC در ناحیه اندازه‌گیری</label><strong>{data.sourceCounts.rawPointsInMeasuredRegion}</strong></div>
          <div><label>گره‌های گیردار</label><strong>{model.supports.length}</strong></div><div><label>یال‌های کششی</label><strong>{model.edgeTractions?.length ?? 0}</strong></div>
        </div>
        <p className="hint">ماده: E = 185.8636149 GPa و ν = 0.26097727 (میانگین پسین MCMC، نه گواهی مستقل ماده)؛ ضخامت 3.05 mm؛ کشش 106.26 MPa. Plane stress/plane strain انتخابی، فرض مدل‌سازی است.</p>
        <SolverCapabilityGate
          analysis={{ type: "linear-static", elementFamily: "q8-2d", formulation, integrationOrder: 3, boundaryIntegrationOrder: 3 }}
          engineId="typescript-fem-continuum"
          engineLabel="TypeScript continuum Q8 route"
          engineExperimental
          allowExperimental={allowExperimental}
          onAllowExperimentalChange={setAllowExperimental}
          disabled={busy}
        />
        <div className="analysis-controls"><button className="solve-button" onClick={() => void solve()} disabled={busy || !allowExperimental}><Play size={14}/>{busy ? "در حال حل…" : "اجرای تحلیل Q8"}</button><span className="hint">Sparse Cholesky · RCM · 3×3 Gauss · Worker</span></div>
      </section>}
      {data && model && <section className="panel">
        <div className="panel-title"><div><label>03 / TRAINING-ONLY CALIBRATION</label><h2>کالیبراسیون مستقل از مقادیر MCMC</h2></div><small>PLANE STRESS · RAW DIC</small></div>
        <p className="hint">این مسیر، E و ν را فقط از نقاط خام ناحیه Training (x &lt; 56 mm) برآورد می‌کند؛ نوار ۸ میلی‌متری Embargo کنار گذاشته می‌شود و Spatial Hold-out (x ≥ 64 mm) فقط بعد از قفل پارامترها امتیازدهی می‌شود. محاسبه در Web Worker انجام می‌شود تا رابط هنگام اجرا مسدود نشود.</p>
        <div className="analysis-controls"><button className="solve-button" onClick={() => void calibrateTrainingOnly()} disabled={busy}>{busy ? "در حال اجرا…" : "اجرای کالیبراسیون Training-only"}</button><span className="hint">Training fit · Spatial Hold-out evaluation</span></div>
      </section>}
      {calibrationResult && <section className="panel">
        <div className="panel-title"><div><label>04 / TRAINING-ONLY CALIBRATION RESULTS</label><h2>نتایج کالیبراسیون و ارزیابی مکانی</h2></div><small className="success">EXECUTED</small></div>
        <div className="benchmark-report">
          <div><label>E کالیبره‌شده</label><strong>{(calibrationResult.calibration.E_Pa / 1e9).toFixed(3)}<small>GPa</small></strong></div>
          <div><label>ν کالیبره‌شده</label><strong>{calibrationResult.calibration.nu.toFixed(6)}</strong></div>
          <div><label>K کالیبره‌شده</label><strong>{(calibrationResult.calibration.K_Pa / 1e9).toFixed(3)}<small>GPa</small></strong></div>
          <div><label>G کالیبره‌شده</label><strong>{(calibrationResult.calibration.G_Pa / 1e9).toFixed(3)}<small>GPa</small></strong></div>
          <div><label>Training / خام</label><strong>{calibrationResult.split.trainingPoints}<small>نقطه</small></strong></div>
          <div><label>Training نگاشت‌شده</label><strong>{calibrationResult.split.trainingEvaluated}<small>{(calibrationResult.split.trainingMappingCoverage * 100).toFixed(2)}٪</small></strong></div>
          <div><label>Embargo</label><strong>{calibrationResult.split.embargoPoints}<small>نقطه</small></strong></div>
          <div><label>Spatial Hold-out</label><strong>{calibrationResult.split.holdoutEvaluated}<small>از {calibrationResult.split.holdoutPoints}</small></strong></div>
        </div>
        <h3>خطای مؤلفه‌ای پس از قفل پارامترها (mm)</h3>
        <div className="result-table continuum-result-table"><div className="result-head"><span>مجموعه / مؤلفه</span><span>MAE</span><span>RMSE</span><span>Mean error</span></div>
          {[
            ["Training · Ux", calibrationResult.trainingMetrics.ux],
            ["Training · Uy", calibrationResult.trainingMetrics.uy],
            ["Hold-out · Ux", calibrationResult.holdoutMetrics.ux],
            ["Hold-out · Uy", calibrationResult.holdoutMetrics.uy]
          ].map(([label, metric]) => <div className="result-row" key={String(label)}><strong>{String(label)}</strong><span>{(metric as typeof calibrationResult.trainingMetrics.ux).maeMm.toFixed(6)}</span><span>{(metric as typeof calibrationResult.trainingMetrics.ux).rmseMm.toFixed(6)}</span><span>{(metric as typeof calibrationResult.trainingMetrics.ux).meanErrorMm.toFixed(6)}</span></div>)}
        </div>
        <p className="hint">Weighted RMS / sigma: Training = {calibrationResult.trainingMetrics.weightedRmsSigma.toFixed(5)}؛ Hold-out = {calibrationResult.holdoutMetrics.weightedRmsSigma.toFixed(5)}. تعداد نقاط Training نگاشت‌نشده: {calibrationResult.split.trainingSkipped}؛ نقاط Hold-out نگاشت‌نشده: {calibrationResult.split.holdoutSkipped}.</p>
        <h3>توزیع مکانی خطا در نوارهای ۸ میلی‌متری</h3>
        <div className="result-table continuum-result-table"><div className="result-head"><span>بازه x / مجموعه</span><span>تعداد</span><span>RMSE Ux</span><span>RMSE Uy</span><span>Bias Ux</span><span>Bias Uy</span></div>
          {[
            ...calibrationResult.diagnostics.trainingSpatialBands.map(band => ({ ...band, set: "Training" })),
            ...calibrationResult.diagnostics.holdoutSpatialBands.map(band => ({ ...band, set: "Hold-out" }))
          ].map(band => <div className="result-row" key={band.set + band.xMinMm}><strong>{band.set} · {band.xMinMm}–{band.xMaxMm}</strong><span>{band.count}</span><span>{band.uxRmseMm.toFixed(6)}</span><span>{band.uyRmseMm.toFixed(6)}</span><span>{band.uxMeanErrorMm.toFixed(6)}</span><span>{band.uyMeanErrorMm.toFixed(6)}</span></div>)}
        </div>
        <p className="hint">گرادیان بار منتخب در شبکه‌ی از پیش تعیین‌شده: α = {calibrationResult.diagnostics.jointLoadMaterialCalibration.selectedAlpha.toFixed(3)}. وضعیت ارزیابی: {calibrationResult.assessment.status === "insufficient_evidence" ? "شواهد برای اعتبارسنجی مستقل ناکافی است." : "ارزیابی مکانی انجام شده است؛ این وضعیت به معنی اعتبارسنجی خارجی نیست."}</p>
        <p className="hint">این Hold-out از ناحیه‌ای جدا در همان نمونه و همان برداشت DIC است؛ آزمایش مستقل نیست. ۲۰ نقطه‌ی نگاشت‌نشده از منبع حذف نشده‌اند و فقط از برازش کنار گذاشته شده‌اند.</p>
        <div className="report-actions"><button className="header-button" onClick={() => window.print()}><FileText size={14}/> چاپ / ذخیره گزارش کالیبراسیون PDF</button></div>
      </section>}
      {result && model && data && comparison && <section className="panel">
        <div className="panel-title"><div><label>05 / MCMC-PARAMETER REPRODUCTION</label><h2>بازتولید حل با مقادیر MCMC</h2></div><small className="success">SOLVED</small></div>
        <div className="benchmark-report">
          <div><label>DOF حل‌شده</label><strong>{result.dofAccounting.solverDofs}<small>از {result.dofAccounting.nodalDofs}</small></strong></div>
          <div><label>باقیمانده نسبی</label><strong>{fmt(result.solver.relativeResidual)}</strong></div>
          <div><label>عدم تعادل نیرو</label><strong>{fmt(result.forceBalance.resultant)}<small>N</small></strong></div>
          <div><label>عدم تعادل ممان</label><strong>{fmt(result.momentBalance.residual)}<small>N·m</small></strong></div>
        </div>
        <h3>مقایسه بازتولید با {comparison.ux.count} نقطه درون‌یابی‌شده و منطبق با گره</h3>
        <div className="result-table continuum-result-table"><div className="result-head"><span>مؤلفه</span><span>MAE · mm</span><span>RMSE · mm</span><span>Normalized L2</span></div>
          {[["UX", comparison.ux], ["UY", comparison.uy]].map(([label, m]) => <div className="result-row" key={String(label)}><strong>{String(label)}</strong><span>{(m as typeof comparison.ux).mae.toFixed(6)}</span><span>{(m as typeof comparison.ux).rmse.toFixed(6)}</span><span>{(m as typeof comparison.ux).normalizedL2?.toFixed(5) ?? "—"}</span></div>)}
        </div>
        <p className="hint">این مقایسه با نقاط درون‌یابی‌شده‌ای است که مختصاتشان دقیقاً با گره‌های مش منطبق است؛ اعتبارسنجی مستقل خارج از نمونه محسوب نمی‌شود.</p>
        <h3>ارزیابی خام DIC با همان ماده‌ی MCMC</h3>
        {rawMetrics && <><p className="hint">تعداد نقاط ارزیابی‌شده: {rawMetrics.count} از {data.sourceCounts.rawPointsInMeasuredRegion}؛ نقاط خارج از دامنه یا بدون همگرایی نگاشت: {rawMetrics.skipped}.</p>
          <div className="result-table continuum-result-table"><div className="result-head"><span>مؤلفه</span><span>MAE · mm</span><span>RMSE · mm</span><span>Normalized L2</span></div>
            {[["UX", rawMetrics.ux], ["UY", rawMetrics.uy]].map(([label, m]) => <div className="result-row" key={String(label)}><strong>{String(label)}</strong><span>{(m as typeof rawMetrics.ux).maeMm.toFixed(6)}</span><span>{(m as typeof rawMetrics.ux).rmseMm.toFixed(6)}</span><span>{(m as typeof rawMetrics.ux).normalizedL2?.toFixed(5) ?? "—"}</span></div>)}</div>
          <h4>توزیع مکانی خطا در نوارهای ۸ میلی‌متری (mm)</h4>
          <div className="result-table continuum-result-table"><div className="result-head"><span>بازه X</span><span>تعداد</span><span>RMSE Ux</span><span>RMSE Uy</span><span>Bias Ux</span><span>Bias Uy</span></div>
            {rawMetrics.spatialBands.map(band => <div className="result-row" key={band.xMinMm}><strong>{band.xMinMm}–{band.xMaxMm}</strong><span>{band.count}</span><span>{band.uxRmseMm.toFixed(6)}</span><span>{band.uyRmseMm.toFixed(6)}</span><span>{band.uxMeanErrorMm.toFixed(6)}</span><span>{band.uyMeanErrorMm.toFixed(6)}</span></div>)}
          </div>
          <p className="hint">بلوک مکانی انتهایی X: {rawMetrics.spatialBlock.xMinMm.toFixed(2)} تا {rawMetrics.spatialBlock.xMaxMm.toFixed(2)} mm؛ تعداد {rawMetrics.spatialBlock.pointCount}؛ RMSE در UX = {rawMetrics.spatialBlock.uxRmseMm.toFixed(6)} mm و UY = {rawMetrics.spatialBlock.uyRmseMm.toFixed(6)} mm.</p>
          <p className="hint">توجه: نوارها و بلوک انتهایی تشخیص مکانی‌اند، نه hold-out مستقل؛ خواص ماده از مقادیر پسین MCMC این مجموعه‌داده آمده‌اند.</p></>}
        <div className="report-actions"><button className="header-button" onClick={() => window.print()}><FileText size={14}/> چاپ / ذخیره گزارش PDF</button></div>
      </section>}
      <EngineeringReport title="S235 Q8 reproduction using MCMC posterior means" subtitle="Static linear-elastic Q8 · SI units · Zenodo 10.5281/zenodo.11257192" generatedAt={result ? new Date().toLocaleString() : ""} summary={result && comparison ? [
        "Formulation: " + formulation + " (modeling assumption)",
        "Material: E = 185.8636149 GPa, nu = 0.26097727 (MCMC posterior means; not independently certified)",
        "Thickness: 3.05 mm; traction: 106.26 MPa",
        "Mesh: 1332 nodes, 400 Q8 elements; interpolated DIC points: " + comparison.ux.count,
        "Relative solver residual: " + fmt(result.solver.relativeResidual),
        "Force residual: " + fmt(result.forceBalance.resultant) + " N; moment residual: " + fmt(result.momentBalance.residual) + " N.m",
        "Raw DIC evaluated points: " + (rawMetrics?.count ?? 0) + "; skipped: " + (rawMetrics?.skipped ?? 0),
        "Raw DIC UX RMSE (mm): " + (rawMetrics?.ux.rmseMm ?? NaN) + "; UY RMSE (mm): " + (rawMetrics?.uy.rmseMm ?? NaN),
        "Raw DIC spatial bands use 8 mm bins and are diagnostics only; MCMC material parameters are not an independent calibration."
      ] : []} tables={reportTables} notes={<p>Reproducibility comparison only. The interpolated DIC observations are mesh-aligned and are not an independent hold-out set. Raw DIC field evaluation is reported at measured coordinates. Spatial bands are diagnostics only, not independent hold-out validation. No independently measured stress field is available. This benchmark does not validate dynamics, plasticity, fracture, contact or large deformation.</p>}/>
      <EngineeringReport title="S235 Training-only spatial calibration" subtitle="Raw DIC · Training fit · spatial hold-out evaluation · plane stress" generatedAt={calibrationResult ? new Date().toLocaleString() : ""} summary={calibrationResult ? [
        "Material fitted only on raw Training points; MCMC posterior means are not used in this calibration.",
        "E = " + (calibrationResult.calibration.E_Pa / 1e9).toFixed(6) + " GPa; nu = " + calibrationResult.calibration.nu.toFixed(8),
        "Training points: " + calibrationResult.split.trainingPoints + "; evaluated: " + calibrationResult.split.trainingEvaluated + "; skipped: " + calibrationResult.split.trainingSkipped,
        "Embargo points excluded: " + calibrationResult.split.embargoPoints,
        "Spatial Hold-out points: " + calibrationResult.split.holdoutPoints + "; evaluated: " + calibrationResult.split.holdoutEvaluated,
        "Weighted RMS / sigma: Training " + calibrationResult.trainingMetrics.weightedRmsSigma.toFixed(6) + "; Hold-out " + calibrationResult.holdoutMetrics.weightedRmsSigma.toFixed(6),
        "Assessment: " + calibrationResult.assessment.status + " — independent experimental validation is not established."
      ] : []} tables={calibrationReportTables} notes={<p>The spatial Hold-out is a region of the same specimen and DIC acquisition, not an independent experiment. Twenty Training points were not mapped to the Q8 mesh and were excluded from fitting. Published weighting scales are not independently measured sensor noise. This report is a calibration and spatial generalization diagnostic, not external experimental validation.</p>}/>
      <EngineeringReport title="S235 verified CI Run #45 reference results" subtitle="Imported immutable artifact · Run 47598879670 · Commit d8a56060337b594b92d63352e835ec720a08cfa6" generatedAt="2026-12-06T02:36:55Z · GitHub Actions artifact" summary={[
        "Source: successful S235 Run #45; artifact s235-validation-report (ID 15965229777).",
        "CI #2299 succeeded on the same commit; no new solver execution is implied by this reference snapshot.",
        "MCMC posterior means: E = 185.8636149 GPa; nu = 0.26097727; thickness = 3.05 mm; traction = 106.26 MPa.",
        "Mesh: 1332 nodes, 400 Q8 elements; raw DIC in measured region: 5244; evaluated: 5224; skipped: 20.",
        "Raw DIC Ux RMSE = 0.0051811237 mm; Uy RMSE = 0.0011471608 mm; combined Normalized L2 = 0.1249861746.",
        "Scientific assessment: insufficient_evidence for independent experimental validation."
      ]} tables={[
        { title: "Run #45 raw DIC component metrics", columns: ["Component", "MAE (mm)", "RMSE (mm)", "Normalized L2"], rows: [
          ["Ux", s235Run45Reference.rawDIC.ux.maeMm.toFixed(9), s235Run45Reference.rawDIC.ux.rmseMm.toFixed(9), s235Run45Reference.rawDIC.ux.normalizedL2.toFixed(9)],
          ["Uy", s235Run45Reference.rawDIC.uy.maeMm.toFixed(9), s235Run45Reference.rawDIC.uy.rmseMm.toFixed(9), s235Run45Reference.rawDIC.uy.normalizedL2.toFixed(9)]
        ]},
        { title: "Run #45 raw DIC spatial bands · 8 mm", columns: ["X min (mm)", "X max (mm)", "Count", "Ux RMSE (mm)", "Uy RMSE (mm)", "Ux bias (mm)", "Uy bias (mm)"], rows: s235Run45Reference.rawDIC.spatialBands8mm.map(band => [
          String(band.xMinMm), String(band.xMaxMm), String(band.count), band.uxRmseMm.toFixed(9), band.uyRmseMm.toFixed(9), band.uxMeanErrorMm.toFixed(9), band.uyMeanErrorMm.toFixed(9)
        ])},
        { title: "Numerical execution checks", columns: ["Check", "Recorded value"], rows: [
          ["Solver", s235Run45Reference.model.solver],
          ["Relative residual", s235Run45Reference.model.solverRelativeResidual.toExponential(6)],
          ["Relative force balance", s235Run45Reference.model.relativeForceBalance.toExponential(6)],
          ["Force balance resultant (N)", s235Run45Reference.model.forceBalanceN.toExponential(6)],
          ["Moment balance residual (N·m)", s235Run45Reference.model.momentBalanceResidualNm.toExponential(6)]
        ]}
      ]} notes={<p>This report is a versioned snapshot imported from the actual successful GitHub Actions artifact, not a new computation. Material values are MCMC posterior means, not independently certified properties. The raw DIC comparison is a reproducibility result on the same specimen and acquisition; spatial bins are diagnostics, not independent hold-out validation. Twenty measured-region points could not be mapped to the Q8 mesh. The dataset provides no independently measured stress field. The scientific status remains insufficient_evidence; solver convergence and numerical equilibrium do not establish external physical validation.</p>}/>
    </div>
  </main>;
}
