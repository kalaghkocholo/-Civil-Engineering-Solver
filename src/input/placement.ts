export type AssetPlacementBounds = {
  position: { x: number; y: number };
  size: { width: number; height: number };
  rotationDeg: number;
};

export type AssetPlacementSize = { width: number; height: number };
export type AssetPlacementPoint = { x: number; y: number };

const CANVAS_WIDTH = 1600;
const CANVAS_HEIGHT = 1000;
const LEFT_MARGIN = 70;
const TOP_MARGIN = 80;
const EDGE_MARGIN = 40;
const PLACEMENT_GAP = 24;
const SEARCH_STEP = 40;

function boundsOf(item: AssetPlacementBounds) {
  const radians = item.rotationDeg * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const corners = [
    { x: 0, y: 0 },
    { x: item.size.width, y: 0 },
    { x: 0, y: item.size.height },
    { x: item.size.width, y: item.size.height },
  ].map(point => ({
    x: item.position.x + point.x * cosine - point.y * sine,
    y: item.position.y + point.x * sine + point.y * cosine,
  }));
  return {
    left: Math.min(...corners.map(point => point.x)),
    top: Math.min(...corners.map(point => point.y)),
    right: Math.max(...corners.map(point => point.x)),
    bottom: Math.max(...corners.map(point => point.y)),
  };
}

/**
 * Finds the first visible canvas position that does not overlap an existing
 * attachment. The search is deterministic and keeps a small gap for touch selection.
 */
export function findNextAssetPlacement(
  occupied: readonly AssetPlacementBounds[],
  size: AssetPlacementSize,
): AssetPlacementPoint | null {
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
    return null;
  }
  if (size.width + EDGE_MARGIN * 2 > CANVAS_WIDTH || size.height + EDGE_MARGIN * 2 > CANVAS_HEIGHT) {
    return null;
  }

  const occupiedBounds = occupied.map(boundsOf);
  const maxX = CANVAS_WIDTH - size.width - EDGE_MARGIN;
  const maxY = CANVAS_HEIGHT - size.height - EDGE_MARGIN;
  for (let y = TOP_MARGIN; y <= maxY; y += SEARCH_STEP) {
    for (let x = LEFT_MARGIN; x <= maxX; x += SEARCH_STEP) {
      const candidate = { left: x, top: y, right: x + size.width, bottom: y + size.height };
      const overlaps = occupiedBounds.some(bounds =>
        candidate.left < bounds.right + PLACEMENT_GAP
        && candidate.right + PLACEMENT_GAP > bounds.left
        && candidate.top < bounds.bottom + PLACEMENT_GAP
        && candidate.bottom + PLACEMENT_GAP > bounds.top);
      if (!overlaps) return { x, y };
    }
  }
  return null;
}
