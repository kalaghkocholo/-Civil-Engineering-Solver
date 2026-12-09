import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Activity, ArrowLeft, Download, FileText, Play, Plus, Save, Trash2, Upload } from "lucide-react";
import type { Node2D, PlaneStressCSTModel } from "./domain/model";
import type { CSTFormulation } from "./fem/plane-stress-cst";
import { solveCSTWithContractInWorker, runKirschBenchmarkInWorker, runKirschStudyInWorker, runCSTKirschRecoveryStudyInWorker, type SolverMethod, type WorkspaceSolveResult } from "./fem/solver-client";
import { createPlaneStrainProject, createPlaneStressProject, MAX_PROJECT_FILE_BYTES, parseProjectJson, projectToJson } from "./project";
import { listProjectsLocally, loadProjectLocally, saveProjectLocally } from "./project-storage";
import type { KirschConvergenceRow, KirschRecoveryConvergenceRow, PlateHoleBenchmarkDefinition, PlateHoleBenchmarkEvaluation } from "./fem/benchmarks/plate-hole";
import { clipScalarPolygon, contourColor, contourRange, CST_CONTOUR_FIELDS, extractCSTPath, getElementContourValue, getNodalContourValues, type CSTContourField } from "./fem/plane-stress-postprocess";
import { assessCSTMeshQuality } from "./fem/mesh-quality";
import { createStructuredCSTModel } from "./fem/mesh-generator";
import { createPolygonCSTModel } from "./fem/polygon-mesh-generator";

import EngineeringReport from "./EngineeringReport";
import SolverCapabilityGate from "./SolverCapabilityGate";
import { createPathProbeCsv } from "./fem/path-probe-export";
import { sampleCircularArcPath, sampleCubicBezierPath } from "./fem/path-geometry";
import { diagnoseCSTStressJumps } from "./fem/stress-jump";
import StressJumpPanel from "./StressJumpPanel";
import StressRecoveryPanel from "./StressRecoveryPanel";
import { recoverCSTNodalStress } from "./fem/stress-recovery";
import ContinuumRawResultsPanel from "./ContinuumRawResultsPanel";
import { createContinuumPostprocessView, getContinuumElementSampleMeanScalars, getContinuumNodalScalarValues } from "./fem/solver-postprocess";

const initialModel: PlaneStressCSTModel = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [
    { id: "T1", nodes: ["A", "B", "C"], material: "Steel" },
    { id: "T2", nodes: ["A", "C", "D"], material: "Steel" }
  ],
  loads: [{ node: "C", fx: 500, fy: 0 }, { node: "B", fx: 500, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }]
};

const cloneModel = (model: PlaneStressCSTModel): PlaneStressCSTModel => ({
  nodes: model.nodes.map(node => ({ ...node })),
  materials: model.materials.map(material => ({ ...material })),
  elements: model.elements.map(element => ({ ...element, nodes: [...element.nodes] as [string, string, string] })),
  loads: model.loads.map(load => ({ ...load })),
  supports: model.supports.map(support => ({ ...support })),
  edgeTractions: (model.edgeTractions ?? []).map(traction => ({ ...traction })),
  bodyForces: (model.bodyForces ?? []).map(force => ({ ...force }))
});

