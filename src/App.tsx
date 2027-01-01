import { Component, Suspense, lazy, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Activity, Box, Download, FileText, Grid3X3, Layers, Play, Plus, Save, Settings2, Trash2, Upload } from "lucide-react";
import { TRUSS_CONDITION_FAIL, TRUSS_CONDITION_RAW_WARN, TRUSS_CONDITION_WARN, TRUSS_DISPLACEMENT_RATIO_FAIL, TRUSS_DISPLACEMENT_RATIO_WARN, type Result } from "./solver";
import { solveTrussWithContractInWorker, TrussSolverExecutionError } from "./fem/solver-client";
import SolverCapabilityGate from "./SolverCapabilityGate";
import type { Model, Node2D, TrussMember2D, NodalLoad2D, NodalSupport2D } from "./domain/model";
import { createProject, MAX_PROJECT_FILE_BYTES, parseProjectJson, projectToJson } from "./project";
import { listProjectsLocally, loadProjectLocally, saveProjectLocally } from "./project-storage";
import EngineeringReport, { type EngineeringRunProvenance } from "./EngineeringReport";
import { sha256CanonicalJson } from "./engineering/canonical-json";
import { persistTrussRunProvenanceLocally } from "./engineering/engineering-workflow";
import type { InputWorkspaceCanvasAIController } from "./input/InputWorkspace";

// The truss workspace and the application shell stay in the entry chunk. Every other
// workspace is loaded only when the user opens it, which keeps the first load small on phones.
// The service worker precaches these chunks after installation so they still work offline.
const PlaneStressWorkspace = lazy(() => import("./PlaneStressWorkspace"));
const PlaneStressQ4Workspace = lazy(() => import("./PlaneStressQ4Workspace"));
const PlaneStressQ8Workspace = lazy(() => import("./PlaneStressQ8Workspace"));
const IntegralCalculatorWorkspace = lazy(() => import("./IntegralCalculatorWorkspace"));
const S235Workspace = lazy(() => import("./S235Workspace"));
const InputWorkspace = lazy(() => import("./input/InputWorkspace"));

function WorkspaceLoading() {
  return <main className="app"><div className="notice" role="status">Loading workspace… / در حال بارگذاری…</div></main>;
}

// React caches a rejected lazy import, so resetting this boundary would not retry the download.
// The only reliable recovery is a full page reload, which is what this fallback offers.
class WorkspaceBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="app"><div className="notice" role="alert">
      Could not load this workspace. The app may have been updated or you may be offline. Reload the page to try again. / بارگذاری این بخش ممکن نشد؛ شاید برنامه به‌روز شده یا اینترنت قطع است. صفحه را دوباره بارگذاری کنید.
      <div className="header-actions">
        <button className="header-button" onClick={() => window.location.reload()}>Reload / بارگذاری دوباره</button>
      </div>
    </div></main>;
  }
}

function LazyWorkspace({ children }: { children: ReactNode }) {
  return <WorkspaceBoundary><Suspense fallback={<WorkspaceLoading />}>{children}</Suspense></WorkspaceBoundary>;
}

const initialModel: Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
  loads: [{ node: "B", fx: 10000, fy: 0 }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
};

const cloneModel = (model: Model): Model => ({
  nodes: model.nodes.map(node => ({ ...node })),
  members: model.members.map(member => ({ ...member })),
  loads: model.loads.map(load => ({ ...load })),
  supports: model.supports.map(support => ({ ...support }))
});

