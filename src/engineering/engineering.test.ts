import { describe, expect, it } from "vitest";
import { assessSolverCompatibility, createBuiltInCapabilityRegistry, createBuiltInGeometrySemanticRegistry } from "./capabilities";
import { classifyEngineeringProblem } from "./classification";
import { createSemanticValidatorRegistry, EngineeringCodecRegistry, quantityToSI, resolvePointGlobal, type EngineeringModelDocument } from "./model";
import { CapabilityEvidenceRegistry } from "./classification";

const model: EngineeringModelDocument = {
  format: "CIVIL_ENGINEERING_MODEL", schemaVersion: 2, id: "m1", revision: { id: "r1", number: 1 }, status: "draft",
  coordinateFrames: [
    { id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian", lengthUnit: "m", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true },
    { id: "local", role: "local", dimension: 2, axes: "right-handed-cartesian", lengthUnit: "m", parentFrameId: "global", origin: [1, 2], orientation: [[0, -1], [1, 0]], calibrated: true }
  ],
  points: [{ id: "p1", coordinates: [1, 0], frameId: "local", source: "engineering" }, { id: "p2", coordinates: [0, 1], frameId: "local", source: "engineering" }],
  geometries: [{ id: "g1", kind: "truss-member-2d", pointIds: ["p1", "p2"], frameId: "local", materialId: "mat1", attributes: { area: { value: 100, dimension: "area", unit: "m2" } } }],
  materials: [{ id: "mat1", constitutiveModel: "isotropic-linear-elastic", parameters: { E: { value: 200, dimension: "pressure", unit: "GPa" }, nu: { value: 0.3, dimension: "dimensionless", unit: "1" } } }],
  loads: [{ id: "load1", kind: "nodal-force", targetId: "p1", frameId: "global", direction: [1, 0], signConvention: "positive along direction", values: { magnitude: { value: 1, dimension: "force", unit: "kN" } } }],
  constraints: [{ id: "bc1", kind: "prescribed-displacement", targetId: "p2", frameId: "global", direction: [1, 0], signConvention: "positive along direction", dofs: ["ux"], values: { ux: { value: 0, dimension: "length", unit: "m" } } }],
  analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} }, extensions: []
};
const codec = (id: string, validate: (v: unknown) => boolean = v => typeof v === "object" && v !== null) => ({ id, version: 1, validate: (v: import("./model").JsonValue): v is import("./model").JsonValue => validate(v) });
const validate = (doc: EngineeringModelDocument) => new EngineeringCodecRegistry().validate(doc);

