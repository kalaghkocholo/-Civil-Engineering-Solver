import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Activity, ArrowLeft, Download, FileText, Play, Plus, Save, Upload } from "lucide-react";
import type { PlaneStressQ4Model } from "./domain/model";
import type { CSTFormulation } from "./fem/plane-stress-cst";
import { cancelActiveSolverWorkerRequests, solveQ4WithContractInWorker, runQ4CantileverStudyInWorker, runQ4KirschConvergenceStudyInWorker, runQ4KirschRecoveryStudyInWorker, type WorkspaceQ4SolveResult } from "./fem/solver-client";
import type { Q4CantileverStudy } from "./fem/benchmarks/q4-cantilever";
import type { Q4KirschConvergenceStudy, Q4KirschRecoveryRow } from "./fem/benchmarks/q4-kirsch";
import { MAX_Q4_DENSE_DOF, type Q4ElementFormulation } from "./fem/plane-stress-q4";
import { createStructuredQ4Model } from "./fem/mesh-generator";
import { createPlaneStressQ4Project, MAX_PROJECT_FILE_BYTES, parseProjectJson, projectToJson } from "./project";
import { listProjectsLocally, loadProjectLocally, saveProjectLocally } from "./project-storage";
import EngineeringReport from "./EngineeringReport";
import SolverCapabilityGate from "./SolverCapabilityGate";
import { clipScalarPolygon, contourColor, contourRange } from "./fem/plane-stress-postprocess";
import { extractQ4Path, type Q4PathField } from "./fem/q4-path-probe";
import { createPathProbeCsv } from "./fem/path-probe-export";
import { sampleCircularArcPath, sampleCubicBezierPath } from "./fem/path-geometry";
import { assessQ4MeshQuality } from "./fem/q4-mesh-quality";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "./fem/q4-eas5";
import { diagnoseQ4StressJumps } from "./fem/stress-jump";
import StressJumpPanel from "./StressJumpPanel";
import StressRecoveryPanel from "./StressRecoveryPanel";
import Q4StressErrorPanel from "./Q4StressErrorPanel";
import { estimateQ4StressError } from "./fem/q4-stress-error";
import { recoverQ4NodalStress, recoverQ4NodalStressSPR } from "./fem/stress-recovery";
import ContinuumRawResultsPanel from "./ContinuumRawResultsPanel";
import { createContinuumPostprocessView, getContinuumElementSampleMeanScalars } from "./fem/solver-postprocess";
import { createStructuredQ4ConvergenceLevels } from "./fem/q4-mesh-refinement";
import { runQ4MeshConvergenceStudyInWorker } from "./fem/solver-client";
import type { Q4MeshConvergenceStudy } from "./fem/q4-mesh-convergence";

type Q4ContourField = "vonMises" | "sx" | "sy" | "txy" | "ex" | "ey" | "gammaXY";
const Q4_PATH_FIELDS: { value: Q4PathField; label: string; unit: string }[] = [
  { value: "ux", label: "Displacement UX", unit: "mm" },
  { value: "uy", label: "Displacement UY", unit: "mm" },
  { value: "displacement", label: "Displacement magnitude", unit: "mm" },
  { value: "sx", label: "Normal stress σx", unit: "MPa" },
  { value: "sy", label: "Normal stress σy", unit: "MPa" },
  { value: "txy", label: "Shear stress τxy", unit: "MPa" },
  { value: "sz", label: "Out-of-plane stress σz", unit: "MPa" },
  { value: "vonMises", label: "Von Mises stress", unit: "MPa" },
  { value: "ex", label: "Normal strain εx", unit: "με" },
  { value: "ey", label: "Normal strain εy", unit: "με" },
  { value: "gammaXY", label: "Engineering shear strain γxy", unit: "με" }
];

const Q4_CONTOUR_FIELDS: { value: Q4ContourField; label: string; unit: string }[] = [
  { value: "vonMises", label: "Von Mises stress", unit: "MPa" },
  { value: "sx", label: "Normal stress σx", unit: "MPa" },
  { value: "sy", label: "Normal stress σy", unit: "MPa" },
  { value: "txy", label: "Shear stress τxy", unit: "MPa" },
  { value: "ex", label: "Normal strain εx", unit: "με" },
  { value: "ey", label: "Normal strain εy", unit: "με" },
  { value: "gammaXY", label: "Engineering shear strain γxy", unit: "με" }
];

function q4ElementContourValue(
  model: PlaneStressQ4Model,
  result: WorkspaceQ4SolveResult,
  formulation: CSTFormulation,
  elementId: string,
  field: Q4ContourField
): number {
  const scale = field === "vonMises" || field === "sx" || field === "sy" || field === "txy" ? 1e6 : 1e-6;
  if (result.elementFormulation === "eas5") {
    const element = model.elements.find(item => item.id === elementId);
    if (!element) throw new Error(`Q4 EAS5 contour cannot find element ${elementId}.`);
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (nodes.some(node => !node)) throw new Error(`Q4 EAS5 contour element ${elementId} references a missing node.`);
    const elementNodes = nodes as [NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>];
    const material = model.materials.find(item => item.id === element.material);
    if (!material) throw new Error(`Q4 EAS5 contour element ${elementId} references a missing material.`);
    const dofs = element.nodes.flatMap(id => {
      const displacement = result.displacement[id];
      if (!displacement) throw new Error(`Q4 EAS5 contour is missing displacement for node ${id}.`);
      return [displacement.ux, displacement.uy];
    }) as [number, number, number, number, number, number, number, number];
    const state = evaluateQ4EAS5StateAtNaturalPoint(
      elementNodes, computeQ4EAS5ElementMatrices(elementNodes, material, formulation),
      dofs, material, 0, 0, formulation
    );
    const value = field === "vonMises" ? state.vonMises
      : field === "sx" ? state.stress.sx
      : field === "sy" ? state.stress.sy
      : field === "txy" ? state.stress.txy
      : field === "ex" ? state.strain.ex
      : field === "ey" ? state.strain.ey
      : state.strain.gammaXY;
    return value / scale;
  }
  const points = result.elements[elementId]?.integrationPoints;
  if (!points || points.length !== 4) throw new Error(`Q4 element ${elementId} does not contain four reporting-point results.`);
  return points.reduce((sum, point) => sum + (field === "vonMises" ? point.vonMises
    : field === "sx" ? point.stress.sx
    : field === "sy" ? point.stress.sy
    : field === "txy" ? point.stress.txy
    : field === "ex" ? point.strain.ex
    : field === "ey" ? point.strain.ey
    : point.strain.gammaXY), 0) / (4 * scale);
}

const initialModel: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "Steel" }],
  loads: [{ node: "B", fx: 500, fy: 0 }, { node: "C", fx: 500, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }]
};