function nextId(prefix: string, used: string[]): string {
  let index = 1;
  while (used.includes(`${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}

function App() {
  const [model, setModel] = useState<Model>(() => cloneModel(initialModel));
  const [result, setResult] = useState<Result | null>(null);
  const [runProvenance, setRunProvenance] = useState<EngineeringRunProvenance | null>(null);
  const [allowExperimental, setAllowExperimental] = useState(false);
  const [isSolving, setIsSolving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [projectName, setProjectName] = useState("Structural model");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectCreatedAt, setActiveProjectCreatedAt] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<"truss" | "continuum" | "q4" | "q8" | "integral" | "s235" | "input">("truss");
  const [canvasAIController, setCanvasAIController] = useState<InputWorkspaceCanvasAIController | null>(null);
  const [savedProjects, setSavedProjects] = useState<Awaited<ReturnType<typeof listProjectsLocally>>>([]);
  const [savedProjectSelection, setSavedProjectSelection] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function refreshSavedProjects() {
    try { setSavedProjects((await listProjectsLocally()).filter(project => project.schemaVersion === 1)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not list saved projects."); }
  }
  useEffect(() => { void refreshSavedProjects(); }, []);
  async function openSavedProject(id: string) {
    if (!id) return;
    try {
      const project = await loadProjectLocally(id);
      if (!project || project.schemaVersion !== 1) throw new Error("Saved truss project is unavailable or has an unsupported schema.");
      commit(cloneModel(project.model));
      setProjectName(project.metadata.name);
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      setNotice("Opened local project: " + project.metadata.name);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open saved project."); }
  }

  function commit(next: Model) {
    setModel(next);
    setResult(null);
    setRunProvenance(null);
    setError("");
    setNotice("");
  }

  function updateNode(id: string, patch: Partial<Node2D>) {
    commit({ ...model, nodes: model.nodes.map(node => node.id === id ? { ...node, ...patch } : node) });
  }
  function updateMember(id: string, patch: Partial<TrussMember2D>) {
    commit({ ...model, members: model.members.map(member => member.id === id ? { ...member, ...patch } : member) });
  }
  function updateLoad(index: number, patch: Partial<NodalLoad2D>) {
    commit({ ...model, loads: model.loads.map((load, i) => i === index ? { ...load, ...patch } : load) });
  }
  function updateSupport(node: string, patch: Partial<NodalSupport2D>) {
    const exists = model.supports.some(support => support.node === node);
    const supports = exists
      ? model.supports.map(support => support.node === node ? { ...support, ...patch } : support)
      : [...model.supports, { node, ux: false, uy: false, ...patch }];
    commit({ ...model, supports });
  }
  function addNode() {
    const id = nextId("N", model.nodes.map(node => node.id));
    const maxX = Math.max(0, ...model.nodes.map(node => node.x));
    commit({ ...model, nodes: [...model.nodes, { id, x: maxX + 1, y: 0 }] });
  }
  function removeNode(id: string) {
    commit({
      nodes: model.nodes.filter(node => node.id !== id),
      members: model.members.filter(member => member.a !== id && member.b !== id),
      loads: model.loads.filter(load => load.node !== id),
      supports: model.supports.filter(support => support.node !== id)
    });
  }
  function addMember() {
    if (model.nodes.length < 2) return;
    const used = model.members.map(member => member.id);
    const a = model.nodes[0].id;
    const b = model.nodes.find(node => node.id !== a && !model.members.some(member =>
      (member.a === a && member.b === node.id) || (member.b === a && member.a === node.id)
    ))?.id ?? model.nodes[1].id;
    const member: TrussMember2D = { id: nextId("M", used), a, b, E: 200e9, A: 0.01 };
    commit({ ...model, members: [...model.members, member] });
  }
  function addLoad() {
    if (!model.nodes.length) return;
    commit({ ...model, loads: [...model.loads, { node: model.nodes[model.nodes.length - 1].id, fx: 0, fy: -1000 }] });
  }
  function addSupport() {
    const supported = new Set(model.supports.map(support => support.node));
    const node = model.nodes.find(item => !supported.has(item.id));
    if (!node) return;
    updateSupport(node.id, { ux: true, uy: true });
  }

  async function solve() {
    if (isSolving || !allowExperimental) return;
    setIsSolving(true);
    setResult(null);
    setRunProvenance(null);
    try {
      const solved = await solveTrussWithContractInWorker(model, allowExperimental);
      setResult(solved);
      setError("");
      const diagnostics = solved.contractEnvelope.results!.solverDiagnostics;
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
      const timestamp = new Date().toISOString();
      const provenance: EngineeringRunProvenance = {
        runId: solved.contractRequest.requestId,
        requestHash: await sha256CanonicalJson(solved.contractRequest),
        modelHash: await sha256CanonicalJson(solved.contractRequest.model.model),
        modelRevisionId: solved.contractRequest.model.modelRevisionId ?? solved.contractRequest.model.modelId,
        engineId: solved.contractEnvelope.engine.engineId,
        engineVersion: solved.contractEnvelope.engine.engineVersion,
        formulation: "axial-only-2d-truss",
        algorithm: diagnostics.method,
        qualificationStatus: "Experimental — NOT production-qualified",
        resultValidationOutcome: "passed by the truss result validator",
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
        timestamp
      };
      const dossierProjectId = activeProjectId ?? "truss-workspace-unsaved";
      await persistTrussRunProvenanceLocally({
        projectId: dossierProjectId,
        dossierId: `truss-analysis:${dossierProjectId}`,
        request: solved.contractRequest,
        envelope: solved.contractEnvelope,
        occurredAt: timestamp,
        resultValidationOutcome: "passed"
      });
      setRunProvenance(provenance);
      setNotice("Truss analysis completed, result validation passed, and execution provenance was appended to the local Analysis Dossier." + (condRaw !== null && condRaw >= TRUSS_CONDITION_RAW_WARN ? " Raw-condition warning: extreme stiffness contrast; this is non-failing and separate from the Jacobi-scaled solve screen." : ""));
    } catch (cause) {
      if (cause instanceof TrussSolverExecutionError) {
        try {
          const timestamp = new Date().toISOString();
          const dossierProjectId = activeProjectId ?? "truss-workspace-unsaved";
          await persistTrussRunProvenanceLocally({
            projectId: dossierProjectId,
            dossierId: `truss-analysis:${dossierProjectId}`,
            request: cause.request,
            envelope: cause.envelope,
            occurredAt: timestamp,
            resultValidationOutcome: "not-run"
          });
          setError(cause.message + " Failed execution was appended to the local Analysis Dossier.");
          setNotice("The failed solver run and its diagnostics were recorded locally.");
        } catch (persistenceError) {
          setError(cause.message + " Run provenance persistence also failed: "
            + (persistenceError instanceof Error ? persistenceError.message : "storage error"));
          setNotice("The failed run could not be confirmed as stored.");
        }
      } else {
        setError(cause instanceof Error ? cause.message : "Solver or provenance persistence error");
        setNotice("The calculation may have completed, but its run provenance was not confirmed as stored.");
      }
    } finally {
      setIsSolving(false);
    }
  }
  function startNewProject() {
    if (!window.confirm("Start a new truss project? Unsaved changes in the current model will be lost.")) return;
    commit(cloneModel(initialModel));
    setProjectName("Structural model");
    setActiveProjectId(null);
    setActiveProjectCreatedAt(null);
  }

  function buildCurrentProject() {
    const project = createProject(model, projectName);
    if (activeProjectId) {
      project.metadata.id = activeProjectId;
      if (activeProjectCreatedAt) project.metadata.createdAt = activeProjectCreatedAt;
    }
    project.metadata.updatedAt = new Date().toISOString();
    return project;
  }

  async function saveLocally() {
    try {
      const project = buildCurrentProject();
      await saveProjectLocally(project);
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      await refreshSavedProjects();
      setNotice("Project saved in this browser's IndexedDB.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Local save failed.");
    }
  }
  function exportProject() {
    try {
      const project = buildCurrentProject();
      const blob = new Blob([projectToJson(project)], { type: "application/json" });
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "civil-structural-model.cesproj";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Project export prepared.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project export failed.");
    }
  }
  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error("Project file exceeds the 20 MB import limit.");
      const project = parseProjectJson(await file.text());
      if (project.schemaVersion !== 1) throw new Error("This is a plane-stress continuum project. Open it from the 2D Continuum FEM workspace.");
      commit(cloneModel(project.model));
      setProjectName(project.metadata.name);
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      setNotice(`Imported project: ${project.metadata.name}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project import failed.");
    } finally {
      input.value = "";
    }
  }

  if (workspace === "input") return <LazyWorkspace><div data-civil-ai-canvas-ready={canvasAIController ? "true" : "false"}><InputWorkspace onBack={() => { setCanvasAIController(null); setWorkspace("truss"); }} onCanvasAIReady={setCanvasAIController} /></div></LazyWorkspace>;
  if (workspace === "continuum") return <LazyWorkspace><PlaneStressWorkspace onBack={() => setWorkspace("truss")} /></LazyWorkspace>;
  if (workspace === "q4") return <LazyWorkspace><PlaneStressQ4Workspace onBack={() => setWorkspace("continuum")} /></LazyWorkspace>;
  if (workspace === "q8") return <LazyWorkspace><PlaneStressQ8Workspace onBack={() => setWorkspace("q4")} /></LazyWorkspace>;
  if (workspace === "integral") return <LazyWorkspace><IntegralCalculatorWorkspace onBack={() => setWorkspace("truss")} /></LazyWorkspace>;
  if (workspace === "s235") return <LazyWorkspace><S235Workspace onBack={() => setWorkspace("q8")} /></LazyWorkspace>;

  const maxStress = result ? Math.max(0, ...Object.values(result.stress).map(Math.abs)) : 0;
  const reportTables = result ? [
    { title: "Nodal results and reactions", columns: ["Node", "X (m)", "Y (m)", "UX (mm)", "UY (mm)", "RX (N)", "RY (N)"], rows: model.nodes.map(node => [node.id, node.x.toExponential(4), node.y.toExponential(4), (result.u[node.id].ux * 1000).toFixed(6), (result.u[node.id].uy * 1000).toFixed(6), result.reactions[node.id].rx.toFixed(4), result.reactions[node.id].ry.toFixed(4)]) },
    { title: "Truss member results", columns: ["Member", "Start", "End", "E (Pa)", "Area (m²)", "Axial force (N)", "Stress (Pa)"], rows: model.members.map(member => [member.id, member.a, member.b, member.E.toExponential(4), member.A.toExponential(4), result.axialForce[member.id].toExponential(4), result.stress[member.id].toExponential(4)]) },
    { title: "Applied nodal loads", columns: ["Node", "FX (N)", "FY (N)"], rows: model.loads.map(load => [load.node, load.fx.toFixed(4), load.fy.toFixed(4)]) },
    { title: "Supports", columns: ["Node", "UX fixed", "UY fixed"], rows: model.supports.map(support => [support.node, String(support.ux), String(support.uy)]) }
  ] : [];
  return (
    <main className="app">
      <header>
        <div className="brand"><Activity /><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
        <div className="header-actions">
          <button className="header-button" onClick={() => setWorkspace("input")}><FileText size={14} /> ورود مسئله آزاد</button>
          <button className="header-button" onClick={() => setWorkspace("continuum")}><Layers size={14} /> 2D CST FEM</button>
          <button className="header-button" onClick={() => setWorkspace("q4")}><Grid3X3 size={14} /> 2D Q4 FEM</button>
          <button className="header-button" onClick={() => setWorkspace("q8")}>2D Q8 FEM</button>
          <button className="header-button" onClick={() => setWorkspace("s235")}>S235 DIC Benchmark</button>
          <button className="header-button" onClick={() => setWorkspace("integral")}><Activity size={14} /> Integral calculator</button>
          <input className="project-name-input" aria-label="Project name" value={projectName} onChange={event => setProjectName(event.target.value)} />
          <button className="header-button" onClick={startNewProject}><Plus size={14} /> New</button>
          <button className="header-button" onClick={saveLocally}><Save size={14} /> Save</button>
          {result && <button className="header-button" onClick={() => window.print()}><FileText size={14} /> Print / Save PDF</button>}
          <select className="saved-project-select" aria-label="Open saved truss project" value={savedProjectSelection} onChange={event => { const id = event.target.value; setSavedProjectSelection(""); void openSavedProject(id); }}><option value="">Open local project…</option>{savedProjects.map(project => <option key={project.metadata.id} value={project.metadata.id}>{project.metadata.name}</option>)}</select>
          <button className="header-button" onClick={exportProject}><Download size={14} /> Export</button>
          <button className="header-button" onClick={() => fileInput.current?.click()}><Upload size={14} /> Import</button>
          <input ref={fileInput} className="hidden-file" type="file" accept=".cesproj,application/json" onChange={importProject} />
          <span className="online">● LOCAL WORKSPACE　 /　 0.2.0 MODEL EDITOR</span>
        </div>
      </header>
      <div className="layout">
        <aside>
          <label>WORKSPACE</label>
          <div className="nav active"><Grid3X3 /> Model & Analysis</div>
          <div className="nav muted"><Layers /> Results Explorer</div>
          <div className="nav muted"><FileText /> Engineering Report</div>
          <hr />
          <label>MODEL TREE</label>
          <div className="tree"><Box /> Geometry <b>{model.nodes.length} nodes</b></div>
          <div className="sub">{model.members.length} truss members</div>
          <div className="tree"><Settings2 /> Loads & Supports</div>
          <p className="aside-note">2D linear-elastic truss kernel<br />SI units · N · m · Pa<br />Dense solver · max 300 DOF</p>
        </aside>
        <section className="main">
          <div className="heading">
            <div><label>STRUCTURAL ANALYSIS / WORKSPACE 01</label><h1>Model & Analysis</h1><p>Build a 2D truss model, assign properties and inspect the numerical response.</p></div>
            <span className="tag">STATIC · LINEAR</span>
          </div>
          {notice && <div className="notice">{notice}</div>}
          <article className="panel model-panel">
            <div className="panel-title">
              <div><label>01 / MODEL VIEW</label><h2>Geometry & boundary conditions</h2></div>
              <small>2D TRUSS · SCHEMATIC</small>
            </div>
            <ModelViewport model={model} result={result} />
            <div className="legend"><span>━ Member</span><span>● Node</span><span>→ Applied load</span><span>▧ Support</span></div>
          </article>

          <div className="editor-grid">
            <article className="panel editor-panel">
              <div className="panel-title">
                <div><label>02 / GEOMETRY</label><h2>Nodes</h2></div>
                <button className="small-action" onClick={addNode}><Plus size={13} /> Add node</button>
              </div>
              <div className="editor-table node-table">
                <div className="table-head node-row"><span>ID</span><span>X · m</span><span>Y · m</span><span /></div>
                {model.nodes.map(node => <div className="table-row node-row" key={node.id}>
                  <strong>{node.id}</strong>
                  <NumberInput ariaLabel={`${node.id} x coordinate`} value={node.x} onChange={x => updateNode(node.id, { x })} />
                  <NumberInput ariaLabel={`${node.id} y coordinate`} value={node.y} onChange={y => updateNode(node.id, { y })} />
                  <button className="icon-action danger" aria-label={`Delete node ${node.id}`} onClick={() => removeNode(node.id)}><Trash2 size={13} /></button>
                </div>)}
                {!model.nodes.length && <p className="table-empty">Add a node to begin defining geometry.</p>}
              </div>
            </article>

            <article className="panel editor-panel">
              <div className="panel-title">
                <div><label>03 / ELEMENTS</label><h2>Truss members</h2></div>
                <button className="small-action" onClick={addMember} disabled={model.nodes.length < 2}><Plus size={13} /> Add member</button>
              </div>
              <div className="member-list">
                {model.members.map(member => <div className="member-card" key={member.id}>
                  <div className="member-card-head"><strong>{member.id}</strong><div className="member-connect">
                    <select aria-label={`${member.id} start node`} value={member.a} onChange={event => updateMember(member.id, { a: event.target.value })}>{model.nodes.map(node => <option key={node.id} value={node.id}>{node.id}</option>)}</select>
                    <span>→</span>
                    <select aria-label={`${member.id} end node`} value={member.b} onChange={event => updateMember(member.id, { b: event.target.value })}>{model.nodes.map(node => <option key={node.id} value={node.id}>{node.id}</option>)}</select>
                  </div><button className="icon-action danger" aria-label={`Delete member ${member.id}`} onClick={() => commit({ ...model, members: model.members.filter(item => item.id !== member.id) })}><Trash2 size={13} /></button></div>
                  <div className="member-props">
                    <label>E · GPa<NumberInput ariaLabel={`${member.id} Young modulus in GPa`} value={member.E / 1e9} min={0} onChange={v => updateMember(member.id, { E: v * 1e9 })} /></label>
                    <label>Area · mm²<NumberInput ariaLabel={`${member.id} cross-sectional area in square millimetres`} value={member.A * 1e6} min={0} onChange={v => updateMember(member.id, { A: v * 1e-6 })} /></label>
                  </div>
                  {result && <div className="member-result">N = {(result.axialForce[member.id] / 1000).toFixed(4)} kN · σ = {(result.stress[member.id] / 1e6).toFixed(4)} MPa</div>}
                </div>)}
                {!model.members.length && <p className="table-empty">Add members to connect the model nodes.</p>}
              </div>
            </article>

            <article className="panel editor-panel">
              <div className="panel-title">
                <div><label>04 / BOUNDARY CONDITIONS</label><h2>Supports</h2></div>
                <button className="small-action" onClick={addSupport} disabled={model.supports.length >= model.nodes.length}><Plus size={13} /> Add support</button>
              </div>
              <div className="editor-table">
                <div className="table-head support-row"><span>NODE</span><span>UX FIXED</span><span>UY FIXED</span><span /></div>
                {model.supports.map(support => <div className="table-row support-row" key={support.node}>
                  <strong>{support.node}</strong>
                  <label className="check-cell"><input type="checkbox" checked={support.ux} onChange={event => updateSupport(support.node, { ux: event.target.checked })} /></label>
                  <label className="check-cell"><input type="checkbox" checked={support.uy} onChange={event => updateSupport(support.node, { uy: event.target.checked })} /></label>
                  <button className="icon-action danger" aria-label={`Remove support at ${support.node}`} onClick={() => commit({ ...model, supports: model.supports.filter(item => item.node !== support.node) })}><Trash2 size={13} /></button>
                </div>)}
                {!model.supports.length && <p className="table-empty">No supports defined. The model may be unstable.</p>}
              </div>
            </article>

            <article className="panel editor-panel">
              <div className="panel-title">
                <div><label>05 / LOADING</label><h2>Nodal loads</h2></div>
                <button className="small-action" onClick={addLoad} disabled={!model.nodes.length}><Plus size={13} /> Add load</button>
              </div>
              <div className="editor-table">
                <div className="table-head load-row"><span>NODE</span><span>FX · N</span><span>FY · N</span><span /></div>
                {model.loads.map((load, index) => <div className="table-row load-row" key={index}>
                  <select aria-label={`Load ${index + 1} node`} value={load.node} onChange={event => updateLoad(index, { node: event.target.value })}>{model.nodes.map(node => <option key={node.id} value={node.id}>{node.id}</option>)}</select>
                  <NumberInput ariaLabel={`Load ${index + 1} horizontal force`} value={load.fx} onChange={fx => updateLoad(index, { fx })} />
                  <NumberInput ariaLabel={`Load ${index + 1} vertical force`} value={load.fy} onChange={fy => updateLoad(index, { fy })} />
                  <button className="icon-action danger" aria-label={`Delete load ${index + 1}`} onClick={() => commit({ ...model, loads: model.loads.filter((_, i) => i !== index) })}><Trash2 size={13} /></button>
                </div>)}
                {!model.loads.length && <p className="table-empty">No external nodal loads defined.</p>}
              </div>
            </article>
          </div>

          <article className="panel setup-panel">
            <div className="analysis-controls">
              <div><label>06 / SOLUTION SETUP</label><h2>Linear static analysis</h2><p>2D truss · 2 translational DOF per node · Direct stiffness method</p></div>
              <button className="solve-button" disabled={isSolving || !allowExperimental} onClick={() => void solve()}><Play size={15} fill="currentColor" /> {isSolving ? "SOLVING..." : result ? "RE-RUN ANALYSIS" : "SOLVE MODEL"}</button>
            </div>
            <SolverCapabilityGate
              analysis={{ type: "linear-static", elementFamily: "truss-2d" }}
              engineId="typescript-truss-dense"
              engineLabel="TypeScript dense truss adapter"
              engineExperimental
              allowExperimental={allowExperimental}
              onAllowExperimentalChange={setAllowExperimental}
              disabled={isSolving}
            />
            <p className="hint">SI internal units · Dense direct solver · Maximum 300 DOFs (150 nodes). Larger systems require a sparse solver.</p>
          </article>

          <article className="panel results">
            <div className="panel-title"><div><label>07 / SOLVER OUTPUT</label><h2>Solution summary</h2></div><small className={result ? "success" : "waiting"}>{result ? "SOLVED" : "AWAITING SOLUTION"}</small></div>
            {result ? <>
              <div className="metrics">
                <Metric label="MAX DISPLACEMENT" value={(result.maxDisplacement * 1000).toFixed(6)} unit="mm" />
                <Metric label="MAX AXIAL STRESS" value={(maxStress / 1e6).toFixed(4)} unit="MPa" />
                <Metric label="FREE-DOF RESIDUAL" value={result.freeDofResidual.toExponential(2)} unit="N" />
                <Metric label="FORCE BALANCE" value={result.forceBalance.resultant.toExponential(2)} unit="N" />
              </div>
              <div className="result-table">
                <div className="result-head"><span>NODE</span><span>UX · mm</span><span>UY · mm</span><span>RX · N</span><span>RY · N</span></div>
                {model.nodes.map(node => <div className="result-row" key={node.id}><strong>{node.id}</strong><span>{(result.u[node.id].ux * 1000).toFixed(6)}</span><span>{(result.u[node.id].uy * 1000).toFixed(6)}</span><span>{result.reactions[node.id].rx.toFixed(3)}</span><span>{result.reactions[node.id].ry.toFixed(3)}</span></div>)}
              </div>
            </> : <div className="empty"><Activity /> Run the analysis to calculate displacements, member forces, stresses and support reactions.</div>}
            {error && <p className="error">{error}</p>}
            <div className="disclaimer">VERIFICATION KERNEL <span>2D linear-elastic truss only · Not a general-purpose FEM solver</span></div>
          </article>
          <footer>CIVIL ENGINEERING SOLVER <span>NUMERICAL FOUNDATION · 2026</span></footer>
          {result && runProvenance && <EngineeringReport
            provenance={runProvenance}
            title="2D Truss — Linear Static Analysis"
            subtitle="Small-displacement, pin-jointed, linear-elastic truss model"
            generatedAt={new Date().toLocaleString()}
            summary={[
              model.nodes.length + " nodes · " + model.members.length + " truss members",
              "Maximum displacement: " + (result.maxDisplacement * 1000).toFixed(6) + " mm",
              "Maximum absolute axial stress: " + (maxStress / 1e6).toFixed(4) + " MPa",
              "Free-DOF residual: " + result.freeDofResidual.toExponential(3) + " N",
              "Global force-balance residual: " + result.forceBalance.resultant.toExponential(3) + " N"
            ]}
            tables={reportTables}
            notes={<ul><li>2D pin-jointed truss; each node has UX and UY degrees of freedom.</li><li>Linear isotropic elasticity, small displacement and axial-only member response.</li><li>SI units internally: m, N, Pa. No self-weight unless explicitly applied as nodal loads.</li></ul>}
          />}
        </section>
      </div>
    </main>
  );
}

