import type { PlaneStressCSTModel } from "../domain/model";
import type { PlaneStressCSTResult } from "./plane-stress-cst";
import type { StressRecoveryResult } from "./stress-recovery";
import { samplePolylinePath, type PathPoint2D } from "./path-geometry";


export type ScalarContourVertex = { x: number; y: number; value: number };

/** Clip a linearly interpolated scalar polygon to one side of an iso-value. */
export function clipScalarPolygon(
  vertices: ScalarContourVertex[], threshold: number, keepAbove: boolean
): ScalarContourVertex[] {
  if (vertices.length === 0) return [];
  if (!Number.isFinite(threshold) || vertices.some(vertex =>
    !Number.isFinite(vertex.x) || !Number.isFinite(vertex.y) || !Number.isFinite(vertex.value)
  )) throw new Error("Scalar contour polygon requires finite coordinates and values.");
  const output: ScalarContourVertex[] = [];
  for (let index = 0; index < vertices.length; index++) {
    const current = vertices[index];
    const next = vertices[(index + 1) % vertices.length];
    const currentInside = keepAbove ? current.value >= threshold : current.value <= threshold;
    const nextInside = keepAbove ? next.value >= threshold : next.value <= threshold;
    if (currentInside) output.push(current);
    if (currentInside !== nextInside) {
      const ratio = (threshold - current.value) / (next.value - current.value);
      output.push({
        x: current.x + ratio * (next.x - current.x),
        y: current.y + ratio * (next.y - current.y),
        value: threshold
      });
    }
  }
  return output;
}

export type CSTContourField =
  | "ux" | "uy" | "displacement"
  | "ex" | "ey" | "gammaXY"
  | "sx" | "sy" | "sz" | "txy" | "principal1" | "principal2" | "vonMises";

export const CST_CONTOUR_FIELDS: { value: CSTContourField; label: string; unit: string; location: "nodal" | "element" }[] = [
  { value: "displacement", label: "Displacement magnitude", unit: "mm", location: "nodal" },
  { value: "ux", label: "Displacement UX", unit: "mm", location: "nodal" },
  { value: "uy", label: "Displacement UY", unit: "mm", location: "nodal" },
  { value: "sx", label: "Normal stress SX", unit: "MPa", location: "element" },
  { value: "sy", label: "Normal stress SY", unit: "MPa", location: "element" },
  { value: "txy", label: "Shear stress TXY", unit: "MPa", location: "element" },
  { value: "sz", label: "Out-of-plane normal stress SZ", unit: "MPa", location: "element" },
  { value: "principal1", label: "In-plane maximum principal stress", unit: "MPa", location: "element" },
  { value: "principal2", label: "In-plane minimum principal stress", unit: "MPa", location: "element" },
  { value: "vonMises", label: "Von Mises stress", unit: "MPa", location: "element" },
  { value: "ex", label: "Normal strain EX", unit: "με", location: "element" },
  { value: "ey", label: "Normal strain EY", unit: "με", location: "element" },
  { value: "gammaXY", label: "Engineering shear strain", unit: "με", location: "element" }
];

export function getNodalContourValues(
  model: PlaneStressCSTModel,
  result: PlaneStressCSTResult,
  field: Extract<CSTContourField, "ux" | "uy" | "displacement">
): Record<string, number> {
  return Object.fromEntries(model.nodes.map(node => {
    const displacement = result.displacement[node.id];
    if (!displacement) throw new Error(`Missing displacement result for node ${node.id}.`);
    const value = field === "ux" ? displacement.ux
      : field === "uy" ? displacement.uy
      : Math.hypot(displacement.ux, displacement.uy);
    return [node.id, value];
  }));
}

