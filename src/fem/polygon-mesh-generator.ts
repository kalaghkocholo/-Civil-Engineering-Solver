import type { CSTElement2D, Node2D, PlaneStressCSTModel } from "../domain/model";
import { MAX_STRUCTURED_MESH_NODES } from "./mesh-generator";

export type PolygonVertex2D = { x: number; y: number };
export type PolygonCSTMeshOptions = {
  vertices: PolygonVertex2D[];
  materialId: string;
  refinementLevels?: number;
};
export type PolygonCSTMesh = {
  nodes: Node2D[];
  elements: CSTElement2D[];
  boundaryNodeIds: string[];
  area: number;
  refinementLevels: number;
};

type Point = { x: number; y: number };
type Triangle = [number, number, number];

const MAX_POLYGON_ELEMENTS = 10_000;
const GEOMETRY_TOLERANCE = 1e-12;

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function signedArea(points: Point[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}
function onSegment(a: Point, b: Point, p: Point, tolerance: number): boolean {
  return Math.abs(cross(a, b, p)) <= tolerance
    && p.x >= Math.min(a.x, b.x) - tolerance && p.x <= Math.max(a.x, b.x) + tolerance
    && p.y >= Math.min(a.y, b.y) - tolerance && p.y <= Math.max(a.y, b.y) + tolerance;
}
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point, tolerance: number): boolean {
  const abC = cross(a, b, c), abD = cross(a, b, d);
  const cdA = cross(c, d, a), cdB = cross(c, d, b);
  if (((abC > tolerance && abD < -tolerance) || (abC < -tolerance && abD > tolerance))
    && ((cdA > tolerance && cdB < -tolerance) || (cdA < -tolerance && cdB > tolerance))) return true;
  return onSegment(a, b, c, tolerance) || onSegment(a, b, d, tolerance)
    || onSegment(c, d, a, tolerance) || onSegment(c, d, b, tolerance);
}
function pointInTriangle(p: Point, a: Point, b: Point, c: Point, tolerance: number): boolean {
  return cross(a, b, p) >= -tolerance && cross(b, c, p) >= -tolerance && cross(c, a, p) >= -tolerance;
}

function normalizePolygon(input: PolygonVertex2D[]): { points: Point[]; area: number } {
  if (!Array.isArray(input) || input.length < 3) throw new Error("A polygon requires at least three ordered vertices.");
  if (input.length > 500) throw new Error("Polygon input is limited to 500 boundary vertices.");
  if (input.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Polygon coordinates must be finite numbers in metres.");
  }
  const raw = input.map(point => ({ x: point.x, y: point.y }));
  const minX = Math.min(...raw.map(point => point.x)), maxX = Math.max(...raw.map(point => point.x));
  const minY = Math.min(...raw.map(point => point.y)), maxY = Math.max(...raw.map(point => point.y));
  const scale = Math.max(maxX - minX, maxY - minY);
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error("Polygon has zero or invalid geometric extent.");
  const origin = { x: minX, y: minY };
  const normalized = raw.map(point => ({ x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale }));
  const points: Point[] = [];
  for (const point of normalized) {
    const previous = points[points.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > GEOMETRY_TOLERANCE) points.push(point);
  }
  if (points.length > 2 && Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) <= GEOMETRY_TOLERANCE) points.pop();
  if (points.length < 3) throw new Error("Polygon has fewer than three distinct consecutive vertices.");
  for (let i = 0; i < points.length; i++) {
    const previous = points[(i + points.length - 1) % points.length];
    const current = points[i], next = points[(i + 1) % points.length];
    if (Math.abs(cross(previous, current, next)) <= GEOMETRY_TOLERANCE
      && (current.x - previous.x) * (current.x - next.x) + (current.y - previous.y) * (current.y - next.y) <= GEOMETRY_TOLERANCE) {
      throw new Error("Polygon contains a collinear or overlapping boundary segment; remove redundant vertices.");
    }
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i || j === (i + 1) % points.length || i === (j + 1) % points.length) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if (segmentsIntersect(a, b, c, d, GEOMETRY_TOLERANCE)) {
        throw new Error("Polygon boundary self-intersects or touches itself; only simple polygons are supported.");
      }
    }
  }
  let area = signedArea(points);
  if (Math.abs(area) <= GEOMETRY_TOLERANCE) throw new Error("Polygon area is zero or numerically degenerate.");
  if (area < 0) { points.reverse(); area = -area; }
  const physicalArea = area * scale * scale;
  if (!Number.isFinite(physicalArea) || physicalArea <= 0) throw new Error("Polygon physical area is outside the finite numeric range.");
  return {
    points: points.map(point => ({ x: origin.x + point.x * scale, y: origin.y + point.y * scale })),
    area: physicalArea
  };
}

