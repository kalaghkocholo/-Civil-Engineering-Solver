/** Versioned, solver-independent engineering document. Shared physical facts live only here. */
export const ENGINEERING_MODEL_FORMAT = "CIVIL_ENGINEERING_MODEL" as const;
export const ENGINEERING_MODEL_SCHEMA_VERSION = 2 as const;
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type Dimension = "length" | "area" | "force" | "pressure" | "volume-force-density" | "dimensionless";
export type Unit = "m" | "m2" | "N" | "Pa" | "N/m3" | "1" | "mm" | "cm" | "kN" | "kPa" | "MPa" | "GPa";
export type Quantity = { value: number; dimension: Dimension; unit: Unit };
const unitDimension: Record<Unit, Dimension> = { m: "length", mm: "length", cm: "length", m2: "area", N: "force", kN: "force", Pa: "pressure", kPa: "pressure", MPa: "pressure", GPa: "pressure", "N/m3": "volume-force-density", "1": "dimensionless" };
const toSI: Record<Unit, number> = { m: 1, mm: 0.001, cm: 0.01, m2: 1, N: 1, kN: 1000, Pa: 1, kPa: 1000, MPa: 1e6, GPa: 1e9, "N/m3": 1, "1": 1 };
export function quantityToSI(quantity: Quantity): number {
  if (!Number.isFinite(quantity.value) || unitDimension[quantity.unit] !== quantity.dimension) throw new Error("Quantity has a non-finite value or incompatible/unknown unit.");
  return quantity.value * toSI[quantity.unit];
}
export type LengthUnit = "m" | "mm" | "cm";
const lengthToSI: Record<LengthUnit, number> = { m: 1, mm: 0.001, cm: 0.01 };
export type CoordinateFrame = { id: string; role: "global" | "local"; dimension: 2 | 3; axes: "right-handed-cartesian"; lengthUnit: LengthUnit; parentFrameId?: string; /** Origin is expressed in parent units, or this frame's units for a global frame. */ origin: number[]; /** Rotation matrix, local vector to parent vector. */ orientation: number[][]; calibrated: boolean };
export type EngineeringPoint = { id: string; coordinates: number[]; frameId: string; source: "engineering" | "canvas" };
export type EngineeringGeometry = { id: string; kind: string; pointIds: string[]; frameId: string; materialId?: string; attributes?: Record<string, Quantity> };
export type EngineeringMaterial = { id: string; constitutiveModel: string; parameters: Record<string, Quantity> };
export type EngineeringAction = { id: string; kind: string; targetId: string; frameId: string; direction: number[]; signConvention: string; values: Record<string, Quantity>; dofs?: string[] };
export type EngineeringModelDocument = {
  format: typeof ENGINEERING_MODEL_FORMAT; schemaVersion: typeof ENGINEERING_MODEL_SCHEMA_VERSION; id: string;
  revision: { id: string; number: number; parentRevisionId?: string }; status: "draft" | "validated";
  coordinateFrames: CoordinateFrame[]; points: EngineeringPoint[]; geometries: EngineeringGeometry[];
  materials: EngineeringMaterial[]; loads: EngineeringAction[]; constraints: EngineeringAction[];
  analysis: { capabilityId: string; capabilityVersion: number; formulationId?: string; parameters: Record<string, Quantity> };
  /** Family-specific data only. Shared nodes, geometry, materials, loads and constraints are forbidden. */
  extensions: Array<{ codecId: string; codecVersion: number; payload: JsonValue }>;
};
export type EngineeringCodec<T extends JsonValue = JsonValue> = { id: string; version: number; validate(value: JsonValue): value is T };
export type EngineeringValidationIssue = { code: string; path: string; message: string };
export type AnalysisExecutionOptions = { quantities: Array<"displacement" | "reaction" | "stress" | "strain" | "strain-energy" | "equilibrium">; numericalSolver: string; tolerances: { relativeResidual: number; absoluteResidual?: number; forceBalanceRelative: number }; resourceLimits: { maxDof: number; maxRuntimeMs?: number; maxMemoryBytes?: number } };
export function validateAnalysisExecutionOptions(options: AnalysisExecutionOptions | undefined, supportedNumericalSolvers: readonly string[]): string[] {
  if (!options) return ["Execution options must be supplied explicitly."];
  const errors: string[] = [];
  if (!options.quantities.length || new Set(options.quantities).size !== options.quantities.length) errors.push("Requested quantities must be non-empty and unique.");
  if (!supportedNumericalSolvers.includes(options.numericalSolver)) errors.push(`Numerical solver ${options.numericalSolver} is not registered for this capability and adapter.`);
  if (!(options.tolerances.relativeResidual > 0 && options.tolerances.relativeResidual < 1) || !(options.tolerances.forceBalanceRelative > 0 && options.tolerances.forceBalanceRelative < 1) || (options.tolerances.absoluteResidual !== undefined && !(options.tolerances.absoluteResidual > 0))) errors.push("Execution tolerances are missing or invalid.");
  if (!Number.isSafeInteger(options.resourceLimits.maxDof) || options.resourceLimits.maxDof < 1) errors.push("A positive integer DOF limit is required.");
  for (const value of [options.resourceLimits.maxRuntimeMs, options.resourceLimits.maxMemoryBytes]) if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) errors.push("Optional runtime and memory limits must be positive integers.");
  return errors;
}
export type TrussMemberSemanticContract = { geometryKind: string; validate: (geometry: EngineeringGeometry, material: EngineeringMaterial | undefined) => string[] };
const matrixValid = (m: number[][], d: number) => m.length === d && m.every(row => row.length === d && row.every(Number.isFinite));
const determinant2 = (m: number[][]) => m[0][0] * m[1][1] - m[0][1] * m[1][0];
const determinant3 = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
const validRotation = (m: number[][], d: number) => {
  if (!matrixValid(m, d)) return false;
  for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) {
    const dot = m.reduce((sum, row) => sum + row[i] * row[j], 0);
    if (Math.abs(dot - (i === j ? 1 : 0)) > 1e-8) return false;
  }
  const det = d === 2 ? determinant2(m) : determinant3(m);
  return Math.abs(det - 1) <= 1e-8;
};