export function getElementContourValue(
  result: PlaneStressCSTResult,
  elementId: string,
  field: Exclude<CSTContourField, "ux" | "uy" | "displacement">
): number {
  const element = result.elements[elementId];
  if (!element) throw new Error(`Missing element result for ${elementId}.`);
  const { sx, sy, txy } = element.stress;
  switch (field) {
    case "sx": return sx;
    case "sy": return sy;
    case "sz": return element.stress.sz ?? 0;
    case "txy": return txy;
    case "vonMises": return element.vonMises;
    case "principal1": return (sx + sy) / 2 + Math.hypot((sx - sy) / 2, txy);
    case "principal2": return (sx + sy) / 2 - Math.hypot((sx - sy) / 2, txy);
    case "ex": return element.strain.ex;
    case "ey": return element.strain.ey;
    case "gammaXY": return element.strain.gammaXY;
  }
}

export function contourRange(values: number[]): { min: number; max: number } {
  if (values.length === 0 || values.some(value => !Number.isFinite(value))) {
    throw new Error("Contour values must be a non-empty collection of finite numbers.");
  }
  return { min: Math.min(...values), max: Math.max(...values) };
}

const STOPS = [
  { at: 0, rgb: [40, 92, 190] },
  { at: 0.25, rgb: [36, 174, 207] },
  { at: 0.5, rgb: [74, 177, 112] },
  { at: 0.75, rgb: [238, 195, 68] },
  { at: 1, rgb: [198, 61, 55] }
];

