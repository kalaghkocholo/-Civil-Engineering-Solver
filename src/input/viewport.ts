export type ViewportPoint = { x: number; y: number };
export type ViewportTransform = { zoom: number; pan: ViewportPoint };

export const MIN_CANVAS_ZOOM = 0.1;
export const MAX_CANVAS_ZOOM = 8;

export function clampCanvasZoom(value: number): number {
  return Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, value));
}

export function zoomAtPoint(
  current: ViewportTransform,
  focalPoint: ViewportPoint,
  requestedZoom: number,
): ViewportTransform {
  const zoom = clampCanvasZoom(requestedZoom);
  const ratio = zoom / current.zoom;
  return {
    zoom,
    pan: {
      x: focalPoint.x - (focalPoint.x - current.pan.x) * ratio,
      y: focalPoint.y - (focalPoint.y - current.pan.y) * ratio,
    },
  };
}

export type PinchStart = {
  zoom: number;
  pan: ViewportPoint;
  midpoint: ViewportPoint;
  distance: number;
};

export function beginPinch(
  viewport: ViewportTransform,
  first: ViewportPoint,
  second: ViewportPoint,
): PinchStart {
  return {
    zoom: viewport.zoom,
    pan: viewport.pan,
    midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
  };
}

export function updatePinch(
  start: PinchStart,
  first: ViewportPoint,
  second: ViewportPoint,
): ViewportTransform {
  const midpoint = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  const distance = Math.hypot(second.x - first.x, second.y - first.y);
  const zoom = clampCanvasZoom(start.zoom * distance / start.distance);
  const contentAnchor = {
    x: (start.midpoint.x - start.pan.x) / start.zoom,
    y: (start.midpoint.y - start.pan.y) / start.zoom,
  };
  return {
    zoom,
    pan: {
      x: midpoint.x - contentAnchor.x * zoom,
      y: midpoint.y - contentAnchor.y * zoom,
    },
  };
}


/** Converts a logical canvas point into viewport-local screen coordinates. */
export function canvasToViewportPoint(
  point: ViewportPoint,
  viewport: ViewportTransform,
): ViewportPoint {
  return {
    x: viewport.pan.x + point.x * viewport.zoom,
    y: viewport.pan.y + point.y * viewport.zoom,
  };
}

/** Converts viewport-local screen coordinates back into logical canvas coordinates. */
export function viewportToCanvasPoint(
  point: ViewportPoint,
  viewport: ViewportTransform,
): ViewportPoint {
  return {
    x: (point.x - viewport.pan.x) / viewport.zoom,
    y: (point.y - viewport.pan.y) / viewport.zoom,
  };
}

/** Re-centres the viewport on a logical canvas point without changing zoom. */
export function centerViewportOnCanvasPoint(
  current: ViewportTransform,
  canvasPoint: ViewportPoint,
  viewportSize: ViewportPoint,
): ViewportTransform {
  if (![canvasPoint.x, canvasPoint.y, viewportSize.x, viewportSize.y, current.zoom]
    .every(Number.isFinite) || viewportSize.x <= 0 || viewportSize.y <= 0 || current.zoom <= 0) {
    throw new Error("Viewport focus requires finite coordinates, positive dimensions and positive zoom.");
  }
  return {
    zoom: current.zoom,
    pan: {
      x: viewportSize.x / 2 - canvasPoint.x * current.zoom,
      y: viewportSize.y / 2 - canvasPoint.y * current.zoom,
    },
  };
}
