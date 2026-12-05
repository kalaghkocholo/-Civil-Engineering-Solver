import { describe, expect, it } from "vitest";
import { createS235Q8Model, importS235DICDataset } from "./s235-dic";

const nodes = [
  "node ID,x-coordinate [mm],y-coordinate [mm]",
  "1,0,0", "2,1,0", "3,1,1", "4,0,1",
  "5,0.5,0", "6,1,0.5", "7,0.5,1", "8,0,0.5"
].join("\n");
const elements = [
  "element ID,node 1,node 2,node 3,node 4,node 5,node 6,node 7,node 8",
  "1,1,2,3,4,5,6,7,8"
].join("\n");
const displacementHeader = "x-coordinate [mm],y-coordinate [mm],x-displacement [mm],y-displacement [mm]";
const interpolated = [displacementHeader, "0,0,0.01,-0.02", "1,1,0.03,0.04"].join("\n");
const raw = [displacementHeader, "0.5,0.5,0.02,0.01", "-1,0.5,0,0"].join("\n");

describe("S235 DIC dataset import", () => {
  it("converts mesh and displacement data from mm to SI and maps interpolated points to Q8 nodes", () => {
    const data = importS235DICDataset({
      nodeCoordinatesCsv: nodes,
      elementIncidencesCsv: elements,
      interpolatedDisplacementsCsv: interpolated,
      rawDisplacementsCsv: raw
    });
    expect(data.nodes[1]).toEqual({ id: "2", x: 0.001, y: 0 });
    expect(data.elements).toHaveLength(1);
    expect(data.interpolated[0]).toMatchObject({ nodeId: "1", ux: 1e-5, uy: -2e-5 });
    expect(data.sourceCounts.interpolatedPointsMatchedToMesh).toBe(2);
    expect(data.rawMeasuredRegion).toHaveLength(1);
    expect(data.rawMeasuredRegion[0].x).toBeCloseTo(0.0005);
  });

  it("requires explicit boundary conditions and preserves the caller's material properties", () => {
    const data = importS235DICDataset({
      nodeCoordinatesCsv: nodes,
      elementIncidencesCsv: elements,
      interpolatedDisplacementsCsv: interpolated,
      rawDisplacementsCsv: raw
    });
    expect(() => createS235Q8Model(data, { E: 200e9, nu: 0.3, thickness: 0.00305 }, {
      supports: [], edgeTractions: []
    })).toThrow(/explicit supports and edge tractions/);
    const model = createS235Q8Model(data, { E: 200e9, nu: 0.3, thickness: 0.00305 }, {
      supports: [{ node: "1", ux: 0, uy: 0 }],
      edgeTractions: [{ id: "traction", element: "1", edge: 2, tx: 1e6, ty: 0 }]
    });
    expect(model.materials[0]).toEqual({ id: "s235-dataset-material", E: 200e9, nu: 0.3, thickness: 0.00305 });
  });
});