export default function PlaneStressQ4Workspace({ onBack }: { onBack: () => void }) {
  const [model, setModel] = useState<PlaneStressQ4Model>(() => structuredClone(initialModel));
  const [result, setResult] = useState<WorkspaceQ4SolveResult | null>(null);
  const [contourField, setContourField] = useState<Q4ContourField>("vonMises");
  const [contourRecoveryMethod, setContourRecoveryMethod] = useState<"gauss"|"extrapolated"|"averaged">("gauss");
  const [pathField, setPathField] = useState<Q4PathField>("vonMises");
  const [pathRecoveryMethod, setPathRecoveryMethod] = useState<"gauss"|"extrapolated"|"averaged">("gauss");
  const [multiFieldSelection, setMultiFieldSelection] = useState<Q4PathField[]>(["ux", "uy", "vonMises"]);
  const [pathStartX, setPathStartX] = useState(0);
  const [pathStartY, setPathStartY] = useState(0.5);
  const [pathEndX, setPathEndX] = useState(1);
  const [pathEndY, setPathEndY] = useState(0.5);
  const [pathSampleCount, setPathSampleCount] = useState(61);
  const [pathWaypoints, setPathWaypoints] = useState<{ x: number; y: number }[]>([]);
  const [pathType, setPathType] = useState<"polyline" | "arc" | "bezier">("polyline");
  const [arcCenterX, setArcCenterX] = useState(0.5);
  const [arcCenterY, setArcCenterY] = useState(0.5);
  const [arcRadius, setArcRadius] = useState(0.5);
  const [arcStartAngle, setArcStartAngle] = useState(Math.PI);
  const [arcEndAngle, setArcEndAngle] = useState(Math.PI * 2);
  const [arcClockwise, setArcClockwise] = useState(false);
  const [bezierControl1X, setBezierControl1X] = useState(0.33);
  const [bezierControl1Y, setBezierControl1Y] = useState(0.9);
  const [bezierControl2X, setBezierControl2X] = useState(0.67);
  const [bezierControl2Y, setBezierControl2Y] = useState(0.9);
  const [selectedPathSampleIndex, setSelectedPathSampleIndex] = useState(0);
  const [pathComparisonEnabled, setPathComparisonEnabled] = useState(false);
  const [comparisonStartX, setComparisonStartX] = useState(0.5);
  const [comparisonStartY, setComparisonStartY] = useState(0);
  const [comparisonEndX, setComparisonEndX] = useState(0.5);
  const [comparisonEndY, setComparisonEndY] = useState(2);
  const [solverMode, setSolverMode] = useState<"auto" | "dense" | "sparse" | "sparse-direct">("auto");
  const [solverEngine, setSolverEngine] = useState<"typescript-fem-continuum" | "rust-faer-q4">("typescript-fem-continuum");
  const [allowExperimental, setAllowExperimental] = useState(false);
  const [sparseOrdering, setSparseOrdering] = useState<"natural" | "rcm" | "minimum-degree">("rcm");
  const [bendingStudy, setBendingStudy] = useState<Q4CantileverStudy | null>(null);
  const [kirschStudy, setKirschStudy] = useState<Q4KirschConvergenceStudy | null>(null);
  const [recoveryStudy, setRecoveryStudy] = useState<Q4KirschRecoveryRow[] | null>(null);
  const [meshConvergenceStudy, setMeshConvergenceStudy] = useState<Q4MeshConvergenceStudy | null>(null);
  const [benchmarkBusy, setBenchmarkBusy] = useState(false);
  const [formulation, setFormulation] = useState<CSTFormulation>("plane-stress");
  const [elementFormulation, setElementFormulation] = useState<Q4ElementFormulation>("standard");
  const [stressRecoveryMethod, setStressRecoveryMethod] = useState<"average"|"spr">("average");
  const stressJumpState = useMemo(() => {
    if (!result || result.elementFormulation !== "standard") return { diagnostic: null, error: null };
    try { return { diagnostic: diagnoseQ4StressJumps(model, result, formulation, 1), error: null }; }
    catch (cause) { return { diagnostic: null, error: cause instanceof Error ? cause.message : "Stress-jump diagnostic failed." }; }
  }, [model, result, formulation]);
  const stressRecoveryState = useMemo(() => {
    if (!result) return { recovery: null, error: null };
    try { return { recovery: stressRecoveryMethod === "spr" ? recoverQ4NodalStressSPR(model, result, formulation) : recoverQ4NodalStress(model, result, formulation), error: null }; }
    catch (cause) { return { recovery: null, error: cause instanceof Error ? cause.message : "Q4 stress recovery failed." }; }
  }, [model, result, formulation]);
  const stressErrorState = useMemo(() => {
    if (!result || result.elementFormulation !== "standard") return { estimate: null, error: null };
    try { return { estimate: estimateQ4StressError(model, result, formulation, stressRecoveryState.recovery ?? undefined), error: null }; }
    catch (cause) { return { estimate: null, error: cause instanceof Error ? cause.message : "Q4 stress-error estimate failed." }; }
  }, [model, result, formulation, stressRecoveryState.recovery]);
  const [width, setWidth] = useState(4);
  const [height, setHeight] = useState(2);
  const [divisionsX, setDivisionsX] = useState(8);
  const [divisionsY, setDivisionsY] = useState(4);
  const [youngsModulus, setYoungsModulus] = useState(210e9);
  const [poisson, setPoisson] = useState(0.3);
  const [thickness, setThickness] = useState(0.01);
  const [totalForce, setTotalForce] = useState(10000);
  const [projectName, setProjectName] = useState("Q4 continuum model");
  const [savedProjects, setSavedProjects] = useState<Awaited<ReturnType<typeof listProjectsLocally>>>([]);
  const [selectedProject, setSelectedProject] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const revision = useRef(0);

  async function refreshProjects() {
    try { setSavedProjects((await listProjectsLocally()).filter(project => project.schemaVersion === 4 || project.schemaVersion === 5)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not list local Q4 projects."); }
  }
  useEffect(() => { void refreshProjects(); }, []);

  function commit(next: PlaneStressQ4Model) {
    revision.current++;
    setModel(next);
    setResult(null);
    setRecoveryStudy(null);
    setError("");
    setNotice("");
  }

  function generateMesh() {
    try {
      const material = { id: model.materials[0]?.id ?? "Steel", E: youngsModulus, nu: poisson, thickness };
      const base = createStructuredQ4Model({ width, height, divisionsX, divisionsY, materialId: material.id }, [material]);
      const rightEdges = Array.from({ length: divisionsY }, (_, j) => ({
        id: `TX${j + 1}`, element: `Q${j * divisionsX + divisionsX}`, edge: 1 as const,
        tx: totalForce / (height * thickness), ty: 0
      }));
      const leftSupports = base.nodes.filter(node => Math.abs(node.x) <= Number.EPSILON * Math.max(1, width))
        .map(node => ({ node: node.id, ux: 0, uy: 0 }));
      commit({ ...base, supports: leftSupports, edgeTractions: rightEdges });
      setNotice(`Generated ${base.elements.length} Q4 elements and ${base.nodes.length} nodes. A uniform right-edge traction represents ${totalForce} N total horizontal load; the left edge is fixed.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Q4 mesh generation failed."); }
  }

  function cancelCurrentTask() {
    revision.current++;
    cancelActiveSolverWorkerRequests();
    setError("FEM operation cancelled by user.");
    setNotice("");
  }

  async function solve() {
    if (busy || benchmarkBusy) return;
    const current = revision.current;
    setBusy(true); setError(""); setNotice("");
    try {
      if (solverEngine === "rust-faer-q4" && (formulation !== "plane-stress" || elementFormulation !== "standard")) {
        throw new Error("Experimental Rust/WASM Q4 currently supports only plane-stress with the standard Q4 formulation.");
      }
      const dofCount = model.nodes.length * 2;
      const method = solverEngine === "rust-faer-q4" ? "sparse-direct"
        : solverMode === "auto" ? (dofCount > MAX_Q4_DENSE_DOF ? "sparse" : "dense") : solverMode;
      const solved = await solveQ4WithContractInWorker(model, formulation, method, sparseOrdering, elementFormulation, solverEngine, allowExperimental);
      if (current !== revision.current) return;
      setResult(solved);
      const solverSummary = solverEngine === "rust-faer-q4"
        ? "Experimental Rust/WASM Q4 sparse LLT"
        : solved.solver
          ? (solved.solver.method === "sparse-direct-cholesky" ? "Q4 sparse direct Cholesky (" + (solved.solver.ordering ?? "natural") + ")" : "Q4 sparse PCG (" + solved.solver.method + ")")
          : "Q4 dense direct solution";
      const residual = solved.contractEnvelope?.results?.solverDiagnostics.relativeResidual ?? solved.solver?.relativeResidual;
      setNotice(solverSummary + " completed in the background worker"
        + (residual === undefined ? "." : " (relative residual " + residual.toExponential(2) + ").")
        + " Element: " + solved.elementFormulation.toUpperCase() + ". Constitutive stress and strain are reported at 2×2 points.");
    } catch (cause) { if (current === revision.current) setError(cause instanceof Error ? cause.message : "Q4 analysis failed."); }
    finally { setBusy(false); }
  }


  async function runBendingBenchmark() {
    if (busy || benchmarkBusy) return;
    setBenchmarkBusy(true);
    setError("");
    setNotice("Running Q4 cantilever bending verification in the background worker…");
    try {
      const study = await runQ4CantileverStudyInWorker();
      setBendingStudy(study);
      setNotice("Q4 cantilever bending study completed. Compare the mesh sequence and inspect the stated Timoshenko reference limitations.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Q4 cantilever benchmark failed.");
      setNotice("");
    } finally {
      setBenchmarkBusy(false);
    }
  }

  async function runKirschBenchmark() {
    if (busy || benchmarkBusy) return;
    setBenchmarkBusy(true);
    setError("");
    setNotice("Running independent Q4 circular-hole comparison against the Kirsch analytical solution in the background worker…");
    try {
      const study = await runQ4KirschConvergenceStudyInWorker();
      setKirschStudy(study);
      setNotice("Q4 Kirsch analytical benchmark completed. Review RMS stress error and the finite-domain / Gauss-point sampling limitations.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Q4 Kirsch benchmark failed.");
      setNotice("");
    } finally {
      setBenchmarkBusy(false);
    }
  }

  async function runMeshConvergenceStudy() {
    if (busy || benchmarkBusy) return;
    setBenchmarkBusy(true); setError(""); setMeshConvergenceStudy(null);
    setNotice("Building compatible mesh levels and solving each level with " + elementFormulation.toUpperCase() + " in a background worker…");
    try {
      const levels=createStructuredQ4ConvergenceLevels(model);
      const probe={x:(Math.min(...model.nodes.map(n=>n.x))+Math.max(...model.nodes.map(n=>n.x)))/2,y:(Math.min(...model.nodes.map(n=>n.y))+Math.max(...model.nodes.map(n=>n.y)))/2};
      const study=await runQ4MeshConvergenceStudyInWorker(levels,{probe,formulation,elementFormulation});
      setMeshConvergenceStudy(study); setNotice("Structured Q4 mesh-convergence study completed using " + study.elementFormulation.toUpperCase() + ". Review response changes, solver residuals and probe sampling offsets.");
    } catch(cause) { setError(cause instanceof Error?cause.message:"Q4 mesh-convergence study failed."); setNotice(""); }
    finally { setBenchmarkBusy(false); }
  }

  async function runRecoveryStudy() {
    if (busy || benchmarkBusy || formulation !== "plane-stress") return;
    setBenchmarkBusy(true); setError("");
    setNotice("Running Q4 raw-Gauss, extrapolated and region-averaged stress recovery comparison in a Web Worker…");
    try {
      const rows = await runQ4KirschRecoveryStudyInWorker();
      setRecoveryStudy(rows);
      setNotice("Q4 stress-recovery comparison completed at fixed nearest-Gauss-point samples. Review sampling offsets and all three recovery errors; no monotonic improvement is assumed.");
    } catch (cause) {
      setRecoveryStudy(null); setError(cause instanceof Error ? cause.message : "Q4 stress-recovery study failed."); setNotice("");
    } finally { setBenchmarkBusy(false); }
  }

  async function saveLocal() {
    try {
      const project = createPlaneStressQ4Project(model, formulation, projectName, elementFormulation);
      await saveProjectLocally(project);
      setNotice("Q4 project saved locally.");
      await refreshProjects();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save Q4 project."); }
  }

  async function openLocal(id: string) {
    if (!id) return;
    try {
      const project = await loadProjectLocally(id);
      if (!project || (project.schemaVersion !== 4 && project.schemaVersion !== 5)) throw new Error("Saved Q4 project is unavailable.");
      commit(project.model);
      setFormulation(project.analysis.formulation);
      setElementFormulation(project.schemaVersion === 5 ? project.analysis.elementFormulation : "standard");
      setProjectName(project.metadata.name);
      setNotice("Opened saved Q4 project.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open Q4 project."); }
  }

  function exportProject() {
    try {
      const json = projectToJson(createPlaneStressQ4Project(model, formulation, projectName, elementFormulation));
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `${projectName.replace(/[^a-z0-9-_]+/gi, "-") || "q4-model"}.cesproj`;
      anchor.click(); URL.revokeObjectURL(url);
      setNotice("Q4 project exported.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Q4 export failed."); }
  }

  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new Error("Project file exceeds the 20 MB import limit.");
      const project = parseProjectJson(await file.text());
      if (project.schemaVersion !== 4 && project.schemaVersion !== 5) throw new Error("This workspace imports Q4 schema v4 or v5 projects only.");
      commit(project.model);
      setFormulation(project.analysis.formulation);
      setElementFormulation(project.schemaVersion === 5 ? project.analysis.elementFormulation : "standard");
      setProjectName(project.metadata.name);
      setNotice("Q4 project imported and validated.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Q4 import failed."); }
    finally { input.value = ""; }
  }

  const maxStress = result ? Math.max(0, ...Object.values(result.elements).flatMap(element => element.integrationPoints.map(point => point.vonMises))) : 0;
  const recoveredContourValue = (state: import("./fem/stress-recovery").RecoveredContinuumState): number => {
    const { sx, sy, sz, txy } = state.stress;
    switch (contourField) {
      case "sx": return sx; case "sy": return sy; case "txy": return txy;
      case "vonMises": return Math.sqrt(0.5*((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)+3*txy*txy);
      case "ex": return state.strain.ex; case "ey": return state.strain.ey; case "gammaXY": return state.strain.gammaXY;
    }
  };
  const recoveredContourMap = new Map((stressRecoveryState.recovery?.contributions ?? []).map(item =>
    [item.elementId+"::"+item.nodeId, recoveredContourValue(contourRecoveryMethod==="averaged"?item.averagedState:item.elementState)]));
  const continuumPostprocessView = useMemo(() => {
    if (!result?.contractModel || !result.contractEnvelope) return null;
    try { return createContinuumPostprocessView(result.contractModel, result.contractEnvelope); }
    catch { return null; }
  }, [result]);
  const directEas5ContourByElement = useMemo(() => {
    if (!result || result.elementFormulation !== "eas5" || contourRecoveryMethod !== "gauss") return null;
    return new Map(model.elements.map(element => [
      element.id, q4ElementContourValue(model, result, formulation, element.id, contourField)
    ]));
  }, [model, result, formulation, contourField, contourRecoveryMethod]);
  const contourValues = result ? (contourRecoveryMethod==="gauss"
    ? directEas5ContourByElement
      ? model.elements.map(element => directEas5ContourByElement.get(element.id) ?? 0)
      : continuumPostprocessView
        ? getContinuumElementSampleMeanScalars(continuumPostprocessView, contourField).map(item =>
            item.value * (contourField === "vonMises" || contourField === "sx" || contourField === "sy" || contourField === "txy" ? 1e-6 : 1e6))
        : model.elements.map(element => q4ElementContourValue(model, result, formulation, element.id, contourField))
    : model.elements.flatMap(element => element.nodes.map(nodeId=>recoveredContourMap.get(element.id+"::"+nodeId) ?? 0))) : [];
  const contourLimits = result ? contourRange(contourValues) : null;
  const contourDefinition = Q4_CONTOUR_FIELDS.find(field => field.value === contourField)!;
  const pathDefinition = Q4_PATH_FIELDS.find(field => field.value === pathField)!;
  const polylinePoints = [{ x: pathStartX, y: pathStartY }, ...pathWaypoints, { x: pathEndX, y: pathEndY }];
  let pathGeometryError: string | null = null;
  let pathPoints = polylinePoints;
  if (pathType !== "polyline") {
    try {
      const curveSamples = pathType === "arc"
        ? sampleCircularArcPath({
            center: { x: arcCenterX, y: arcCenterY }, radius: arcRadius,
            startAngle: arcStartAngle, endAngle: arcEndAngle, clockwise: arcClockwise
          }, Math.max(100, pathSampleCount), 1e-5)
        : sampleCubicBezierPath({
            points: [
              { x: pathStartX, y: pathStartY },
              { x: bezierControl1X, y: bezierControl1Y },
              { x: bezierControl2X, y: bezierControl2Y },
              { x: pathEndX, y: pathEndY }
            ]
          }, Math.max(100, pathSampleCount), 1e-5);
      pathPoints = curveSamples.map(({ x, y }) => ({ x, y }));
    } catch (cause) {
      pathGeometryError = cause instanceof Error ? cause.message : "Could not construct the selected curve.";
    }
  }
  const pathGeometryMetadata = {
    type: pathType === "arc" ? "circular-arc" as const : pathType === "bezier" ? "cubic-bezier" as const : "polyline" as const,
    definition: JSON.stringify(pathType === "arc"
      ? { center: { x: arcCenterX, y: arcCenterY }, radius: arcRadius, startAngle: arcStartAngle, endAngle: arcEndAngle, clockwise: arcClockwise }
      : pathType === "bezier"
        ? { points: [{ x: pathStartX, y: pathStartY }, { x: bezierControl1X, y: bezierControl1Y }, { x: bezierControl2X, y: bezierControl2Y }, { x: pathEndX, y: pathEndY }] }
        : { vertices: pathPoints })
  };
  const pathProbe = result && !pathGeometryError ? extractQ4Path(model, result, {
    points: pathPoints, samples: pathSampleCount
  }, pathField, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined, formulation }) : null;
  const comparisonPoints = [{ x: comparisonStartX, y: comparisonStartY }, { x: comparisonEndX, y: comparisonEndY }];
  const pathComparisonProbe = result && pathComparisonEnabled ? extractQ4Path(model, result, { points: comparisonPoints, samples: pathSampleCount }, pathField, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined, formulation }) : null;
  const pathValues = [
    ...(pathProbe?.samples.filter(sample => sample.value !== null).map(sample => sample.value as number) ?? []),
    ...(pathComparisonProbe?.samples.filter(sample => sample.value !== null).map(sample => sample.value as number) ?? [])
  ];
  const pathLimits = pathValues.length ? contourRange(pathValues) : null;
  const chartDistanceMax = Math.max(pathProbe?.samples[pathProbe.samples.length - 1]?.distance ?? 0, pathComparisonProbe?.samples[pathComparisonProbe.samples.length - 1]?.distance ?? 0, 1e-12);
  const pathUnit = pathDefinition.unit;
  const selectedPathSample = pathProbe?.samples[Math.min(selectedPathSampleIndex, Math.max(0, (pathProbe?.samples.length ?? 1) - 1))] ?? null;
  const pathDisplay = (value: number) => pathField === "ux" || pathField === "uy" || pathField === "displacement"
    ? value * 1000 : pathField === "ex" || pathField === "ey" || pathField === "gammaXY" ? value * 1e6 : value / 1e6;
  const multiFieldPathData = result && !pathGeometryError
    ? multiFieldSelection.map(field => {
        const definition = Q4_PATH_FIELDS.find(item => item.value === field)!;
        const primaryProbe = extractQ4Path(model, result, { points: pathPoints, samples: pathSampleCount }, field, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined, formulation });
        const comparisonProbe = pathComparisonEnabled
          ? extractQ4Path(model, result, { points: comparisonPoints, samples: pathSampleCount }, field, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined, formulation })
          : null;
        const displayScale = field === "ux" || field === "uy" || field === "displacement"
          ? 1000 : field === "ex" || field === "ey" || field === "gammaXY" ? 1e6 : 1e-6;
        return { field, label: definition.label, unit: definition.unit, primaryProbe, comparisonProbe, displayScale };
      })
    : [];
  function exportMultiFieldPathCsv(field: Q4PathField, side: "A" | "B") {
    const data = multiFieldPathData.find(item => item.field === field);
    const probe = side === "A" ? data?.primaryProbe : data?.comparisonProbe;
    if (!data || !probe || probe.insideCount === 0) return;
    try {
      const vertices = side === "A" ? pathPoints : comparisonPoints;
      const csv = createPathProbeCsv({
        analysis: "Q4", field: data.label, recovery: probe.recovery,
        displayUnit: data.unit, displayScale: data.displayScale,
        start: vertices[0], end: vertices[vertices.length - 1], vertices,
        ...(side === "A" ? { geometry: pathGeometryMetadata } : {})
      }, probe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-q4-${field.toLowerCase()}-path-${side.toLowerCase()}.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export multi-field path data.");
    }
  }
  function exportPathProbeCsv() {
    if (!pathProbe || pathProbe.insideCount === 0) return;
    try {
      const csv = createPathProbeCsv({
        analysis: "Q4", field: pathDefinition.label, recovery: pathProbe.recovery,
        displayUnit: pathUnit, displayScale: pathField === "ux" || pathField === "uy" || pathField === "displacement"
          ? 1000 : pathField === "ex" || pathField === "ey" || pathField === "gammaXY" ? 1e6 : 1e-6,
        start: pathPoints[0], end: pathPoints[pathPoints.length - 1], vertices: pathPoints,
        geometry: pathGeometryMetadata
      }, pathProbe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-q4-${pathField}-path.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export Q4 path data.");
    }
  }
  function exportComparisonPathProbeCsv() {
    if (!pathComparisonProbe || pathComparisonProbe.insideCount === 0) return;
    try {
      const csv = createPathProbeCsv({
        analysis: "Q4", field: pathDefinition.label, recovery: pathComparisonProbe.recovery,
        displayUnit: pathUnit, displayScale: pathField === "ux" || pathField === "uy" || pathField === "displacement"
          ? 1000 : pathField === "ex" || pathField === "ey" || pathField === "gammaXY" ? 1e6 : 1e-6,
        start: comparisonPoints[0], end: comparisonPoints[1], vertices: comparisonPoints
      }, pathComparisonProbe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-q4-${pathField}-comparison-path.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export comparison path data.");
    }
  }
  const meshQuality = (() => { try { return assessQ4MeshQuality(model); } catch { return null; } })();
  const xs = model.nodes.map(node => node.x), ys = model.nodes.map(node => node.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-9), scale = 220 / span;
  const deformationAmplification = result && result.maxDisplacement > 0 ? 0.15 * span / result.maxDisplacement : 0;
  const screenPoint = (id: string, deformed: boolean) => {
    const node = model.nodes.find(item => item.id === id)!;
    const u = deformed ? result?.displacement[id] : undefined;
    const factor = deformed ? deformationAmplification : 0;
    const x = node.x + (u?.ux ?? 0) * factor, y = node.y + (u?.uy ?? 0) * factor;
    return { x: 320 + (x - (minX + maxX) / 2) * scale, y: 145 - (y - (minY + maxY) / 2) * scale };
  };
  const reportTables = result ? [
    { title: "Nodal displacements and reactions", columns: ["Node", "X (m)", "Y (m)", "UX (mm)", "UY (mm)", "RX (N)", "RY (N)"], rows: model.nodes.map(node => [node.id, node.x.toExponential(4), node.y.toExponential(4), (result.displacement[node.id].ux * 1000).toFixed(6), (result.displacement[node.id].uy * 1000).toFixed(6), result.reactions[node.id].rx.toFixed(4), result.reactions[node.id].ry.toFixed(4)]) },
    { title: "Q4 raw Gauss-point results (Solver Contract v1)", columns: ["Element", "Gauss point", "ξ", "η", "X (m)", "Y (m)", "det J", "EX", "EY", "γXY", "SX (Pa)", "SY (Pa)", "TXY (Pa)", "SZ (Pa)", "VON MISES (Pa)"], rows: continuumPostprocessView ? continuumPostprocessView.elements.flatMap(element => element.integrationPoints.map(point => [element.id, String(point.index + 1), point.naturalCoordinates?.xi.toFixed(5) ?? "—", point.naturalCoordinates?.eta.toFixed(5) ?? "—", point.position?.x.toExponential(4) ?? "—", point.position?.y.toExponential(4) ?? "—", point.jacobianDeterminant?.toExponential(4) ?? "—", point.strain?.xx.toExponential(4) ?? "—", point.strain?.yy.toExponential(4) ?? "—", point.strain?.xy.toExponential(4) ?? "—", point.stress?.xx.toExponential(4) ?? "—", point.stress?.yy.toExponential(4) ?? "—", point.stress?.xy.toExponential(4) ?? "—", point.stress?.zz?.toExponential(4) ?? "—", point.equivalentStress?.toExponential(4) ?? "—"])) : model.elements.flatMap(element => result.elements[element.id].integrationPoints.map((point, index) => [element.id, String(index + 1), point.xi.toFixed(5), point.eta.toFixed(5), "—", "—", "—", point.strain.ex.toExponential(4), point.strain.ey.toExponential(4), point.strain.gammaXY.toExponential(4), point.stress.sx.toExponential(4), point.stress.sy.toExponential(4), point.stress.txy.toExponential(4), point.stress.sz.toExponential(4), point.vonMises.toExponential(4)])) },
    ...(meshQuality ? [{ title: "Q4 mesh quality", columns: ["Element", "Area (m²)", "Minimum scaled Jacobian", "Aspect ratio", "Minimum angle (deg)", "Flagged"], rows: meshQuality.elements.map(item => [item.elementId, item.area.toExponential(4), item.minimumScaledJacobian.toFixed(5), item.aspectRatio.toFixed(4), item.minimumAngleDegrees.toFixed(3), String(item.flagged)]) }] : [])
  ] : [];

  return <main className="app continuum-app">
    <header>
      <div className="brand"><Activity /><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
      <div className="header-actions">
        <button className="header-button" onClick={onBack}><ArrowLeft size={14} /> 2D Continuum</button>
        <input className="project-name-input" aria-label="Project name" value={projectName} onChange={event => setProjectName(event.target.value)} />
        <button className="header-button" onClick={saveLocal}><Save size={14} /> Save</button>
        {result && <button className="header-button" onClick={() => window.print()}><FileText size={14} /> Print / Save PDF</button>}
        <select className="saved-project-select" aria-label="Open saved Q4 project" value={selectedProject} onChange={event => { const id = event.target.value; setSelectedProject(""); void openLocal(id); }}><option value="">Open Q4 project…</option>{savedProjects.map(project => <option key={project.metadata.id} value={project.metadata.id}>{project.metadata.name}</option>)}</select>
        <button className="header-button" onClick={exportProject}><Download size={14} /> Export</button>
        <button className="header-button" onClick={() => fileInput.current?.click()}><Upload size={14} /> Import</button>
        <input ref={fileInput} className="hidden-file" type="file" accept=".cesproj,application/json" onChange={importProject} />
      </div>
    </header>
    <div className="main continuum-main">
      <div className="heading">
        <div><label>CONTINUUM FEM / Q4 WORKSPACE</label><h1>2D {formulation === "plane-stress" ? "Plane-Stress" : "Plane-Strain"} · Q4</h1><p>Four-node bilinear isoparametric quadrilaterals · 2×2 Gauss integration · SI units</p></div>
        <div className="heading-actions"><span className="tag">{formulation.toUpperCase()} · Q4</span><button className="small-action benchmark-button" disabled={busy || benchmarkBusy || formulation !== "plane-stress"} onClick={runRecoveryStudy}>Run recovery study</button></div>
      </div>
      {notice && <div className="notice">{notice}</div>}
      {recoveryStudy && <article className="panel results"><div className="panel-title"><div><label>STRESS RECOVERY VERIFICATION</label><h2>Q4 · Kirsch fixed-ring comparison</h2></div><small className="success">COMPLETED</small></div><p className="hint">Raw Gauss-point, element-nodal extrapolation and region-aware nodal averaging are compared at the same nearest Gauss points. Sampling offsets are reported because target coordinates do not generally coincide with integration points.</p><div className="result-table continuum-result-table"><div className="result-head"><span>MESH θ × r</span><span>NODES</span><span>RAW RMS</span><span>EXTRAP. RMS</span><span>AVERAGED RMS</span><span>MAX GP OFFSET · m</span></div>{recoveryStudy.map((row,index)=><div className="result-row" key={index}><strong>{row.circumferentialDivisions} × {row.radialDivisions}</strong><span>{row.nodes}</span><span>{(row.rawGaussRmsRelativeError*100).toFixed(3)}%</span><span>{(row.extrapolatedNodalRmsRelativeError*100).toFixed(3)}%</span><span>{(row.averagedNodalRmsRelativeError*100).toFixed(3)}%</span><span>{row.maximumGaussSamplingOffset.toExponential(2)}</span></div>)}</div><p className="disclaimer">DIAGNOSTIC COMPARISON · NEAREST GAUSS-POINT SAMPLING · NOT AN ERROR ESTIMATOR OR CERTIFICATION</p></article>}
      {error && <div className="error">{error}</div>}
      <article className="panel mesh-generator-panel">
        <div className="panel-title"><div><label>01 / MODEL AND MESH</label><h2>Structured Q4 rectangle</h2></div><small>1 QUADRILATERAL / CELL</small></div>
        <div className="mesh-generator-controls">
          <label>WIDTH · m<input type="number" min="0" step="any" value={width} onChange={e => setWidth(e.currentTarget.valueAsNumber)} /></label>
          <label>HEIGHT · m<input type="number" min="0" step="any" value={height} onChange={e => setHeight(e.currentTarget.valueAsNumber)} /></label>
          <label>DIVISIONS X<input type="number" min="1" step="1" value={divisionsX} onChange={e => setDivisionsX(e.currentTarget.valueAsNumber)} /></label>
          <label>DIVISIONS Y<input type="number" min="1" step="1" value={divisionsY} onChange={e => setDivisionsY(e.currentTarget.valueAsNumber)} /></label>
          <label>YOUNG'S MODULUS · Pa<input type="number" min="0" step="any" value={youngsModulus} onChange={e => setYoungsModulus(e.currentTarget.valueAsNumber)} /></label>
          <label>POISSON RATIO<input type="number" min="-1" max="0.499999" step="any" value={poisson} onChange={e => setPoisson(e.currentTarget.valueAsNumber)} /></label>
          <label>THICKNESS · m<input type="number" min="0" step="any" value={thickness} onChange={e => setThickness(e.currentTarget.valueAsNumber)} /></label>
          <label>TOTAL X LOAD · N<input type="number" step="any" value={totalForce} onChange={e => setTotalForce(e.currentTarget.valueAsNumber)} /></label>
        </div>
        <div className="panel-actions"><button className="small-action" onClick={generateMesh}><Plus size={14} /> Generate Q4 mesh</button><label>FORMULATION<select value={formulation} disabled={busy || benchmarkBusy} onChange={e => { const next = e.target.value as CSTFormulation; setFormulation(next); setAllowExperimental(false); if (next !== "plane-stress") setSolverEngine("typescript-fem-continuum"); setResult(null); setRecoveryStudy(null); }}><option value="plane-stress">Plane stress</option><option value="plane-strain">Plane strain</option></select></label><label>Q4 ELEMENT<select aria-label="Q4 element formulation" value={elementFormulation} disabled={busy || benchmarkBusy} onChange={e => { const next = e.target.value as Q4ElementFormulation; setElementFormulation(next); setAllowExperimental(false); if (next !== "standard") setSolverEngine("typescript-fem-continuum"); setResult(null); }}><option value="standard">Standard Q4</option><option value="pian-sumihara">Pian–Sumihara Q1/PS</option><option value="eas5">EAS5 (Simo–Rifai)</option></select></label><label>ENGINE<select aria-label="Q4 solver engine" value={solverEngine} disabled={busy || benchmarkBusy} onChange={e => { const next = e.target.value as "typescript-fem-continuum" | "rust-faer-q4"; setSolverEngine(next); setAllowExperimental(false); if (next === "rust-faer-q4") setSolverMode("sparse-direct"); else setSolverMode("auto"); setResult(null); }}><option value="typescript-fem-continuum">TypeScript (default)</option><option value="rust-faer-q4">Rust/WASM (experimental)</option></select></label><label>SOLVER<select value={solverMode} disabled={busy || benchmarkBusy || solverEngine === "rust-faer-q4"} onChange={e => setSolverMode(e.target.value as "auto" | "dense" | "sparse" | "sparse-direct")}><option value="auto">Automatic</option><option value="dense">Dense direct</option><option value="sparse">Sparse PCG</option><option value="sparse-direct">Sparse direct Cholesky</option></select></label>{solverMode === "sparse-direct" && solverEngine === "typescript-fem-continuum" && <label>ORDERING<select value={sparseOrdering} disabled={busy || benchmarkBusy} onChange={e => setSparseOrdering(e.target.value as "natural" | "rcm" | "minimum-degree")}><option value="natural">Natural</option><option value="rcm">RCM</option><option value="minimum-degree">Minimum degree (experimental heuristic)</option></select></label>}{solverEngine === "rust-faer-q4" && <span className="hint">Experimental only · plane-stress / standard Q4 · sparse LLT · no ordering override</span>}<button className="small-action" disabled={busy || benchmarkBusy} onClick={runBendingBenchmark}><Activity size={14} /> {benchmarkBusy ? "RUNNING BENDING STUDY…" : "RUN BENDING BENCHMARK"}</button><button className="small-action" disabled={busy || benchmarkBusy} onClick={runKirschBenchmark}><Activity size={14} /> {benchmarkBusy ? "RUNNING BENCHMARK…" : "RUN KIRSCH VALIDATION"}</button><button className="small-action" disabled={busy || benchmarkBusy} onClick={runMeshConvergenceStudy}><Activity size={14} /> {benchmarkBusy ? "RUNNING STUDY…" : "MESH CONVERGENCE STUDY"}</button>{(busy || benchmarkBusy) && <button className="small-action" onClick={cancelCurrentTask}>CANCEL ACTIVE TASK</button>}<button className="solve-button" disabled={busy || benchmarkBusy || !allowExperimental} onClick={solve}><Play size={15} fill="currentColor" /> {busy ? "SOLVING..." : result ? "RE-RUN ANALYSIS" : "SOLVE Q4 MODEL"}</button></div>
        <SolverCapabilityGate
          analysis={{ type: "linear-static", elementFamily: "q4-2d", formulation, elementFormulation }}
          engineId={solverEngine}
          engineLabel={solverEngine === "rust-faer-q4" ? "Rust/WASM faer Q4" : "TypeScript continuum solver"}
          engineExperimental
          allowExperimental={allowExperimental}
          onAllowExperimentalChange={setAllowExperimental}
          disabled={busy || benchmarkBusy}
        />
        <p className="hint">The mesh generator applies a uniform horizontal traction to the right boundary and fixes the left boundary. Edit the geometry, material and load values above, then regenerate to apply them. Automatic mode selects dense direct solving up to 300 global DOFs and sparse PCG above that limit. Sparse PCG is capped at 10,000 global DOFs and uses shifted IC(0) preconditioning by default; Jacobi remains available as an explicit fallback in the solver API. Sparse-direct Cholesky has a separate cap of 2,000 MPC-reduced free DOFs. Both sparse methods require a stable, adequately restrained SPD system. An algorithm-aware preflight estimates working-set memory before assembly and applies the configured 384 MiB ceiling; this is not a live free-RAM reading or a hard process-memory cap. Rust additionally reports WASM linear-memory high-water after solving. Q4 results are retained at four Gauss points per element.</p>
        <p className="hint">Engineering caution: the standard full-integration bilinear Q4 formulation can shear-lock in bending-dominated or slender models. Experimental Pian–Sumihara and EAS5 alternatives are available in the TypeScript engine but are not qualified; hourglass-controlled selective reduced integration is not implemented. Check mesh convergence and compare against an appropriate analytical benchmark.</p>
      </article>
      <article className="panel model-panel">
        <div className="panel-title"><div><label>02 / PREPROCESSOR AND POSTPROCESSOR</label><h2>Q4 mesh and deformed configuration</h2></div><small>{model.nodes.length} NODES · {model.elements.length} Q4 ELEMENTS</small></div>
        <div className="mesh-quality-line">
          {meshQuality ? "Q4 MESH QUALITY · " + meshQuality.elementCount + " ELEMENTS · MIN SCALED J = " + meshQuality.minimumScaledJacobian.toFixed(3) + " · MIN ANGLE = " + meshQuality.minimumAngleDegrees.toFixed(1) + "° · MAX AR = " + meshQuality.maximumAspectRatio.toFixed(2) + " · FLAGGED = " + meshQuality.poorElementCount : "Q4 MESH QUALITY · UNAVAILABLE — CHECK ELEMENT CONNECTIVITY AND GEOMETRY"}
        </div>
        <div className="viewport continuum-viewport">
          <div className="gridbg" />
          <svg viewBox="0 0 640 290" role="img" aria-label="Q4 finite element mesh">
            {model.elements.map(element => {
              const deformed = result !== null;
              const points = element.nodes.map(id => screenPoint(id, deformed));
              const nodalContour = result && contourRecoveryMethod!=="gauss"
                ? points.map((point,index)=>({...point,value:recoveredContourMap.get(element.id+"::"+element.nodes[index]) ?? 0})) : null;
              const value = result ? directEas5ContourByElement?.get(element.id) ?? (result.elementFormulation === "eas5" ? 0 : q4ElementContourValue(model, result, formulation, element.id, contourField)) : 0;
              const fill = contourLimits ? contourColor(value, contourLimits) : "#5ac0af";
              const fills = result && contourLimits && nodalContour
                ? contourLimits.min===contourLimits.max
                  ? <polygon points={points.map(p=>`${p.x},${p.y}`).join(" ")} fill={contourColor(contourLimits.min,contourLimits)} />
                  : Array.from({length:12},(_,band)=>{
                    const low=contourLimits.min+(contourLimits.max-contourLimits.min)*band/12;
                    const high=contourLimits.min+(contourLimits.max-contourLimits.min)*(band+1)/12;
                    const clipped=clipScalarPolygon(clipScalarPolygon(nodalContour,low,true),high,false);
                    return clipped.length>=3?<polygon key={band} points={clipped.map(p=>`${p.x},${p.y}`).join(" ")} fill={contourColor((low+high)/2,contourLimits)} />:null;
                  })
                : <polygon points={points.map(p=>`${p.x},${p.y}`).join(" ")} fill={result ? fill : "#5ac0af"} fillOpacity={result ? 0.45 : 0.12} />;
              return <g key={element.id}>{fills}<polygon points={points.map(p=>`${p.x},${p.y}`).join(" ")} fill="none" stroke="#d4e2e8" strokeWidth="1.5" /><text x={points.reduce((s,p)=>s+p.x/4,0)} y={points.reduce((s,p)=>s+p.y/4,0)} fill="#f1f5f7" fontSize="9" textAnchor="middle" paintOrder="stroke" stroke="#172430" strokeWidth="3">{element.id}</text></g>;
            })}
            {model.nodes.map(node => { const p = screenPoint(node.id, result !== null); return <g key={node.id}><circle cx={p.x} cy={p.y} r="3.5" fill="#f4f6f7" /><text x={p.x} y={p.y-8} fontSize="9" fill="#f1f5f7" textAnchor="middle" paintOrder="stroke" stroke="#172430" strokeWidth="3">{node.id}</text></g>; })}
          </svg>
          <small>{result ? "DEFORMED Q4 MESH · COLOUR = " + (result.elementFormulation === "eas5" ? "DIRECT EAS5 ELEMENT-CENTER " : "ELEMENT-AVERAGED FOUR GAUSS-POINT ") + contourDefinition.label.toUpperCase() : "Q4 MESH CONNECTIVITY · NOT TO SCALE"}</small>
        </div>
        {result && <div className="contour-controls"><label>RESULT FIELD<select value={contourField} onChange={event => setContourField(event.target.value as Q4ContourField)}>{Q4_CONTOUR_FIELDS.map(field => <option key={field.value} value={field.value}>{field.label}</option>)}</select></label><label>STRESS RECOVERY<select value={contourRecoveryMethod} onChange={event => setContourRecoveryMethod(event.target.value as "gauss"|"extrapolated"|"averaged")}><option value="gauss">{result.elementFormulation === "eas5" ? "Direct EAS5 element-center sample" : "Raw Gauss-point element mean"}</option><option value="extrapolated">Element-nodal extrapolation</option><option value="averaged">Material-region nodal average</option></select></label><div className="legend"><span>{contourDefinition.label} · {contourRecoveryMethod==="gauss"?(result.elementFormulation === "eas5" ? "direct EAS5 element-center sample" : "arithmetic Gauss-point sample mean"):contourRecoveryMethod==="extrapolated"?"element-nodal extrapolation":"material-region nodal average"}</span><strong>{contourLimits ? contourLimits.min.toExponential(3) : "—"} {contourDefinition.unit}</strong><strong>{contourLimits ? contourLimits.max.toExponential(3) : "—"} {contourDefinition.unit}</strong></div></div>}
        {result?.elementFormulation === "eas5" && contourRecoveryMethod !== "gauss" && <p className="hint">EAS5 nodal extrapolation and region averaging are projections from the 2×2 reporting points; they are not the exact enhanced-strain field. Use the direct element-center sample for the EAS5 contour view.</p>}
        {result && <><div className="metrics"><div className="metric"><label>MAX DISPLACEMENT</label><strong>{(result.maxDisplacement * 1000).toFixed(6)}<small> mm</small></strong></div><div className="metric"><label>{result.elementFormulation === "eas5" ? "MAX 2×2 REPORTING-POINT VON MISES" : "MAX GAUSS-POINT VON MISES"}</label><strong>{(maxStress / 1e6).toFixed(4)}<small> MPa</small></strong></div><div className="metric"><label>FREE-DOF RESIDUAL</label><strong>{result.freeDofResidual.toExponential(2)}<small> N</small></strong></div><div className="metric"><label>FORCE BALANCE</label><strong>{result.forceBalance.resultant.toExponential(2)}<small> N</small></strong></div><div className="metric"><label>MOMENT BALANCE</label><strong>{Math.abs(result.momentBalance.residual).toExponential(2)}<small> N·m</small></strong></div><div className="metric"><label>SOLUTION CHECK</label><strong>{result.solutionDiagnostics.status.toUpperCase()}</strong></div><div className="metric"><label>REL. FREE-DOF RESIDUAL</label><strong>{result.solutionDiagnostics.relativeFreeDofResidual.toExponential(2)}</strong></div><div className="metric"><label>REL. FORCE IMBALANCE</label><strong>{result.solutionDiagnostics.relativeForceImbalance.toExponential(2)}</strong></div><div className="metric"><label>REL. MOMENT IMBALANCE</label><strong>{result.solutionDiagnostics.relativeMomentImbalance.toExponential(2)}</strong></div></div><p className="hint">Mesh-quality warnings: {result.solutionDiagnostics.meshWarningCount}{result.solutionDiagnostics.warnings.length ? ` · ${result.solutionDiagnostics.warnings.join(" ")}` : " · No diagnostic warnings."}
</p></>}
      {result && result.elementFormulation === "standard" && <StressJumpPanel diagnostic={stressJumpState.diagnostic} error={stressJumpState.error} />}
      {result && <StressRecoveryPanel recovery={stressRecoveryState.recovery} family="Q4" method={stressRecoveryMethod} onMethodChange={setStressRecoveryMethod} />}
      {result && result.elementFormulation !== "standard" && <p className="hint">Stress-jump and ZZ/SPR error indicators are withheld for experimental formulations: their current implementations use standard-Q4 edge/field reconstruction and are not qualified for the selected element field.</p>}
      {result && result.elementFormulation === "standard" && <Q4StressErrorPanel estimate={stressErrorState.estimate} />}
      {stressErrorState.error && <p className="error">{stressErrorState.error}</p>}
      {stressRecoveryState.error && <p className="error">{stressRecoveryState.error}</p>}

      </article>
      {result && <article className="panel results q4-path-probe">
        <div className="panel-title"><div><label>03 / RESULTS EXPLORER</label><h2>Path probe · {pathDefinition.label}</h2></div><small className="success">{pathSampleCount} SAMPLES</small></div>
        <p className="hint">Define a polyline, circular arc or cubic Bézier path in model coordinates (m). Curves are adaptively approximated and sampled along cumulative arc length. Samples outside the mesh are retained as gaps; no spatial extrapolation beyond the mesh is performed.</p>
        <div className="mesh-generator-controls">
          <label>PATH RESULT FIELD<select value={pathField} onChange={event => setPathField(event.target.value as Q4PathField)}>{Q4_PATH_FIELDS.map(field => <option key={field.value} value={field.value}>{field.label}</option>)}</select></label>
          <label>STRESS RECOVERY<select value={pathRecoveryMethod} onChange={event => setPathRecoveryMethod(event.target.value as "gauss"|"extrapolated"|"averaged")}><option value="gauss">{result.elementFormulation === "eas5" ? "Direct EAS5 enhanced-strain field" : "Raw Gauss-point reconstruction"}</option><option value="extrapolated">Element-nodal extrapolation</option><option value="averaged">Material-region nodal average</option></select></label>
          <label>PATH GEOMETRY<select value={pathType} onChange={event => setPathType(event.target.value as "polyline" | "arc" | "bezier")}><option value="polyline">Polyline</option><option value="arc">Circular arc</option><option value="bezier">Cubic Bézier</option></select></label>
          {pathType !== "arc" && <>
            <label>START X · m<input type="number" step="any" value={pathStartX} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setPathStartX(e.currentTarget.valueAsNumber)} /></label>
            <label>START Y · m<input type="number" step="any" value={pathStartY} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setPathStartY(e.currentTarget.valueAsNumber)} /></label>
            <label>END X · m<input type="number" step="any" value={pathEndX} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setPathEndX(e.currentTarget.valueAsNumber)} /></label>
            <label>END Y · m<input type="number" step="any" value={pathEndY} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setPathEndY(e.currentTarget.valueAsNumber)} /></label>
          </>}
          {pathType === "arc" && <>
            <label>ARC CENTER X · m<input type="number" step="any" value={arcCenterX} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setArcCenterX(e.currentTarget.valueAsNumber)} /></label>
            <label>ARC CENTER Y · m<input type="number" step="any" value={arcCenterY} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setArcCenterY(e.currentTarget.valueAsNumber)} /></label>
            <label>ARC RADIUS · m<input aria-label="Q4 arc radius" type="number" min="0.0000001" step="any" value={arcRadius} onChange={e => { const value = e.currentTarget.valueAsNumber; if (Number.isFinite(value) && value > 0) setArcRadius(value); }} /></label>
            <label>START ANGLE · rad<input type="number" step="any" value={arcStartAngle} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setArcStartAngle(e.currentTarget.valueAsNumber)} /></label>
            <label>END ANGLE · rad<input type="number" step="any" value={arcEndAngle} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setArcEndAngle(e.currentTarget.valueAsNumber)} /></label>
            <label>ARC DIRECTION<select value={arcClockwise ? "clockwise" : "counterclockwise"} onChange={event => setArcClockwise(event.target.value === "clockwise")}><option value="counterclockwise">Counter-clockwise</option><option value="clockwise">Clockwise</option></select></label>
          </>}
          {pathType === "bezier" && <>
            <label>CONTROL 1 X · m<input type="number" step="any" value={bezierControl1X} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setBezierControl1X(e.currentTarget.valueAsNumber)} /></label>
            <label>CONTROL 1 Y · m<input type="number" step="any" value={bezierControl1Y} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setBezierControl1Y(e.currentTarget.valueAsNumber)} /></label>
            <label>CONTROL 2 X · m<input type="number" step="any" value={bezierControl2X} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setBezierControl2X(e.currentTarget.valueAsNumber)} /></label>
            <label>CONTROL 2 Y · m<input type="number" step="any" value={bezierControl2Y} onChange={e => Number.isFinite(e.currentTarget.valueAsNumber) && setBezierControl2Y(e.currentTarget.valueAsNumber)} /></label>
          </>}
          <label>NUMBER OF SAMPLES<input aria-label="Q4 path sample count" type="number" min={2} max={1001} step={1} value={pathSampleCount} onChange={e => { const value = e.currentTarget.valueAsNumber; if (Number.isFinite(value)) setPathSampleCount(Math.max(2, Math.min(1001, Math.round(value)))); }} /></label>
            <div className="multi-field-selection">
              <strong>MULTI-FIELD COMPARISON · INDEPENDENT AXES</strong>
              <div className="multi-field-options">
                {Q4_PATH_FIELDS.map(field => <label key={field.value}>
                  <input type="checkbox" checked={multiFieldSelection.includes(field.value)}
                    onChange={event => setMultiFieldSelection(current => event.target.checked
                      ? current.length < 4 ? [...current, field.value] : current
                      : current.filter(value => value !== field.value))} />
                  {field.label} · {field.unit}
                </label>)}
              </div>
              <small>Select up to four fields. Each field receives its own value scale and unit; path distance remains in metres.</small>
            </div>
          <label className="path-comparison-toggle"><input type="checkbox" checked={pathComparisonEnabled} onChange={event => setPathComparisonEnabled(event.currentTarget.checked)} /> COMPARE WITH PATH B</label>
          {pathComparisonEnabled && <>
            <label>PATH B START X · m<input aria-label="Q4 comparison path start X" type="number" step="any" value={comparisonStartX} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonStartX(event.currentTarget.valueAsNumber)} /></label>
            <label>PATH B START Y · m<input aria-label="Q4 comparison path start Y" type="number" step="any" value={comparisonStartY} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonStartY(event.currentTarget.valueAsNumber)} /></label>
            <label>PATH B END X · m<input aria-label="Q4 comparison path end X" type="number" step="any" value={comparisonEndX} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonEndX(event.currentTarget.valueAsNumber)} /></label>
            <label>PATH B END Y · m<input aria-label="Q4 comparison path end Y" type="number" step="any" value={comparisonEndY} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonEndY(event.currentTarget.valueAsNumber)} /></label>
          </>}
          {pathType === "polyline" && <>
          {pathWaypoints.map((point, index) => <div className="path-waypoint-row" key={index}>
            <strong>WAYPOINT {index + 1}</strong>
            <label>X · m<input aria-label={`Path waypoint ${index + 1} X in metres`} type="number" step="any" value={point.x} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value)) setPathWaypoints(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, x: value } : item)); }} /></label>
            <label>Y · m<input aria-label={`Path waypoint ${index + 1} Y in metres`} type="number" step="any" value={point.y} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value)) setPathWaypoints(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, y: value } : item)); }} /></label>
            <button type="button" className="small-action" onClick={() => setPathWaypoints(current => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
          </div>)}
          <button type="button" className="small-action" onClick={() => setPathWaypoints(current => [...current, { x: current.length ? (current[current.length - 1].x + pathEndX) / 2 : (pathStartX + pathEndX) / 2, y: current.length ? (current[current.length - 1].y + pathEndY) / 2 : (pathStartY + pathEndY) / 2 }])} disabled={pathWaypoints.length >= 98}>Add waypoint</button>
          </>}
        </div>
        {result.elementFormulation === "eas5" && <p className="hint">{pathRecoveryMethod === "gauss" ? "EAS5 stress/strain path values are evaluated directly from the enhanced-strain field at each physical sample point." : "EAS5 extrapolated/averaged path modes are nodal projections from 2×2 reporting points and may differ from the direct enhanced-strain field."}</p>}
        <div className="path-geometry-preview">
          <strong>PATH GEOMETRY PREVIEW · MODEL COORDINATES (m)</strong>
          <svg viewBox="0 0 640 160" role="img" aria-label="Selected path geometry preview">
            {(() => {
              const xs = pathPoints.map(point => point.x), ys = pathPoints.map(point => point.y);
              const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
              const spanX = maxX - minX || 1, spanY = maxY - minY || 1;
              const scale = Math.min(560 / spanX, 120 / spanY);
              const offsetX = 40 + (560 - spanX * scale) / 2, offsetY = 20 + (120 - spanY * scale) / 2;
              const projected = pathPoints.map(point => ({ x: offsetX + (point.x - minX) * scale, y: offsetY + 120 - (point.y - minY) * scale }));
              return <>
                <polyline points={projected.map(point => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#36b7c8" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
                <circle cx={projected[0].x} cy={projected[0].y} r="5" fill="#36b7c8" />
                <circle cx={projected[projected.length - 1].x} cy={projected[projected.length - 1].y} r="5" fill="#e0a34b" />
              </>;
            })()}
          </svg>
        </div>
        <p className="hint">Sample count: 2–1001. Curve flattening uses an internal 1e-5 m tolerance, then creates 100–1001 arc-length-spaced points; final polyline deviation also depends on sample count and local curvature.</p>
        {pathGeometryError && <p className="error">Path geometry: {pathGeometryError}</p>}
        <button className="small-action" onClick={exportPathProbeCsv} disabled={!pathProbe || pathProbe.insideCount === 0}><Download size={14} /> Export path data CSV</button>
        {pathComparisonEnabled && <button className="small-action" onClick={exportComparisonPathProbeCsv} disabled={!pathComparisonProbe || pathComparisonProbe.insideCount === 0}><Download size={14} /> Export path B CSV</button>}
        {pathProbe && pathLimits && <div className="path-probe-chart">
          <div className="legend"><span><i className="path-legend-line path-a" /> PATH A · {pathDefinition.label}</span>{pathComparisonProbe && <span><i className="path-legend-line path-b" /> PATH B</span>}<strong>{pathDisplay(pathLimits.min).toExponential(3)} {pathUnit}</strong><strong>{pathDisplay(pathLimits.max).toExponential(3)} {pathUnit}</strong></div>
          <svg viewBox="0 0 640 190" role="img" aria-label={`Q4 ${pathDefinition.label} along a polyline path`}>
            <line x1="42" y1="12" x2="42" y2="158" stroke="currentColor" opacity=".45" />
            <line x1="42" y1="158" x2="620" y2="158" stroke="currentColor" opacity=".45" />
            {[0,1,2,3,4].map(tick => <line key={tick} x1="42" x2="620" y1={12+tick*36.5} y2={12+tick*36.5} stroke="currentColor" opacity=".12" />)}
            {(() => {
              const range = pathLimits.max === pathLimits.min ? { min: pathLimits.min - 0.5, max: pathLimits.max + 0.5 } : pathLimits;
              const segments: string[] = [];
              let active: string[] = [];
              for (const sample of pathProbe.samples) {
                if (sample.value === null) { if (active.length) segments.push(active.join(" ")); active = []; continue; }
                const px = 42 + sample.distance / chartDistanceMax * 578;
                const py = 12 + (range.max - sample.value) / (range.max - range.min) * 146;
                active.push(`${px.toFixed(2)},${py.toFixed(2)}`);
              }
              if (active.length) segments.push(active.join(" "));
              const markerRange = pathLimits!.max === pathLimits!.min ? { min: pathLimits!.min - 0.5, max: pathLimits!.max + 0.5 } : pathLimits!;
                return <>
                  {segments.map((segment,index) => <polyline key={`line-${index}`} points={segment} fill="none" stroke="#36b7c8" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />)}
                  {pathProbe!.samples.map((sample,index) => sample.value === null ? null : <circle
                    key={`sample-${index}`}
                    cx={42 + sample.distance / chartDistanceMax * 578}
                    cy={12 + (markerRange.max - sample.value) / (markerRange.max - markerRange.min) * 146}
                    r={index === selectedPathSampleIndex ? 4.5 : 2}
                    fill="#36b7c8"
                    stroke={index === selectedPathSampleIndex ? "#ffffff" : "#13232e"}
                    strokeWidth={index === selectedPathSampleIndex ? 1.5 : 0.6}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select path A sample ${index + 1}`}
                    onClick={() => setSelectedPathSampleIndex(index)}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") setSelectedPathSampleIndex(index); }}
                    style={{ cursor: "pointer" }}
                  />)}
                </>;
            })()}
            {pathComparisonProbe && (() => {
                const range = pathLimits!.max === pathLimits!.min ? { min: pathLimits!.min - 0.5, max: pathLimits!.max + 0.5 } : pathLimits!;
          const segments: string[] = [];
          let active: string[] = [];
          const total = chartDistanceMax;
          for (const sample of pathComparisonProbe.samples) {
            if (sample.value === null) { if (active.length) segments.push(active.join(" ")); active = []; continue; }
            const px = 42 + sample.distance / total * 578;
            const py = 12 + (range.max - sample.value) / (range.max - range.min) * 146;
            active.push(`${px.toFixed(2)},${py.toFixed(2)}`);
          }
          if (active.length) segments.push(active.join(" "));
          return segments.map((segment, index) => <polyline key={index} points={segment} fill="none" stroke="#e0a34b" strokeWidth="2.5" strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />);
        })()}
