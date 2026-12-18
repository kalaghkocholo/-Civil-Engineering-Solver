import type { InputStrokePoint } from "./schema";

type Point = { x: number; y: number };

function distancePointToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const projection = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + projection * dx), point.y - (start.y + projection * dy));
}

type EraserSegment = { start: Point; end: Point };
type EraserPathIndex = {
  radius: number;
  cellSize: number;
  singlePoint?: Point;
  buckets: Map<number, Map<number, EraserSegment[]>>;
};

const eraserPathIndexCache = new WeakMap<readonly Point[], Map<number, EraserPathIndex>>();

type PointBounds = { minX: number; minY: number; maxX: number; maxY: number };
const strokeBoundsCache = new WeakMap<readonly InputStrokePoint[], PointBounds>();
const eraserBoundsCache = new WeakMap<readonly Point[], PointBounds>();

function boundsOfPoints(points: readonly Point[]): PointBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}

function getStrokeBounds(points: readonly InputStrokePoint[]): PointBounds {
  let bounds = strokeBoundsCache.get(points);
  if (!bounds) {
    bounds = boundsOfPoints(points);
    strokeBoundsCache.set(points, bounds);
  }
  return bounds;
}

function getEraserBounds(points: readonly Point[]): PointBounds {
  let bounds = eraserBoundsCache.get(points);
  if (!bounds) {
    bounds = boundsOfPoints(points);
    eraserBoundsCache.set(points, bounds);
  }
  return bounds;
}

function boundsOverlapWithRadius(stroke: PointBounds, eraser: PointBounds, radius: number): boolean {
  return stroke.minX <= eraser.maxX + radius && stroke.maxX >= eraser.minX - radius
    && stroke.minY <= eraser.maxY + radius && stroke.maxY >= eraser.minY - radius;
}

function buildEraserPathIndex(path: readonly Point[], radius: number): EraserPathIndex {
  const cellSize = Math.max(8, radius * 2);
  const radiusCells = Math.max(1, Math.ceil(radius / cellSize));
  const buckets = new Map<number, Map<number, EraserSegment[]>>();
  const addSegment = (cellX: number, cellY: number, segment: EraserSegment) => {
    let row = buckets.get(cellX);
    if (!row) { row = new Map<number, EraserSegment[]>(); buckets.set(cellX, row); }
    const cell = row.get(cellY);
    if (cell) cell.push(segment);
    else row.set(cellY, [segment]);
  };
  const addExpandedCell = (
    cellX: number,
    cellY: number,
    segment: EraserSegment,
    visited: Set<string>,
  ) => {
    for (let offsetX = -radiusCells; offsetX <= radiusCells; offsetX += 1) {
      for (let offsetY = -radiusCells; offsetY <= radiusCells; offsetY += 1) {
        const targetX = cellX + offsetX;
        const targetY = cellY + offsetY;
        const key = `${targetX},${targetY}`;
        if (visited.has(key)) continue;
        visited.add(key);
        addSegment(targetX, targetY, segment);
      }
    }
  };

  for (let index = 1; index < path.length; index += 1) {
    const start = path[index - 1];
    const end = path[index];
    const segment = { start, end };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);
    const deltaX = stepX === 0 ? Number.POSITIVE_INFINITY : cellSize / Math.abs(dx);
    const deltaY = stepY === 0 ? Number.POSITIVE_INFINITY : cellSize / Math.abs(dy);
    let cellX = Math.floor(start.x / cellSize);
    let cellY = Math.floor(start.y / cellSize);
    const endCellX = Math.floor(end.x / cellSize);
    const endCellY = Math.floor(end.y / cellSize);
    let maxX = stepX > 0
      ? ((cellX + 1) * cellSize - start.x) / dx
      : stepX < 0 ? (start.x - cellX * cellSize) / -dx : Number.POSITIVE_INFINITY;
    let maxY = stepY > 0
      ? ((cellY + 1) * cellSize - start.y) / dy
      : stepY < 0 ? (start.y - cellY * cellSize) / -dy : Number.POSITIVE_INFINITY;
    const visited = new Set<string>();

    // Traverse only grid cells crossed by the segment, then include nearby
    // cells touched by the eraser radius. This avoids filling the whole
    // axis-aligned bounding rectangle for long diagonal paths.
    addExpandedCell(cellX, cellY, segment, visited);
    while (cellX !== endCellX || cellY !== endCellY) {
      if (maxX < maxY) {
        cellX += stepX;
        maxX += deltaX;
      } else if (maxY < maxX) {
        cellY += stepY;
        maxY += deltaY;
      } else {
        // At a grid corner, the radius expansion also covers both side cells.
        cellX += stepX;
        cellY += stepY;
        maxX += deltaX;
        maxY += deltaY;
      }
      addExpandedCell(cellX, cellY, segment, visited);
    }
  }
  return { radius, cellSize, singlePoint: path.length === 1 ? path[0] : undefined, buckets };
}