export type SemanticValidatorRegistry = {
  materialModels: Map<string, (material: EngineeringMaterial) => string[]>;
  loadKinds: Map<string, { targets: readonly ("point" | "geometry")[]; dimension: Dimension; signs: readonly string[]; validate?: (action: EngineeringAction) => string[] }>;
  constraintKinds: Map<string, { targets: readonly ("point" | "geometry")[]; dofs: readonly string[]; validate?: (action: EngineeringAction) => string[] }>;
  compatibility: Array<(model: EngineeringModelDocument) => string[]>;
};
export function createSemanticValidatorRegistry(): SemanticValidatorRegistry {
  const registry: SemanticValidatorRegistry = { materialModels: new Map(), loadKinds: new Map(), constraintKinds: new Map(), compatibility: [] };
  registry.materialModels.set("isotropic-linear-elastic", material => {
    const errors: string[] = [];
    for (const key of ["E", "nu"]) if (!material.parameters[key]) errors.push(`${key} is required.`);
    const E = material.parameters.E; const nu = material.parameters.nu;
    if (E) { try { if (E.dimension !== "pressure" || quantityToSI(E) <= 0) errors.push("E must be a positive pressure."); } catch { errors.push("E must use a supported pressure unit."); } }
    if (nu && (nu.dimension !== "dimensionless" || nu.value <= -1 || nu.value >= 0.5)) errors.push("nu must be dimensionless and satisfy -1 < nu < 0.5.");
    return errors;
  });
  const addLoad = (kind: string, targets: ("point" | "geometry")[], dimension: Dimension, signs: string[]) => registry.loadKinds.set(kind, { targets, dimension, signs });
  addLoad("nodal-force", ["point"], "force", ["positive along direction", "negative along direction"]);
  addLoad("distributed-force", ["geometry"], "force", ["positive along direction", "negative along direction"]);
  addLoad("pressure", ["geometry"], "pressure", ["positive along direction", "negative along direction"]);
  addLoad("body-force-density", ["geometry"], "volume-force-density", ["positive along direction", "negative along direction"]);
  registry.constraintKinds.set("prescribed-displacement", { targets: ["point"], dofs: ["ux", "uy", "uz"], validate: action => Object.values(action.values).some(q => q.dimension !== "length") ? ["Prescribed displacement values must have length dimension."] : [] });
  registry.constraintKinds.set("fixed", { targets: ["point"], dofs: ["ux", "uy", "uz"] });
  registry.compatibility.push(model => {
    const errors: string[] = [];
    const dimension = model.coordinateFrames.find(f => f.role === "global")?.dimension;
    if (dimension === 3 && model.geometries.some(g => g.kind.endsWith("-2d"))) errors.push("Three-dimensional frames cannot be combined with 2D geometry.");
    if (dimension === 2 && model.geometries.some(g => g.kind.endsWith("-3d"))) errors.push("Two-dimensional frames cannot be combined with 3D geometry.");
    if (model.analysis.capabilityId === "truss-2d" && model.loads.some(l => l.kind === "pressure" || l.kind === "body-force-density")) errors.push("The truss capability does not support pressure or continuum body-force loads.");
    return errors;
  });
  return registry;
}

