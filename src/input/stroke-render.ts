import type { InputStrokeItem, InputStrokePoint } from "./schema";

const DEFAULT_RENDER_TOLERANCE = 0.7;
const CORNER_ANGLE_RADIANS = 28 * Math.PI / 180;
const PRESSURE_CHANGE_THRESHOLD = 0.18;
// Look across several captured samples so a real turn is not lost when a
// browser/pen emits many small pointer increments around the same corner.
const CORNER_TANGENT_WINDOW = 3;

// Input items are immutable snapshots. Reuse simplified geometry while the
// exact points array object remains unchanged across unrelated editor updates.
const simplifiedStrokeCache = new WeakMap<readonly InputStrokePoint[], Map<number, InputStrokePoint[]>>();

function getCachedSimplification(points: readonly InputStrokePoint[], tolerance: number): InputStrokePoint[] | undefined {
  return simplifiedStrokeCache.get(points)?.get(tolerance);
}

function cacheSimplification(points: readonly InputStrokePoint[], tolerance: number, result: InputStrokePoint[]): void {
  let byTolerance = simplifiedStrokeCache.get(points);
  if (!byTolerance) {
    byTolerance = new Map<number, InputStrokePoint[]>();
    simplifiedStrokeCache.set(points, byTolerance);
  }
  byTolerance.set(tolerance, result);
}

function distanceToSegment(point: InputStrokePoint, start: InputStrokePoint, end: InputStrokePoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const projection = Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(
    point.x - (start.x + projection * dx),
    point.y - (start.y + projection * dy),
  );
}

function isProtectedCorner(
  previous: InputStrokePoint,
  current: InputStrokePoint,
  next: InputStrokePoint,
): boolean {
  const ax = current.x - previous.x;
  const ay = current.y - previous.y;
  const bx = next.x - current.x;
  const by = next.y - current.y;
  const aLength = Math.hypot(ax, ay);
  const bLength = Math.hypot(bx, by);
  if (aLength < 1e-6 || bLength < 1e-6) return false;
  const cosine = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (aLength * bLength)));
  return Math.acos(cosine) >= CORNER_ANGLE_RADIANS;
}

function isProtectedCornerAt(points: readonly InputStrokePoint[], index: number): boolean {
  const previousIndex = Math.max(0, index - CORNER_TANGENT_WINDOW);
  const nextIndex = Math.min(points.length - 1, index + CORNER_TANGENT_WINDOW);
  if (previousIndex === index || nextIndex === index) return false;
  return isProtectedCorner(points[previousIndex], points[index], points[nextIndex]);
}

function hasPressureTransition(
  previous: InputStrokePoint,
  current: InputStrokePoint,
  next: InputStrokePoint,
): boolean {
  const pressure = current.pressure;
  if (pressure === undefined) return false;
  const previousPressure = previous.pressure;
  const nextPressure = next.pressure;
  return (previousPressure !== undefined && Math.abs(pressure - previousPressure) >= PRESSURE_CHANGE_THRESHOLD)
    || (nextPressure !== undefined && Math.abs(nextPressure - pressure) >= PRESSURE_CHANGE_THRESHOLD);
}

/**
 * Produces a lighter path for SVG rendering without changing or replacing raw stroke data.
 * Endpoints, sharp corners and meaningful pressure transitions are retained.
 */
const simplifiedStrokeItemCache = new WeakMap<InputStrokeItem, InputStrokePoint[]>();

/** Cache by immutable Stroke item identity, as well as by its points array. */
export function getRenderedStrokePoints(item: InputStrokeItem): InputStrokePoint[] {
  const cached = simplifiedStrokeItemCache.get(item);
  if (cached) return cached;
  const rendered = simplifyStrokeForRendering(item.points);
  simplifiedStrokeItemCache.set(item, rendered);
  return rendered;
}

export function simplifyStrokeForRendering(
  points: readonly InputStrokePoint[],
  tolerance = DEFAULT_RENDER_TOLERANCE,
): InputStrokePoint[] {
  const cached = getCachedSimplification(points, tolerance);
  if (cached) return cached;
  if (points.length <= 2 || !Number.isFinite(tolerance) || tolerance <= 0) {
    const unchanged = [...points];
    cacheSimplification(points, tolerance, unchanged);
    return unchanged;
  }

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  for (let index = 1; index < points.length - 1; index += 1) {
    if (isProtectedCornerAt(points, index)
      || hasPressureTransition(points[index - 1], points[index], points[index + 1])) {
      keep[index] = 1;
    }
  }

  const anchors = Array.from(keep, (value, index) => value ? index : -1).filter(index => index >= 0);
  const stack: Array<[number, number]> = [];
  for (let index = 0; index < anchors.length - 1; index += 1) {
    stack.push([anchors[index], anchors[index + 1]]);
  }

  while (stack.length > 0) {
    const [startIndex, endIndex] = stack.pop()!;
    if (endIndex - startIndex <= 1) continue;
    const start = points[startIndex];
    const end = points[endIndex];
    let maximumDistance = tolerance;
    let farthestIndex = -1;
    for (let index = startIndex + 1; index < endIndex; index += 1) {
      const distance = distanceToSegment(points[index], start, end);
      if (distance > maximumDistance) {
        maximumDistance = distance;
        farthestIndex = index;
      }
    }
    if (farthestIndex >= 0) {
      keep[farthestIndex] = 1;
      stack.push([startIndex, farthestIndex], [farthestIndex, endIndex]);
    }
  }

  const simplified = points.filter((_, index) => keep[index] === 1);
  cacheSimplification(points, tolerance, simplified);
  return simplified;
}
