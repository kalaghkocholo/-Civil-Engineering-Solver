/** Convert between CSS-pixel controls and the canvas' logical coordinate space. */
export const INPUT_CANVAS_WIDTH = 1600;
export const INPUT_CANVAS_HEIGHT = 1000;
export function canvasContentCssWidth(containerWidth: number, containerHeight: number): number {
  const width = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1424;
  const height = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 720;
  // SVG's default preserveAspectRatio="xMidYMid meet" letterboxes the viewBox;
  // size controls against the actual rendered viewBox width, not the outer box.
  return Math.min(width, height * INPUT_CANVAS_WIDTH / INPUT_CANVAS_HEIGHT);
}
function safeCanvasWidth(width: number): number { return Number.isFinite(width) && width > 0 ? width : 1424; }
export function canvasCssPixelsToLogical(cssPixels: number, canvasCssWidth: number, zoom = 1): number {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.max(0.1, cssPixels * INPUT_CANVAS_WIDTH / safeCanvasWidth(canvasCssWidth) / safeZoom);
}
export function canvasLogicalPixelsToCss(logicalSize: number, canvasCssWidth: number, zoom = 1): number {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return logicalSize * safeCanvasWidth(canvasCssWidth) / INPUT_CANVAS_WIDTH * safeZoom;
}
export function readableCanvasFontSize(fontSize: number, canvasCssWidth: number, zoom = 1, minimumCssPixels = 14): number {
  return Math.max(fontSize, canvasCssPixelsToLogical(minimumCssPixels, canvasCssWidth, zoom));
}
export function readableCanvasStrokeWidth(width: number, canvasCssWidth: number, zoom = 1, minimumCssPixels = 1.25): number {
  return Math.max(width, canvasCssPixelsToLogical(minimumCssPixels, canvasCssWidth, zoom));
}
