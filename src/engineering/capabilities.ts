import type { EngineeringGeometry, EngineeringModelDocument } from "./model";

export type EngineeringCapability = {
  id: string; version: number; label: string; idealization: "axial-network" | "two-dimensional-continuum";
  formulations: readonly string[]; requiredModelFields: readonly ("geometry" | "material" | "loads" | "constraints")[];
  limitations: readonly string[];
  solverAdapters: readonly { id: string; maturity: "experimental" | "case-bounded" | "production"; formulations: readonly string[]; numericalSolvers: readonly string[] }[];
  validateModel(model: EngineeringModelDocument): readonly string[];
};
export class EngineeringCapabilityRegistry {
  private readonly values = new Map<string, EngineeringCapability>();
  register(c: EngineeringCapability): void { const k = `${c.id}@${c.version}`; if (!c.id.trim() || !Number.isSafeInteger(c.version) || c.version < 1) throw new Error("Capability requires a non-empty ID and positive version."); if (this.values.has(k)) throw new Error(`Capability ${k} already registered.`); this.values.set(k, c); }
  get(id: string, version: number) { return this.values.get(`${id}@${version}`); }
  list() { return [...this.values.values()]; }
}
export type GeometrySemanticCodec = { id: string; version: number; kind: string; nodeCount: number; roles: readonly string[]; validate(geometry: EngineeringGeometry): string[] };
export class GeometrySemanticRegistry {
  private readonly entries = new Map<string, GeometrySemanticCodec>();
  register(codec: GeometrySemanticCodec) { const key = `${codec.id}@${codec.version}`; if (!codec.id.trim() || this.entries.has(key)) throw new Error(`Invalid or duplicate geometry codec ${key}.`); if (codec.roles.length !== codec.nodeCount) throw new Error("Geometry roles must cover every ordered node position."); this.entries.set(key, codec); }
  get(id: string, version: number) { return this.entries.get(`${id}@${version}`); }
  validate(geometry: EngineeringGeometry, codecId: string, version: number): string[] { const codec = this.entries.get(`${codecId}@${version}`); if (!codec) return [`Unknown geometry codec ${codecId}@${version}.`]; const issues = codec.validate(geometry); if (geometry.kind !== codec.kind || geometry.pointIds.length !== codec.nodeCount) issues.push(`Expected ${codec.kind} with exactly ${codec.nodeCount} ordered nodes.`); return issues; }
}
const geom = (kind: string, nodeCount: number, roles: string[]): GeometrySemanticCodec => ({ id: `civil.geometry.${kind}`, version: 1, kind, nodeCount, roles, validate: g => new Set(g.pointIds).size === nodeCount ? [] : [`${kind} node references must be unique.`] });
export function createBuiltInGeometrySemanticRegistry() {
  const r = new GeometrySemanticRegistry();
  r.register(geom("truss-member-2d", 2, ["start", "end"]));
  r.register(geom("cst-triangle-2d", 3, ["corner-1", "corner-2", "corner-3"]));
  r.register(geom("q4-quad-2d", 4, ["corner-1", "corner-2", "corner-3", "corner-4"]));
  r.register(geom("q8-quad-2d", 8, ["corner-1", "corner-2", "corner-3", "corner-4", "midside-12", "midside-23", "midside-34", "midside-41"]));
  return r;
}
const validate = (model: EngineeringModelDocument, kind: string) => {
  const issues: string[] = [];
  for (const field of ["geometry", "material", "loads", "constraints"] as const) if (field === "geometry" ? !model.geometries.length : field === "material" ? !model.materials.length : field === "loads" ? !model.loads.length : !model.constraints.length) issues.push(`Canonical ${field} data is required.`);
  const semantics = createBuiltInGeometrySemanticRegistry(); const codecId = `civil.geometry.${kind}`;
  for (const g of model.geometries) if (g.kind === kind) issues.push(...semantics.validate(g, codecId, 1).map(message => `geometries.${g.id}: ${message}`));
  if (model.geometries.some(g => g.kind !== kind)) issues.push(`Geometry contains kinds incompatible with ${kind}.`);
  if (!model.geometries.some(g => g.kind === kind)) issues.push(`No ${kind} geometry is present.`);
  return issues;
};
const cap = (id: string, label: string, idealization: EngineeringCapability["idealization"], kind: string, formulations: string[], adapters: EngineeringCapability["solverAdapters"], limitations: string[]): EngineeringCapability => ({ id, version: 1, label, idealization, formulations, requiredModelFields: ["geometry", "material", "loads", "constraints"], solverAdapters: adapters, limitations, validateModel: model => validate(model, kind) });
const continuum = [{ id: "typescript-continuum", maturity: "experimental" as const, formulations: ["plane-stress", "plane-strain", "standard", "pian-sumihara", "eas5"], numericalSolvers: ["dense-direct", "sparse-pcg", "sparse-direct"] }];
export function createBuiltInCapabilityRegistry() { const r = new EngineeringCapabilityRegistry();
  r.register(cap("truss-2d", "Discrete axial member structure", "axial-network", "truss-member-2d", ["linear-static"], [{ id: "typescript-truss-dense", maturity: "experimental", formulations: ["linear-static"], numericalSolvers: ["dense-direct"] }], ["Two-dimensional linear static axial members; no bending member behavior."]));
  r.register(cap("cst-2d", "Two-dimensional continuum using triangular elements", "two-dimensional-continuum", "cst-triangle-2d", ["plane-stress", "plane-strain"], continuum, ["CST has constant element strain; no mixed or B-bar CST formulation."]));
  r.register(cap("q4-2d", "Two-dimensional continuum using four-corner elements", "two-dimensional-continuum", "q4-quad-2d", ["plane-stress", "plane-strain", "standard", "pian-sumihara", "eas5"], [...continuum, { id: "rust-faer-q4", maturity: "experimental", formulations: ["plane-stress", "standard"], numericalSolvers: ["sparse-direct-lu"] }], ["Rust/WASM Q4 remains experimental and limited to plane-stress standard formulation."]));
  r.register(cap("q8-2d", "Two-dimensional continuum using corner and edge points", "two-dimensional-continuum", "q8-quad-2d", ["plane-stress", "plane-strain"], [{ id: "typescript-continuum", maturity: "experimental", formulations: ["plane-stress", "plane-strain"], numericalSolvers: ["sparse-direct"] }], ["Experimental implementation; requires Q8 ordered connectivity."])); return r; }
export type SolverCompatibility = { accepted: boolean; reasons: string[]; adapterId: string; maturity?: "experimental" | "case-bounded" | "production" };
export function assessSolverCompatibility(model: EngineeringModelDocument, capability: EngineeringCapability, adapterId: string, formulation: string, numericalSolver: string): SolverCompatibility {
  const adapter = capability.solverAdapters.find(a => a.id === adapterId); const reasons: string[] = [];
  if (model.analysis.capabilityId !== capability.id || model.analysis.capabilityVersion !== capability.version) reasons.push("model-capability-mismatch");
  if (!capability.formulations.includes(formulation)) reasons.push("unsupported-formulation");
  if (!adapter) reasons.push("adapter-not-registered-for-capability"); else { if (!adapter.formulations.includes(formulation)) reasons.push("adapter-formulation-unsupported"); if (!adapter.numericalSolvers.includes(numericalSolver)) reasons.push("numerical-solver-unsupported"); }
  reasons.push(...capability.validateModel(model)); return { accepted: reasons.length === 0, reasons, adapterId, ...(adapter ? { maturity: adapter.maturity } : {}) };
}
