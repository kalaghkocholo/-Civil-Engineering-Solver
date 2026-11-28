export type PathPoint2D = { x: number; y: number };

export type PolylinePathSample = PathPoint2D & {
  distance: number;
  segmentIndex: number;
};

/**
 * Samples a polyline at uniform cumulative arc-length intervals.
 * The first and last vertices are always represented; zero-length segments
 * are tolerated, but all coordinates and the sample count are validated.
 */
export function samplePolylinePath(
  points: PathPoint2D[],
  sampleCount: number
): PolylinePathSample[] {
  if (!Array.isArray(points) || points.length < 2 || points.length > 100) {
    throw new Error("A path requires between 2 and 100 vertices.");
  }
  if (points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Polyline path vertices must have finite coordinates.");
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 2 || sampleCount > 1001) {
    throw new Error("Path requires between 2 and 1001 samples.");
  }

  const segments = points.slice(0, -1).map((start, index) => {
    const end = points[index + 1];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (!Number.isFinite(length)) throw new Error("Polyline segment length is not finite.");
    return { start, end, length, startDistance: 0, endDistance: 0, index };
  });
  let totalLength = 0;
  for (const segment of segments) {
    segment.startDistance = totalLength;
    totalLength += segment.length;
    if (!Number.isFinite(totalLength)) throw new Error("Polyline total length is not finite.");
    segment.endDistance = totalLength;
  }

  if (totalLength === 0) {
    return Array.from({ length: sampleCount }, () => ({
      x: points[0].x, y: points[0].y, distance: 0, segmentIndex: 0
    }));
  }

  return Array.from({ length: sampleCount }, (_, sampleIndex) => {
    const distance = totalLength * sampleIndex / (sampleCount - 1);
    let segment = segments.find(item => distance <= item.endDistance || item.index === segments.length - 1)!;
    // At a vertex, choose the following non-zero segment where possible.
    if (sampleIndex > 0 && sampleIndex < sampleCount - 1) {
      const next = segments.find(item => item.startDistance === distance && item.length > 0);
      if (next) segment = next;
    }
    const ratio = segment.length === 0 ? 0
      : Math.max(0, Math.min(1, (distance - segment.startDistance) / segment.length));
    return {
      x: segment.start.x + ratio * (segment.end.x - segment.start.x),
      y: segment.start.y + ratio * (segment.end.y - segment.start.y),
      distance,
      segmentIndex: segment.index
    };
  });
}
