import type { Node2D, Q8Element2D, PlaneStressMaterial2D } from "../../domain/model";
import { evaluateQ8ElementStateAtPhysicalPoint, q8ShapeFunctions } from "../q8-element";
import type { CSTFormulation } from "../plane-stress-cst";
import type { S235DisplacementPoint } from "./s235-dic";

export type S235RawDICMetrics = {
  count: number;
  skipped: number;
  ux: { maeMm: number; rmseMm: number; normalizedL2: number | null };
  uy: { maeMm: number; rmseMm: number; normalizedL2: number | null };
  combinedNormalizedL2: number | null;
  spatialBlock: {
    xMinMm: number; xMaxMm: number; pointCount: number;
    uxRmseMm: number; uyRmseMm: number;
  };
  spatialBands: Array<{
    xMinMm: number; xMaxMm: number; count: number;
    uxRmseMm: number; uyRmseMm: number;
    uxMeanErrorMm: number; uyMeanErrorMm: number;
  }>;
};

/**
 * Evaluate the solved Q8 displacement field at raw DIC coordinates.
 * The rightmost 20% x-strip is reported separately as a spatial-block diagnostic.
 * It is NOT an independent validation set when material parameters were calibrated
 * using the full-field dataset; callers must preserve that provenance caveat.
 */
export function compareS235RawDIC(input: {
  nodes: Node2D[];
  elements: Q8Element2D[];
  material: PlaneStressMaterial2D;
  displacement: Record<string, { ux: number; uy: number }>;
  points: S235DisplacementPoint[];
  formulation: CSTFormulation;
}): S235RawDICMetrics {
  const nodeById = new Map(input.nodes.map(node => [node.id, node]));
  const elements = input.elements.map(element => {
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (nodes.some(node => !node)) throw new Error(`Q8 element ${element.id} references an absent node.`);
    const valid = nodes as Node2D[];
    return {
      nodes: valid as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D],
      displacement: valid.flatMap(node => {
        const value = input.displacement[node.id];
        if (!value) throw new Error(`Missing solved displacement for node ${node.id}.`);
        return [value.ux, value.uy];
      }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number],
      bounds: {
        minX: Math.min(...valid.map(node => node.x)), maxX: Math.max(...valid.map(node => node.x)),
        minY: Math.min(...valid.map(node => node.y)), maxY: Math.max(...valid.map(node => node.y))
      }
    };
  });
  const errors: Array<{ ex: number; ey: number; ox: number; oy: number; x: number }> = [];
  let skipped = 0;
  for (const point of input.points) {
    const candidates = elements.filter(element =>
      point.x >= element.bounds.minX - 1e-10 && point.x <= element.bounds.maxX + 1e-10
      && point.y >= element.bounds.minY - 1e-10 && point.y <= element.bounds.maxY + 1e-10
    );
    let prediction: { ux: number; uy: number } | null = null;
    for (const element of candidates) {
      try {
        const state = evaluateQ8ElementStateAtPhysicalPoint(
          element.nodes, input.material, element.displacement, point.x, point.y, input.formulation
        );
        const shape = state.naturalCoordinates;
        // Reconstruct displacement from Q8 shape functions at the inverse-mapped point.
        const N = q8ShapeFunctions(shape.xi, shape.eta);
        let ux = 0, uy = 0;
        for (let i = 0; i < 8; i++) { ux += N[i] * element.displacement[2*i]; uy += N[i] * element.displacement[2*i+1]; }
        prediction = { ux, uy };
        break;
      } catch {
        // Candidate bounding boxes overlap; try the next element.
      }
    }
    if (!prediction) { skipped++; continue; }
    errors.push({ ex: prediction.ux - point.ux, ey: prediction.uy - point.uy, ox: point.ux, oy: point.uy, x: point.x });
  }
  if (!errors.length) throw new Error("No raw DIC points could be evaluated inside the Q8 mesh.");
  const metric = (errorKey: "ex" | "ey", observedKey: "ox" | "oy") => {
    const sumSq = errors.reduce((sum, item) => sum + item[errorKey] ** 2, 0);
    const refNorm = Math.sqrt(errors.reduce((sum, item) => sum + item[observedKey] ** 2, 0));
    return {
      maeMm: errors.reduce((sum, item) => sum + Math.abs(item[errorKey]), 0) / errors.length * 1000,
      rmseMm: Math.sqrt(sumSq / errors.length) * 1000,
      normalizedL2: refNorm > 0 ? Math.sqrt(sumSq) / refNorm : null
    };
  };
  const ux = metric("ex", "ox"), uy = metric("ey", "oy");
  const xMin = Math.min(...errors.map(item => item.x));
  const xMax = Math.max(...errors.map(item => item.x));
  const spatialBands = new Map<number, typeof errors>();
  for (const item of errors) {
    const xMm = item.x * 1000;
    const lower = Math.floor(xMm / 8) * 8;
    const band = spatialBands.get(lower) ?? [];
    band.push(item);
    spatialBands.set(lower, band);
  }
  const spatialBandResults = [...spatialBands.entries()].sort((a,b) => a[0]-b[0]).map(([xMinMm, band]) => {
    const mean = (key: "ex" | "ey") => band.reduce((sum,item)=>sum+item[key],0)/band.length*1000;
    const rmse = (key: "ex" | "ey") => Math.sqrt(band.reduce((sum,item)=>sum+item[key]**2,0)/band.length)*1000;
    return {
      xMinMm, xMaxMm:xMinMm+8, count:band.length,
      uxRmseMm:rmse("ex"), uyRmseMm:rmse("ey"),
      uxMeanErrorMm:mean("ex"), uyMeanErrorMm:mean("ey")
    };
  });
  const blockMin = xMin + 0.8 * (xMax - xMin);
  const block = errors.filter(item => item.x >= blockMin);
  const blockRmse = (key: "ex" | "ey") => block.length
    ? Math.sqrt(block.reduce((sum, item) => sum + item[key] ** 2, 0) / block.length) * 1000 : NaN;
  const combinedRef = Math.sqrt(errors.reduce((sum, item) => sum + item.ox ** 2 + item.oy ** 2, 0));
  const combinedError = Math.sqrt(errors.reduce((sum, item) => sum + item.ex ** 2 + item.ey ** 2, 0));
  return {
    count: errors.length, skipped, ux, uy,
    combinedNormalizedL2: combinedRef > 0 ? combinedError / combinedRef : null,
    spatialBlock: { xMinMm: blockMin * 1000, xMaxMm: xMax * 1000, pointCount: block.length, uxRmseMm: blockRmse("ex"), uyRmseMm: blockRmse("ey") },
    spatialBands: spatialBandResults
  };
}

