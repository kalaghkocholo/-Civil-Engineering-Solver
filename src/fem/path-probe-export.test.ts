import { describe, expect, it } from "vitest";
import { createPathProbeCsv } from "./path-probe-export";

const base = {
  analysis: "CST" as const,
  field: "vonMises",
  recovery: "element-constant",
  displayUnit: "MPa",
  displayScale: 1e-6,
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 }
};

describe("path-probe CSV export", () => {
  it("exports SI and display values with path coordinates and recovery metadata", () => {
    const csv = createPathProbeCsv(base, [
      { distance: 0, x: 0, y: 0, elementId: "T1", value: 2e6 },
      { distance: 0.5, x: 0.5, y: 0, elementId: null, value: null }
    ]);
    expect(csv).toContain("analysis,field,recovery_method");
    expect(csv).toContain('"CST","vonMises","element-constant",1,0,0,1,0,"[{""x"":0,""y"":0},{""x"":1,""y"":0}]",0,0,0,"T1",2000000,2,"MPa",true');
    expect(csv).toContain('0.5,0.5,0,,,,"MPa",false');
  });

  it("exports recovery-region identifiers as JSON metadata", () => {
    const csv = createPathProbeCsv(base, [
      { distance: 0, x: 0, y: 0, elementId: "T1", value: 2e6, regionIds: ["steel:A:0", "steel:B:1"] }
    ]);
    expect(csv).toContain("recovery_region_ids_json");
    expect(csv).toContain('"[""steel:A:0"",""steel:B:1""]"');
  });

  it("exports all polyline vertices as machine-readable JSON metadata", () => {
    const csv = createPathProbeCsv({
      ...base,
      vertices: [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }]
    }, [{ distance: 0, x: 0, y: 0, elementId: "T1", value: 10 }]);
    expect(csv).toContain('"[{""x"":0,""y"":0},{""x"":0.5,""y"":1},{""x"":1,""y"":0}]"');
  });

  it("quotes labels and neutralizes spreadsheet formulas in text fields", () => {
    const csv = createPathProbeCsv({ ...base, field: '=HYPERLINK("bad")' }, [
      { distance: 0, x: 0, y: 0, elementId: '=CMD()', value: 10 }
    ]);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"\'=CMD()"');
  });

  it("neutralizes formula prefixes preceded by whitespace", () => {
    const csv = createPathProbeCsv(base, [
      { distance: 0, x: 0, y: 0, elementId: " =1+1", value: 10 }
    ]);
    expect(csv).toContain('"\' =1+1"');
  });

  it("rejects invalid metadata, coordinates, scales and non-finite values", () => {
    expect(() => createPathProbeCsv({ ...base, displayScale: 0 }, [
      { distance: 0, x: 0, y: 0, elementId: "T1", value: 1 }
    ])).toThrow(/display scale/);
    expect(() => createPathProbeCsv({ ...base, start: { x: Number.NaN, y: 0 } }, [
      { distance: 0, x: 0, y: 0, elementId: "T1", value: 1 }
    ])).toThrow(/vertices must contain/);
    expect(() => createPathProbeCsv(base, [
      { distance: 0, x: 0, y: 0, elementId: "T1", value: Number.POSITIVE_INFINITY }
    ])).toThrow(/non-finite/);
    expect(() => createPathProbeCsv(base, [])).toThrow(/at least one sample/);
  });
});

  
  it("exports typed curve definition metadata and rejects malformed JSON", () => {
    const csv = createPathProbeCsv({
      ...base,
      geometry: {
        type: "circular-arc",
        definition: JSON.stringify({ center: { x: 0, y: 0 }, radius: 2, startAngle: 0, endAngle: 1 })
      }
    }, [{ distance: 0, x: 2, y: 0, elementId: "Q1", value: 5 }]);
    expect(csv).toContain("path_geometry_type,path_geometry_json");
    expect(csv).toContain('"circular-arc"');
    expect(csv).toContain('""radius"":2');
    expect(() => createPathProbeCsv({
      ...base, geometry: { type: "cubic-bezier", definition: "{bad json" }
    }, [{ distance: 0, x: 0, y: 0, elementId: "Q1", value: 5 }])).toThrow(/valid JSON/);
  });
