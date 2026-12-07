import { useMemo, useState } from "react";
import { ArrowLeft, FileText, Play } from "lucide-react";
import type { Q8Model2D } from "./domain/model";
import type { CSTFormulation } from "./fem/plane-stress-cst";
import { solveQ8WithContractInWorker, type Q8ContractSolveResult } from "./fem/solver-client";
import { createContinuumPostprocessView, getContinuumNodalScalarValues } from "./fem/solver-postprocess";
import ContinuumRawResultsPanel from "./ContinuumRawResultsPanel";
import EngineeringReport from "./EngineeringReport";
import SolverCapabilityGate from "./SolverCapabilityGate";

const initialModel: Q8Model2D = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 },
    { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 }
  ],
  materials: [{ id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q8-1", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "Steel" }],
  loads: [{ node: "B", fx: 500, fy: 0 }, { node: "C", fx: 500, fy: 0 }],
  supports: [
    { node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }, { node: "DA", ux: 0, uy: 0 }
  ]
};

const fmt = (value: number) => value.toExponential(5);

export default function PlaneStressQ8Workspace({ onBack }: { onBack: () => void }) {
  const [model, setModel] = useState<Q8Model2D>(() => structuredClone(initialModel));
  const [formulation, setFormulation] = useState<CSTFormulation>("plane-stress");
  const [integrationOrder, setIntegrationOrder] = useState<3 | 5>(3);
  const [ordering, setOrdering] = useState<"natural" | "rcm" | "minimum-degree">("rcm");
  const [maxDof, setMaxDof] = useState(4000);
  const [allowExperimental, setAllowExperimental] = useState(false);
  const [result, setResult] = useState<Q8ContractSolveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [generatedAt, setGeneratedAt] = useState("");

  const postprocess = useMemo(() => {
    if (!result?.contractModel || !result.contractEnvelope) return null;
    try { return createContinuumPostprocessView(result.contractModel, result.contractEnvelope); }
    catch { return null; }
  }, [result]);
  const nodal = useMemo(() => postprocess ? getContinuumNodalScalarValues(postprocess, "displacement") : [], [postprocess]);
  const maxDisplacement = nodal.reduce((max, node) => Math.max(max, node.value), 0);

  function updateLoad(node: string, patch: { fx?: number; fy?: number }) {
    setModel(current => ({ ...current, loads: current.loads.map(load => load.node === node ? { ...load, ...patch } : load) }));
    setResult(null);
  }
  async function solve() {
    setBusy(true); setError(""); setResult(null);
    try {
      const solved = await solveQ8WithContractInWorker(model, formulation, { integrationOrder, boundaryIntegrationOrder: integrationOrder, ordering, maxDof, allowExperimental });
      setResult(solved); setGeneratedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Q8 solve failed.");
    } finally { setBusy(false); }
  }

  const reportTables = result ? [
    { title: "Nodal displacements and reactions", columns: ["Node", "X (m)", "Y (m)", "UX (m)", "UY (m)", "RX (N)", "RY (N)"], rows: model.nodes.map(node => {
      const u = result.displacement[node.id], r = result.reactions[node.id];
      return [node.id, node.x.toFixed(5), node.y.toFixed(5), fmt(u.ux), fmt(u.uy), fmt(r.rx), fmt(r.ry)];
    }) },
    { title: "Raw Q8 integration-point results", columns: ["Element", "Point", "ξ", "η", "X (m)", "Y (m)", "det J", "σx (Pa)", "σy (Pa)", "τxy (Pa)", "von Mises (Pa)"], rows: (postprocess?.elements ?? []).flatMap(element => element.integrationPoints.map(point => [
      element.id, String(point.index + 1), fmt(point.naturalCoordinates?.xi ?? 0), fmt(point.naturalCoordinates?.eta ?? 0),
      fmt(point.position?.x ?? 0), fmt(point.position?.y ?? 0), fmt(point.jacobianDeterminant ?? 0),
      fmt(point.stress?.xx ?? 0), fmt(point.stress?.yy ?? 0), fmt(point.stress?.xy ?? 0), fmt(point.equivalentStress ?? 0)
    ])) }
  ] : [];

  return <main className="app continuum-app">
    <header>
      <div className="brand"><span>Q8</span><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
      <div className="header-actions">
        <button className="header-button" onClick={onBack}><ArrowLeft size={14} /> Back to workspaces</button>
        <span className="online">Q8 · QUADRATIC QUADRILATERAL · 2D</span>
      </div>
    </header>
    <div className="continuum-main">
      <div className="heading">
        <div><label>STRUCTURAL ANALYSIS / WORKSPACE Q8</label><h1>Quadratic continuum analysis</h1>
          <p>Eight-node isoparametric quadrilateral · linear static elasticity · SI units</p></div>
        <span className="tag">Q8 · LINEAR STATIC</span>
      </div>
      <section className="panel setup-panel">
        <div className="panel-title"><div><label>01 / MODEL & SOLVER</label><h2>Q8 cantilever starter model</h2></div><small>ONE QUADRATIC ELEMENT</small></div>
        <p className="hint">The starter model is a single Q8 patch. The left edge is fixed at its corner and midside nodes; horizontal nodal loads act on the right corners. Edit the load values and solver controls before solving.</p>
        <div className="mesh-quality-line">8 nodes · 1 Q8 element · 16 nodal DOF · {model.supports.length * 2} prescribed DOF · {model.loads.length} nodal loads</div>
        <div className="mesh-generator-controls">
          <label>FORMULATION<select value={formulation} onChange={event => { setFormulation(event.target.value as CSTFormulation); setResult(null); }}><option value="plane-stress">Plane stress</option><option value="plane-strain">Plane strain</option></select></label>
          <label>VOLUME / EDGE QUADRATURE<select value={integrationOrder} onChange={event => { setIntegrationOrder(Number(event.target.value) as 3 | 5); setResult(null); }}><option value={3}>3 × 3 Gauss (9 points)</option><option value={5}>5 × 5 Gauss (25 points)</option></select></label>
          <label>SPARSE ORDERING<select value={ordering} onChange={event => { setOrdering(event.target.value as typeof ordering); setResult(null); }}><option value="rcm">Reverse Cuthill–McKee</option><option value="minimum-degree">Minimum degree</option><option value="natural">Natural</option></select></label>
          <label>MAXIMUM DOF<input type="number" min={16} max={100000} step={100} value={maxDof} onChange={event => { setMaxDof(Math.max(16, Math.min(100000, Number(event.target.value) || 16))); setResult(null); }} /></label>
        </div>
        <div className="q8-load-editor">
          {model.loads.map(load => <label key={load.node}>NODE {load.node} · FX (N)<input type="number" value={load.fx} onChange={event => updateLoad(load.node, { fx: Number(event.target.value) || 0 })} /></label>)}
          <label>YOUNG'S MODULUS · GPa<input type="number" min={0.001} value={model.materials[0].E / 1e9} onChange={event => { const E = Math.max(1, Number(event.target.value) * 1e9); setModel(current => ({ ...current, materials: current.materials.map(material => ({ ...material, E })) })); setResult(null); }} /></label>
          <label>THICKNESS · mm<input type="number" min={0.001} value={model.materials[0].thickness * 1000} onChange={event => { const thickness = Math.max(1e-6, Number(event.target.value) / 1000); setModel(current => ({ ...current, materials: current.materials.map(material => ({ ...material, thickness })) })); setResult(null); }} /></label>
        </div>
        <SolverCapabilityGate
          analysis={{ type: "linear-static", elementFamily: "q8-2d", formulation, integrationOrder, boundaryIntegrationOrder: integrationOrder }}
          engineId="typescript-fem-continuum"
          engineLabel="TypeScript continuum Q8 route"
          engineExperimental
          allowExperimental={allowExperimental}
          onAllowExperimentalChange={setAllowExperimental}
          disabled={busy}
        />
        <div className="analysis-controls"><button className="solve-button" onClick={() => void solve()} disabled={busy || !allowExperimental}><Play size={14} /> {busy ? "SOLVING Q8…" : "RUN Q8 ANALYSIS"}</button><span className="hint">Sparse-direct Cholesky · contract-backed · worker execution</span></div>
        {error && <p role="alert" className="error">{error}</p>}
      </section>

      <section className="panel">
        <div className="panel-title"><div><label>02 / MODEL TOPOLOGY</label><h2>Eight-node connectivity</h2></div><small>CCW CORNERS THEN MIDSIDES</small></div>
        <div className="q8-topology">
          <svg viewBox="-0.12 -0.12 1.24 1.24" role="img" aria-label="Q8 element with four corner nodes and four midside nodes">
            <path d="M0 0 L1 0 L1 1 L0 1 Z M0.5 0 L1 0.5 L0.5 1 L0 0.5 Z" fill="none" stroke="currentColor" strokeWidth=".008" />
            {model.nodes.map(node => <g key={node.id}><circle cx={node.x} cy={1-node.y} r=".025" fill={model.supports.some(s => s.node === node.id) ? "#42b9c7" : "#e0a34b"} /><text x={node.x + .025} y={1-node.y - .035} fontSize=".055" fill="currentColor">{node.id}</text></g>)}
          </svg>
          <div><b>Connectivity order</b><p>A → B → C → D → AB → BC → CD → DA</p><b>Boundary conditions</b><p>A, D and DA: UX = UY = 0</p><b>Applied loading</b><p>Editable FX at nodes B and C</p></div>
        </div>
      </section>

      {result && <section className="panel">
        <div className="panel-title"><div><label>03 / SOLVER RESPONSE</label><h2>Analysis diagnostics</h2></div><small>COMPLETED</small></div>
        <div className="benchmark-report">
          <div><label>MAXIMUM NODAL DISPLACEMENT</label><strong>{fmt(maxDisplacement)}<small>m · nodal vector magnitude</small></strong></div>
          <div><label>RELATIVE RESIDUAL</label><strong>{fmt(result.solver.relativeResidual)}<small>dimensionless</small></strong></div>
          <div><label>FORCE RESIDUAL</label><strong>{fmt(result.forceBalance.resultant)}<small>N · resultant</small></strong></div>
          <div><label>MOMENT RESIDUAL</label><strong>{fmt(result.momentBalance.residual)}<small>N·m</small></strong></div>
          <div><label>SOLVER DOF</label><strong>{result.dofAccounting.solverDofs}<small>of {result.dofAccounting.nodalDofs} total</small></strong></div>
          <div><label>FACTORIZATION NONZEROS</label><strong>{result.solver.factorNonzeros}<small>sparse Cholesky factor</small></strong></div>
          <p>Maximum nodal displacement is computed from solved UX/UY. Residual and equilibrium values are diagnostics, not independent validation.</p>
        </div>
        <div className="continuum-result-table">
          <div className="result-head"><span>NODE</span><span>UX · mm</span><span>UY · mm</span><span>RX · N</span><span>RY · N</span><span>|U| · mm</span></div>
          {model.nodes.map(node => { const u = result.displacement[node.id], r = result.reactions[node.id]; return <div className="result-row" key={node.id}><strong>{node.id}</strong><span>{(u.ux*1000).toFixed(6)}</span><span>{(u.uy*1000).toFixed(6)}</span><span>{r.rx.toFixed(4)}</span><span>{r.ry.toFixed(4)}</span><span>{(Math.hypot(u.ux,u.uy)*1000).toFixed(6)}</span></div>; })}
        </div>
        <ContinuumRawResultsPanel view={postprocess} />
      </section>}
      {result && <div className="report-actions"><button className="header-button" onClick={() => window.print()}><FileText size={14} /> Print / Save engineering report</button></div>}
      <EngineeringReport title="Q8 plane continuum analysis" subtitle="Eight-node isoparametric quadrilateral · linear static" generatedAt={generatedAt} summary={result ? [
        "Formulation: " + formulation, "Quadrature: " + integrationOrder + " × " + integrationOrder,
        "Sparse ordering: " + ordering, "Solver: sparse-direct Cholesky",
        "Maximum nodal displacement: " + fmt(maxDisplacement) + " m",
        "Relative residual: " + fmt(result.solver.relativeResidual),
        "Force residual: " + fmt(result.forceBalance.resultant) + " N",
        "Moment residual: " + fmt(result.momentBalance.residual) + " N·m"
      ] : []} tables={reportTables} notes={<p>Raw Gauss-point stresses and strains are retained. The starter UI exposes one Q8 element only; it is not yet a general-purpose Q8 mesh editor. The result is a numerical demonstration and requires independent verification and engineering review.</p>} />
    </div>
  </main>;
}