function getEraserPathIndex(path: readonly Point[], radius: number): EraserPathIndex {
  let byRadius = eraserPathIndexCache.get(path);
  if (!byRadius) {
    byRadius = new Map<number, EraserPathIndex>();
    eraserPathIndexCache.set(path, byRadius);
  }
  let index = byRadius.get(radius);
  if (!index) {
    index = buildEraserPathIndex(path, radius);
    byRadius.set(radius, index);
  }
  return index;
}

function distancePointToIndexedPath(point: Point, index: EraserPathIndex): number {
  if (index.singlePoint) return Math.hypot(point.x - index.singlePoint.x, point.y - index.singlePoint.y);
  const cellX = Math.floor(point.x / index.cellSize);
  const cellY = Math.floor(point.y / index.cellSize);
  const candidates = index.buckets.get(cellX)?.get(cellY);
  if (!candidates) return Number.POSITIVE_INFINITY;
  let nearest = Number.POSITIVE_INFINITY;
  for (const segment of candidates) {
    nearest = Math.min(nearest, distancePointToSegment(point, segment.start, segment.end));
    if (nearest <= index.radius) return nearest;
  }
  return nearest;
}

function interpolatePoint(start: InputStrokePoint, end: InputStrokePoint, ratio: number): InputStrokePoint {
  return {
    x: start.x + (end.x - start.x) * ratio,
    y: start.y + (end.y - start.y) * ratio,
    ...(start.t !== undefined && end.t !== undefined
      ? { t: start.t + (end.t - start.t) * ratio }
      : {}),
    ...(start.pressure !== undefined && end.pressure !== undefined
      ? { pressure: start.pressure + (end.pressure - start.pressure) * ratio }
      : {}),
  };
}

/** Split a stroke into the untouched runs left after a swept circular eraser pass. */
export function eraseStrokeSegments(
  points: readonly InputStrokePoint[],
  eraserPath: readonly Point[],
  radius: number,
): InputStrokePoint[][] {
  if (points.length < 2 || eraserPath.length === 0 || !Number.isFinite(radius) || radius <= 0) {
    return [points.map(point => ({ ...point }))];
  }
  // Most strokes are far from the active eraser. Cached bounds let the live
  // preview skip their point sampling entirely; unchanged immutable points are reused.
  if (!boundsOverlapWithRadius(getStrokeBounds(points), getEraserBounds(eraserPath), radius)) {
    return [points as InputStrokePoint[]];
  }

  const stepLength = Math.max(1, Math.min(4, radius * 0.35));
  const eraserIndex = getEraserPathIndex(eraserPath, radius);
  const runs: InputStrokePoint[][] = [];
  let current: InputStrokePoint[] = [];
  let touched = false;

  const append = (point: InputStrokePoint) => {
    const previous = current[current.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 0.05) current.push(point);
  };
  const finishRun = () => {
    if (current.length >= 2) runs.push(current);
    current = [];
  };

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const steps = Math.max(1, Math.ceil(length / stepLength));
    for (let sample = 0; sample <= steps; sample += 1) {
      if (index > 1 && sample === 0) continue;
      const point = interpolatePoint(start, end, sample / steps);
      if (distancePointToIndexedPath(point, eraserIndex) <= radius) { touched = true; finishRun(); }
      else append(point);
    }
  }
  finishRun();
  return touched ? runs : [points.map(point => ({ ...point }))];
}