<text x="42" y="179" fill="currentColor" fontSize="10">{pathProbe.samples[0].distance.toFixed(3)} m</text>
            <text x="620" y="179" fill="currentColor" fontSize="10" textAnchor="end">{chartDistanceMax.toFixed(3)} m</text>
          </svg>
          <p className="hint">{pathProbe.insideCount} points inside mesh · {pathProbe.outsideCount} outside · {pathProbe.recovery === "nodal-isoparametric" ? "Displacement: Q4 shape-function interpolation from nodal DOFs." : "Stress/strain: bilinear reconstruction from four Gauss-point values in natural coordinates; visualization recovery only, not raw integration-point data or nodal stress averaging."}</p>
        </div>}
          {multiFieldPathData.length > 0 && <section className="multi-field-path-results">
            <div className="multi-field-panel-title">
              <strong>MULTI-FIELD PATH COMPARISON</strong>
              <span>Shared physical distance axis · independent value axes</span>
            </div>
            {multiFieldPathData.map(data => {
              const values = [
                ...data.primaryProbe.samples.filter(sample => sample.value !== null).map(sample => sample.value! * data.displayScale),
                ...(data.comparisonProbe?.samples.filter(sample => sample.value !== null).map(sample => sample.value! * data.displayScale) ?? [])
              ];
              if (values.length === 0) return null;
              const minimum = Math.min(...values), maximum = Math.max(...values);
              const range = maximum === minimum ? Math.max(Math.abs(maximum) * 0.1, 1e-12) : maximum - minimum;
              const low = minimum - (maximum === minimum ? range : 0);
              const high = maximum + (maximum === minimum ? range : 0);
              const project = (samples: typeof data.primaryProbe.samples) => {
                const segments: string[] = [];
                let active: string[] = [];
                samples.forEach(sample => {
                  if (sample.value === null) {
                    if (active.length) segments.push(active.join(" "));
                    active = [];
                    return;
                  }
                  const x = 42 + sample.distance / chartDistanceMax * 578;
                  const y = 112 - ((sample.value * data.displayScale - low) / (high - low)) * 92;
                  active.push(`${x},${y}`);
                });
                if (active.length) segments.push(active.join(" "));
                return segments;
              };
              const primarySegments = project(data.primaryProbe.samples);
              const comparisonSegments = data.comparisonProbe ? project(data.comparisonProbe.samples) : [];
              const activeSampleIndex = Math.min(selectedPathSampleIndex, data.primaryProbe.samples.length - 1);
              return <article className="multi-field-chart" key={data.field}>
                <div className="multi-field-chart-heading">
                  <div><strong>{data.label}</strong><small>{data.unit} · {data.primaryProbe.recovery}</small></div>
                  <div className="multi-field-chart-actions">
                    <button type="button" className="small-action" onClick={() => exportMultiFieldPathCsv(data.field, "A")} disabled={data.primaryProbe.insideCount === 0}>Export A CSV</button>
                    {data.comparisonProbe && <button type="button" className="small-action" onClick={() => exportMultiFieldPathCsv(data.field, "B")} disabled={data.comparisonProbe.insideCount === 0}>Export B CSV</button>}
                  </div>
                </div>
                <svg viewBox="0 0 640 142" role="img" aria-label={`${data.label} along path A${data.comparisonProbe ? " and path B" : ""}; unit ${data.unit}`}>
                  {[0,1,2,3].map(tick => <line key={tick} x1="42" x2="620" y1={20+tick*30.6} y2={20+tick*30.6} stroke="currentColor" opacity=".13" />)}
                  <line x1="42" y1="20" x2="42" y2="112" stroke="currentColor" opacity=".4" />
                  <line x1="42" y1="112" x2="620" y2="112" stroke="currentColor" opacity=".4" />
                  {primarySegments.map((points,index) => <polyline key={`a-${index}`} points={points} fill="none" stroke="#36b7c8" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />)}
                  {comparisonSegments.map((points,index) => <polyline key={`b-${index}`} points={points} fill="none" stroke="#e0a34b" strokeWidth="2.2" strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" />)}
                  {data.primaryProbe.samples.map((sample,index) => sample.value === null ? null : <circle
                    key={`multi-field-sample-${index}`}
                    cx={42 + sample.distance / chartDistanceMax * 578}
                    cy={112 - ((sample.value * data.displayScale - low) / (high - low)) * 92}
                    r={index === activeSampleIndex ? 5 : 2.5}
                    fill={index === activeSampleIndex ? "white" : "#36b7c8"}
                    stroke="#168b9b"
                    strokeWidth={index === activeSampleIndex ? 2 : 0.8}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select sample ${index + 1} at distance ${sample.distance.toFixed(4)} metres for ${data.label}`}
                    onClick={() => setSelectedPathSampleIndex(index)}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedPathSampleIndex(index); } }}
                  />)}
                  <text x="42" y="132" fill="currentColor" fontSize="9">{data.primaryProbe.samples[0].distance.toFixed(3)} m</text>
                  <text x="620" y="132" fill="currentColor" fontSize="9" textAnchor="end">{chartDistanceMax.toFixed(3)} m</text>
                  <text x="620" y="12" fill="currentColor" fontSize="9" textAnchor="end">{high.toExponential(2)} {data.unit}</text>
                  <text x="42" y="12" fill="currentColor" fontSize="9">{low.toExponential(2)} {data.unit}</text>
                </svg>
                <div className="multi-field-chart-legend"><span><i className="path-legend-line path-a" /> Path A</span>{data.comparisonProbe && <span><i className="path-legend-line path-b" /> Path B</span>}<span>Selected sample: {activeSampleIndex + 1}</span></div>
              </article>;
            })}
          </section>}
        {pathProbe && selectedPathSample && <div className="path-sample-inspector">
          <div className="path-sample-inspector-head"><strong>SELECTED SAMPLE · {selectedPathSampleIndex + 1} / {pathProbe.samples.length}</strong><span>{selectedPathSample.value === null ? "OUTSIDE MESH" : "INSIDE MESH"}</span></div>
          <label>SELECT SAMPLE<input aria-label="Select Q4 path sample" type="range" min={0} max={Math.max(0, pathProbe.samples.length - 1)} step={1} value={Math.min(selectedPathSampleIndex, pathProbe.samples.length - 1)} onChange={event => setSelectedPathSampleIndex(Number(event.currentTarget.value))} /></label>
          <div className="path-sample-inspector-grid">
            <span>DISTANCE <b>{selectedPathSample.distance.toExponential(6)} m</b></span>
            <span>X <b>{selectedPathSample.x.toExponential(6)} m</b></span>
            <span>Y <b>{selectedPathSample.y.toExponential(6)} m</b></span>
            <span>ELEMENT <b>{selectedPathSample.elementId ?? "—"}</b></span>
            <span>VALUE · {pathUnit}<b>{selectedPathSample.value === null ? "—" : pathDisplay(selectedPathSample.value).toExponential(7)}</b></span>
            <span>RAW SI VALUE <b>{selectedPathSample.value === null ? "—" : selectedPathSample.value.toExponential(7)}</b></span>
          </div>
        </div>}
        {pathProbe && pathProbe.insideCount > 0 && <details className="path-probe-data">
          <summary>Inspect all {pathProbe.samples.length} path samples</summary>
          <div className="result-table continuum-result-table">
            <div className="result-head"><span>INDEX</span><span>DISTANCE · m</span><span>X · m</span><span>Y · m</span><span>ELEMENT</span><span>VALUE · {pathUnit}</span><span>STATUS</span></div>
            {pathProbe.samples.map((sample,index) => <div className="result-row" key={index}>
              <strong>{index+1}</strong><span>{sample.distance.toExponential(4)}</span><span>{sample.x.toExponential(4)}</span><span>{sample.y.toExponential(4)}</span>
              <span>{sample.elementId ?? "—"}</span><span>{sample.value === null ? "—" : pathDisplay(sample.value).toExponential(5)}</span>
              <span>{sample.value === null ? "Outside" : "Inside"}</span>
            </div>)}
          </div>
        </details>}
        {pathProbe && !pathLimits && <div className="empty">The selected path does not intersect the current Q4 mesh.</div>}
      </article>}
      {meshConvergenceStudy && <article className="panel results">
        <div className="panel-title"><div><label>06 / NUMERICAL CONVERGENCE DIAGNOSTIC</label><h2>Structured Q4 mesh convergence — {meshConvergenceStudy.elementFormulation.toUpperCase()}</h2></div><small className="success">COMPLETED</small></div>
        <p className="hint">Fixed physical stress probe: X = {meshConvergenceStudy.probe.x.toExponential(4)} m, Y = {meshConvergenceStudy.probe.y.toExponential(4)} m. Stress is evaluated at the exact physical point by inverse Q4 mapping; points on shared element boundaries are rejected because element stress is discontinuous.</p>
        <div className="result-table continuum-result-table"><div className="result-head"><span>MESH</span><span>NODES</span><span>ELEMENTS</span><span>MAX U · mm</span><span>PROBE VM · MPa</span><span>REACTION · N</span><span>PCG RESIDUAL</span><span>ELEMENT / NATURAL POINT</span></div>
        {meshConvergenceStudy.rows.map(row=><div className="result-row" key={row.label}><strong>{row.label}</strong><span>{row.nodes}</span><span>{row.elements}</span><span>{(row.maximumDisplacement*1000).toExponential(4)}</span><span>{(row.probeVonMises/1e6).toExponential(4)}</span><span>{row.reactionResultant.toExponential(3)}</span><span>{row.relativeResidual.toExponential(2)}</span><span>{row.probeElementId} · ({row.probeNaturalXi.toFixed(3)}, {row.probeNaturalEta.toFixed(3)})</span></div>)}</div>
        {meshConvergenceStudy.convergenceIndex && <section className="mesh-convergence-gci">
          <h3>RICHARDSON / GCI · CONDITIONAL NUMERICAL INDICATOR</h3>
          <div className="result-table continuum-result-table">
            <div className="result-head"><span>QUANTITY OF INTEREST</span><span>OBSERVED ORDER p</span><span>EXTRAPOLATED VALUE</span><span>FINE-GRID GCI</span><span>SCREEN</span></div>
            {[
              {label:"Maximum displacement",estimate:meshConvergenceStudy.convergenceIndex!.maximumDisplacement,unit:"m"},
              {label:"Probe von Mises stress",estimate:meshConvergenceStudy.convergenceIndex!.probeVonMises,unit:"Pa"}
            ].map(({label,estimate,unit})=><div className="result-row" key={label}>
              <strong>{label}</strong>
              <span>{estimate.observedOrder===null?"—":estimate.observedOrder.toFixed(3)}</span>
              <span>{estimate.extrapolatedValue===null?"—":estimate.extrapolatedValue.toExponential(4)+" "+unit}</span>
              <span>{estimate.fineGridConvergenceIndexPercent===null?"—":estimate.fineGridConvergenceIndexPercent.toFixed(3)+"%"}</span>
              <span>{estimate.status.toUpperCase()}</span>
            </div>)}
          </div>
          <p className="hint">Characteristic size h = √(total area / element count). GCI is withheld for unequal refinement ratios or non-monotonic response. Three levels provide a preliminary estimate, not a guaranteed error bound or physical validation.</p>
          {[...meshConvergenceStudy.convergenceIndex!.maximumDisplacement.warnings,...meshConvergenceStudy.convergenceIndex!.probeVonMises.warnings].map((warning,index)=><p className="disclaimer" key={index}>{warning}</p>)}
        </section>}
        {meshConvergenceStudy.orderStability && <section className="mesh-convergence-gci">
          <h3>FOUR-LEVEL OBSERVED-ORDER STABILITY · TWO OVERLAPPING WINDOWS</h3>
          <div className="result-table continuum-result-table">
            <div className="result-head"><span>QUANTITY OF INTEREST</span><span>COARSER p</span><span>FINER p</span><span>RELATIVE ORDER CHANGE</span><span>SCREEN</span></div>
            {[
              {label:"Maximum displacement",estimate:meshConvergenceStudy.orderStability.maximumDisplacement},
              {label:"Probe von Mises stress",estimate:meshConvergenceStudy.orderStability.probeVonMises}
            ].map(({label,estimate})=><div className="result-row" key={label}>
              <strong>{label}</strong>
              <span>{estimate.coarseObservedOrder===null?"—":estimate.coarseObservedOrder.toFixed(3)}</span>
              <span>{estimate.fineObservedOrder===null?"—":estimate.fineObservedOrder.toFixed(3)}</span>
              <span>{estimate.relativeOrderChange===null?"—":(estimate.relativeOrderChange*100).toFixed(2)+"%"}</span>
              <span>{estimate.status.toUpperCase()}</span>
            </div>)}
          </div>
          <p className="hint">The two estimates use the four finest supplied meshes. Stable order is a diagnostic, not proof of the asymptotic regime or a certified error bound.</p>
          {[...meshConvergenceStudy.orderStability.maximumDisplacement.warnings,...meshConvergenceStudy.orderStability.probeVonMises.warnings].map((warning,index)=><p className="disclaimer" key={index}>{warning}</p>)}
        </section>}
        <h3>SUCCESSIVE-MESH RESPONSE CHANGE</h3><div className="result-table continuum-result-table"><div className="result-head"><span>LEVELS</span><span>MAX U CHANGE</span><span>PROBE VM CHANGE</span><span>REACTION CHANGE</span></div>
        {meshConvergenceStudy.changes.map(change=><div className="result-row" key={change.to}><strong>{change.from} → {change.to}</strong><span>{(change.maximumDisplacement*100).toFixed(3)}%</span><span>{(change.probeVonMises*100).toFixed(3)}%</span><span>{(change.reactionResultant*100).toFixed(3)}%</span></div>)}</div>
        {(() => {
          const rows=meshConvergenceStudy.rows, first=rows[0];
          const series=[
            {label:"Maximum displacement",color:"#36b7c8",values:rows.map(r=>(r.maximumDisplacement/Math.max(Math.abs(first.maximumDisplacement),1e-30)-1)*100)},
            {label:"Probe von Mises",color:"#e0a34b",values:rows.map(r=>(r.probeVonMises/Math.max(Math.abs(first.probeVonMises),1e-30)-1)*100)},
            {label:"Reaction resultant",color:"#9b83d5",values:rows.map(r=>(r.reactionResultant/Math.max(Math.abs(first.reactionResultant),1e-30)-1)*100)}
          ];
          const all=series.flatMap(s=>s.values),extent=Math.max(1,...all.map(v=>Math.abs(v))),y=(v:number)=>66-v/extent*48,x=(i:number)=>40+i/Math.max(1,rows.length-1)*560;
          return <section className="mesh-convergence-chart"><h3>RESPONSE TREND · NORMALIZED TO THE FIRST MESH</h3>
            <svg viewBox="0 0 620 112" role="img" aria-label="Normalized displacement, probe stress and reaction response across mesh refinements">
              <line x1="40" x2="600" y1="66" y2="66" stroke="currentColor" opacity=".35" strokeDasharray="4 4"/><line x1="40" x2="40" y1="12" y2="92" stroke="currentColor" opacity=".35"/>
              {series.map(s=><polyline key={s.label} points={s.values.map((v,i)=>x(i)+","+y(v)).join(" ")} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>)}
              {series.map(s=>s.values.map((v,i)=><circle key={s.label+"-"+i} cx={x(i)} cy={y(v)} r="3.2" fill={s.color}/>))}
              <text x="40" y="105" fontSize="9" fill="currentColor">Initial</text><text x="600" y="105" fontSize="9" textAnchor="end" fill="currentColor">Finest mesh</text><text x="40" y="10" fontSize="9" fill="currentColor">{extent.toFixed(2)}%</text><text x="40" y="78" fontSize="9" fill="currentColor">0%</text>
            </svg><div className="mesh-convergence-legend">{series.map(s=><span key={s.label}><i style={{background:s.color}}/>{s.label}</span>)}</div>
          </section>;
        })()}
        <p className="hint">{meshConvergenceStudy.note}</p><p className="disclaimer">DIAGNOSTIC ONLY · NESTED RECTILINEAR Q4 REFINEMENT PRESERVES LOAD RESULTANTS AND SUPPORT LINES · ONLY COMPLETE OUTER SUPPORT EDGES WITH UNIFORM VALUES ARE EXTENDED · NOT A CERTIFIED CONVERGENCE PROOF</p>
      </article>}
      {bendingStudy && <article className="panel results">
        <div className="panel-title"><div><label>03 / NUMERICAL VERIFICATION</label><h2>Q4 cantilever bending study</h2></div><small className="success">COMPLETED</small></div>
        <p className="hint">The centreline tip deflection is compared with a one-dimensional Timoshenko beam approximation (κ = {bendingStudy.assumptions.shearCorrection.toFixed(4)}). This is not an exact 2D elasticity solution. End effects, Q4 shear locking and discretization error remain part of the comparison; monotonic convergence is not assumed.</p>
        {bendingStudy.rows.map(row => <div key={row.divisionsX + "x" + row.divisionsY} className="benchmark-row">
          <div className="metrics">
            <div className="metric"><label>MESH / DOFs</label><strong>{row.divisionsX} × {row.divisionsY}<small> · {row.dofs} DOF</small></strong></div>
            <div className="metric"><label>TIP DEFLECTION</label><strong>{(row.tipDeflection * 1000).toFixed(6)}<small> mm</small></strong></div>
            <div className="metric"><label>REFERENCE DIFFERENCE</label><strong>{(row.relativeDeflectionError * 100).toFixed(3)}<small> %</small></strong></div>
            <div className="metric"><label>SOLVER / ITERATIONS</label><strong>{row.solver}<small> · {row.iterations}</small></strong></div>
          </div>
          <p className="hint">Nodes: {row.nodes} · Elements: {row.elements} · Time: {row.elapsedMs.toFixed(2)} ms · Relative residual: {row.relativeResidual?.toExponential(2) ?? "direct"} · Force balance: {row.forceBalance.toExponential(2)} N · Free-DOF residual: {row.freeDofResidual.toExponential(2)} N</p>
          <p className="hint">Structural stiffness nonzero upper bound: {row.structuralStiffnessNnzUpperBound.toLocaleString()} · Numeric payload lower bound: {(row.numericPayloadBytesLowerBound / 1024).toFixed(1)} KiB (excludes JavaScript Map/object overhead; not measured heap).</p>
        </div>)}
        <p className="disclaimer">BENCHMARK STATUS <span>Diagnostic comparison only · Timoshenko approximation · not a certified convergence proof or design validation</span></p>
      </article>}
      {kirschStudy && <article className="panel results">
        <div className="panel-title"><div><label>04 / INDEPENDENT ANALYTICAL VALIDATION</label><h2>Q4 circular-hole · Kirsch solution</h2></div><small className="success">COMPLETED</small></div>
        <p className="hint">A radially mapped Q4 mesh of a square plate with a circular polygonal hole is solved in plane stress. The Gauss-point hoop stresses are compared with the independent infinite-plate Kirsch analytical field at the nearest integration points on a fixed sampling ring.</p>
        <p className="hint">{kirschStudy.note}</p>
        <div className="result-table continuum-result-table">
          <div className="result-head"><span>MESH θ × r</span><span>NODES</span><span>ELEMENTS</span><span>DOFs</span><span>RMS ERROR</span><span>MAX ERROR</span><span>PCG / ms</span></div>
          {kirschStudy.rows.map((row,index) => <div className="result-row" key={index}><strong>{row.definition.circumferentialDivisions} × {row.definition.radialDivisions}</strong><span>{row.nodes}</span><span>{row.elements}</span><span>{row.dofs}</span><span>{(row.rmsRelativeError*100).toFixed(3)}%</span><span>{(row.maximumRelativeError*100).toFixed(2)}%</span><span>{row.iterations} / {row.elapsedMs.toFixed(1)}</span></div>)}
        </div>
        <h3>SUCCESSIVE-MESH CHANGE · ENGINEERING RESPONSE</h3>
        <p className="hint">Relative changes are measured between adjacent refinements. Stress values use the same angular target indices but nearest Gauss points; displacement is the global maximum and reaction is the resultant over prescribed support nodes.</p>
        <div className="result-table continuum-result-table">
          <div className="result-head"><span>REFINEMENT</span><span>HOOP-STRESS CHANGE</span><span>MAX DISPLACEMENT CHANGE</span><span>SUPPORT REACTION CHANGE</span></div>
          {kirschStudy.changes.map((change,index) => <div className="result-row" key={index}><strong>{change.fromMesh} → {change.toMesh}</strong><span>{(change.sampledHoopStressRelativeChange*100).toFixed(3)}%</span><span>{(change.maximumDisplacementRelativeChange*100).toFixed(3)}%</span><span>{(change.supportReactionRelativeChange*100).toFixed(3)}%</span></div>)}
        </div>
        {(() => { const finest = kirschStudy.rows[kirschStudy.rows.length - 1]; return <div>
          <div className="metrics">
            <div className="metric"><label>FINEST-MESH RMS ERROR</label><strong>{(finest.rmsRelativeError * 100).toFixed(3)}<small> %</small></strong></div>
            <div className="metric"><label>FINEST-MESH MAX ERROR</label><strong>{(finest.maximumRelativeError * 100).toFixed(3)}<small> %</small></strong></div>
            <div className="metric"><label>PCG TRUE RESIDUAL</label><strong>{finest.relativeResidual.toExponential(2)}</strong></div>
            <div className="metric"><label>RELATIVE FORCE BALANCE</label><strong>{finest.forceBalanceRelative.toExponential(2)}</strong></div>
          </div>
          <p className="hint">Finest mesh elapsed: {finest.elapsedMs.toFixed(2)} ms · Free-DOF residual: {finest.freeDofResidual.toExponential(2)} N · Sampling radius: {finest.definition.sampleRadius.toFixed(3)} m · Samples: {finest.samples.length}</p>
          <div className="result-table continuum-result-table">
            <div className="result-head"><span>ELEMENT / GP</span><span>X · m</span><span>Y · m</span><span>RADIUS · m</span><span>FE HOOP · MPa</span><span>KIRSCH · MPa</span><span>REL. ERROR</span></div>
            {finest.samples.map((sample,index) => <div className="result-row" key={index}><strong>{sample.elementId} / GP{sample.gaussPoint}</strong><span>{sample.x.toFixed(4)}</span><span>{sample.y.toFixed(4)}</span><span>{sample.radius.toFixed(4)}</span><span>{(sample.finiteElementHoopStress/1e6).toFixed(4)}</span><span>{(sample.kirschHoopStress/1e6).toFixed(4)}</span><span>{(sample.relativeError*100).toFixed(2)}%</span></div>)}
          </div>
        </div>; })()}
        <p className="disclaimer">VALIDATION STATUS <span>Independent analytical comparison · multi-resolution meshes · finite square boundary · polygonal hole · nearest Gauss-point sampling · not code certification</span></p>
      </article>}
      <article className="panel results">
        <div className="panel-title"><div><label>05 / SOLVER OUTPUT</label><h2>{result?.elementFormulation === "eas5" ? "EAS5 2×2 constitutive reporting points" : "Gauss-point stress and strain"}</h2></div><small className={result ? "success" : "waiting"}>{result ? "SOLVED" : "AWAITING SOLUTION"}</small></div>
        {result ? <div className="result-table continuum-result-table">
          <div className="result-head"><span>ELEMENT / GP</span><span>ξ</span><span>η</span><span>σX · MPa</span><span>σY · MPa</span><span>τXY · MPa</span><span>σZ · MPa</span><span>VON MISES · MPa</span></div>
          {model.elements.flatMap(element => result.elements[element.id].integrationPoints.map((point,index) => <div className="result-row" key={element.id + index}><strong>{element.id} / {index+1}</strong><span>{point.xi.toFixed(3)}</span><span>{point.eta.toFixed(3)}</span><span>{(point.stress.sx/1e6).toFixed(4)}</span><span>{(point.stress.sy/1e6).toFixed(4)}</span><span>{(point.stress.txy/1e6).toFixed(4)}</span><span>{(point.stress.sz/1e6).toFixed(4)}</span><span>{(point.vonMises/1e6).toFixed(4)}</span></div>))}
        </div> : <div className="empty">Generate a mesh and solve the model to inspect nodal displacements, reactions and Gauss-point stresses.</div>}
        <div className="disclaimer">Q4 LINEAR-STATIC KERNEL <span>{result?.elementFormulation === "eas5" ? "3×3 stiffness quadrature · 2×2 constitutive reporting points" : "2×2 Gauss integration"} · small strain · isotropic linear elasticity · experimental and not validated for safety-critical design</span></div>
      </article>
      <ContinuumRawResultsPanel view={continuumPostprocessView} />
      {result && <EngineeringReport title={`2D ${formulation} — Q4 ${result.elementFormulation.toUpperCase()} Linear Static Analysis`} subtitle={result.elementFormulation === "eas5" ? "Four-node enhanced-assumed-strain quadrilateral · 3×3 stiffness quadrature · 2×2 constitutive reporting points · SI units" : result.elementFormulation === "pian-sumihara" ? "Four-node Pian–Sumihara quadrilateral · 2×2 reporting points · SI units" : "Four-node bilinear isoparametric quadrilateral · 2×2 Gauss integration · SI units"} generatedAt={new Date().toLocaleString()} summary={[`${model.nodes.length} nodes · ${model.elements.length} Q4 elements · ${model.materials.length} materials`,`Analysis: ${formulation}`,`Element formulation: ${result.elementFormulation}`,`Maximum displacement: ${(result.maxDisplacement*1000).toFixed(6)} mm`,`Maximum ${result.elementFormulation === "eas5" ? "2×2 reporting-point" : "Gauss-point"} von Mises: ${(maxStress/1e6).toFixed(4)} MPa`,`Free-DOF residual: ${result.freeDofResidual.toExponential(3)} N`,`Global force-balance residual: ${result.forceBalance.resultant.toExponential(3)} N`,`Global moment-balance residual: ${Math.abs(result.momentBalance.residual).toExponential(3)} N·m`,`Solution checks: ${result.solutionDiagnostics.status} · relative free residual ${result.solutionDiagnostics.relativeFreeDofResidual.toExponential(3)} · relative force imbalance ${result.solutionDiagnostics.relativeForceImbalance.toExponential(3)} · relative moment imbalance ${result.solutionDiagnostics.relativeMomentImbalance.toExponential(3)}`,result.contractEnvelope?.engine.engineId === "rust-faer-q4" ? `Solver: experimental Rust/WASM faer sparse LLT · relative residual ${result.contractEnvelope.results?.solverDiagnostics.relativeResidual.toExponential(3)}` : result.solver ? `Solver: ${result.solver.method} · ${result.solver.iterations} iterations · relative residual ${result.solver.relativeResidual.toExponential(3)} · IC(0) diagonal shift ${result.solver.preconditionerShift.toExponential(2)}` : "Solver: dense direct elimination"]} tables={reportTables} notes={<ul><li>{result.elementFormulation === "eas5" ? "EAS5 stiffness uses 3×3 Gauss quadrature and constitutive stress/strain are reported at 2×2 points. The contour displays direct element-center samples and raw path mode evaluates the direct enhanced-strain field; nodal extrapolation/averaging remain projections from the 2×2 reporting points. Stress-jump and ZZ/SPR error indicators are withheld because their current implementations are not EAS5-field-aware." : result.elementFormulation === "pian-sumihara" ? "Pian–Sumihara assumed-stress Q4 formulation; the selected element formulation is recorded in this report. Stress-jump and ZZ/SPR error indicators are withheld because their current implementations are not Pian–Sumihara-field-aware." : "Standard bilinear Q4 elements with full 2×2 Gauss integration."}</li><li>Raw results report element reporting-point values. Optional nodal contour/path recovery is a visualization projection and is not a certified constitutive field.</li><li>Linear isotropic elasticity, small displacement and small strain assumptions.</li><li>{result.contractEnvelope?.engine.engineId === "rust-faer-q4" ? "Experimental Rust/WASM Q4 sparse LLT ran in a dedicated browser Worker; this path is limited to plane-stress standard Q4 and remains outside production qualification." : "Dense direct solver is limited to 300 global DOFs. Sparse PCG uses shifted IC(0) by default (Jacobi is available through the solver API), requires an SPD restrained system and is limited to 10,000 global DOFs. Experimental sparse-direct Cholesky is limited to 2,000 MPC-reduced free DOFs."}</li><li>PCG convergence and equilibrium residuals do not establish mesh convergence or independent physical validation.</li><li>Post-solve diagnostics screen the free-DOF residual, global force balance, global moment balance and geometric mesh warnings using normalized scales. A passing status is not proof of mesh convergence or physical validity.</li></ul>} />}
      <footer>CIVIL ENGINEERING SOLVER <span>Q4 CONTINUUM FEM · EXPERIMENTAL</span></footer>
    </div>
  </main>;
}