function nextId(prefix: string, used: string[]): string {
  let index = 1;
  while (used.includes(`${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}

export default function PlaneStressWorkspace({ onBack }: { onBack: () => void }) {
  const [model, setModel] = useState<PlaneStressCSTModel>(() => cloneModel(initialModel));
  const [result, setResult] = useState<WorkspaceSolveResult | null>(null);
  const [solverMethod, setSolverMethod] = useState<SolverMethod>("dense");
  const [allowExperimental, setAllowExperimental] = useState(false);
  const [meshWidth, setMeshWidth] = useState(4);
  const [meshHeight, setMeshHeight] = useState(2);
  const [meshDivisionsX, setMeshDivisionsX] = useState(8);
  const [meshDivisionsY, setMeshDivisionsY] = useState(4);
  const [polygonCoordinates, setPolygonCoordinates] = useState("0,0\n4,0\n3,2\n1,3");
  const [polygonRefinement, setPolygonRefinement] = useState(1);
  const [confirmRectangleReplacement, setConfirmRectangleReplacement] = useState(false);
  const [meshMaterialId, setMeshMaterialId] = useState("");
  const [formulation, setFormulation] = useState<CSTFormulation>("plane-stress");
  const stressJumpState = useMemo(() => {
    if (!result) return { diagnostic: null, error: null };
    try { return { diagnostic: diagnoseCSTStressJumps(model, result, 1), error: null }; }
    catch (cause) { return { diagnostic: null, error: cause instanceof Error ? cause.message : "Stress-jump diagnostic failed." }; }
  }, [model, result]);
  const stressRecoveryState = useMemo(() => {
    if (!result) return { recovery: null, error: null };
    try { return { recovery: recoverCSTNodalStress(model, result), error: null }; }
    catch (cause) { return { recovery: null, error: cause instanceof Error ? cause.message : "CST stress recovery failed." }; }
  }, [model, result]);
  const [isSolving, setIsSolving] = useState(false);
  const modelRevision = useRef(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [projectName, setProjectName] = useState("Continuum model");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectCreatedAt, setActiveProjectCreatedAt] = useState<string | null>(null);
  const [contourField, setContourField] = useState<CSTContourField>("vonMises");
  const [contourRecoveryMethod, setContourRecoveryMethod] = useState<"element"|"averaged">("element");
  const [pathField, setPathField] = useState<CSTContourField>("vonMises");
  const [pathRecoveryMethod, setPathRecoveryMethod] = useState<"element"|"averaged">("element");
  const [multiFieldSelection, setMultiFieldSelection] = useState<CSTContourField[]>(["ux", "uy", "vonMises"]);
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
  const [comparisonEndY, setComparisonEndY] = useState(1);
  const [showDeformed, setShowDeformed] = useState(true);
  const [benchmarkReport, setBenchmarkReport] = useState<{ definition: PlateHoleBenchmarkDefinition; evaluation: PlateHoleBenchmarkEvaluation } | null>(null);
  const [benchmarkStudy, setBenchmarkStudy] = useState<KirschConvergenceRow[] | null>(null);
  const [recoveryStudy, setRecoveryStudy] = useState<KirschRecoveryConvergenceRow[] | null>(null);
  const [sparseSolverInfo, setSparseSolverInfo] = useState<{ iterations: number; relativeResidual: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [savedProjects, setSavedProjects] = useState<Awaited<ReturnType<typeof listProjectsLocally>>>([]);
  const [savedProjectSelection, setSavedProjectSelection] = useState("");
  async function refreshSavedProjects() {
    try { setSavedProjects((await listProjectsLocally()).filter(project => project.schemaVersion === 2 || project.schemaVersion === 3)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not list saved projects."); }
  }
  useEffect(() => { void refreshSavedProjects(); }, []);
  async function openSavedProject(id: string) {
    if (!id) return;
    try {
      const project = await loadProjectLocally(id);
      if (!project || (project.schemaVersion !== 2 && project.schemaVersion !== 3)) throw new Error("Saved continuum project is unavailable or has an unsupported schema.");
      commit(cloneModel(project.model));
      setFormulation(project.schemaVersion === 3 ? "plane-strain" : "plane-stress");
      setProjectName(project.metadata.name);
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      setNotice("Opened local project: " + project.metadata.name);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open saved project."); }
  }

  function commit(next: PlaneStressCSTModel) {
    modelRevision.current++;
    setModel(next);
    setResult(null);
    setError("");
    setNotice("");
    setBenchmarkReport(null);
    setBenchmarkStudy(null);
    setRecoveryStudy(null);
    setSparseSolverInfo(null);
  }

  function generateRectangleMesh() {
    setConfirmRectangleReplacement(true);
  }

  function applyRectangleMeshReplacement() {
    try {
      const mesh = createStructuredCSTModel({
        width: meshWidth,
        height: meshHeight,
        divisionsX: meshDivisionsX,
        divisionsY: meshDivisionsY,
        materialId: model.materials.some(material => material.id === meshMaterialId)
          ? meshMaterialId
          : model.materials[0]?.id ?? ""
      }, model.materials);
      commit({
        ...model,
        nodes: mesh.nodes,
        elements: mesh.elements,
        materials: mesh.materials,
        loads: [],
        supports: [],
        edgeTractions: [],
        bodyForces: []
      });
      setConfirmRectangleReplacement(false);
      setNotice(`Generated a structured ${meshDivisionsX} × ${meshDivisionsY} rectangular CST mesh with ${mesh.nodes.length} nodes and ${mesh.elements.length} elements. Re-apply supports and loads before solving.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate the rectangular CST mesh.");
    }
  }

  function generatePolygonMesh() {
    if (!window.confirm("Replace the current continuum mesh with a triangulated polygon? Existing nodes, elements, loads and supports will be replaced. Materials are retained.")) return;
    try {
      const vertices = polygonCoordinates.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((line, index) => {
        const parts = line.split(/[;,\s]+/).filter(Boolean);
        if (parts.length !== 2) throw new Error("Polygon line " + (index + 1) + " must contain exactly two coordinates: x,y.");
        const x = Number(parts[0]), y = Number(parts[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Polygon line " + (index + 1) + " contains an invalid coordinate.");
        return { x, y };
      });
      if (vertices.length > 500) throw new Error("Polygon input is limited to 500 boundary vertices.");
      const materialId = model.materials.some(material => material.id === meshMaterialId)
        ? meshMaterialId : model.materials[0]?.id ?? "";
      const mesh = createPolygonCSTModel({ vertices, materialId, refinementLevels: polygonRefinement }, model.materials);
      commit({
        ...model, nodes: mesh.nodes, elements: mesh.elements, materials: mesh.materials,
        loads: [], supports: [], edgeTractions: [], bodyForces: []
      });
      setNotice("Generated a simple polygon CST mesh with " + mesh.nodes.length + " nodes and "
        + mesh.elements.length + " triangles. Re-apply loads and supports before solving.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate the polygon CST mesh.");
    }
  }

  function updateFormulation(next: CSTFormulation) {
    if (next === formulation) return;
    modelRevision.current++;
    setFormulation(next);
    setAllowExperimental(false);
    setResult(null);
    setBenchmarkReport(null);
    setBenchmarkStudy(null);
    setError("");
    setNotice("");
  }

  function updateNode(id: string, patch: Partial<Node2D>) {
    commit({ ...model, nodes: model.nodes.map(node => node.id === id ? { ...node, ...patch } : node) });
  }
  function updateMaterial(id: string, patch: Partial<PlaneStressCSTModel["materials"][number]>) {
    commit({ ...model, materials: model.materials.map(material => material.id === id ? { ...material, ...patch } : material) });
  }
  function updateElement(id: string, patch: Partial<PlaneStressCSTModel["elements"][number]>) {
    commit({ ...model, elements: model.elements.map(element => element.id === id ? { ...element, ...patch } : element) });
  }
  function addNode() {
    const id = nextId("N", model.nodes.map(node => node.id));
    const maxX = Math.max(0, ...model.nodes.map(node => node.x));
    commit({ ...model, nodes: [...model.nodes, { id, x: maxX + 1, y: 0 }] });
  }
  function removeNode(id: string) {
    const elements = model.elements.filter(element => !element.nodes.includes(id));
    const remainingElementIds = new Set(elements.map(element => element.id));
    commit({
      ...model,
      nodes: model.nodes.filter(node => node.id !== id),
      elements,
      loads: model.loads.filter(load => load.node !== id),
      supports: model.supports.filter(support => support.node !== id),
      edgeTractions: (model.edgeTractions ?? []).filter(traction => remainingElementIds.has(traction.element)),
      bodyForces: (model.bodyForces ?? []).filter(force => remainingElementIds.has(force.element))
    });
  }
  function addElement() {
    if (model.nodes.length < 3 || model.materials.length === 0) return;
    const ids = model.nodes.slice(0, 3).map(node => node.id) as [string, string, string];
    commit({ ...model, elements: [...model.elements, {
      id: nextId("T", model.elements.map(element => element.id)), nodes: ids, material: model.materials[0].id
    }] });
  }
  function addEdgeTraction() {
    if (!model.elements.length) return;
    const edgeTractions = model.edgeTractions ?? [];
    commit({
      ...model,
      edgeTractions: [...edgeTractions, {
        id: nextId("Q", edgeTractions.map(traction => traction.id)),
        element: model.elements[0].id,
        edge: 0,
        tx: 0,
        ty: 0
      }]
    });
  }
  function addBodyForce() {
    if (!model.elements.length) return;
    const bodyForces = model.bodyForces ?? [];
    commit({
      ...model,
      bodyForces: [...bodyForces, {
        id: nextId("B", bodyForces.map(force => force.id)),
        element: model.elements[0].id,
        bx: 0,
        by: 0
      }]
    });
  }
  function updateBodyForce(id: string, patch: Partial<NonNullable<PlaneStressCSTModel["bodyForces"]>[number]>) {
    commit({
      ...model,
      bodyForces: (model.bodyForces ?? []).map(force => force.id === id
        ? { ...force, ...patch }
        : force)
    });
  }
  function updateEdgeTraction(id: string, patch: Partial<NonNullable<PlaneStressCSTModel["edgeTractions"]>[number]>) {
    commit({
      ...model,
      edgeTractions: (model.edgeTractions ?? []).map(traction => traction.id === id
        ? { ...traction, ...patch }
        : traction)
    });
  }
  function removeElement(id: string) {
    commit({
      ...model,
      elements: model.elements.filter(element => element.id !== id),
      edgeTractions: (model.edgeTractions ?? []).filter(traction => traction.element !== id),
      bodyForces: (model.bodyForces ?? []).filter(force => force.element !== id)
    });
  }
  function addMaterial() {
    const id = nextId("Material", model.materials.map(material => material.id));
    commit({ ...model, materials: [...model.materials, { id, E: 30e9, nu: 0.2, thickness: 0.1 }] });
  }
  function toggleSupport(node: string, dof: "ux" | "uy", checked: boolean) {
    const existing = model.supports.find(item => item.node === node);
    if (!existing && !checked) return;
    const updated = existing
      ? { ...existing, [dof]: checked ? 0 : null }
      : { node, ux: dof === "ux" && checked ? 0 : null, uy: dof === "uy" && checked ? 0 : null };
    const next = existing
      ? updated.ux === null && updated.uy === null
        ? model.supports.filter(item => item.node !== node)
        : model.supports.map(item => item.node === node ? updated : item)
      : [...model.supports, updated];
    commit({ ...model, supports: next });
  }
  function updatePrescribedDisplacement(node: string, dof: "ux" | "uy", valueMillimetres: number) {
    const existing = model.supports.find(item => item.node === node);
    if (!existing || !Number.isFinite(valueMillimetres)) return;
    commit({
      ...model,
      supports: model.supports.map(item => item.node === node
        ? { ...item, [dof]: valueMillimetres / 1000 }
        : item)
    });
  }
  function addLoad() {
    if (!model.nodes.length) return;
    commit({ ...model, loads: [...model.loads, { node: model.nodes[model.nodes.length - 1].id, fx: 0, fy: -1000 }] });
  }
  function updateLoad(index: number, patch: Partial<PlaneStressCSTModel["loads"][number]>) {
    commit({ ...model, loads: model.loads.map((load, i) => i === index ? { ...load, ...patch } : load) });
  }
  async function solve() {
    if (isSolving) return;
    const revision = modelRevision.current;
    const snapshot = cloneModel(model);
    setIsSolving(true);
    setError("");
    try {
      const solved = await solveCSTWithContractInWorker(snapshot, formulation, solverMethod, allowExperimental);
      if (revision !== modelRevision.current) return;
      setResult(solved);
      setSparseSolverInfo(solved.solver
        ? { iterations: solved.solver.iterations, relativeResidual: solved.solver.relativeResidual }
        : null);
      setBenchmarkReport(null);
      setBenchmarkStudy(null);
      setNotice(`CST ${formulation} analysis completed using ${solverMethod === "dense" ? "dense direct" : "sparse Jacobi-PCG"} solver.`);
    } catch (cause) {
      if (revision === modelRevision.current) {
        setResult(null);
        setSparseSolverInfo(null);
        setError(cause instanceof Error ? cause.message : "CST solver error.");
      }
    } finally {
      setIsSolving(false);
    }
  }

  async function runKirschBenchmark() {
    if (isSolving) return;
    const revision = modelRevision.current;
    setIsSolving(true);
    setError("");
    try {
      const generated = await runKirschBenchmarkInWorker("dense");
      if (revision !== modelRevision.current) return;
      modelRevision.current++;
      setModel(generated.model);
      setFormulation("plane-stress");
      setResult(generated.result);
      setBenchmarkReport({ definition: generated.definition, evaluation: generated.evaluation });
      setBenchmarkStudy(null);
      setSparseSolverInfo(null);
      setContourField("sx");
      setShowDeformed(true);
      setNotice("Plate-with-circular-hole benchmark solved in a Web Worker. Kirsch reference is evaluated at the selected CST element centroid.");
    } catch (cause) {
      if (revision === modelRevision.current) {
        setResult(null);
        setBenchmarkReport(null);
        setError(cause instanceof Error ? cause.message : "Kirsch benchmark failed.");
      }
    } finally {
      setIsSolving(false);
    }
  }

  async function runSparseKirschBenchmark() {
    if (isSolving) return;
    const revision = modelRevision.current;
    setIsSolving(true);
    setError("");
    try {
      const generated = await runKirschBenchmarkInWorker("sparse", {
        circumferentialDivisions: 32, radialDivisions: 6
      });
      if (revision !== modelRevision.current) return;
      modelRevision.current++;
      setModel(generated.model);
      setFormulation("plane-stress");
      setResult(generated.result);
      setBenchmarkReport({ definition: generated.definition, evaluation: generated.evaluation });
      setBenchmarkStudy(null);
      setSparseSolverInfo(generated.result.solver
        ? { iterations: generated.result.solver.iterations, relativeResidual: generated.result.solver.relativeResidual }
        : null);
      setContourField("sx");
      setShowDeformed(true);
      setNotice("Sparse PCG Kirsch benchmark solved on a 448-DOF mesh in a Web Worker. Review the solver residual and centroid-based analytical comparison.");
    } catch (cause) {
      if (revision === modelRevision.current) {
        setResult(null);
        setBenchmarkReport(null);
        setSparseSolverInfo(null);
        setError(cause instanceof Error ? cause.message : "Sparse Kirsch benchmark failed.");
      }
    } finally {
      setIsSolving(false);
    }
  }

  async function runKirschStudy() {
    if (isSolving) return;
    const revision = modelRevision.current;
    setIsSolving(true);
    setError("");
    try {
      const rows = await runKirschStudyInWorker();
      if (revision !== modelRevision.current) return;
      setBenchmarkStudy(rows);
      setNotice("Three mesh resolutions solved in a Web Worker. Compare sampled ring RMS and maximum relative errors; monotonic convergence is not assumed.");
    } catch (cause) {
      if (revision === modelRevision.current) {
        setBenchmarkStudy(null);
        setError(cause instanceof Error ? cause.message : "Kirsch convergence study failed.");
      }
    } finally {
      setIsSolving(false);
    }
  }

  async function runRecoveryStudy() {
    if (isSolving || formulation !== "plane-stress") return;
    const revision = modelRevision.current;
    setIsSolving(true); setError("");
    try {
      const rows = await runCSTKirschRecoveryStudyInWorker();
      if (revision !== modelRevision.current) return;
      setRecoveryStudy(rows);
      setNotice("CST stress-recovery comparison completed in a Web Worker at fixed physical ring points. Compare element-constant and region-averaged recovery; improvement is not assumed.");
    } catch (cause) {
      if (revision === modelRevision.current) { setRecoveryStudy(null); setError(cause instanceof Error ? cause.message : "CST stress-recovery study failed."); }
    } finally { setIsSolving(false); }
  }

  function startNewProject() {
    if (!window.confirm("Start a new continuum project? Unsaved changes in the current model will be lost.")) return;
    commit(cloneModel(initialModel));
    setProjectName("Continuum model");
    setActiveProjectId(null);
    setActiveProjectCreatedAt(null);
    setFormulation("plane-stress");
    setSolverMethod("dense");
    setContourField("vonMises");
    setShowDeformed(true);
  }

  function buildCurrentProject() {
    const project = formulation === "plane-strain"
      ? createPlaneStrainProject(model, projectName)
      : createPlaneStressProject(model, projectName);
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
      setNotice("Continuum project saved in this browser's IndexedDB.");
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
      anchor.download = formulation === "plane-strain" ? "civil-plane-strain-model.cesproj" : "civil-plane-stress-model.cesproj";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Continuum project export prepared.");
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
      if (project.schemaVersion !== 2 && project.schemaVersion !== 3) throw new Error("This workspace imports schema v2 plane-stress or schema v3 plane-strain projects. Open truss projects in the truss workspace.");
      commit(cloneModel(project.model));
      setFormulation(project.schemaVersion === 3 ? "plane-strain" : "plane-stress");
      setProjectName(project.metadata.name);
      setActiveProjectId(project.metadata.id);
      setActiveProjectCreatedAt(project.metadata.createdAt);
      setNotice(`Imported continuum project: ${project.metadata.name}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project import failed.");
    } finally {
      input.value = "";
    }
  }

  const continuumPostprocessView = useMemo(() => {
    if (!result?.contractModel || !result.contractEnvelope) return null;
    try { return createContinuumPostprocessView(result.contractModel, result.contractEnvelope); }
    catch { return null; }
  }, [result]);
  const maxDisplacement = result?.maxDisplacement ?? 0;
  const maxVonMises = result ? Math.max(0, ...Object.values(result.elements).map(element => element.vonMises)) : 0;
  const pathDefinition = CST_CONTOUR_FIELDS.find(field => field.value === pathField)!;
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
  const pathProbe = result && !pathGeometryError ? extractCSTPath(model, result, {
    points: pathPoints, samples: pathSampleCount
  }, pathField, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined }) : null;
  const comparisonPoints = [{ x: comparisonStartX, y: comparisonStartY }, { x: comparisonEndX, y: comparisonEndY }];
  const pathComparisonProbe = result && pathComparisonEnabled ? extractCSTPath(model, result, { points: comparisonPoints, samples: pathSampleCount }, pathField, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined }) : null;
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
        const definition = CST_CONTOUR_FIELDS.find(item => item.value === field)!;
        const primaryProbe = extractCSTPath(model, result, { points: pathPoints, samples: pathSampleCount }, field, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined });
        const comparisonProbe = pathComparisonEnabled
          ? extractCSTPath(model, result, { points: comparisonPoints, samples: pathSampleCount }, field, { recoveryMethod: pathRecoveryMethod, recovery: stressRecoveryState.recovery ?? undefined })
          : null;
        const displayScale = field === "ux" || field === "uy" || field === "displacement"
          ? 1000 : field === "ex" || field === "ey" || field === "gammaXY" ? 1e6 : 1e-6;
        return { field, label: definition.label, unit: definition.unit, primaryProbe, comparisonProbe, displayScale };
      })
    : [];
  function exportMultiFieldPathCsv(field: CSTContourField, side: "A" | "B") {
    const data = multiFieldPathData.find(item => item.field === field);
    const probe = side === "A" ? data?.primaryProbe : data?.comparisonProbe;
    if (!data || !probe || probe.insideCount === 0) return;
    try {
      const vertices = side === "A" ? pathPoints : comparisonPoints;
      const csv = createPathProbeCsv({
        analysis: "CST", field: data.label, recovery: probe.recovery,
        displayUnit: data.unit, displayScale: data.displayScale,
        start: vertices[0], end: vertices[vertices.length - 1], vertices,
        ...(side === "A" ? { geometry: pathGeometryMetadata } : {})
      }, probe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-cst-${field.toLowerCase()}-path-${side.toLowerCase()}.csv`;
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
        analysis: "CST", field: pathDefinition.label, recovery: pathProbe.recovery,
        displayUnit: pathUnit, displayScale: pathField === "ux" || pathField === "uy" || pathField === "displacement"
          ? 1000 : pathField === "ex" || pathField === "ey" || pathField === "gammaXY" ? 1e6 : 1e-6,
        start: pathPoints[0], end: pathPoints[pathPoints.length - 1], vertices: pathPoints,
        geometry: pathGeometryMetadata
      }, pathProbe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-cst-${pathField}-path.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export CST path data.");
    }
  }
  function exportComparisonPathProbeCsv() {
    if (!pathComparisonProbe || pathComparisonProbe.insideCount === 0) return;
    try {
      const csv = createPathProbeCsv({
        analysis: "CST", field: pathDefinition.label, recovery: pathComparisonProbe.recovery,
        displayUnit: pathUnit, displayScale: pathField === "ux" || pathField === "uy" || pathField === "displacement"
          ? 1000 : pathField === "ex" || pathField === "ey" || pathField === "gammaXY" ? 1e6 : 1e-6,
        start: comparisonPoints[0], end: comparisonPoints[1], vertices: comparisonPoints
      }, pathComparisonProbe.samples);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `civil-cst-${pathField}-comparison-path.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export comparison path data.");
    }
  }
  const meshQuality = (() => { try { return assessCSTMeshQuality(model); } catch { return null; } })();
  const reportTables = result ? [
    { title: "Nodal displacements and reactions", columns: ["Node", "X (m)", "Y (m)", "UX (mm)", "UY (mm)", "RX (N)", "RY (N)"], rows: model.nodes.map(node => [node.id, node.x.toExponential(4), node.y.toExponential(4), (result.displacement[node.id].ux * 1000).toFixed(6), (result.displacement[node.id].uy * 1000).toFixed(6), (result.reactions[node.id]?.rx ?? 0).toFixed(4), (result.reactions[node.id]?.ry ?? 0).toFixed(4)]) },
    { title: "CST element results", columns: ["Element", "Area (m²)", "EX", "EY", "GAMMA XY", "SX (MPa)", "SY (MPa)", "TXY (MPa)", "SZ (MPa)", "VON MISES (MPa)"], rows: model.elements.map(element => { const value = result.elements[element.id]; return [element.id, value.area.toExponential(4), value.strain.ex.toExponential(4), value.strain.ey.toExponential(4), value.strain.gammaXY.toExponential(4), (value.stress.sx / 1e6).toFixed(4), (value.stress.sy / 1e6).toFixed(4), (value.stress.txy / 1e6).toFixed(4), ((value.stress.sz ?? 0) / 1e6).toFixed(4), (value.vonMises / 1e6).toFixed(4)]; }) },
    { title: "Materials", columns: ["Material", "E (Pa)", "Poisson ratio", "Thickness (m)"], rows: model.materials.map(material => [material.id, material.E.toExponential(4), material.nu.toString(), material.thickness.toExponential(4)]) },
    ...(meshQuality ? [{ title: "CST mesh quality", columns: ["Element", "Area (m²)", "Minimum angle (deg)", "Maximum angle (deg)", "Quality q", "Aspect ratio"], rows: meshQuality.elements.map(element => [element.elementId, element.area.toExponential(4), element.minimumAngleDegrees.toFixed(3), element.maximumAngleDegrees.toFixed(3), element.quality.toFixed(5), element.aspectRatio.toFixed(4)]) }] : []),
    { title: "Nodal loads", columns: ["Node", "FX (N)", "FY (N)"], rows: model.loads.map(load => [load.node, load.fx.toFixed(4), load.fy.toFixed(4)]) },
    { title: "Prescribed displacements", columns: ["Node", "UX (m)", "UY (m)"], rows: model.supports.map(support => [support.node, support.ux === null ? "Free" : support.ux.toExponential(4), support.uy === null ? "Free" : support.uy.toExponential(4)]) },
    { title: "Constant edge tractions", columns: ["ID", "Element", "Local edge", "TX (Pa)", "TY (Pa)"], rows: (model.edgeTractions ?? []).map(load => [load.id, load.element, String(load.edge), load.tx.toExponential(4), load.ty.toExponential(4)]) },
    { title: "Element body-force densities", columns: ["ID", "Element", "BX (N/m³)", "BY (N/m³)"], rows: (model.bodyForces ?? []).map(load => [load.id, load.element, load.bx.toExponential(4), load.by.toExponential(4)]) },
    ...(meshQuality ? [{ title: "CST mesh quality", columns: ["Element", "Area (m²)", "Min angle (deg)", "Max angle (deg)", "Quality q", "Aspect ratio", "Flagged"], rows: meshQuality.elements.map(element => [element.elementId, element.area.toExponential(4), element.minimumAngleDegrees.toFixed(3), element.maximumAngleDegrees.toFixed(3), element.quality.toFixed(5), element.aspectRatio.toFixed(5), String(element.minimumAngleDegrees < 15 || element.quality < 0.15)]) }] : []),
    ...(benchmarkReport ? [{ title: "Kirsch analytical comparison", columns: ["Element", "Sample radius (m)", "FEM hoop stress (MPa)", "Kirsch hoop stress (MPa)", "Relative difference"], rows: [[benchmarkReport.evaluation.elementId, benchmarkReport.evaluation.radiusAtSample.toFixed(5), (benchmarkReport.evaluation.finiteElementHoopStress / 1e6).toFixed(5), (benchmarkReport.evaluation.kirschHoopStress / 1e6).toFixed(5), (benchmarkReport.evaluation.relativeError * 100).toFixed(3) + "%"]] }] : []),
    ...(benchmarkStudy ? [{ title: "Kirsch mesh refinement study", columns: ["Mesh", "Nodes", "DOFs", "Sample radius (m)", "Samples", "RMS error", "Maximum error"], rows: benchmarkStudy.map(row => [`${row.circumferentialDivisions} × ${row.radialDivisions}`, String(row.nodes), String(row.dofs), row.sampleRadius.toFixed(4), String(row.sampleCount), (row.rmsRelativeError * 100).toFixed(3) + "%", (row.maximumRelativeError * 100).toFixed(3) + "%"]) }] : []),
    ...(continuumPostprocessView ? [{
      title: "Raw CST centroid integration-point states (Solver Contract v1)",
      columns: ["Element", "Point", "X (m)", "Y (m)", "det J", "SX (Pa)", "SY (Pa)", "TXY (Pa)", "EX", "EY", "GAMMA XY", "VON MISES (Pa)"],
      rows: continuumPostprocessView.elements.flatMap(element => element.integrationPoints.map(point => [
        element.id, String(point.index + 1), point.position?.x.toExponential(5) ?? "—", point.position?.y.toExponential(5) ?? "—",
        point.jacobianDeterminant?.toExponential(5) ?? "—", point.stress?.xx.toExponential(5) ?? "—", point.stress?.yy.toExponential(5) ?? "—",
        point.stress?.xy.toExponential(5) ?? "—", point.strain?.xx.toExponential(5) ?? "—", point.strain?.yy.toExponential(5) ?? "—",
        point.strain?.xy.toExponential(5) ?? "—", point.equivalentStress?.toExponential(5) ?? "—"
      ]))
    }] : [])
  ] : [];

  return (
    <main className="app continuum-app">
      <header>
        <div className="brand"><Activity /><div><b>CIVIL</b><small>ENGINEERING SOLVER</small></div></div>
        <div className="header-actions">
          <button className="header-button" onClick={onBack}><ArrowLeft size={14} /> Truss workspace</button>
          <input className="project-name-input" aria-label="Project name" value={projectName} onChange={event => setProjectName(event.target.value)} />
          <button className="header-button" onClick={startNewProject}><Plus size={14} /> New</button>
          <button className="header-button" onClick={saveLocally}><Save size={14} /> Save</button>
          {result && <button className="header-button" onClick={() => window.print()}><FileText size={14} /> Print / Save PDF</button>}
          <select className="saved-project-select" aria-label="Open saved continuum project" value={savedProjectSelection} onChange={event => { const id = event.target.value; setSavedProjectSelection(""); void openSavedProject(id); }}><option value="">Open local project…</option>{savedProjects.map(project => <option key={project.metadata.id} value={project.metadata.id}>{project.metadata.name}</option>)}</select>
          <button className="header-button" onClick={exportProject}><Download size={14} /> Export</button>
          <button className="header-button" onClick={() => fileInput.current?.click()}><Upload size={14} /> Import</button>
          <input ref={fileInput} className="hidden-file" type="file" accept=".cesproj,application/json" onChange={importProject} />
        </div>
      </header>
      <div className="main continuum-main">
        <div className="heading">
          <div><label>CONTINUUM FEM / WORKSPACE 02</label><h1>2D {formulation === "plane-stress" ? "Plane-Stress" : "Plane-Strain"} Model</h1><p>Three-node constant-strain triangles · Linear isotropic elasticity · SI units</p></div>
          <div className="heading-actions"><span className="tag">{formulation.toUpperCase()} · CST</span><button className="small-action benchmark-button" disabled={isSolving || formulation !== "plane-stress"} onClick={runKirschBenchmark}>Run dense Kirsch benchmark</button><button className="small-action benchmark-button" disabled={isSolving || formulation !== "plane-stress"} onClick={runSparseKirschBenchmark}>Run sparse Kirsch benchmark</button><button className="small-action benchmark-button" disabled={isSolving || formulation !== "plane-stress"} onClick={runKirschStudy}>Run 3-mesh comparison</button><button className="small-action benchmark-button" disabled={isSolving || formulation !== "plane-stress"} onClick={runRecoveryStudy}>Run recovery study</button></div>
        </div>
        {notice && <div className="notice">{notice}</div>}
        {recoveryStudy && <article className="panel results"><div className="panel-title"><div><label>STRESS RECOVERY VERIFICATION</label><h2>CST · Kirsch fixed-ring comparison</h2></div><small className="success">COMPLETED</small></div><p className="hint">Same physical sample ring and analytical Kirsch reference across mesh resolutions. RMS relative errors are reported independently; nodal averaging is not assumed to improve every result.</p><div className="result-table continuum-result-table"><div className="result-head"><span>MESH θ × r</span><span>NODES</span><span>ELEMENTS</span><span>RAW RMS</span><span>AVERAGED RMS</span><span>MAX SMOOTHING · MPa</span></div>{recoveryStudy.map((row,index)=><div className="result-row" key={index}><strong>{row.circumferentialDivisions} × {row.radialDivisions}</strong><span>{row.nodes}</span><span>{row.elements}</span><span>{(row.rawElementRmsRelativeError*100).toFixed(3)}%</span><span>{(row.averagedNodalRmsRelativeError*100).toFixed(3)}%</span><span>{(row.maxSmoothingDeltaPa/1e6).toFixed(3)}</span></div>)}</div><p className="disclaimer">DIAGNOSTIC COMPARISON · FIXED PHYSICAL SAMPLE LOCATIONS · NOT AN ERROR ESTIMATOR OR CERTIFICATION</p></article>}
        <article className="panel model-panel">
          <div className="panel-title"><div><label>01 / CONTINUUM MESH</label><h2>Geometry and element connectivity</h2></div><small>2D TRIANGULAR MESH · SCHEMATIC</small></div>
          <div className="contour-controls"><label>RESULT FIELD<select value={contourField} onChange={event => setContourField(event.target.value as CSTContourField)}>{CST_CONTOUR_FIELDS.map(field => <option key={field.value} value={field.value}>{field.label}</option>)}</select></label><label>STRESS RECOVERY<select value={contourRecoveryMethod} onChange={event => setContourRecoveryMethod(event.target.value as "element"|"averaged")}><option value="element">Element-constant</option><option value="averaged">Material-region nodal average</option></select></label><label className="deformed-toggle"><input type="checkbox" checked={showDeformed} disabled={!result} onChange={event => setShowDeformed(event.target.checked)} /> Deformed shape (auto scale)</label></div>
          <ContinuumViewport model={model} result={result} field={contourField} showDeformed={showDeformed} recovery={stressRecoveryState.recovery} recoveryMethod={contourRecoveryMethod} />
          <div className={`mesh-quality-line ${meshQuality && meshQuality.poorElementCount > 0 ? "quality-warning" : "quality-ok"}`}>{meshQuality ? `MESH QUALITY · ${meshQuality.elementCount} CST ELEMENTS · MIN q = ${meshQuality.minimumQuality.toFixed(3)} · MIN ANGLE = ${meshQuality.minimumAngleDegrees.toFixed(1)}° · MAX AR = ${meshQuality.maximumAspectRatio.toFixed(2)} · POOR ELEMENTS = ${meshQuality.poorElementCount}` : "MESH QUALITY · UNAVAILABLE — CHECK ELEMENT CONNECTIVITY AND GEOMETRY"}</div>
          <div className="legend"><span>△ CST element</span><span>● Node</span><span>→ Nodal load</span><span>⇢ Edge traction</span><span>↓ Body force</span><span>▧ Prescribed displacement</span><span>Contour: nodal-linear or element-constant</span></div>
        </article>

        {result && <StressJumpPanel diagnostic={stressJumpState.diagnostic} error={stressJumpState.error} />}
        {result && <StressRecoveryPanel recovery={stressRecoveryState.recovery} family="CST" />}
        {stressRecoveryState.error && <p className="error">{stressRecoveryState.error}</p>}

        {result && <article className="panel results cst-path-probe">
          <div className="panel-title"><div><label>RESULTS EXPLORER</label><h2>CST path probe · {pathDefinition.label}</h2></div><small className="success">{pathSampleCount} SAMPLES</small></div>
          <p className="hint">Define a polyline, circular arc or cubic Bézier curve in model coordinates (m). Curves are adaptively approximated and sampled along cumulative arc length. Choose element-constant CST results or material-region nodal averages; samples outside the mesh are shown as gaps.</p>
          <div className="mesh-generator-controls">
            <label>PATH RESULT FIELD<select value={pathField} onChange={event => setPathField(event.target.value as CSTContourField)}>{CST_CONTOUR_FIELDS.map(field => <option key={field.value} value={field.value}>{field.label}</option>)}</select></label>
            <label>STRESS RECOVERY<select value={pathRecoveryMethod} onChange={event => setPathRecoveryMethod(event.target.value as "element"|"averaged")}><option value="element">Element-constant stress</option><option value="averaged">Material-region nodal average</option></select></label>
            <label>PATH GEOMETRY<select value={pathType} onChange={event => setPathType(event.target.value as "polyline" | "arc" | "bezier")}><option value="polyline">Polyline</option><option value="arc">Circular arc</option><option value="bezier">Cubic Bézier</option></select></label>
            {pathType !== "arc" && <>
              <label>START X · m<NumberInput ariaLabel="CST path start X in metres" value={pathStartX} onChange={setPathStartX} /></label>
              <label>START Y · m<NumberInput ariaLabel="CST path start Y in metres" value={pathStartY} onChange={setPathStartY} /></label>
              <label>END X · m<NumberInput ariaLabel="CST path end X in metres" value={pathEndX} onChange={setPathEndX} /></label>
              <label>END Y · m<NumberInput ariaLabel="CST path end Y in metres" value={pathEndY} onChange={setPathEndY} /></label>
            </>}
            {pathType === "arc" && <>
              <label>ARC CENTER X · m<NumberInput ariaLabel="CST arc center X" value={arcCenterX} onChange={setArcCenterX} /></label>
              <label>ARC CENTER Y · m<NumberInput ariaLabel="CST arc center Y" value={arcCenterY} onChange={setArcCenterY} /></label>
              <label>ARC RADIUS · m<input aria-label="CST arc radius" type="number" min="0.0000001" step="any" value={arcRadius} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value) && value > 0) setArcRadius(value); }} /></label>
              <label>START ANGLE · rad<NumberInput ariaLabel="CST arc start angle radians" value={arcStartAngle} onChange={setArcStartAngle} /></label>
              <label>END ANGLE · rad<NumberInput ariaLabel="CST arc end angle radians" value={arcEndAngle} onChange={setArcEndAngle} /></label>
              <label>ARC DIRECTION<select value={arcClockwise ? "clockwise" : "counterclockwise"} onChange={event => setArcClockwise(event.target.value === "clockwise")}><option value="counterclockwise">Counter-clockwise</option><option value="clockwise">Clockwise</option></select></label>
            </>}
            {pathType === "bezier" && <>
              <label>CONTROL 1 X · m<NumberInput ariaLabel="CST Bezier control 1 X" value={bezierControl1X} onChange={setBezierControl1X} /></label>
              <label>CONTROL 1 Y · m<NumberInput ariaLabel="CST Bezier control 1 Y" value={bezierControl1Y} onChange={setBezierControl1Y} /></label>
              <label>CONTROL 2 X · m<NumberInput ariaLabel="CST Bezier control 2 X" value={bezierControl2X} onChange={setBezierControl2X} /></label>
              <label>CONTROL 2 Y · m<NumberInput ariaLabel="CST Bezier control 2 Y" value={bezierControl2Y} onChange={setBezierControl2Y} /></label>
            </>}
            <label>NUMBER OF SAMPLES<input aria-label="CST path sample count" type="number" min={2} max={1001} step={1} value={pathSampleCount} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value)) setPathSampleCount(Math.max(2, Math.min(1001, Math.round(value)))); }} /></label>
            <div className="multi-field-selection">
              <strong>MULTI-FIELD COMPARISON · INDEPENDENT AXES</strong>
              <div className="multi-field-options">
                {CST_CONTOUR_FIELDS.map(field => <label key={field.value}>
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
              <label>PATH B START X · m<input aria-label="CST comparison path start X" type="number" step="any" value={comparisonStartX} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonStartX(event.currentTarget.valueAsNumber)} /></label>
              <label>PATH B START Y · m<input aria-label="CST comparison path start Y" type="number" step="any" value={comparisonStartY} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonStartY(event.currentTarget.valueAsNumber)} /></label>
              <label>PATH B END X · m<input aria-label="CST comparison path end X" type="number" step="any" value={comparisonEndX} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonEndX(event.currentTarget.valueAsNumber)} /></label>
              <label>PATH B END Y · m<input aria-label="CST comparison path end Y" type="number" step="any" value={comparisonEndY} onChange={event => Number.isFinite(event.currentTarget.valueAsNumber) && setComparisonEndY(event.currentTarget.valueAsNumber)} /></label>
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
            <svg viewBox="0 0 640 190" role="img" aria-label={`CST ${pathDefinition.label} along a polyline path`}>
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
<text x="42" y="179" fill="currentColor" fontSize="10">0.000 m</text>
              <text x="620" y="179" fill="currentColor" fontSize="10" textAnchor="end">{chartDistanceMax.toFixed(3)} m</text>
            </svg>
            <p className="hint">{pathProbe.insideCount} points inside mesh · {pathProbe.outsideCount} outside · {pathProbe.recovery === "nodal-linear" ? "Displacement: linear barycentric interpolation of nodal DOFs." : "Stress/strain: element-constant CST values; discontinuities across element boundaries are preserved, with no nodal averaging."}</p>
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
            <label>SELECT SAMPLE<input aria-label="Select CST path sample" type="range" min={0} max={Math.max(0, pathProbe.samples.length - 1)} step={1} value={Math.min(selectedPathSampleIndex, pathProbe.samples.length - 1)} onChange={event => setSelectedPathSampleIndex(Number(event.currentTarget.value))} /></label>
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
          {pathProbe && !pathLimits && <div className="empty">The selected path does not intersect the current CST mesh.</div>}
        </article>}
        <article className="panel mesh-generator-panel">
          <div className="panel-title"><div><label>02 / MESH GENERATION</label><h2>Structured rectangular CST mesh</h2></div><small>2 TRIANGLES / CELL</small></div>
          <div className="mesh-generator-controls">
            <label>WIDTH · m<NumberInput ariaLabel="Rectangle mesh width in metres" min={0} value={meshWidth} onChange={setMeshWidth} /></label>
            <label>HEIGHT · m<NumberInput ariaLabel="Rectangle mesh height in metres" min={0} value={meshHeight} onChange={setMeshHeight} /></label>
            <label>DIVISIONS X<NumberInput ariaLabel="Rectangle mesh divisions in X" min={1} value={meshDivisionsX} onChange={setMeshDivisionsX} /></label>
            <label>DIVISIONS Y<NumberInput ariaLabel="Rectangle mesh divisions in Y" min={1} value={meshDivisionsY} onChange={setMeshDivisionsY} /></label>
            <label>MATERIAL<select className="compact-number" aria-label="Material assigned to generated mesh" value={model.materials.some(material => material.id === meshMaterialId) ? meshMaterialId : (model.materials[0]?.id ?? "")} onChange={event => setMeshMaterialId(event.target.value)}>{model.materials.map(material => <option key={material.id} value={material.id}>{material.id}</option>)}</select></label>
            {confirmRectangleReplacement ? <>
              <button className="small-action" onClick={applyRectangleMeshReplacement}>Confirm replacement</button>
              <button className="small-action" onClick={() => setConfirmRectangleReplacement(false)}>Cancel</button>
            </> : <button className="small-action" onClick={generateRectangleMesh}>Replace with rectangle mesh</button>}
          </div>
          <p className="hint">Uniform axis-aligned mesh · {(meshDivisionsX + 1) * (meshDivisionsY + 1)} nodes · {2 * meshDivisionsX * meshDivisionsY} CST triangles. This operation replaces the current geometry and clears loads/supports; materials are retained. Re-apply boundary conditions before solving.</p>
        </article>

        <article className="panel mesh-generator-panel">
          <div className="panel-title"><div><label>03 / NON-RECTANGULAR GEOMETRY</label><h2>Simple polygon → CST mesh</h2></div><small>CONCAVE POLYGONS</small></div>
          <label style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginBottom: "8px" }}>ORDERED BOUNDARY VERTICES · x,y IN METRES · ONE VERTEX PER LINE</label>
          <textarea aria-label="Polygon boundary vertices" value={polygonCoordinates} onChange={event => setPolygonCoordinates(event.target.value)} rows={6} spellCheck={false} style={{ width: "100%", resize: "vertical", padding: "12px", borderRadius: "8px", border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontFamily: "monospace", fontSize: "13px", lineHeight: 1.6 }} />
          <div className="mesh-generator-controls" style={{ marginTop: "12px" }}>
            <label>UNIFORM REFINEMENT<select className="compact-number" aria-label="Polygon uniform refinement levels" value={polygonRefinement} onChange={event => setPolygonRefinement(Number(event.target.value))}>{[0,1,2,3,4,5].map(level => <option key={level} value={level}>{level} {level === 1 ? "level" : "levels"}</option>)}</select></label>
            <label>MATERIAL<select className="compact-number" aria-label="Material assigned to polygon mesh" value={model.materials.some(material => material.id === meshMaterialId) ? meshMaterialId : (model.materials[0]?.id ?? "")} onChange={event => setMeshMaterialId(event.target.value)}>{model.materials.map(material => <option key={material.id} value={material.id}>{material.id}</option>)}</select></label>
            <button className="small-action" onClick={generatePolygonMesh}>Generate polygon CST mesh</button>
          </div>
          <p className="hint">Ear-clipping triangulation supports simple convex and concave polygons. Uniform midpoint refinement is conforming and shares edge nodes. Self-intersections and degenerate profiles are rejected. Holes, curved CAD boundaries and automatic local sizing are not supported yet. This operation replaces the current geometry and clears loads/supports; materials are retained.</p>
        </article>

        <div className="editor-grid">
          <article className="panel editor-panel">
            <div className="panel-title"><div><label>04 / GEOMETRY</label><h2>Nodes · coordinates in m</h2></div><button className="small-action" onClick={addNode}><Plus size={13} /> Add node</button></div>
            <div className="editor-table">
              <div className="table-head node-row"><span>ID</span><span>X · m</span><span>Y · m</span><span /></div>
              {model.nodes.map(node => <div className="table-row node-row" key={node.id}>
                <strong>{node.id}</strong>
                <NumberInput ariaLabel={`${node.id} x coordinate`} value={node.x} onChange={x => updateNode(node.id, { x })} />
                <NumberInput ariaLabel={`${node.id} y coordinate`} value={node.y} onChange={y => updateNode(node.id, { y })} />
                <button className="icon-action danger" aria-label={`Delete node ${node.id}`} onClick={() => removeNode(node.id)}><Trash2 size={13} /></button>
              </div>)}
            </div>
          </article>

          <article className="panel editor-panel">
            <div className="panel-title"><div><label>05 / ELEMENTS</label><h2>CST triangular elements</h2></div><button className="small-action" disabled={model.nodes.length < 3 || !model.materials.length} onClick={addElement}><Plus size={13} /> Add element</button></div>
            <div className="member-list">
              {model.elements.map(element => <div className="member-card" key={element.id}>
                <div className="member-card-head"><strong>{element.id}</strong><div className="member-connect">
                  {([0, 1, 2] as const).map(index => <select key={index} aria-label={`${element.id} node ${index + 1}`} value={element.nodes[index]} onChange={event => {
                    const nodes = [...element.nodes] as [string, string, string]; nodes[index] = event.target.value;
                    updateElement(element.id, { nodes });
                  }}>{model.nodes.map(node => <option key={node.id} value={node.id}>{node.id}</option>)}</select>)}
                </div><button className="icon-action danger" aria-label={`Delete element ${element.id}`} onClick={() => removeElement(element.id)}><Trash2 size={13} /></button></div>
                <div className="member-props"><label>Material<select className="compact-number" value={element.material} onChange={event => updateElement(element.id, { material: event.target.value })}>{model.materials.map(material => <option key={material.id} value={material.id}>{material.id}</option>)}</select></label></div>
                {result && result.elements[element.id] && <div className="member-result">A = {result.elements[element.id].area.toExponential(3)} m² · σᵥₘ = {(result.elements[element.id].vonMises / 1e6).toFixed(3)} MPa</div>}
              </div>)}
              {!model.elements.length && <p className="table-empty">Add three nodes and a material to define a CST element.</p>}
            </div>
          </article>

          <article className="panel editor-panel">
            <div className="panel-title"><div><label>06 / MATERIALS</label><h2>Isotropic linear elasticity</h2></div><button className="small-action" onClick={addMaterial}><Plus size={13} /> Add material</button></div>
            <div className="member-list">
              {model.materials.map(material => <div className="member-card" key={material.id}>
                <div className="member-card-head"><strong>{material.id}</strong><button className="icon-action danger" aria-label={`Delete material ${material.id}`} onClick={() => commit({ ...model, materials: model.materials.filter(item => item.id !== material.id) })}><Trash2 size={13} /></button></div>
                <div className="member-props">
                  <label>E · GPa<NumberInput ariaLabel={`${material.id} Young modulus in GPa`} value={material.E / 1e9} min={0} onChange={v => updateMaterial(material.id, { E: v * 1e9 })} /></label>
                  <label>Poisson ν<NumberInput ariaLabel={`${material.id} Poisson ratio`} value={material.nu} onChange={nu => updateMaterial(material.id, { nu })} /></label>
                  <label>Thickness · mm<NumberInput ariaLabel={`${material.id} thickness in millimetres`} value={material.thickness * 1000} min={0} onChange={v => updateMaterial(material.id, { thickness: v / 1000 })} /></label>
                </div>
              </div>)}
              {!model.materials.length && <p className="table-empty">Add a material before assigning elements.</p>}
            </div>
          </article>

          <article className="panel editor-panel">
            <div className="panel-title"><div><label>07 / BOUNDARY CONDITIONS</label><h2>Prescribed nodal displacements</h2></div></div>
            <div className="editor-table">
              <div className="table-head support-row"><span>NODE</span><span>UX · mm</span><span>UY · mm</span><span /></div>
              {model.nodes.map(node => {
                const support = model.supports.find(item => item.node === node.id);
                return <div className="table-row support-row" key={node.id}>
                  <strong>{node.id}</strong>
                  <label className="prescribed-cell"><input type="checkbox" aria-label={`Prescribe UX at ${node.id}`} checked={support?.ux !== null && support?.ux !== undefined} onChange={event => toggleSupport(node.id, "ux", event.target.checked)} /><NumberInput ariaLabel={`${node.id} prescribed UX in mm`} value={(support?.ux ?? 0) * 1000} disabled={support?.ux === null || support?.ux === undefined} onChange={value => updatePrescribedDisplacement(node.id, "ux", value)} /></label>
                  <label className="prescribed-cell"><input type="checkbox" aria-label={`Prescribe UY at ${node.id}`} checked={support?.uy !== null && support?.uy !== undefined} onChange={event => toggleSupport(node.id, "uy", event.target.checked)} /><NumberInput ariaLabel={`${node.id} prescribed UY in mm`} value={(support?.uy ?? 0) * 1000} disabled={support?.uy === null || support?.uy === undefined} onChange={value => updatePrescribedDisplacement(node.id, "uy", value)} /></label>
                  <span />
                </div>;
              })}
            </div>
            <p className="hint">Tick a degree of freedom to prescribe it. Enter displacement in millimetres; positive and negative values are supported and stored internally in metres.</p>
          </article>

          <article className="panel editor-panel">
            <div className="panel-title"><div><label>08 / LOADING</label><h2>Nodal forces · N</h2></div><button className="small-action" disabled={!model.nodes.length} onClick={addLoad}><Plus size={13} /> Add load</button></div>
            <div className="editor-table">
              <div className="table-head load-row"><span>NODE</span><span>FX · N</span><span>FY · N</span><span /></div>
              {model.loads.map((load, index) => <div className="table-row load-row" key={index}>
                <select aria-label={`Load ${index + 1} node`} value={load.node} onChange={event => updateLoad(index, { node: event.target.value })}>{model.nodes.map(node => <option key={node.id} value={node.id}>{node.id}</option>)}</select>
                <NumberInput ariaLabel={`Load ${index + 1} horizontal force`} value={load.fx} onChange={fx => updateLoad(index, { fx })} />
                <NumberInput ariaLabel={`Load ${index + 1} vertical force`} value={load.fy} onChange={fy => updateLoad(index, { fy })} />
                <button className="icon-action danger" aria-label={`Delete load ${index + 1}`} onClick={() => commit({ ...model, loads: model.loads.filter((_, i) => i !== index) })}><Trash2 size={13} /></button>
              </div>)}
            </div>
          </article>

          <article className="panel editor-panel">
            <div className="panel-title"><div><label>09 / EDGE LOADING</label><h2>Constant edge traction · MPa</h2></div><button className="small-action" disabled={!model.elements.length} onClick={addEdgeTraction}><Plus size={13} /> Add traction</button></div>
            <div className="member-list">
              {(model.edgeTractions ?? []).map(traction => <div className="member-card" key={traction.id}>
                <div className="member-card-head"><strong>{traction.id}</strong><select className="compact-number" aria-label={`${traction.id} target element`} value={traction.element} onChange={event => updateEdgeTraction(traction.id, { element: event.target.value })}>{model.elements.map(element => <option key={element.id} value={element.id}>{element.id}</option>)}</select><button className="icon-action danger" aria-label={`Delete edge traction ${traction.id}`} onClick={() => commit({ ...model, edgeTractions: (model.edgeTractions ?? []).filter(item => item.id !== traction.id) })}><Trash2 size={13} /></button></div>
                <div className="member-props traction-props">
                  <label>EDGE<select className="compact-number" value={traction.edge} onChange={event => updateEdgeTraction(traction.id, { edge: Number(event.target.value) as 0 | 1 | 2 })}>{([0,1,2] as const).map(edge => <option key={edge} value={edge}>{edge}: {model.elements.find(element => element.id === traction.element)?.nodes[edge]}–{model.elements.find(element => element.id === traction.element)?.nodes[(edge+1)%3]}</option>)}</select></label>
                  <label>TX · MPa<NumberInput ariaLabel={`${traction.id} global X traction in MPa`} value={traction.tx / 1e6} onChange={value => updateEdgeTraction(traction.id, { tx: value * 1e6 })} /></label>
                  <label>TY · MPa<NumberInput ariaLabel={`${traction.id} global Y traction in MPa`} value={traction.ty / 1e6} onChange={value => updateEdgeTraction(traction.id, { ty: value * 1e6 })} /></label>
                </div>
                <div className="member-result">Uniform global traction · consistent nodal integration · thickness-weighted</div>
              </div>)}
              {!(model.edgeTractions ?? []).length && <p className="table-empty">No edge tractions defined. Traction components are global X/Y values in MPa.</p>}
            </div>
          </article>
          <article className="panel editor-panel">
            <div className="panel-title"><div><label>10 / BODY FORCE</label><h2>Element body-force density · kN/m³</h2></div><button className="small-action" disabled={!model.elements.length} onClick={addBodyForce}><Plus size={13} /> Add body force</button></div>
            <div className="member-list">
              {(model.bodyForces ?? []).map(force => <div className="member-card" key={force.id}>
                <div className="member-card-head"><strong>{force.id}</strong><select className="compact-number" aria-label={`${force.id} target element`} value={force.element} onChange={event => updateBodyForce(force.id, { element: event.target.value })}>{model.elements.map(element => <option key={element.id} value={element.id}>{element.id}</option>)}</select><button className="icon-action danger" aria-label={`Delete body force ${force.id}`} onClick={() => commit({ ...model, bodyForces: (model.bodyForces ?? []).filter(item => item.id !== force.id) })}><Trash2 size={13} /></button></div>
                <div className="member-props bodyforce-props">
                  <label>BX · kN/m³<NumberInput ariaLabel={`${force.id} body force X density in kN per cubic metre`} value={force.bx / 1000} onChange={value => updateBodyForce(force.id, { bx: value * 1000 })} /></label>
                  <label>BY · kN/m³<NumberInput ariaLabel={`${force.id} body force Y density in kN per cubic metre`} value={force.by / 1000} onChange={value => updateBodyForce(force.id, { by: value * 1000 })} /></label>
                </div>
                <div className="member-result">Uniform body-force density · integrated over element area × thickness</div>
              </div>)}
              {!(model.bodyForces ?? []).length && <p className="table-empty">No element body forces defined. Values are global X/Y force densities.</p>}
            </div>
          </article>

        </div>

        <article className="panel setup-panel">
          <div className="analysis-controls">
            <div><label>11 / SOLUTION SETUP</label><h2>Linear static · {formulation}</h2><p>CST constant-strain triangle · 2 translational DOFs per node · background Web Worker</p><label className="solver-select">FORMULATION<select value={formulation} disabled={isSolving} onChange={event => updateFormulation(event.target.value as CSTFormulation)}><option value="plane-stress">Plane stress</option><option value="plane-strain">Plane strain</option></select></label><label className="solver-select">LINEAR SOLVER<select value={solverMethod} disabled={isSolving} onChange={event => setSolverMethod(event.target.value as SolverMethod)}><option value="dense">Dense direct · maximum 300 DOFs</option><option value="sparse">Sparse Jacobi-PCG · maximum 10,000 DOFs</option></select></label></div>
            <button className="solve-button" disabled={isSolving || !allowExperimental} onClick={solve}><Play size={15} fill="currentColor" /> {isSolving ? "SOLVING..." : result ? "RE-RUN ANALYSIS" : "SOLVE MODEL"}</button>
          </div>
          <SolverCapabilityGate
            analysis={{ type: "linear-static", elementFamily: "cst-2d", formulation }}
            engineId="typescript-fem-continuum"
            engineLabel="TypeScript continuum solver"
            engineExperimental
            allowExperimental={allowExperimental}
            onAllowExperimentalChange={setAllowExperimental}
            disabled={isSolving}
          />
          <p className="hint">SI internal units · Dense direct: 300 DOFs. Sparse Jacobi-PCG: 10,000 DOFs with an explicit convergence check. Heavy calculations run in a Web Worker. {formulation === "plane-strain" ? "Out-of-plane strain is zero and σz is recovered for 3D von Mises stress." : "Out-of-plane stress σz is zero."} Element strains/stresses remain constant within each CST triangle; no nodal stress averaging is applied.</p>
          {formulation === "plane-strain" && model.materials.some(material => material.nu >= 0.45) && <p className="hint">Near-incompressibility caution (ν ≥ 0.45 is a screening heuristic): the current CST plane-strain element has no mixed-pressure or B-bar formulation and may volumetrically lock as ν approaches 0.5. Perform mesh-convergence and compare against an appropriate reference before relying on displacements or stresses.</p>}
        </article>

        <article className="panel results">
          <div className="panel-title"><div><label>12 / FEM SOLVER OUTPUT</label><h2>Continuum solution summary</h2></div><small className={result ? "success" : "waiting"}>{result ? "SOLVED" : "AWAITING SOLUTION"}</small></div>
          {sparseSolverInfo && <div className="solver-info">SPARSE PCG · {sparseSolverInfo.iterations} ITERATIONS · RELATIVE RESIDUAL {sparseSolverInfo.relativeResidual.toExponential(2)}</div>}
          {benchmarkStudy && <div className="benchmark-study"><div className="study-heading"><label>KIRSCH MESH REFINEMENT STUDY</label><span>Hoop stress sampled at 16 common physical points on r = 1.25 m</span></div><div className="study-table"><div className="study-row study-head"><span>MESH Nθ × Nr</span><span>NODES / DOF</span><span>r · m</span><span>POINTS</span><span>RMS ERROR</span><span>MAX ERROR</span></div>{benchmarkStudy.map(row => <div className="study-row" key={`${row.circumferentialDivisions}-${row.radialDivisions}`}><strong>{row.circumferentialDivisions} × {row.radialDivisions}</strong><span>{row.nodes} / {row.dofs}</span><span>{row.sampleRadius.toFixed(4)}</span><span>{row.sampleCount}</span><span>{(row.rmsRelativeError * 100).toFixed(2)}%</span><span>{(row.maximumRelativeError * 100).toFixed(2)}%</span></div>)}</div><p>Different meshes sample the analytical field at different centroids. This table is a diagnostic trend, not a formal energy-norm or Richardson-extrapolation convergence proof. The reported metrics are sampled ring RMS and maximum relative errors, not an energy-norm convergence proof.</p></div>}
          {benchmarkReport && <div className="benchmark-report"><div><label>KIRSCH REFERENCE · FIRST ELEMENT CENTROID</label><strong>{(benchmarkReport.evaluation.finiteElementHoopStress / 1e6).toFixed(4)} MPa <small>FEM hoop stress</small></strong></div><div><label>ANALYTICAL REFERENCE</label><strong>{(benchmarkReport.evaluation.kirschHoopStress / 1e6).toFixed(4)} MPa <small>Kirsch hoop stress</small></strong></div><div><label>RELATIVE DIFFERENCE</label><strong>{(benchmarkReport.evaluation.relativeError * 100).toFixed(2)}% <small>at r = {benchmarkReport.evaluation.radiusAtSample.toFixed(3)} m</small></strong></div><p>Sample element {benchmarkReport.evaluation.elementId}; centroid ({benchmarkReport.evaluation.centroid.x.toFixed(3)}, {benchmarkReport.evaluation.centroid.y.toFixed(3)}) m. This is a finite square plate with prescribed far-field displacement, compared with the infinite-plate Kirsch field at the same centroid; it is a benchmark diagnostic, not a certification result.</p></div>}
          {result ? <>
            <div className="metrics">
              <Metric label="MAX DISPLACEMENT" value={(maxDisplacement * 1000).toFixed(6)} unit="mm" />
              <Metric label="MAX ELEMENT VON MISES" value={(maxVonMises / 1e6).toFixed(4)} unit="MPa" />
              <Metric label="FREE-DOF RESIDUAL" value={result.freeDofResidual.toExponential(2)} unit="N" />
              <Metric label="FORCE BALANCE" value={result.forceBalance.resultant.toExponential(2)} unit="N" />
              <Metric label="MOMENT BALANCE" value={Math.abs(result.momentBalance.residual).toExponential(2)} unit="N·m" />
            </div>
            <div className="result-table continuum-result-table">
              <div className="result-head"><span>NODE</span><span>UX · mm</span><span>UY · mm</span><span>RX · N</span><span>RY · N</span></div>
              {model.nodes.map(node => <div className="result-row" key={node.id}><strong>{node.id}</strong><span>{(result.displacement[node.id].ux * 1000).toFixed(6)}</span><span>{(result.displacement[node.id].uy * 1000).toFixed(6)}</span><span>{result.reactions[node.id].rx.toFixed(3)}</span><span>{result.reactions[node.id].ry.toFixed(3)}</span></div>)}
            </div>
            <div className="result-table continuum-result-table continuum-stress-table">
              <div className="result-head"><span>ELEMENT</span><span>σX · MPa</span><span>σY · MPa</span><span>τXY · MPa</span><span>σZ · MPa</span><span>VON MISES · MPa</span></div>
              {model.elements.map(element => {
                const stress = result.elements[element.id].stress;
                return <div className="result-row" key={element.id}><strong>{element.id}</strong><span>{(stress.sx / 1e6).toFixed(4)}</span><span>{(stress.sy / 1e6).toFixed(4)}</span><span>{(stress.txy / 1e6).toFixed(4)}</span><span>{((stress.sz ?? 0) / 1e6).toFixed(4)}</span><span>{(result.elements[element.id].vonMises / 1e6).toFixed(4)}</span></div>;
              })}
            </div>
          </> : <div className="empty"><Activity /> Solve the continuum model to calculate displacement, element strain/stress and support reactions.</div>}
          {error && <p className="error">{error}</p>}
          <div className="disclaimer">EXPERIMENTAL FEM KERNEL <span>Linear isotropic {formulation} · 3-node CST · Not yet validated for safety-critical design</span></div>
        </article>
        <ContinuumRawResultsPanel view={continuumPostprocessView} />
        <footer>CIVIL ENGINEERING SOLVER <span>CONTINUUM FEM · EXPERIMENTAL</span></footer>
        {result && <EngineeringReport
          title={`2D ${formulation === "plane-stress" ? "Plane Stress" : "Plane Strain"} — Linear Static Analysis`}
          subtitle={formulation + " · Isotropic linear elasticity · Three-node constant-strain triangle (CST)"}
          generatedAt={new Date().toLocaleString()}
          summary={[
            model.nodes.length + " nodes · " + model.elements.length + " CST elements · " + model.materials.length + " materials",
            "Formulation: " + formulation,
            "Solver: " + (result.solver ? "Jacobi-preconditioned conjugate gradients · " + result.solver.iterations + " iterations · relative residual " + result.solver.relativeResidual.toExponential(3) : "dense direct"),
            "Maximum displacement: " + (maxDisplacement * 1000).toFixed(6) + " mm",
            "Maximum element von Mises stress: " + (maxVonMises / 1e6).toFixed(4) + " MPa",
            "Free-DOF residual: " + result.freeDofResidual.toExponential(3) + " N",
            "Global force-balance residual: " + result.forceBalance.resultant.toExponential(3) + " N",
            "Global moment-balance residual: " + Math.abs(result.momentBalance.residual).toExponential(3) + " N·m",
            meshQuality ? "Minimum mesh quality q: " + meshQuality.minimumQuality.toFixed(4) + " · maximum aspect ratio: " + meshQuality.maximumAspectRatio.toFixed(3) + " · flagged elements: " + meshQuality.poorElementCount : "Mesh quality: unavailable",
            ...(benchmarkReport ? ["Kirsch centroid comparison: FEM " + (benchmarkReport.evaluation.finiteElementHoopStress / 1e6).toFixed(4) + " MPa vs analytical " + (benchmarkReport.evaluation.kirschHoopStress / 1e6).toFixed(4) + " MPa"] : [])
          ]}
          tables={reportTables}
          notes={<ul><li>2D isotropic linear-elastic {formulation}; small displacement and small strain.</li><li>{formulation === "plane-strain" ? "Out-of-plane strain is constrained to zero; the recovered out-of-plane normal stress is included in the 3D von Mises stress." : "Out-of-plane stress is zero under the plane-stress assumption."}</li><li>Three-node CST triangles have constant strain and stress per element. No nodal stress averaging is used.</li><li>{formulation === "plane-strain" ? "CST plane strain may volumetrically lock near incompressibility; no mixed-pressure or B-bar CST formulation is implemented." : "This report uses the plane-stress constitutive assumption."}</li><li>Displacements are in metres, forces in newtons, stress in pascals, thickness in metres and body-force density in N/m³ internally.</li><li>Edge traction components are global Cartesian values. The user must ensure loaded element edges represent the intended boundary.</li><li>Mesh quality thresholds are diagnostic heuristics, not design-code acceptance criteria.</li></ul>}
        />}
      </div>
    </main>
  );
}

function NumberInput({ value, onChange, ariaLabel, min, disabled }: { value: number; onChange: (value: number) => void; ariaLabel: string; min?: number; disabled?: boolean }) {
  return <input className="compact-number" aria-label={ariaLabel} type="number" value={Number.isFinite(value) ? value : 0} min={min} step="any" disabled={disabled} onChange={event => onChange(event.currentTarget.value === "" ? 0 : event.currentTarget.valueAsNumber)} />;
}

function Metric({ label, value, unit }: { label: string; value: string; unit: string }) {
  return <div className="metric"><label>{label}</label><strong>{value}<small> {unit}</small></strong></div>;
}

function displayContourValue(value: number, field: CSTContourField): number {
  if (field === "ux" || field === "uy" || field === "displacement") return value * 1000;
  if (["sx", "sy", "sz", "txy", "principal1", "principal2", "vonMises"].includes(field)) return value / 1e6;
  if (["ex", "ey", "gammaXY"].includes(field)) return value * 1e6;
  return value;
}

function ContinuumViewport({
  model, result, field, showDeformed, recovery, recoveryMethod
}: {
  model: PlaneStressCSTModel;
  result: WorkspaceSolveResult | null;
  field: CSTContourField;
  showDeformed: boolean;
  recovery: import("./fem/stress-recovery").StressRecoveryResult | null;
  recoveryMethod: "element" | "averaged";
}) {
  const fieldDefinition = CST_CONTOUR_FIELDS.find(item => item.value === field)!;
  const contractView = useMemo(() => {
    if (!result?.contractModel || !result.contractEnvelope) return null;
    try { return createContinuumPostprocessView(result.contractModel, result.contractEnvelope); }
    catch { return null; }
  }, [result]);
  const xs = model.nodes.map(node => node.x), ys = model.nodes.map(node => node.y);
  const minX = Math.min(0, ...xs), maxX = Math.max(1, ...xs);
  const minY = Math.min(0, ...ys), maxY = Math.max(1, ...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-9);
  const scale = 220 / span;
  const amplification = result && showDeformed && result.maxDisplacement > 0
    ? 0.15 * span / result.maxDisplacement : 0;
  const originalPoint = (node: Node2D) => ({
    x: 320 + (node.x - (minX + maxX) / 2) * scale,
    y: 145 - (node.y - (minY + maxY) / 2) * scale
  });
  const point = (node: Node2D) => {
    const base = originalPoint(node);
    const displacement = result?.displacement[node.id];
    if (!displacement || amplification === 0) return base;
    return { x: base.x + displacement.ux * amplification * scale, y: base.y - displacement.uy * amplification * scale };
  };
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const nodalValues = result && fieldDefinition.location === "nodal"
    ? contractView
      ? Object.fromEntries(getContinuumNodalScalarValues(contractView, field as "ux" | "uy" | "displacement").map(item => [item.nodeId, item.value]))
      : getNodalContourValues(model, result, field as "ux" | "uy" | "displacement")
    : null;
  const recoveredValue = (state: import("./fem/stress-recovery").RecoveredContinuumState): number => {
    const { sx, sy, sz, txy } = state.stress;
    switch (field) {
      case "sx": return sx; case "sy": return sy; case "sz": return sz; case "txy": return txy;
      case "vonMises": return Math.sqrt(0.5*((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)+3*txy*txy);
      case "principal1": return (sx+sy)/2+Math.hypot((sx-sy)/2,txy);
      case "principal2": return (sx+sy)/2-Math.hypot((sx-sy)/2,txy);
      case "ex": return state.strain.ex; case "ey": return state.strain.ey; case "gammaXY": return state.strain.gammaXY;
      default: return 0;
    }
  };
  const recoveredByElementNode = new Map((recovery?.contributions ?? []).map(item =>
    [item.elementId+"::"+item.nodeId, recoveredValue(recoveryMethod==="averaged"?item.averagedState:item.elementState)]));
  const recoveredValues = result && recoveryMethod==="averaged" && fieldDefinition.location==="element"
    ? model.elements.flatMap(element=>element.nodes.map(nodeId=>recoveredByElementNode.get(element.id+"::"+nodeId) ?? 0)) : [];
  const elementValues = result && fieldDefinition.location === "element"
    ? contractView
      ? getContinuumElementSampleMeanScalars(contractView, field as Exclude<CSTContourField, "ux" | "uy" | "displacement">).map(item => item.value)
      : model.elements.map(element => getElementContourValue(result, element.id, field as Exclude<CSTContourField, "ux" | "uy" | "displacement">))
    : [];
  const allValues = nodalValues ? Object.values(nodalValues) : recoveredValues.length ? recoveredValues : elementValues;
  const range = result && allValues.length ? contourRange(allValues) : null;
  const bandCount = 12;

  return <div className="viewport continuum-viewport">
    <div className="gridbg" />
    <svg viewBox="0 0 640 290" role="img" aria-label={result ? `Finite element contour plot of ${fieldDefinition.label}` : "Schematic of the two-dimensional CST triangular finite-element mesh"}>
      <defs>
        <linearGradient id="cstContourGradient" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#285cbe" /><stop offset="25%" stopColor="#24aecf" /><stop offset="50%" stopColor="#4ab170" /><stop offset="75%" stopColor="#eec344" /><stop offset="100%" stopColor="#c63d37" />
        </linearGradient>
        <marker id="continuumLoadArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="#f2aa63" strokeWidth="1.2" /></marker>
        <marker id="cstTractionArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="#c3a5ed" strokeWidth="1.2" /></marker>
        <marker id="cstBodyForceArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="#80c6a7" strokeWidth="1.2" /></marker>
      </defs>
      {result && showDeformed && model.elements.map(element => {
        const nodes = element.nodes.map(id => nodeById.get(id)).filter((node): node is Node2D => Boolean(node));
        if (nodes.length !== 3) return null;
        const points = nodes.map(originalPoint);
        return <polygon key={`undeformed-${element.id}`} points={points.map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#a5b6c0" strokeOpacity=".35" strokeDasharray="4 4" strokeWidth="1.2" />;
      })}
      {model.elements.map((element, elementIndex) => {
        const nodes = element.nodes.map(id => nodeById.get(id));
        if (nodes.some(node => !node)) return null;
        const validNodes = nodes as Node2D[];
        const vertices = validNodes.map(node => {
          const p = point(node);
          return { ...p, value: nodalValues?.[node.id] ?? (recoveryMethod==="averaged" ? recoveredByElementNode.get(element.id+"::"+node.id) ?? 0 : 0) };
        });
        const outline = vertices.map(vertex => `${vertex.x},${vertex.y}`).join(" ");
        const elementNodalContour = Boolean(nodalValues) || (recoveryMethod==="averaged" && fieldDefinition.location==="element");
        const fills = result && range ? (elementNodalContour
          ? range.max === range.min
            ? <polygon points={outline} fill={contourColor(range.min, range)} />
            : Array.from({ length: bandCount }, (_, band) => {
              const low = range.min + (range.max - range.min) * band / bandCount;
              const high = range.min + (range.max - range.min) * (band + 1) / bandCount;
              const clipped = clipScalarPolygon(
                clipScalarPolygon(vertices, low, true), high, false
              );
              if (clipped.length < 3) return null;
              return <polygon key={band} points={clipped.map(vertex => `${vertex.x},${vertex.y}`).join(" ")} fill={contourColor((low + high) / 2, range)} />;
            })
          : <polygon points={outline} fill={contourColor(elementValues[elementIndex], range)} />) : <polygon points={outline} fill="#5ac0af" fillOpacity=".12" />;
        const center = vertices.reduce((sum, vertex) => ({ x: sum.x + vertex.x / 3, y: sum.y + vertex.y / 3 }), { x: 0, y: 0 });
        return <g key={element.id}>
          {fills}
          <polygon points={outline} fill="none" stroke="#d4e2e8" strokeOpacity=".75" strokeWidth="1.5" />
          <text x={center.x} y={center.y} fill="#f1f5f7" textAnchor="middle" fontSize="11" paintOrder="stroke" stroke="#172430" strokeWidth="3">{element.id}</text>
        </g>;
      })}
      {model.nodes.map(node => {
        const p = point(node);
        const support = model.supports.find(item => item.node === node.id);
        const load = model.loads.filter(item => item.node === node.id).reduce((sum, item) => ({ fx: sum.fx + item.fx, fy: sum.fy + item.fy }), { fx: 0, fy: 0 });
        const magnitude = Math.hypot(load.fx, load.fy), arrowScale = magnitude ? 36 / magnitude : 0;
        return <g key={node.id}>
          {support && (support.ux !== null || support.uy !== null) && <path d={`M ${p.x-11} ${p.y+16} l 22 0 l -11 12 z`} fill="none" stroke="#91a9b8" strokeWidth="2" />}
          <circle cx={p.x} cy={p.y} r="4" fill="#f2f5f7" stroke="#172430" strokeWidth="1" />
          <text x={p.x} y={p.y-10} fill="#f1f5f7" textAnchor="middle" fontSize="10" paintOrder="stroke" stroke="#172430" strokeWidth="3">{node.id}</text>
          {magnitude > 0 && <line x1={p.x} y1={p.y} x2={p.x+load.fx*arrowScale} y2={p.y-load.fy*arrowScale} stroke="#f2aa63" strokeWidth="2.2" markerEnd="url(#continuumLoadArrow)" />}
        </g>;
      })}
      {(model.bodyForces ?? []).map(force => {
        const element = model.elements.find(item => item.id === force.element);
        if (!element) return null;
        const vertices = element.nodes.map(id => nodeById.get(id)).filter((node): node is Node2D => Boolean(node));
        if (vertices.length !== 3) return null;
        const center = vertices.map(point).reduce((sum, p) => ({ x: sum.x + p.x / 3, y: sum.y + p.y / 3 }), { x: 0, y: 0 });
        const magnitude = Math.hypot(force.bx, force.by);
        const arrowScale = magnitude ? 22 / magnitude : 0;
        return <g key={force.id}>
          {magnitude > 0 && <line x1={center.x} y1={center.y} x2={center.x + force.bx * arrowScale} y2={center.y - force.by * arrowScale} stroke="#80c6a7" strokeWidth="2" markerEnd="url(#cstBodyForceArrow)" />}
        </g>;
      })}
      {(model.edgeTractions ?? []).map(traction => {
        const element = model.elements.find(item => item.id === traction.element);
        if (!element) return null;
        const edgePairs = [[0, 1], [1, 2], [2, 0]] as const;
        const [localA, localB] = edgePairs[traction.edge];
        const nodeA = nodeById.get(element.nodes[localA]), nodeB = nodeById.get(element.nodes[localB]);
        if (!nodeA || !nodeB) return null;
        const a = point(nodeA), b = point(nodeB);
        const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const magnitude = Math.hypot(traction.tx, traction.ty);
        const arrowScale = magnitude ? 28 / magnitude : 0;
        return <g key={traction.id}>
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c3a5ed" strokeWidth="3" strokeOpacity=".85" />
          {magnitude > 0 && <line x1={center.x} y1={center.y} x2={center.x + traction.tx * arrowScale} y2={center.y - traction.ty * arrowScale} stroke="#c3a5ed" strokeWidth="2.2" markerEnd="url(#cstTractionArrow)" />}
        </g>;
      })}
      {result && range && <>
        <text x="14" y="18" fill="#e7edf2" fontSize="10">{fieldDefinition.label.toUpperCase()} · {fieldDefinition.location === "nodal" ? "NODAL LINEAR INTERPOLATION" : "CONSTANT PER CST ELEMENT"}</text>
        <rect x="430" y="25" width="180" height="9" rx="2" fill="url(#cstContourGradient)" />
        <text x="430" y="47" fill="#e7edf2" fontSize="9" textAnchor="start">{displayContourValue(range.min, field).toFixed(3)} {fieldDefinition.unit}</text>
        <text x="610" y="47" fill="#e7edf2" fontSize="9" textAnchor="end">{displayContourValue(range.max, field).toFixed(3)} {fieldDefinition.unit}</text>
        {showDeformed && amplification > 0 && <text x="14" y="35" fill="#f2aa63" fontSize="9">DEFORMATION SCALE ×{amplification.toFixed(2)}</text>}
      </>}
      {!model.elements.length && <text x="320" y="145" fill="#8ca0ae" textAnchor="middle" fontSize="13">Define at least one triangular element</text>}
    </svg>
    <small>{result ? "RESULT CONTOUR · " + fieldDefinition.location.toUpperCase() + " FIELD" : "XY PLANE · MESH CONNECTIVITY · NOT TO SCALE"}</small>
  </div>;
}
