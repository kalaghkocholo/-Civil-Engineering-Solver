import { describe, expect, it } from "vitest";
import {
  createSemanticValidatorRegistry,
  EngineeringCodecRegistry,
  type EngineeringModelDocument,
} from "./model";

const baseModel = (): EngineeringModelDocument => ({
  format: "CIVIL_ENGINEERING_MODEL",
  schemaVersion: 2,
  id: "truss-document",
  revision: { id: "revision-1", number: 1 },
  status: "validated",
  coordinateFrames: [{
    id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian",
    lengthUnit: "m", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true,
  }],
  points: [
    { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
    { id: "B", coordinates: [2, 0], frameId: "global", source: "engineering" },
  ],
  geometries: [{
    id: "AB", kind: "truss-member-2d", pointIds: ["A", "B"], frameId: "global",
    materialId: "steel", attributes: { A: { value: 0.01, dimension: "area", unit: "m2" } },
  }],
  materials: [{
    id: "steel", constitutiveModel: "isotropic-linear-elastic",
    parameters: {
      E: { value: 200, dimension: "pressure", unit: "GPa" },
      nu: { value: 0.3, dimension: "dimensionless", unit: "1" },
    },
  }],
  loads: [{
    id: "load-B", kind: "nodal-force", targetId: "B", frameId: "global",
    direction: [1, 0], signConvention: "positive along direction",
    values: { magnitude: { value: 10, dimension: "force", unit: "kN" } },
  }],
  constraints: [{
    id: "support-A", kind: "fixed", targetId: "A", frameId: "global",
    direction: [1, 0], signConvention: "positive along direction", values: {}, dofs: ["ux", "uy"],
  }],
  analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} },
  extensions: [],
});

function codes(model: EngineeringModelDocument): string[] {
  return new EngineeringCodecRegistry().validate(model, createSemanticValidatorRegistry()).map(issue => issue.code);
}

describe("engineering document import declared truss scope", () => {
  it("accepts the declared SI 2D linear-static axial truss case", () => {
    expect(codes(baseModel())).toEqual([]);
  });

  it("rejects member-distributed, thermal and self-weight actions with stable codes", () => {
    for (const [kind, expected] of [
      ["distributed-force", "truss-member-distributed-load-unsupported"],
      ["thermal-load", "truss-thermal-load-unsupported"],
      ["self-weight", "truss-self-weight-unsupported"],
    ] as const) {
      const model = baseModel();
      model.loads[0] = { ...model.loads[0], kind };
      expect(codes(model)).toContain(expected);
    }
  });

  it("rejects multiple load cases, frame properties and 3D geometry", () => {
    const multiple = baseModel() as EngineeringModelDocument & { loadCases: unknown[] };
    multiple.loadCases = [{ id: "LC1" }, { id: "LC2" }];
    expect(codes(multiple)).toContain("truss-multiple-load-cases-unsupported");

    const frame = baseModel();
    frame.geometries[0] = { ...frame.geometries[0], attributes: {
      ...frame.geometries[0].attributes, I: { value: 1e-6, dimension: "area", unit: "m2" }
    } };
    expect(codes(frame)).toContain("truss-frame-behavior-unsupported");

    const threeDimensional = baseModel();
    threeDimensional.coordinateFrames[0] = {
      ...threeDimensional.coordinateFrames[0], dimension: 3, origin: [0, 0, 0],
      orientation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    };
    expect(codes(threeDimensional)).toContain("truss-3d-unsupported");
  });


  it("rejects unknown document fields and unsupported material/load/constraint components", () => {
    const unknown = baseModel() as EngineeringModelDocument & { unrecognizedField: boolean };
    unknown.unrecognizedField = true;
    expect(codes(unknown)).toContain("truss-unsupported-model-property");

    const material = baseModel();
    material.materials[0].parameters.density = { value: 7850, dimension: "dimensionless", unit: "1" };
    expect(codes(material)).toContain("truss-unsupported-material-property");

    const load = baseModel();
    load.loads[0].values.moment = { value: 1, dimension: "force", unit: "N" };
    expect(codes(load)).toContain("truss-nodal-force-values-unsupported");

    const constraint = baseModel();
    constraint.constraints[0].values.ux = { value: 0, dimension: "length", unit: "m" };
    expect(codes(constraint)).toContain("truss-boolean-restraints-required");
  });

  it("rejects nonzero prescribed displacement, nonlinear and dynamic analysis", () => {
    const prescribed = baseModel();
    prescribed.constraints[0] = {
      ...prescribed.constraints[0], kind: "prescribed-displacement",
      values: { ux: { value: 1, dimension: "length", unit: "mm" } },
    };
    expect(codes(prescribed)).toContain("truss-nonzero-prescribed-displacement-unsupported");

    const nonlinear = baseModel();
    nonlinear.analysis.formulationId = "geometric-nonlinear";
    expect(codes(nonlinear)).toContain("truss-analysis-scope-unsupported");

    const dynamic = baseModel();
    dynamic.analysis.parameters = { dynamic: { value: 1, dimension: "dimensionless", unit: "1" } };
    expect(codes(dynamic)).toContain("truss-analysis-parameters-unsupported");
  });
});