function triangulateSimplePolygon(points: Point[]): Triangle[] {
  const minX = Math.min(...points.map(point => point.x)), maxX = Math.max(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y)), maxY = Math.max(...points.map(point => point.y));
  const scale = Math.max(maxX - minX, maxY - minY);
  const local = points.map(point => ({ x: (point.x - minX) / scale, y: (point.y - minY) / scale }));
  const remaining = local.map((_, index) => index);
  const triangles: Triangle[] = [];
  let guard = 0;
  while (remaining.length > 3) {
    let clipped = false;
    for (let cursor = 0; cursor < remaining.length; cursor++) {
      const previous = remaining[(cursor + remaining.length - 1) % remaining.length];
      const current = remaining[cursor], next = remaining[(cursor + 1) % remaining.length];
      const a = local[previous], b = local[current], c = local[next];
      if (cross(a, b, c) <= GEOMETRY_TOLERANCE) continue;
      let containsVertex = false;
      for (const candidate of remaining) {
        if (candidate === previous || candidate === current || candidate === next) continue;
        if (pointInTriangle(local[candidate], a, b, c, GEOMETRY_TOLERANCE)) { containsVertex = true; break; }
      }
      if (containsVertex) continue;
      triangles.push([previous, current, next]);
      remaining.splice(cursor, 1);
      clipped = true;
      break;
    }
    guard++;
    if (!clipped || guard > points.length * points.length) {
      throw new Error("Polygon could not be triangulated robustly; inspect narrow features or nearly collinear vertices.");
    }
  }
  triangles.push([remaining[0], remaining[1], remaining[2]]);
  return triangles;
}

function refineTriangles(points: Point[], triangles: Triangle[], levels: number): { points: Point[]; triangles: Triangle[] } {
  let currentPoints = [...points], currentTriangles = [...triangles];
  for (let level = 0; level < levels; level++) {
    const midpointCache = new Map<string, number>();
    const midpoint = (a: number, b: number): number => {
      const key = a < b ? a + ":" + b : b + ":" + a;
      const existing = midpointCache.get(key);
      if (existing !== undefined) return existing;
      const p = currentPoints[a], q = currentPoints[b];
      const index = currentPoints.length;
      currentPoints.push({ x: p.x / 2 + q.x / 2, y: p.y / 2 + q.y / 2 });
      midpointCache.set(key, index);
      return index;
    };
    const next: Triangle[] = [];
    for (const [a, b, c] of currentTriangles) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    if (currentPoints.length > MAX_STRUCTURED_MESH_NODES || next.length > MAX_POLYGON_ELEMENTS) {
      throw new Error("Polygon refinement exceeds safety limits (5,000 nodes, 10,000 triangles). Reduce refinement levels.");
    }
    currentTriangles = next;
  }
  return { points: currentPoints, triangles: currentTriangles };
}

export function generatePolygonCSTMesh(options: PolygonCSTMeshOptions): PolygonCSTMesh {
  if (typeof options.materialId !== "string" || !options.materialId.trim()) throw new Error("A valid material ID is required for polygon meshing.");
  const refinementLevels = options.refinementLevels ?? 0;
  if (!Number.isSafeInteger(refinementLevels) || refinementLevels < 0 || refinementLevels > 5) {
    throw new Error("Polygon refinement levels must be an integer from 0 to 5.");
  }
  const normalized = normalizePolygon(options.vertices);
  const baseTriangles = triangulateSimplePolygon(normalized.points);
  const refined = refineTriangles(normalized.points, baseTriangles, refinementLevels);
  const nodes: Node2D[] = refined.points.map((point, index) => ({ id: "P" + (index + 1), x: point.x, y: point.y }));
  const elements: CSTElement2D[] = refined.triangles.map((triangle, index) => ({
    id: "PT" + (index + 1),
    nodes: triangle.map(nodeIndex => nodes[nodeIndex].id) as [string, string, string],
    material: options.materialId
  }));
  const edgeUse = new Map<string, { count: number; a: string; b: string }>();
  for (const element of elements) {
    for (let edge = 0; edge < 3; edge++) {
      const a = element.nodes[edge], b = element.nodes[(edge + 1) % 3];
      const key = a < b ? a + ":" + b : b + ":" + a;
      const entry = edgeUse.get(key);
      if (entry) entry.count++;
      else edgeUse.set(key, { count: 1, a, b });
    }
  }
  const boundary = new Set<string>();
  for (const edge of edgeUse.values()) if (edge.count === 1) { boundary.add(edge.a); boundary.add(edge.b); }
  const boundaryNodeIds = [...boundary].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return { nodes, elements, boundaryNodeIds, area: normalized.area, refinementLevels };
}

export function createPolygonCSTModel(
  options: PolygonCSTMeshOptions,
  materials: PlaneStressCSTModel["materials"]
): PlaneStressCSTModel {
  const mesh = generatePolygonCSTMesh(options);
  const material = materials.find(item => item.id === options.materialId);
  if (!material) throw new Error("The selected polygon mesh material does not exist.");
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("The selected polygon mesh material has invalid elastic properties or thickness.");
  }
  return {
    nodes: mesh.nodes, elements: mesh.elements, materials: materials.map(item => ({ ...item })),
    loads: [], supports: [], edgeTractions: [], bodyForces: []
  };
}
