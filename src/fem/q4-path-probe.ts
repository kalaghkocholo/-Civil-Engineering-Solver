import type { PlaneStressQ4Model, PlaneStressMaterial2D } from "../domain/model";
import type { WorkspaceQ4SolveResult } from "./solver-client";
import { q4ShapeFunctions } from "./q4-element";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "./q4-eas5";
import type { CSTFormulation } from "./plane-stress-cst";
import { samplePolylinePath, type PathPoint2D } from "./path-geometry";
import type { StressRecoveryResult } from "./stress-recovery";

export type Q4PathField =
  | "ux" | "uy" | "displacement"
  | "sx" | "sy" | "txy" | "sz" | "vonMises"
  | "ex" | "ey" | "gammaXY";

export type Q4PathSample = {
  distance: number;
  x: number;
  y: number;
  elementId: string | null;
  value: number | null;
  regionIds?: string[];
};

export type Q4PathProbe = {
  field: Q4PathField;
  samples: Q4PathSample[];
  insideCount: number;
  outsideCount: number;
  recovery: "nodal-isoparametric" | "bilinear-gauss-point-reconstruction" | "direct-eas5-enhanced-strain-field" | "element-nodal-extrapolation" | "material-region-nodal-average";
};

function mapNaturalToPhysical(nodes: PlaneStressQ4Model["nodes"], xi: number, eta: number) {
  const shape = q4ShapeFunctions(xi, eta);
  return {
    x: shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0),
    y: shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0)
  };
}

function naturalCoordinates(
  nodes: PlaneStressQ4Model["nodes"],
  x: number,
  y: number
): { xi: number; eta: number } | null {
  let xi = 0, eta = 0;
  const spanX = Math.max(...nodes.map(node => node.x)) - Math.min(...nodes.map(node => node.x));
  const spanY = Math.max(...nodes.map(node => node.y)) - Math.min(...nodes.map(node => node.y));
  const coordinateMagnitude = Math.max(...nodes.flatMap(node => [Math.abs(node.x), Math.abs(node.y)]));
  const floatingTolerance = Number.EPSILON * coordinateMagnitude * 64;
  const geometricScale = Math.max(spanX, spanY, floatingTolerance, Number.MIN_VALUE);
  const physicalTolerance = Math.max(geometricScale * 1e-10, floatingTolerance);
  for (let iteration = 0; iteration < 20; iteration++) {
    const mapped = mapNaturalToPhysical(nodes, xi, eta);
    const rx = mapped.x - x, ry = mapped.y - y;
    if (Math.hypot(rx, ry) <= physicalTolerance) {
      return xi >= -1 - 1e-8 && xi <= 1 + 1e-8 && eta >= -1 - 1e-8 && eta <= 1 + 1e-8
        ? { xi: Math.max(-1, Math.min(1, xi)), eta: Math.max(-1, Math.min(1, eta)) }
        : null;
    }
    const dXi = [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4];
    const dEta = [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4];
    let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
    for (let i = 0; i < 4; i++) {
      j00 += dXi[i] * nodes[i].x; j01 += dEta[i] * nodes[i].x;
      j10 += dXi[i] * nodes[i].y; j11 += dEta[i] * nodes[i].y;
    }
    const determinant = j00 * j11 - j01 * j10;
    const jacobianScale = Math.max(Math.abs(j00), Math.abs(j01), Math.abs(j10), Math.abs(j11));
    if (!Number.isFinite(determinant) || !(jacobianScale > 0)
      || Math.abs(determinant) <= Number.EPSILON * jacobianScale * jacobianScale * 32) return null;
    const dXiStep = (j11 * rx - j01 * ry) / determinant;
    const dEtaStep = (-j10 * rx + j00 * ry) / determinant;
    xi -= dXiStep;
    eta -= dEtaStep;
    if (!Number.isFinite(xi) || !Number.isFinite(eta) || Math.abs(xi) > 4 || Math.abs(eta) > 4) return null;
  }
  return null;
}

function gaussFieldValue(
  point: WorkspaceQ4SolveResult["elements"][string]["integrationPoints"][number],
  field: Exclude<Q4PathField, "ux" | "uy" | "displacement">
): number {
  switch (field) {
    case "sx": return point.stress.sx;
    case "sy": return point.stress.sy;
    case "txy": return point.stress.txy;
    case "sz": return point.stress.sz;
    case "vonMises": return point.vonMises;
    case "ex": return point.strain.ex;
    case "ey": return point.strain.ey;
    case "gammaXY": return point.strain.gammaXY;
  }
}

