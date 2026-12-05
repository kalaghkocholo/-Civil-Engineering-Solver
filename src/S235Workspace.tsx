import { useMemo, useState, type ChangeEvent } from "react";
import { ArrowLeft, FileText, Play, Upload } from "lucide-react";
import type { Q8Model2D } from "./domain/model";
import type { CSTFormulation } from "./fem/plane-stress-cst";
import { solveQ8WithContractInWorker, type Q8ContractSolveResult } from "./fem/solver-client";
import { createS235PilotBoundary } from "./fem/datasets/s235-pilot";
import { createS235Q8Model, importS235DICDataset, type S235DICImport } from "./fem/datasets/s235-dic";
import EngineeringReport from "./EngineeringReport";
import { compareS235RawDIC, type S235RawDICMetrics } from "./fem/datasets/s235-raw-validation";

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
  const [busy, setBusy] = useState(false);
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
    setData(null); setModel(null); setResult(null); setRawMetrics(null); setError(""); setNotice("");
  }

  async function loadDataset() {
    setError(""); setNotice(""); setResult(null); setRawMetrics(null); setBusy(true);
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

  async function solve() {
    if (!data || !model) return;
    setBusy(true); setError(""); setNotice(""); setResult(null);
    try {
      const solved = await solveQ8WithContractInWorker(model, formulation, {
        maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3
      });
      const raw = compareS235RawDIC({
        nodes: model.nodes, elements: model.elements,
        material: { id: "s235-dataset-material", ...MATERIAL },
        displacement: solved.displacement, points: data.rawMeasuredRegion, formulation
      });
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
    }) }
  ] : [];

  return <main className="app continuum-app">
    <header><div className="brand"><span>S235</span><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
      <div className="header-actions"><button className="header-button" onClick={onBack}><ArrowLeft size={14}/> بازگشت</button><span className="online">S235 · EXPERIMENTAL DATASET</span></div>
    </header>
    <div className="continuum-main">
      <div className="heading"><div><label>DATASET / EXPERIMENTAL BENCHMARK</label><h1>تحلیل نمونه فولاد S235</h1><p>مدل دوبعدی Q8، الاستیسیته خطی و مقایسه جابه‌جایی با داده‌های DIC</p></div><span className="tag">Q8 · STATIC</span></div>
      <section className="panel setup-panel">
        <div className="panel-title"><div><label>01 / DATA INTAKE</label><h2>ورود مجموعه داده اصلی Zenodo</h2></div><small>4 CSV FILES</small></div>
        <p className="hint">چهار فایل CSV اصلی مجموعه S235 را انتخاب کنید. فایل‌ها فقط در همین نشست مرورگر خوانده می‌شوند و به سرور ارسال نمی‌شوند.</p>
        <div className="mesh-generator-controls">
          {fileLabels.map(item => <label key={item.key}>{item.label}<input type="file" accept=".csv,text/csv" onChange={event => void chooseFile(item.key, event)}/><small>{files[item.key]?.name ?? item.filename}</small></label>)}
        </div>
        <div className="analysis-controls"><button className="header-button" onClick={() => void loadDataset()} disabled={busy}><Upload size={14}/> اعتبارسنجی و ساخت مدل</button>
          <label>فرمول‌بندی<select value={formulation} onChange={event => { setFormulation(event.target.value as CSTFormulation); setResult(null); }}><option value="plane-stress">Plane stress (فرض مدل)</option><option value="plane-strain">Plane strain (تحلیل حساسیت)</option></select></label>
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
        <div className="analysis-controls"><button className="solve-button" onClick={() => void solve()} disabled={busy}><Play size={14}/>{busy ? "در حال حل…" : "اجرای تحلیل Q8"}</button><span className="hint">Sparse Cholesky · RCM · 3×3 Gauss · Worker</span></div>
      </section>}
      {result && model && data && comparison && <section className="panel">
        <div className="panel-title"><div><label>03 / SOLUTION & DIC COMPARISON</label><h2>نتایج تحلیل</h2></div><small className="success">SOLVED</small></div>
        <div className="benchmark-report">
          <div><label>DOF حل‌شده</label><strong>{result.dofAccounting.solverDofs}<small>از {result.dofAccounting.nodalDofs}</small></strong></div>
          <div><label>باقیمانده نسبی</label><strong>{fmt(result.solver.relativeResidual)}</strong></div>
          <div><label>عدم تعادل نیرو</label><strong>{fmt(result.forceBalance.resultant)}<small>N</small></strong></div>
          <div><label>عدم تعادل ممان</label><strong>{fmt(result.momentBalance.residual)}<small>N·m</small></strong></div>
        </div>
        <h3>مقایسه با {comparison.ux.count} نقطه درون‌یابی‌شده و منطبق با گره</h3>
        <div className="result-table continuum-result-table"><div className="result-head"><span>مؤلفه</span><span>MAE · mm</span><span>RMSE · mm</span><span>Normalized L2</span></div>
          {[["UX", comparison.ux], ["UY", comparison.uy]].map(([label, m]) => <div className="result-row" key={String(label)}><strong>{String(label)}</strong><span>{(m as typeof comparison.ux).mae.toFixed(6)}</span><span>{(m as typeof comparison.ux).rmse.toFixed(6)}</span><span>{(m as typeof comparison.ux).normalizedL2?.toFixed(5) ?? "—"}</span></div>)}
        </div>
        <p className="hint">این مقایسه با نقاط درون‌یابی‌شده‌ای است که مختصاتشان دقیقاً با گره‌های مش منطبق است؛ اعتبارسنجی مستقل خارج از نمونه محسوب نمی‌شود.</p>
        <h3>ارزیابی میدان در مختصات خام DIC</h3>
        {rawMetrics && <><p className="hint">تعداد نقاط ارزیابی‌شده: {rawMetrics.count} از {data.sourceCounts.rawPointsInMeasuredRegion}؛ نقاط خارج از دامنه یا بدون همگرایی نگاشت: {rawMetrics.skipped}.</p>
          <div className="result-table continuum-result-table"><div className="result-head"><span>مؤلفه</span><span>MAE · mm</span><span>RMSE · mm</span><span>Normalized L2</span></div>
            {[["UX", rawMetrics.ux], ["UY", rawMetrics.uy]].map(([label, m]) => <div className="result-row" key={String(label)}><strong>{String(label)}</strong><span>{(m as typeof rawMetrics.ux).maeMm.toFixed(6)}</span><span>{(m as typeof rawMetrics.ux).rmseMm.toFixed(6)}</span><span>{(m as typeof rawMetrics.ux).normalizedL2?.toFixed(5) ?? "—"}</span></div>)}</div>
          <p className="hint">بلوک مکانی انتهایی X: {rawMetrics.spatialBlock.xMinMm.toFixed(2)} تا {rawMetrics.spatialBlock.xMaxMm.toFixed(2)} mm؛ تعداد {rawMetrics.spatialBlock.pointCount}؛ RMSE در UX = {rawMetrics.spatialBlock.uxRmseMm.toFixed(6)} mm و UY = {rawMetrics.spatialBlock.uyRmseMm.toFixed(6)} mm.</p>
          <p className="hint">توجه: این بلوک فقط ارزیابی مکانی جداگانه است، نه hold-out مستقل؛ خواص ماده از کالیبراسیون مبتنی بر همین مجموعه داده آمده‌اند. برای ادعای اعتبارسنجی مستقل باید کالیبراسیون فقط با داده‌های training مجدداً انجام شود.</p></>}
        <div className="report-actions"><button className="header-button" onClick={() => window.print()}><FileText size={14}/> چاپ / ذخیره گزارش PDF</button></div>
      </section>}
      <EngineeringReport title="S235 Q8 experimental reproducibility benchmark" subtitle="Static linear-elastic Q8 · SI units · Zenodo 10.5281/zenodo.11257192" generatedAt={result ? new Date().toLocaleString() : ""} summary={result && comparison ? [
        "Formulation: " + formulation + " (modeling assumption)",
        "Material: E = 185.8636149 GPa, nu = 0.26097727 (MCMC posterior means; not independently certified)",
        "Thickness: 3.05 mm; traction: 106.26 MPa",
        "Mesh: 1332 nodes, 400 Q8 elements; interpolated DIC points: " + comparison.ux.count,
        "Relative solver residual: " + fmt(result.solver.relativeResidual),
        "Force residual: " + fmt(result.forceBalance.resultant) + " N; moment residual: " + fmt(result.momentBalance.residual) + " N.m",
        "Raw DIC evaluated points: " + (rawMetrics?.count ?? 0) + "; skipped: " + (rawMetrics?.skipped ?? 0),
        "Raw DIC UX RMSE (mm): " + (rawMetrics?.ux.rmseMm ?? NaN) + "; UY RMSE (mm): " + (rawMetrics?.uy.rmseMm ?? NaN),
        "Rightmost spatial block is diagnostic only; material calibration uses the same dataset, so this is not independent hold-out validation."
      ] : []} tables={reportTables} notes={<p>Reproducibility comparison only. The interpolated DIC observations are mesh-aligned and are not an independent hold-out set. Raw DIC field evaluation is reported at measured coordinates. The spatial block is diagnostic only and not an independent hold-out because material calibration is dataset-derived. No independently measured stress field is available. This benchmark does not validate dynamics, plasticity, fracture, contact or large deformation.</p>}/>
    </div>
  </main>;
}