export class EngineeringCodecRegistry {
  private readonly codecs = new Map<string, EngineeringCodec>();
  register<T extends JsonValue>(codec: EngineeringCodec<T>): void {
    if (!codec.id.trim() || !Number.isSafeInteger(codec.version) || codec.version < 1) throw new Error("Codec requires a non-empty ID and positive schema version.");
    const key = `${codec.id}@${codec.version}`;
    if (this.codecs.has(key)) throw new Error(`Engineering codec ${key} is already registered.`);
    this.codecs.set(key, codec as EngineeringCodec);
  }
  get(id: string, version: number): EngineeringCodec | undefined { return this.codecs.get(`${id}@${version}`); }
  validate(model: EngineeringModelDocument, semantics: SemanticValidatorRegistry = createSemanticValidatorRegistry()): EngineeringValidationIssue[] {
    const issues: EngineeringValidationIssue[] = [];
    const issue = (code: string, path: string, message: string) => issues.push({ code, path, message });
    if (model.analysis.capabilityId === "truss-2d") {
      const raw = model as unknown as Record<string, unknown>;
      const forbiddenTopLevel: Record<string, string> = {
        loadCases: "truss-multiple-load-cases-unsupported",
        loadCombinations: "truss-multiple-load-cases-unsupported",
        combinations: "truss-multiple-load-cases-unsupported",
        distributedLoads: "truss-member-distributed-load-unsupported",
        thermalLoads: "truss-thermal-load-unsupported",
        selfWeight: "truss-self-weight-unsupported",
        gravity: "truss-self-weight-unsupported",
        dynamic: "truss-dynamic-analysis-unsupported",
        dynamics: "truss-dynamic-analysis-unsupported",
        geometricNonlinearity: "truss-nonlinear-analysis-unsupported",
        materialNonlinearity: "truss-nonlinear-analysis-unsupported",
        frameElements: "truss-frame-behavior-unsupported",
      };
      const allowedDocumentKeys = new Set([
        "format", "schemaVersion", "id", "revision", "status", "coordinateFrames",
        "points", "geometries", "materials", "loads", "constraints", "analysis", "extensions",
      ]);
      for (const key of Object.keys(raw)) {
        if (allowedDocumentKeys.has(key)) continue;
        const code = forbiddenTopLevel[key] ?? "truss-unsupported-model-property";
        issue(code, key, `The 2D truss capability does not support document property "${key}"; remove it or use a solver that declares this physics.`);
      }
      if (model.analysis.formulationId !== "linear-static") {
        issue("truss-analysis-scope-unsupported", "analysis.formulationId",
          "Only small-displacement, linear-elastic, 2D linear-static truss analysis is supported.");
      }
      if (Object.keys(model.analysis.parameters ?? {}).length) {
        issue("truss-analysis-parameters-unsupported", "analysis.parameters",
          "The declared truss scope has no additional analysis parameters or independent load-case controls.");
      }
      if (model.extensions.length) {
        issue("truss-extensions-unsupported", "extensions",
          "The declared truss solver scope does not accept extension payloads.");
      }
      const global = model.coordinateFrames.find(frame => frame.role === "global");
      if (global && global.dimension !== 2) {
        issue("truss-3d-unsupported", "coordinateFrames",
          "The truss solver supports only a two-dimensional global coordinate frame.");
      }
      model.materials.forEach((material, index) => {
        if (Object.keys(material.parameters).some(key => key !== "E" && key !== "nu")) {
          issue("truss-unsupported-material-property", `materials[${index}].parameters`,
            "Truss materials accept isotropic linear-elastic E and nu only.");
        }
      });
      model.geometries.forEach((geometry, index) => {
        if (geometry.kind !== "truss-member-2d") {
          issue("truss-frame-behavior-unsupported", `geometries[${index}].kind`,
            "Only axial-only pin-jointed truss members are supported; frame and beam behavior is excluded.");
        }
        const attributes = Object.keys(geometry.attributes ?? {});
        if (attributes.some(key => key !== "A")) {
          issue("truss-frame-behavior-unsupported", `geometries[${index}].attributes`,
            "Truss members accept cross-sectional area A only; bending and rotational properties are unsupported.");
        }
      });
      model.loads.forEach((load, index) => {
        if (load.kind === "distributed-force") {
          issue("truss-member-distributed-load-unsupported", `loads[${index}]`,
            "Member-distributed loads are unsupported; only nodal force loads are accepted.");
        } else if (load.kind.toLowerCase().includes("thermal")) {
          issue("truss-thermal-load-unsupported", `loads[${index}]`,
            "Thermal loads are unsupported by the 2D truss solver.");
        } else if (["self-weight", "gravity", "gravity-load"].includes(load.kind)) {
          issue("truss-self-weight-unsupported", `loads[${index}]`,
            "Self-weight is not generated automatically; supply equivalent nodal forces explicitly if appropriate.");
        } else if (load.kind !== "nodal-force") {
          issue("truss-unsupported-load-kind", `loads[${index}].kind`,
            `Load kind ${load.kind} is outside the nodal-force-only truss scope.`);
        }
        if (load.kind === "nodal-force"
          && (Object.keys(load.values).length !== 1 || !load.values.magnitude)) {
          issue("truss-nodal-force-values-unsupported", `loads[${index}].values`,
            "A nodal force requires exactly one magnitude quantity; moments and additional load components are unsupported.");
        }
      });
      model.constraints.forEach((constraint, index) => {
        if (constraint.kind === "prescribed-displacement") {
          const nonzero = Object.values(constraint.values).some(quantity => quantity.value !== 0);
          issue(nonzero ? "truss-nonzero-prescribed-displacement-unsupported" : "truss-boolean-restraints-required",
            `constraints[${index}]`,
            nonzero
              ? "Nonzero prescribed displacements are unsupported; use zero-displacement Boolean restraints only."
              : "Represent zero prescribed displacements with the truss Boolean fixed-DOF restraint flags.");
        } else if (constraint.kind !== "fixed") {
          issue("truss-unsupported-constraint-kind", `constraints[${index}].kind`,
            "The truss solver supports Boolean zero-displacement restraints only.");
        } else if (Object.keys(constraint.values).length) {
          issue("truss-boolean-restraints-required", `constraints[${index}].values`,
            "Represent restrained DOFs as Boolean zero-displacement flags; nonzero prescribed values are unsupported.");
        }
      });
    }
    const ids = new Map<string, string>();
    const add = (id: string, path: string) => { if (!id.trim() || ids.has(id)) issue("duplicate-id", path, `ID '${id}' is empty or already used at ${ids.get(id) ?? "this path"}.`); else ids.set(id, path); };
    if (model.format !== ENGINEERING_MODEL_FORMAT || model.schemaVersion !== ENGINEERING_MODEL_SCHEMA_VERSION) issue("unsupported-schema", "schemaVersion", "Unsupported engineering model format or schema version.");
    add(model.id, "id"); add(model.revision.id, "revision.id");
    const frames = new Map<string, CoordinateFrame>();
    model.coordinateFrames.forEach((f, i) => { add(f.id, `coordinateFrames[${i}].id`); frames.set(f.id, f); if (f.origin.length !== f.dimension || f.origin.some(v => !Number.isFinite(v)) || !matrixValid(f.orientation, f.dimension)) issue("invalid-frame-transform", `coordinateFrames[${i}]`, "Origin and orientation must match frame dimension and contain finite values."); else if (!validRotation(f.orientation, f.dimension)) issue("invalid-frame-transform", `coordinateFrames[${i}].orientation`, "Orientation must be a proper orthonormal rotation with determinant +1."); if (f.role === "global" && f.parentFrameId) issue("invalid-frame-parent", `coordinateFrames[${i}].parentFrameId`, "Global frame cannot have a parent."); if (f.role === "local" && !f.parentFrameId) issue("invalid-frame-parent", `coordinateFrames[${i}].parentFrameId`, "Local frame requires a parent."); });
    for (const frame of frames.values()) { const seen = new Set<string>(); let current: CoordinateFrame | undefined = frame; while (current) { if (seen.has(current.id)) { issue("cyclic-frame", `coordinateFrames.${frame.id}`, "Frame ancestry contains a cycle."); break; } seen.add(current.id); if (current.parentFrameId && !frames.has(current.parentFrameId)) { issue("missing-frame", `coordinateFrames.${current.id}.parentFrameId`, "Parent frame does not exist."); break; } if (current.parentFrameId && frames.get(current.parentFrameId)?.dimension !== current.dimension) issue("frame-dimension-mismatch", `coordinateFrames.${current.id}.parentFrameId`, "Parent and child frame dimensions must match."); current = current.parentFrameId ? frames.get(current.parentFrameId) : undefined; } if (frame.role === "local" && !seen.has([...frames.values()].find(f => f.role === "global")?.id ?? "")) issue("invalid-frame-chain", `coordinateFrames.${frame.id}`, "Local frame chain must resolve to a global frame."); }
    const points = new Map<string, EngineeringPoint>();
    model.points.forEach((p, i) => { add(p.id, `points[${i}].id`); points.set(p.id, p); const f = frames.get(p.frameId); if (!f || p.coordinates.length !== f.dimension || p.coordinates.some(v => !Number.isFinite(v))) issue("invalid-point", `points[${i}]`, "Coordinates must be finite and match a declared frame."); if (p.source === "canvas" && (!f?.calibrated || !frames.get(p.frameId)?.calibrated)) issue("uncalibrated-canvas", `points[${i}]`, "Canvas coordinates require explicit physical calibration."); });
    const materials = new Map<string, EngineeringMaterial>();
    model.materials.forEach((m, i) => { add(m.id, `materials[${i}].id`); materials.set(m.id, m); Object.entries(m.parameters).forEach(([k, q]) => checkQuantity(q, `materials[${i}].parameters.${k}`, issue)); const validator = semantics.materialModels.get(m.constitutiveModel); if (!validator) issue("unknown-material-model", `materials[${i}].constitutiveModel`, `No registered validator for ${m.constitutiveModel}.`); else validator(m).forEach(message => issue("invalid-material", `materials[${i}].parameters`, message)); });
    model.geometries.forEach((g, i) => { add(g.id, `geometries[${i}].id`); if (!frames.has(g.frameId)) issue("missing-frame", `geometries[${i}].frameId`, "Geometry frame does not exist."); if (g.pointIds.some(id => !points.has(id))) issue("missing-point", `geometries[${i}].pointIds`, "Geometry references an unknown point."); if (new Set(g.pointIds).size !== g.pointIds.length) issue("duplicate-connectivity", `geometries[${i}].pointIds`, "Connectivity contains repeated node IDs."); if (g.materialId && !materials.has(g.materialId)) issue("missing-material", `geometries[${i}].materialId`, "Material reference does not exist."); Object.entries(g.attributes ?? {}).forEach(([k, q]) => checkQuantity(q, `geometries[${i}].attributes.${k}`, issue)); });
    for (const [name, actions] of [["loads", model.loads], ["constraints", model.constraints]] as const) actions.forEach((a, i) => { add(a.id, `${name}[${i}].id`); const targetType = points.has(a.targetId) ? "point" : model.geometries.some(g => g.id === a.targetId) ? "geometry" : undefined; if (!targetType) issue("missing-target", `${name}[${i}].targetId`, "Action target must reference a declared point or geometry."); if (!frames.has(a.frameId)) issue("missing-frame", `${name}[${i}].frameId`, "Action frame does not exist."); if (!a.direction.length || a.direction.length !== frames.get(a.frameId)?.dimension || a.direction.some(v => !Number.isFinite(v)) || Math.abs(Math.hypot(...a.direction) - 1) > 1e-8) issue("invalid-direction", `${name}[${i}].direction`, "Action direction must be a finite unit vector matching its frame dimension."); if (!a.signConvention.trim()) issue("invalid-sign", `${name}[${i}].signConvention`, "Sign convention must be explicit."); Object.entries(a.values).forEach(([k, q]) => checkQuantity(q, `${name}[${i}].values.${k}`, issue)); if (name === "loads") { const spec = semantics.loadKinds.get(a.kind); if (!spec) issue("unknown-load-kind", `loads[${i}].kind`, `No registered semantic validator for ${a.kind}.`); else { if (targetType && !spec.targets.includes(targetType)) issue("invalid-load-target", `loads[${i}].targetId`, `${a.kind} cannot target ${targetType}.`); if (Object.values(a.values).some(q => q.dimension !== spec.dimension)) issue("invalid-load-dimension", `loads[${i}].values`, `${a.kind} requires ${spec.dimension} values.`); if (!spec.signs.includes(a.signConvention)) issue("invalid-sign", `loads[${i}].signConvention`, `Unsupported sign convention for ${a.kind}.`); spec.validate?.(a).forEach(message => issue("invalid-load", `loads[${i}]`, message)); } } else { const spec = semantics.constraintKinds.get(a.kind); if (!spec) issue("unknown-constraint-kind", `constraints[${i}].kind`, `No registered semantic validator for ${a.kind}.`); else { if (targetType && !spec.targets.includes(targetType)) issue("invalid-constraint-target", `constraints[${i}].targetId`, `${a.kind} cannot target ${targetType}.`); if (!a.dofs?.length || new Set(a.dofs).size !== a.dofs.length || a.dofs.some(d => !spec.dofs.includes(d))) issue("invalid-dof", `constraints[${i}].dofs`, "Constraint DOFs are empty, repeated, or unsupported."); spec.validate?.(a).forEach(message => issue("invalid-constraint", `constraints[${i}]`, message)); } } });
    model.analysis.parameters && Object.entries(model.analysis.parameters).forEach(([k, q]) => checkQuantity(q, `analysis.parameters.${k}`, issue));
    model.extensions.forEach((x, i) => { const c = this.get(x.codecId, x.codecVersion); if (!c) issue("missing-codec", `extensions[${i}]`, `No registered codec for ${x.codecId}@${x.codecVersion}.`); else if (!c.validate(x.payload)) issue("invalid-payload", `extensions[${i}].payload`, `Payload rejected by ${x.codecId}@${x.codecVersion}.`); if (containsReservedSharedData(x.payload)) issue("duplicated-shared-data", `extensions[${i}].payload`, "Capability payload cannot own nodes, geometry, materials, loads or constraints."); });
    semantics.compatibility.forEach(validator => validator(model).forEach(message => issue("geometry-analysis-incompatible", "analysis", message)));
    return issues;
  }
}
function checkQuantity(q: Quantity, path: string, issue: (code: string, path: string, message: string) => void) { try { quantityToSI(q); } catch { issue("invalid-quantity", path, "Physical value has an unknown unit or incompatible dimension."); } }
function containsReservedSharedData(value: JsonValue): boolean { if (Array.isArray(value)) return value.some(containsReservedSharedData); if (value && typeof value === "object") return Object.entries(value).some(([k, v]) => ["nodes", "points", "geometry", "geometries", "materials", "loads", "supports", "constraints"].includes(k.toLowerCase()) || containsReservedSharedData(v)); return false; }

/** Resolve a point through parent transforms to its unique global frame. */
export function resolvePointGlobal(point: EngineeringPoint, frames: readonly CoordinateFrame[]): number[] {
  const byId = new Map(frames.map(f => [f.id, f])); const seen = new Set<string>(); let f: CoordinateFrame | undefined = byId.get(point.frameId); let v = [...point.coordinates];
  while (f) { const current: CoordinateFrame = f; if (seen.has(current.id)) throw new Error(`Cyclic frame path at ${current.id}.`); seen.add(current.id); if (current.role === "global") { if (!current.calibrated) throw new Error("Global frame is not physically calibrated."); return v; } if (!current.parentFrameId) throw new Error(`Unresolved parent frame for ${current.id}.`); const parent = byId.get(current.parentFrameId); if (!parent || parent.dimension !== current.dimension) throw new Error(`Invalid parent frame for ${current.id}.`); const unitScale = lengthToSI[current.lengthUnit] / lengthToSI[parent.lengthUnit]; const parentCoordinates = v.map(value => value * unitScale); v = current.orientation.map((row, i) => row.reduce((sum, x, j) => sum + x * parentCoordinates[j], 0) + current.origin[i]); f = parent; }
  throw new Error("Point frame does not resolve to a global frame.");
}