describe("hardened engineering model", () => {
  it("rejects duplicate IDs, dangling references, and duplicated common data in family payloads", () => {
    const duplicate = structuredClone(model); duplicate.points[1].id = "p1";
    expect(validate(duplicate).some(i => i.code === "duplicate-id")).toBe(true);
    const dangling = structuredClone(model); dangling.geometries[0].pointIds = ["absent", "p2"];
    expect(validate(dangling).some(i => i.code === "missing-point")).toBe(true);
    const registry = new EngineeringCodecRegistry(); registry.register(codec("family"));
    const copied = { ...model, extensions: [{ codecId: "family", codecVersion: 1, payload: { nodes: [{ id: "shadow" }] } }] };
    expect(registry.validate(copied).some(i => i.code === "duplicated-shared-data")).toBe(true);
  });
  it("checks dimensions and converts known units explicitly", () => {
    expect(quantityToSI({ value: 3, dimension: "length", unit: "mm" })).toBeCloseTo(0.003);
    expect(quantityToSI({ value: 2, dimension: "pressure", unit: "GPa" })).toBe(2e9);
    expect(() => quantityToSI({ value: 1, dimension: "force", unit: "m" })).toThrow();
    const bad = structuredClone(model); bad.loads[0].values.magnitude.unit = "m" as never;
    expect(validate(bad).some(i => i.code === "invalid-quantity")).toBe(true);
  });
  it("resolves local frame transforms and rejects absent, cyclic, or invalid frame paths", () => {
    expect(resolvePointGlobal(model.points[0], model.coordinateFrames)).toEqual([1, 3]);
    const missing = structuredClone(model); missing.coordinateFrames[1].parentFrameId = "absent";
    expect(validate(missing).some(i => i.code === "missing-frame")).toBe(true);
    const cyclic = structuredClone(model); cyclic.coordinateFrames[1].parentFrameId = "local";
    expect(validate(cyclic).some(i => i.code === "cyclic-frame")).toBe(true);
    const invalid = structuredClone(model); invalid.coordinateFrames[1].orientation = [[2, 0], [0, 1]];
    expect(validate(invalid).some(i => i.code === "invalid-frame-transform")).toBe(true);
    expect(() => resolvePointGlobal(model.points[0], [{ ...model.coordinateFrames[1], parentFrameId: "missing" }])).toThrow();
  });
  it("converts local millimetre coordinates into global metre units", () => {
    const frames = [
      { id: "global", role: "global" as const, dimension: 2 as const, axes: "right-handed-cartesian" as const, lengthUnit: "m" as const, origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true },
      { id: "local", role: "local" as const, dimension: 2 as const, axes: "right-handed-cartesian" as const, lengthUnit: "mm" as const, parentFrameId: "global", origin: [1, 2], orientation: [[0, -1], [1, 0]], calibrated: true }
    ];
    expect(resolvePointGlobal({ id: "p-mm", coordinates: [1000, 0], frameId: "local", source: "engineering" }, frames)).toEqual([1, 3]);
  });
  it("preserves family-specific connectivity roles for Truss, CST, Q4 and Q8", () => {
    const r = createBuiltInGeometrySemanticRegistry();
    for (const [kind, ids, roles] of [
      ["truss-member-2d", ["a", "b"], ["start", "end"]], ["cst-triangle-2d", ["a", "b", "c"], ["corner-1", "corner-2", "corner-3"]],
      ["q4-quad-2d", ["a", "b", "c", "d"], ["corner-1", "corner-2", "corner-3", "corner-4"]],
      ["q8-quad-2d", ["a", "b", "c", "d", "ab", "bc", "cd", "da"], ["corner-1", "corner-2", "corner-3", "corner-4", "midside-12", "midside-23", "midside-34", "midside-41"]]
    ] as const) {
      const g = { id: "g", kind, pointIds: [...ids], frameId: "global" };
      expect(r.validate(g, `civil.geometry.${kind}`, 1)).toEqual([]);
      expect(r.get(`civil.geometry.${kind}`, 1)?.roles).toEqual(roles);
      expect(r.validate({ ...g, pointIds: [...ids].reverse() }, `civil.geometry.${kind}`, 1)).toEqual([]);
      expect(r.validate({ ...g, pointIds: ids.slice(1) }, `civil.geometry.${kind}`, 1)).not.toEqual([]);
    }
  });
  it("rejects unsupported versions and payloads and checks capability against canonical data", () => {
    const r = new EngineeringCodecRegistry(); r.register(codec("family"));
    const wrongVersion = { ...model, extensions: [{ codecId: "family", codecVersion: 2, payload: {} }] };
    expect(r.validate(wrongVersion).some(i => i.code === "missing-codec")).toBe(true);
    const wrongPayload = new EngineeringCodecRegistry(); wrongPayload.register(codec("family", () => false));
    expect(wrongPayload.validate({ ...model, extensions: [{ codecId: "family", codecVersion: 1, payload: {} }] }).some(i => i.code === "invalid-payload")).toBe(true);
    const capability = createBuiltInCapabilityRegistry().get("truss-2d", 1)!;
    expect(assessSolverCompatibility(model, capability, "typescript-truss-dense", "linear-static", "dense-direct").accepted).toBe(true);
    expect(assessSolverCompatibility({ ...model, geometries: [] }, capability, "typescript-truss-dense", "linear-static", "dense-direct").accepted).toBe(false);
  });
  it("keeps classification independent of compatibility and does not register LCT", () => {
    const registry = createBuiltInCapabilityRegistry(); expect(registry.get("lct", 1)).toBeUndefined();
    expect(classifyEngineeringProblem([], registry).status).toBe("insufficient-information");
  });
  it("rejects invalid material parameters, load kinds/targets/dimensions/signs and constraint semantics", () => {
    const badMaterial = structuredClone(model); badMaterial.materials[0].parameters.nu.value = 0.6;
    expect(validate(badMaterial).some(i => i.code === "invalid-material")).toBe(true);
    const unknownMaterial = structuredClone(model); unknownMaterial.materials[0].constitutiveModel = "invented";
    expect(validate(unknownMaterial).some(i => i.code === "unknown-material-model")).toBe(true);
    const badLoad = structuredClone(model); badLoad.loads[0].kind = "pressure"; badLoad.loads[0].values.magnitude.dimension = "force";
    expect(validate(badLoad).some(i => i.code === "invalid-load-target")).toBe(true);
    expect(validate(badLoad).some(i => i.code === "invalid-load-dimension")).toBe(true);
    const badConstraint = structuredClone(model); badConstraint.constraints[0].dofs = ["temperature"];
    expect(validate(badConstraint).some(i => i.code === "invalid-dof")).toBe(true);
  });
  it("validates proper 3D rotations, chain dimensions and frame ancestry", () => {
    const threeD = structuredClone(model);
    threeD.coordinateFrames = [
      { id: "g3", role: "global", dimension: 3, axes: "right-handed-cartesian", lengthUnit: "m", origin: [0, 0, 0], orientation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], calibrated: true },
      { id: "l3", role: "local", dimension: 3, axes: "right-handed-cartesian", lengthUnit: "m", parentFrameId: "g3", origin: [0, 0, 0], orientation: [[1, 0.2, 0], [0, 1, 0], [0, 0, 1]], calibrated: true }
    ];
    expect(validate(threeD).some(i => i.code === "invalid-frame-transform")).toBe(true);
    threeD.coordinateFrames[1].orientation = [[1, 0, 0], [0, 1, 0], [0, 0, -1]];
    expect(validate(threeD).some(i => i.code === "invalid-frame-transform")).toBe(true);
    threeD.coordinateFrames[1].dimension = 2; threeD.coordinateFrames[1].origin = [0, 0]; threeD.coordinateFrames[1].orientation = [[1, 0], [0, 1]];
    expect(validate(threeD).some(i => i.code === "frame-dimension-mismatch")).toBe(true);
    expect(validate(threeD).some(i => i.code === "invalid-frame-chain")).toBe(false);
  });
  it("allows new capability evidence through registration and reports unmatched evidence", () => {
    const registry = createBuiltInCapabilityRegistry();
    registry.register({ id: "new-continuum", version: 1, label: "New continuum", idealization: "two-dimensional-continuum", formulations: [], requiredModelFields: [], limitations: [], solverAdapters: [], validateModel: () => [] });
    const evidence = new CapabilityEvidenceRegistry();
    evidence.register({ capabilityId: "new-continuum", evaluate: facts => ({ matches: facts.some(f => f.kind === "confirmed-special-evidence" && f.value === "yes"), evidenceIds: facts.filter(f => f.kind === "confirmed-special-evidence").map(f => f.id), reasons: ["newly-registered-evidence"] }) });
    const result = classifyEngineeringProblem([{ id: "i", kind: "idealization", value: "deformable-filled-region", confirmed: true }, { id: "d", kind: "dimension", value: 2, confirmed: true }, { id: "x", kind: "confirmed-special-evidence", value: "yes", confirmed: true }], registry, evidence);
    expect(result.candidates.some(c => c.capabilityId === "new-continuum")).toBe(true);
    const unmatched = classifyEngineeringProblem([{ id: "i", kind: "idealization", value: "deformable-filled-region", confirmed: true }, { id: "d", kind: "dimension", value: 2, confirmed: true }, { id: "x", kind: "unknown-evidence", value: "unknown", confirmed: true }], registry, evidence);
    expect(unmatched.status).toBe("unsupported");
    evidence.register({ capabilityId: "unmatched", evaluate: () => ({ matches: false, evidenceIds: [], reasons: ["evidence-not-matched"] }) });
  });
  it("permits explicitly registered semantic kinds and rejects unspecified ones", () => {
    const semantics = createSemanticValidatorRegistry();
    const custom = structuredClone(model); custom.loads[0].kind = "custom-force";
    expect(validate(custom).some(i => i.code === "unknown-load-kind")).toBe(true);
    semantics.loadKinds.set("custom-force", { targets: ["point"], dimension: "force", signs: ["positive along direction"] });
    expect(new EngineeringCodecRegistry().validate(custom, semantics).some(i => i.code === "unknown-load-kind")).toBe(false);
  });
});