export function contourColor(value: number, range: { min: number; max: number }): string {
  if (!Number.isFinite(value) || !Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max < range.min) {
    throw new Error("Contour color requires finite values and an ordered range.");
  }
  const ratio = range.max === range.min ? 0.5 : Math.max(0, Math.min(1, (value - range.min) / (range.max - range.min)));
  const upperIndex = STOPS.findIndex(stop => stop.at >= ratio);
  const upper = STOPS[Math.max(1, upperIndex)];
  const lower = STOPS[Math.max(0, upperIndex - 1)];
  const local = (ratio - lower.at) / (upper.at - lower.at);
  const rgb = lower.rgb.map((channel, index) => Math.round(channel + (upper.rgb[index] - channel) * local));
  return `#${rgb.map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
}


export type CSTPathSample = {
  distance: number;
  x: number;
  y: number;
  elementId: string | null;
  value: number | null;
  regionIds?: string[];
};

export type CSTPathProbe = {
  field: CSTContourField;
  samples: CSTPathSample[];
  insideCount: number;
  outsideCount: number;
  recovery: "nodal-linear" | "element-constant" | "material-region-nodal-average";
};

/** Extract a straight path using linear CST barycentric coordinates. */
export function extractCSTPath(
  model: PlaneStressCSTModel,
  result: PlaneStressCSTResult,
  path: { points?: PathPoint2D[]; start?: PathPoint2D; end?: PathPoint2D; samples?: number },
  field: CSTContourField,
  options: { recoveryMethod?: "element" | "averaged"; recovery?: StressRecoveryResult } = {}
): CSTPathProbe {
  const vertices = path.points ?? (path.start && path.end ? [path.start, path.end] : []);
  const count = path.samples ?? 51;
  const pathSamples = samplePolylinePath(vertices, count);
  const recoveryMethod=options.recoveryMethod??"element";
  if(recoveryMethod==="averaged"&&!options.recovery)throw new Error("CST averaged path recovery requires a completed stress-recovery result.");
  const recoveredByElementNode=new Map((options.recovery?.contributions??[]).map(item=>[item.elementId+"::"+item.nodeId,item]));
  const nodesById = new Map(model.nodes.map(node => [node.id, node]));
  const elements = model.elements.map(element => {
    const nodes = element.nodes.map(id => nodesById.get(id));
    if (nodes.some(node => !node)) throw new Error(`CST path element ${element.id} references a missing node.`);
    const [a, b, c] = nodes as NonNullable<(typeof nodes)[number]>[];
    const denominator = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const edgeScale = Math.max(
      (b.x-a.x)**2 + (b.y-a.y)**2,
      (c.x-b.x)**2 + (c.y-b.y)**2,
      (a.x-c.x)**2 + (a.y-c.y)**2
    );
    if (!Number.isFinite(denominator) || Math.abs(denominator) <= Number.EPSILON * edgeScale * 32) {
      throw new Error(`CST path element ${element.id} is degenerate.`);
    }
    if (!result.elements[element.id]) throw new Error(`CST path requires a result for element ${element.id}.`);
    return { id: element.id, nodes: [a, b, c] as [typeof a, typeof b, typeof c], denominator };
  });
  const nodalField = field === "ux" || field === "uy" || field === "displacement";
  const samples: CSTPathSample[] = [];
  for (let index = 0; index < count; index++) {
    const { x, y, distance } = pathSamples[index];
    let sample: CSTPathSample | null = null;
    for (const element of elements) {
      const [a,b,c] = element.nodes;
      const px=x-a.x, py=y-a.y;
      const lB = (px*(c.y-a.y)-py*(c.x-a.x))/element.denominator;
      const lC = ((b.x-a.x)*py-(b.y-a.y)*px)/element.denominator;
      const weights = [1-lB-lC,lB,lC];
      if (weights.some(weight => weight < -1e-10 || weight > 1+1e-10)) continue;
      let value: number;
      if (nodalField) {
        const displacement = element.nodes.map(node => result.displacement[node.id]);
        if (displacement.some(item => !item)) throw new Error("CST path is missing nodal displacement results.");
        const ux = weights.reduce((sum, weight, i) => sum + weight*displacement[i].ux, 0);
        const uy = weights.reduce((sum, weight, i) => sum + weight*displacement[i].uy, 0);
        value = field === "ux" ? ux : field === "uy" ? uy : Math.hypot(ux,uy);
      } else if(recoveryMethod==="averaged") {
        const recovered=element.nodes.map(node=>recoveredByElementNode.get(element.id+"::"+node.id));
        if(recovered.some(item=>!item))throw new Error("CST path is missing element-nodal stress recovery values.");
        const states=recovered.map(item=>item!.averagedState);
        const regionIds=[...new Set(recovered.map(item=>item!.regionId))];
        const interpolate=(key:"sx"|"sy"|"sz"|"txy")=>weights.reduce((sum,weight,i)=>sum+weight*states[i].stress[key],0);
        const interpolateStrain=(key:"ex"|"ey"|"gammaXY")=>weights.reduce((sum,weight,i)=>sum+weight*states[i].strain[key],0);
        const sx=interpolate("sx"),sy=interpolate("sy"),sz=interpolate("sz"),txy=interpolate("txy");
        if(field==="sx")value=sx;
        else if(field==="sy")value=sy;
        else if(field==="sz")value=sz;
        else if(field==="txy")value=txy;
        else if(field==="ex")value=interpolateStrain("ex");
        else if(field==="ey")value=interpolateStrain("ey");
        else if(field==="gammaXY")value=interpolateStrain("gammaXY");
        else if(field==="vonMises")value=Math.sqrt(0.5*((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)+3*txy*txy);
        else if(field==="principal1"||field==="principal2"){
          const center=(sx+sy)/2, radius=Math.hypot((sx-sy)/2,txy);
          value=center+(field==="principal1"?radius:-radius);
        } else throw new Error("Unsupported CST recovered path field.");
        if(!Number.isFinite(value))throw new Error("CST recovered nodal path produced a non-finite value.");
        sample={distance,x,y,elementId:element.id,value,regionIds};
        break;
      } else {
        value = getElementContourValue(result, element.id, field as Exclude<CSTContourField, "ux" | "uy" | "displacement">);
      }
      if (!Number.isFinite(value)) throw new Error("CST path extraction produced a non-finite value.");
      sample = { distance, x, y, elementId: element.id, value };
      break;
    }
    samples.push(sample ?? { distance, x, y, elementId: null, value: null });
  }
  const insideCount = samples.filter(sample => sample.value !== null).length;
  return {
    field, samples, insideCount, outsideCount: count-insideCount,
    recovery: nodalField ? "nodal-linear" : recoveryMethod==="averaged" ? "material-region-nodal-average" : "element-constant"
  };
}
