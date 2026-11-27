import { useRef, useState, type ChangeEvent } from "react";
import { Activity, Box, Download, FileText, Grid3X3, Layers, Play, Save, Settings2, Upload } from "lucide-react";
import { solveTruss2D, type Result } from "./solver";
import type { Model } from "./domain/model";
import { createProject, MAX_PROJECT_FILE_BYTES, parseProjectJson, projectToJson } from "./project";
import { saveProjectLocally } from "./project-storage";

type Inputs = { lengthM: number; areaMm2: number; youngsGPa: number; loadKN: number };
const initialInputs: Inputs = { lengthM: 2, areaMm2: 10000, youngsGPa: 200, loadKN: 10 };

function buildModel(input: Inputs): Model {
  return {
    nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: input.lengthM, y: 0 }],
    members: [{ id: "AB", a: "A", b: "B", E: input.youngsGPa * 1e9, A: input.areaMm2 * 1e-6 }],
    loads: [{ node: "B", fx: input.loadKN * 1000, fy: 0 }],
    supports: [
      { node: "A", ux: true, uy: true },
      { node: "B", ux: false, uy: true }
    ]
  };
}

function inputsFromProject(model: Model): Inputs {
  if (model.nodes.length !== 2 || model.members.length !== 1 || model.loads.length !== 1 || model.supports.length !== 2) {
    throw new Error("This initial workspace can import only a two-node, one-member axial-bar benchmark.");
  }
  const member = model.members[0];
  const a = model.nodes.find(node => node.id === member.a);
  const b = model.nodes.find(node => node.id === member.b);
  const load = model.loads[0];
  if (!a || !b || Math.abs(a.y - b.y) > 1e-10 || Math.abs(load.fy) > 1e-10) {
    throw new Error("The current benchmark workspace supports horizontal axial-bar projects only.");
  }
  const lengthM = Math.abs(b.x - a.x);
  if (!(lengthM > 0) || !(member.E > 0) || !(member.A > 0)) {
    throw new Error("Imported model has invalid geometry or material properties.");
  }
  return {
    lengthM,
    areaMm2: member.A * 1e6,
    youngsGPa: member.E / 1e9,
    loadKN: load.fx / 1000
  };
}

