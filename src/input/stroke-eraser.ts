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

function distancePointToPath(point: Point, path: readonly Point[]): number {
  if (path.length === 0) return Number.POSITIVE_INFINITY;
  if (path.length === 1) return Math.hypot(point.x - path[0].x, point.y - path[0].y);
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 1; index < path.length; index += 1) {
    nearest = Math.min(nearest, distancePointToSegment(point, path[index - 1], path[index]));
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

  const stepLength = Math.max(1, Math.min(4, radius * 0.35));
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
      if (distancePointToPath(point, eraserPath) <= radius) { touched = true; finishRun(); }
      else append(point);
    }
  }
  finishRun();
  return touched ? runs : [points.map(point => ({ ...point }))];
}
