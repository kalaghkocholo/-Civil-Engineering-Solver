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
function samplePolylinePathInternal(
  points: PathPoint2D[],
  sampleCount: number,
  maxVertices: number
): PolylinePathSample[] {
  if (!Array.isArray(points) || points.length < 2 || points.length > maxVertices) {
    throw new Error(`A path requires between 2 and ${maxVertices} vertices.`);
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


/** Path tessellation accepts up to 1001 vertices; the UI separately caps manual waypoints. */
export function samplePolylinePath(points: PathPoint2D[], sampleCount: number): PolylinePathSample[] {
  return samplePolylinePathInternal(points, sampleCount, 1001);
}


export type CircularArcPathDefinition = {
  center: PathPoint2D;
  radius: number;
  startAngle: number;
  endAngle: number;
  clockwise?: boolean;
};

export type CubicBezierPathDefinition = {
  points: [PathPoint2D, PathPoint2D, PathPoint2D, PathPoint2D];
};

function validateCurveTolerance(tolerance: number): void {
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new Error("Curve approximation tolerance must be finite and positive.");
  }
}

function validateCurvePoint(point: PathPoint2D): void {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error("Curve control points must have finite coordinates.");
  }
}

/**
 * Approximates a circular arc with a tolerance-controlled polyline, then
 * samples that polyline at uniform cumulative physical arc-length intervals.
 * Angles are in radians; the selected direction determines the swept angle.
 */
export function sampleCircularArcPath(
  definition: CircularArcPathDefinition,
  sampleCount: number,
  tolerance = 1e-4
): PolylinePathSample[] {
  if (!definition || !definition.center) throw new Error("Circular arc requires a center point.");
  validateCurvePoint(definition.center);
  if (!Number.isFinite(definition.radius) || definition.radius <= 0) {
    throw new Error("Circular arc radius must be finite and positive.");
  }
  if (!Number.isFinite(definition.startAngle) || !Number.isFinite(definition.endAngle)) {
    throw new Error("Circular arc angles must be finite.");
  }
  validateCurveTolerance(tolerance);
  if (!Number.isInteger(sampleCount) || sampleCount < 2 || sampleCount > 1001) {
    throw new Error("Path requires between 2 and 1001 samples.");
  }

  const tau = 2 * Math.PI;
  let sweep = definition.endAngle - definition.startAngle;
  if (definition.clockwise) {
    while (sweep >= 0) sweep -= tau;
  } else {
    while (sweep <= 0) sweep += tau;
  }
  const ratio = Math.min(2, tolerance / definition.radius);
  const toleranceAngle = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - ratio)));
  const maxAngle = Math.min(Math.PI / 8, toleranceAngle || Math.sqrt(8 * ratio));
  const segmentCount = Math.max(1, Math.ceil(Math.abs(sweep) / maxAngle));
  if (!Number.isFinite(segmentCount) || segmentCount > 8192) {
    throw new Error("Circular arc tolerance requires too many approximation segments.");
  }
  const vertices = Array.from({ length: segmentCount + 1 }, (_, index) => {
    const angle = definition.startAngle + sweep * index / segmentCount;
    return {
      x: definition.center.x + definition.radius * Math.cos(angle),
      y: definition.center.y + definition.radius * Math.sin(angle)
    };
  });
  return samplePolylinePathInternal(vertices, sampleCount, 8193);
}

function pointSegmentDistance(point: PathPoint2D, start: PathPoint2D, end: PathPoint2D): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const projection = Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
  ));
  return Math.hypot(point.x - (start.x + projection * dx), point.y - (start.y + projection * dy));
}

function splitCubicBezier(points: [PathPoint2D, PathPoint2D, PathPoint2D, PathPoint2D]): [
  [PathPoint2D, PathPoint2D, PathPoint2D, PathPoint2D],
  [PathPoint2D, PathPoint2D, PathPoint2D, PathPoint2D]
] {
  const midpoint = (a: PathPoint2D, b: PathPoint2D): PathPoint2D => ({
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2
  });
  const [p0, p1, p2, p3] = points;
  const p01 = midpoint(p0, p1), p12 = midpoint(p1, p2), p23 = midpoint(p2, p3);
  const p012 = midpoint(p01, p12), p123 = midpoint(p12, p23);
  const p0123 = midpoint(p012, p123);
  return [
    [p0, p01, p012, p0123],
    [p0123, p123, p23, p3]
  ];
}

/**
 * Flattens a cubic Bézier curve by adaptive De Casteljau subdivision and
 * samples the resulting tolerance-controlled polyline by cumulative length.
 * Arc length and equal spacing are numerical approximations controlled by
 * the absolute geometric tolerance (in the model's length unit).
 */
export function sampleCubicBezierPath(
  definition: CubicBezierPathDefinition,
  sampleCount: number,
  tolerance = 1e-4
): PolylinePathSample[] {
  if (!definition || !Array.isArray(definition.points) || definition.points.length !== 4) {
    throw new Error("Cubic Bézier path requires exactly four control points.");
  }
  definition.points.forEach(validateCurvePoint);
  validateCurveTolerance(tolerance);
  if (!Number.isInteger(sampleCount) || sampleCount < 2 || sampleCount > 1001) {
    throw new Error("Path requires between 2 and 1001 samples.");
  }

  const vertices: PathPoint2D[] = [definition.points[0]];
  const flatten = (curve: [PathPoint2D, PathPoint2D, PathPoint2D, PathPoint2D], depth: number): void => {
    const flatness = Math.max(
      pointSegmentDistance(curve[1], curve[0], curve[3]),
      pointSegmentDistance(curve[2], curve[0], curve[3])
    );
    if (flatness <= tolerance) {
      vertices.push(curve[3]);
      return;
    }
    if (depth >= 16) {
      throw new Error("Cubic Bézier curve could not meet the requested tolerance within the subdivision limit.");
    }
    const [left, right] = splitCubicBezier(curve);
    flatten(left, depth + 1);
    flatten(right, depth + 1);
    if (vertices.length > 8193) throw new Error("Cubic Bézier tolerance requires too many approximation segments.");
  };
  flatten(definition.points, 0);
  return samplePolylinePathInternal(vertices, sampleCount, 8193);
}
