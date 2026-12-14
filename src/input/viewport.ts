export type ViewportPoint = { x: number; y: number };
export type ViewportTransform = { zoom: number; pan: ViewportPoint };

export const MIN_CANVAS_ZOOM = 0.5;
export const MAX_CANVAS_ZOOM = 2.5;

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