function NumberInput({ value, onChange, ariaLabel, min }: { value: number; onChange: (value: number) => void; ariaLabel: string; min?: number }) {
  return <input className="compact-number" aria-label={ariaLabel} type="number" value={Number.isFinite(value) ? value : 0} min={min} step="any" onChange={event => onChange(event.currentTarget.value === "" ? 0 : event.currentTarget.valueAsNumber)} />;
}

function Metric({ label, value, unit }: { label: string; value: string; unit: string }) {
  return <div className="metric"><label>{label}</label><strong>{value}<small> {unit}</small></strong></div>;
}

function ModelViewport({ model, result }: { model: Model; result: Result | null }) {
  const points = model.nodes.map(node => ({ ...node, ux: result?.u[node.id]?.ux ?? 0, uy: result?.u[node.id]?.uy ?? 0 }));
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const minX = Math.min(0, ...xs), maxX = Math.max(1, ...xs);
  const minY = Math.min(0, ...ys), maxY = Math.max(1, ...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const scale = 220 / span;
  const position = (x: number, y: number) => ({
    x: 320 + (x - (minX + maxX) / 2) * scale,
    y: 145 - (y - (minY + maxY) / 2) * scale
  });
  const deformationScale = result && result.maxDisplacement > 0
    ? 0.25 * span / result.maxDisplacement : 0;
  const deformedPosition = (point: typeof points[number]) =>
    position(point.x + point.ux * deformationScale, point.y + point.uy * deformationScale);
  const byId = new Map(points.map(point => [point.id, point]));
  const supportByNode = new Map(model.supports.map(support => [support.node, support]));
  return <div className="viewport">
    <div className="gridbg" />
    <svg viewBox="0 0 640 290" role="img" aria-label="Schematic view of the current two-dimensional truss model">
      {model.members.map(member => {
        const a = byId.get(member.a), b = byId.get(member.b);
        if (!a || !b) return null;
        const p1 = position(a.x, a.y), p2 = position(b.x, b.y);
        const d1 = deformedPosition(a), d2 = deformedPosition(b);
        const color = result ? (result.axialForce[member.id] >= 0 ? "#5ac0af" : "#e4a568") : "#5ac0af";
        return <g key={member.id}>
          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={color} strokeWidth="6" strokeLinecap="round" />
          {result && <line x1={d1.x} y1={d1.y} x2={d2.x} y2={d2.y} stroke="#f2aa63" strokeWidth="2.5" strokeDasharray="5 4" />}
          <text x={(p1.x+p2.x)/2} y={(p1.y+p2.y)/2-12} fill={color} textAnchor="middle" fontSize="11">{member.id}</text>
        </g>;
      })}
      {model.nodes.map(node => {
        const p = position(node.x, node.y);
        const support = supportByNode.get(node.id);
        const load = model.loads.filter(item => item.node === node.id).reduce((sum, item) => ({ fx: sum.fx + item.fx, fy: sum.fy + item.fy }), { fx: 0, fy: 0 });
        const magnitude = Math.hypot(load.fx, load.fy);
        const arrowScale = magnitude ? 38 / magnitude : 0;
        return <g key={node.id}>
          {support && (support.ux || support.uy) && <path d={`M ${p.x-12} ${p.y+17} l 24 0 l -12 13 z`} fill="none" stroke="#91a9b8" strokeWidth="2" />}
          <circle cx={p.x} cy={p.y} r="6" fill="#e7eff5" />
          {result && <circle cx={deformedPosition(byId.get(node.id)!).x} cy={deformedPosition(byId.get(node.id)!).y} r="4" fill="#f2aa63" />}
          <text x={p.x} y={p.y-13} fill="#e7eff5" textAnchor="middle" fontSize="12">{node.id}</text>
          {magnitude > 0 && <line x1={p.x} y1={p.y} x2={p.x+load.fx*arrowScale} y2={p.y-load.fy*arrowScale} stroke="#f2aa63" strokeWidth="2.5" markerEnd="url(#loadArrow)" />}
        </g>;
      })}
      <defs><marker id="loadArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="#f2aa63" strokeWidth="1.2" /></marker></defs>
      {result && <text x="14" y="22" fill="#f2aa63" fontSize="10">DEFORMED SHAPE · AMPLIFIED ×{deformationScale.toFixed(1)}</text>}
      {model.nodes.length === 0 && <text x="320" y="145" fill="#8ca0ae" textAnchor="middle" fontSize="13">Add nodes to start building the model</text>}
    </svg>
    <small>XY PLANE · SCHEMATIC · NOT TO SCALE</small>
  </div>;
}

export default App;