/**
 * Extracts a physical path through Q4 elements. Displacements use isoparametric
 * nodal interpolation. EAS5 stress/strain samples use the direct enhanced-strain
 * evaluator at each path point; standard and Pian–Sumihara retain bilinear
 * reconstruction from their four reporting points. Nodal extrapolation/averaging
 * remains a separate visualization projection.
 */
export function extractQ4Path(
  model: PlaneStressQ4Model,
  result: WorkspaceQ4SolveResult,
  path: { points?: PathPoint2D[]; start?: PathPoint2D; end?: PathPoint2D; samples?: number },
  field: Q4PathField,
  options: { recoveryMethod?: "gauss" | "extrapolated" | "averaged"; recovery?: StressRecoveryResult; formulation?: CSTFormulation } = {}
): Q4PathProbe {
  const vertices = path.points ?? (path.start && path.end ? [path.start, path.end] : []);
  const count = path.samples ?? 51;
  const pathSamples = samplePolylinePath(vertices, count);
  const recoveryMethod=options.recoveryMethod??"gauss";
  if(recoveryMethod!=="gauss"&&!options.recovery)throw new Error("Q4 nodal path recovery requires a completed stress-recovery result.");
  const recoveredByElementNode=new Map((options.recovery?.contributions??[]).map(item=>[item.elementId+"::"+item.nodeId,item]));
  const nodesById = new Map(model.nodes.map(node => [node.id, node]));
  const materialsById = new Map(model.materials.map(material => [material.id, material]));
  const formulation = options.formulation ?? "plane-stress";
  const elements = model.elements.map(element => {
    const nodes = element.nodes.map(id => nodesById.get(id));
    if (nodes.some(node => !node)) throw new Error(`Q4 path element ${element.id} references a missing node.`);
    const state = result.elements[element.id];
    if (!state || state.integrationPoints.length !== 4) throw new Error(`Q4 path requires four reporting-point results for element ${element.id}.`);
    const validNodes = nodes as [NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>, NonNullable<(typeof nodes)[number]>];
    const material = materialsById.get(element.material) as PlaneStressMaterial2D | undefined;
    if (!material) throw new Error(`Q4 path element ${element.id} references a missing material.`);
    const dofs = element.nodes.flatMap(id => {
      const displacement = result.displacement[id];
      if (!displacement) throw new Error("Q4 path is missing nodal displacement results.");
      return [displacement.ux, displacement.uy];
    }) as [number, number, number, number, number, number, number, number];
    const xs = validNodes.map(node => node.x), ys = validNodes.map(node => node.y);
    return {
      id: element.id, nodes: validNodes, state, material, dofs,
      bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
    };
  });
  const eas5MatricesByElement = new Map<string, ReturnType<typeof computeQ4EAS5ElementMatrices>>();
  const samples: Q4PathSample[] = [];
  for (let index = 0; index < count; index++) {
    const { x, y, distance } = pathSamples[index];
    let located: (typeof elements)[number] | undefined;
    let natural: { xi: number; eta: number } | null = null;
    for (const element of elements) {
      const boxScale = Math.max(element.bounds.maxX - element.bounds.minX, element.bounds.maxY - element.bounds.minY, Number.MIN_VALUE);
      const coordinateMagnitude = Math.max(Math.abs(element.bounds.minX), Math.abs(element.bounds.maxX), Math.abs(element.bounds.minY), Math.abs(element.bounds.maxY));
      const boxTolerance = Math.max(boxScale * 1e-10, Number.EPSILON * coordinateMagnitude * 64);
      if (x < element.bounds.minX - boxTolerance || x > element.bounds.maxX + boxTolerance
        || y < element.bounds.minY - boxTolerance || y > element.bounds.maxY + boxTolerance) continue;
      const candidate = naturalCoordinates(element.nodes, x, y);
      if (candidate) { located = element; natural = candidate; break; }
    }
    if (!located || !natural) {
      samples.push({ distance, x, y, elementId: null, value: null });
      continue;
    }
    let value: number;
    if (field === "ux" || field === "uy" || field === "displacement") {
      const shape = q4ShapeFunctions(natural.xi, natural.eta);
      const components = located.nodes.map(node => result.displacement[node.id]);
      if (components.some(item => !item)) throw new Error("Q4 path is missing nodal displacement results.");
      const ux = shape.reduce((sum, weight, i) => sum + weight * components[i].ux, 0);
      const uy = shape.reduce((sum, weight, i) => sum + weight * components[i].uy, 0);
      value = field === "ux" ? ux : field === "uy" ? uy : Math.hypot(ux, uy);
    } else if(recoveryMethod!=="gauss") {
      const shape=q4ShapeFunctions(natural.xi,natural.eta);
      const recovered=located.nodes.map(node=>recoveredByElementNode.get(located!.id+"::"+node.id));
      if(recovered.some(item=>!item))throw new Error("Q4 path is missing element-nodal stress recovery values.");
      const states=recovered.map(item=>recoveryMethod==="averaged"?item!.averagedState:item!.elementState);
      const regionIds=[...new Set(recovered.map(item=>item!.regionId))];
      const interpolate=(key:"sx"|"sy"|"txy"|"sz")=>shape.reduce((sum,weight,i)=>sum+weight*states[i].stress[key],0);
      const interpolateStrain=(key:"ex"|"ey"|"gammaXY")=>shape.reduce((sum,weight,i)=>sum+weight*states[i].strain[key],0);
      const sx=interpolate("sx"),sy=interpolate("sy"),txy=interpolate("txy"),sz=interpolate("sz");
      if(field==="vonMises")value=Math.sqrt(0.5*((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)+3*txy*txy);
      else if(field==="sx")value=sx;
      else if(field==="sy")value=sy;
      else if(field==="txy")value=txy;
      else if(field==="sz")value=sz;
      else if(field==="ex")value=interpolateStrain("ex");
      else if(field==="ey")value=interpolateStrain("ey");
      else value=interpolateStrain("gammaXY");
      if(!Number.isFinite(value))throw new Error("Q4 recovered nodal path produced a non-finite value.");
      samples.push({distance,x,y,elementId:located.id,value,regionIds});
      continue;
    } else if (result.elementFormulation === "eas5") {
      let matrices = eas5MatricesByElement.get(located.id);
      if (!matrices) {
        matrices = computeQ4EAS5ElementMatrices(located.nodes, located.material, formulation);
        eas5MatricesByElement.set(located.id, matrices);
      }
      const point = evaluateQ4EAS5StateAtNaturalPoint(
        located.nodes, matrices, located.dofs, located.material,
        natural.xi, natural.eta, formulation
      );
      value = gaussFieldValue(point, field);
    } else {
      const points = located.state.integrationPoints;
      const normalizedXi = natural.xi * Math.sqrt(3);
      const normalizedEta = natural.eta * Math.sqrt(3);
      // q4-element stores points in nested-loop order: (-,-), (-,+), (+,-), (+,+).
      const gpShape = [
        (1 - normalizedXi) * (1 - normalizedEta) / 4,
        (1 - normalizedXi) * (1 + normalizedEta) / 4,
        (1 + normalizedXi) * (1 - normalizedEta) / 4,
        (1 + normalizedXi) * (1 + normalizedEta) / 4
      ];
      if (field === "vonMises") {
        const sx = points.reduce((sum, point, i) => sum + gpShape[i] * point.stress.sx, 0);
        const sy = points.reduce((sum, point, i) => sum + gpShape[i] * point.stress.sy, 0);
        const txy = points.reduce((sum, point, i) => sum + gpShape[i] * point.stress.txy, 0);
        const sz = points.reduce((sum, point, i) => sum + gpShape[i] * point.stress.sz, 0);
        value = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
      } else {
        value = points.reduce((sum, point, i) => sum + gpShape[i] * gaussFieldValue(point, field), 0);
      }
    }
    if (!Number.isFinite(value)) throw new Error("Q4 path extraction produced a non-finite value.");
    samples.push({ distance, x, y, elementId: located.id, value });
  }
  const insideCount = samples.filter(sample => sample.value !== null).length;
  return {
    field, samples, insideCount, outsideCount: count - insideCount,
    recovery: field === "ux" || field === "uy" || field === "displacement"
      ? "nodal-isoparametric" : recoveryMethod==="extrapolated" ? "element-nodal-extrapolation"
      : recoveryMethod==="averaged" ? "material-region-nodal-average"
      : result.elementFormulation === "eas5" ? "direct-eas5-enhanced-strain-field" : "bilinear-gauss-point-reconstruction"
  };
}