export default function App() {
  const [inputs, setInputs] = useState<Inputs>(initialInputs);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  function update<K extends keyof Inputs>(key: K, value: number) {
    setInputs(current => ({ ...current, [key]: value }));
    setResult(null);
    setError("");
    setNotice("");
  }

  function solve() {
    try {
      setResult(solveTruss2D(buildModel(inputs)));
      setError("");
      setNotice("");
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "Solver error");
    }
  }

  async function saveLocally() {
    try {
      const project = createProject(buildModel(inputs), "Axial bar benchmark");
      await saveProjectLocally(project);
      setNotice("Project saved in this browser's local storage.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Local save failed.");
    }
  }

  function exportProject() {
    try {
      const project = createProject(buildModel(inputs), "Axial bar benchmark");
      const blob = new Blob([projectToJson(project)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "axial-bar-benchmark.cesproj";
      anchor.click();
      URL.revokeObjectURL(url);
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
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        throw new Error("Project file exceeds the 20 MB import limit.");
      }
      const project = parseProjectJson(await file.text());
      const imported = inputsFromProject(project.model);
      setInputs(imported);
      setResult(null);
      setError("");
      setNotice(`Imported project: ${project.metadata.name}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project import failed.");
    } finally {
      input.value = "";
    }
  }

  const solved = result !== null;
  return (
    <main className="app">
      <header>
        <div className="brand">
          <Activity />
          <div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div>
        </div>
        <div className="header-actions">
          <button className="header-button" onClick={saveLocally}><Save size={14} /> Save</button>
          <button className="header-button" onClick={exportProject}><Download size={14} /> Export</button>
          <button className="header-button" onClick={() => fileInput.current?.click()}><Upload size={14} /> Import</button>
          <input ref={fileInput} className="hidden-file" type="file" accept=".cesproj,application/json" onChange={importProject} />
          <span className="online">● LOCAL WORKSPACE　 /　 0.1.0 FOUNDATION</span>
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
          <div className="tree"><Box /> Geometry <b>02 nodes</b></div>
          <div className="sub">1 truss member</div>
          <div className="tree"><Settings2 /> Loads & Supports</div>
          <p className="aside-note">2D linear-elastic truss kernel<br />SI units · N · m · Pa</p>
        </aside>

        <section className="main">
          <div className="heading">
            <div>
              <label>STRUCTURAL ANALYSIS / WORKSPACE 01</label>
              <h1>Model & Analysis</h1>
              <p>Adjust the benchmark model and inspect its numerical response.</p>
            </div>
            <span className="tag">STATIC · LINEAR</span>
          </div>

          {notice && <div className="notice">{notice}</div>}
          <div className="columns">
            <article className="panel">
              <div className="panel-title">
                <div><label>01 / MODEL VIEW</label><h2>Geometry & boundary conditions</h2></div>
                <small>EDITABLE BENCHMARK</small>
              </div>
              <div className="viewport">
                <div className="gridbg" />
                <svg viewBox="0 0 640 280" role="img" aria-label="Editable two-node axial bar benchmark with fixed support and tensile load">
                  <line x1="110" y1="130" x2="515" y2="130" stroke="#5ac0af" strokeWidth="7" strokeLinecap="round" />
                  <circle cx="110" cy="130" r="7" fill="#e7eff5" />
                  <circle cx="515" cy="130" r="7" fill="#e7eff5" />
                  <path d="M88 145h44l-22 19zM88 165h44m-40 5-5 7m16-7-5 7m16-7-5 7m16-7-5 7" fill="none" stroke="#91a9b8" strokeWidth="2" />
                  <path d="M515 130h75m-10-7 10 7-10 7" fill="none" stroke="#f2aa63" strokeWidth="2.5" />
                  <text x="110" y="105" fill="#e7eff5" textAnchor="middle" fontSize="13">A · FIXED</text>
                  <text x="515" y="105" fill="#e7eff5" textAnchor="middle" fontSize="13">B · LOAD</text>
                  <text x="310" y="112" fill="#5ac0af" textAnchor="middle" fontSize="12">TRUSS MEMBER AB</text>
                  <text x="555" y="110" fill="#f2aa63" fontSize="11">{inputs.loadKN} kN</text>
                  <text x="310" y="205" fill="#8ca0ae" textAnchor="middle" fontSize="12">L = {inputs.lengthM.toFixed(3)} m · A = {(inputs.areaMm2 / 1e6).toFixed(5)} m²</text>
                </svg>
                <small>XY PLANE · SCHEMATIC</small>
              </div>
              <div className="legend"><span>━ Member</span><span>● Node</span><span>→ Applied load</span></div>
            </article>

            <article className="panel setup">
              <div className="panel-title"><div><label>02 / SOLUTION SETUP</label><h2>Model parameters</h2></div></div>
              <NumberField label="Member length" value={inputs.lengthM} unit="m" min={0.000001} step={0.1} onChange={v => update("lengthM", v)} />
              <NumberField label="Cross-sectional area" value={inputs.areaMm2} unit="mm²" min={0.000001} step={100} onChange={v => update("areaMm2", v)} />
              <NumberField label="Young's modulus" value={inputs.youngsGPa} unit="GPa" min={0.000001} step={1} onChange={v => update("youngsGPa", v)} />
              <NumberField label="Axial load" value={inputs.loadKN} unit="kN" step={1} onChange={v => update("loadKN", v)} />
              <div className="field"><label>Element formulation</label><span>2D truss · 2 DOF / node</span></div>
              <button onClick={solve}><Play size={15} fill="currentColor" /> {solved ? "RE-RUN ANALYSIS" : "SOLVE MODEL"}</button>
              <p className="hint">Direct stiffness method · Dense solver · SI internal units</p>
            </article>
          </div>

          <article className="panel results">
            <div className="panel-title">
              <div><label>03 / SOLVER OUTPUT</label><h2>Solution summary</h2></div>
              <small className={solved ? "success" : "waiting"}>{solved ? "SOLVED" : "AWAITING SOLUTION"}</small>
            </div>
            {result ? (
              <>
                <div className="metrics">
                  <Metric label="MAX DISPLACEMENT" value={(result.maxDisplacement * 1000).toFixed(6)} unit="mm" />
                  <Metric label="AXIAL STRESS" value={(result.stress.AB / 1e6).toFixed(4)} unit="MPa" />
                  <Metric label="AXIAL FORCE" value={(result.axialForce.AB / 1000).toFixed(4)} unit="kN" />
                  <Metric label="FREE-DOF RESIDUAL" value={result.freeDofResidual.toExponential(2)} unit="N" />
                </div>
                <div className="balance">GLOBAL FORCE-BALANCE RESIDUAL <strong>{result.forceBalance.resultant.toExponential(3)} N</strong></div>
              </>
            ) : (
              <div className="empty"><Activity /> Run the analysis to calculate displacement, axial force, stress and support reactions.</div>
            )}
            {error && <p className="error">{error}</p>}
            <div className="disclaimer">VERIFICATION CASE ONLY <span>Single axial member benchmark · Not a general-purpose FEM solver</span></div>
          </article>
          <footer>CIVIL ENGINEERING SOLVER <span>NUMERICAL FOUNDATION · 2026</span></footer>
        </section>
      </div>
    </main>
  );
}

function NumberField({ label, value, unit, min, step, onChange }: {
  label: string; value: number; unit: string; min?: number; step: number; onChange: (value: number) => void;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="number-control">
        <input type="number" value={value} min={min} step={step} onChange={event => onChange(event.currentTarget.valueAsNumber)} />
        <span>{unit}</span>
      </div>
    </div>
  );
}

function Metric({ label, value, unit }: { label: string; value: string; unit: string }) {
  return <div className="metric"><label>{label}</label><strong>{value}<small> {unit}</small></strong></div>;
}
